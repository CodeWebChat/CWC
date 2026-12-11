import * as vscode from 'vscode'
import * as fs from 'fs'
import * as path from 'path'
import { execFile } from 'child_process'
import { apply_response } from '@/features/apply-response/apply-response'
import { get_review_changes_promise_resolve } from '@/features/apply-response/utils/review-changes'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import { is_git_repository } from '@/utils/git-utils'
import { is_binary_file } from '@/utils/is-binary'
import { Logger } from '@shared/utils/logger'
import { t } from '@/i18n'

const REGULAR_FILE_MODES = new Set(['000000', '100644', '100755'])
const MAX_BUFFER_BYTES = 50 * 1024 * 1024
const MAX_FILES_PER_BATCH = 100
const MAX_BATCH_ARG_BYTES = 16 * 1024

type UncommittedFileKind = 'modified' | 'deleted' | 'staged_new' | 'untracked'

interface UncommittedFileChange {
  folder: vscode.WorkspaceFolder
  rel_path: string
  abs_path: string
  diff_path: string
  kind: UncommittedFileKind
  diff_markdown: string
}

interface FolderRevertPlan {
  folder: vscode.WorkspaceFolder
  tracked_rel_paths: string[]
  deleted_rel_paths: string[]
  staged_new_rel_paths: string[]
  untracked_abs_paths: string[]
}

const exec_git = (
  args: string[],
  cwd: string,
  input?: string
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER_BYTES
      },
      (error, stdout, stderr) => {
        if (error) {
          ;(error as any).stdout = stdout
          ;(error as any).stderr = stderr
          reject(error)
        } else {
          resolve(stdout.toString())
        }
      }
    )

    if (input !== undefined) {
      child.stdin?.on('error', () => {
        // Surfaced through exit code
      })
      child.stdin?.end(input)
    }
  })
}

const batch_paths = (
  paths: string[],
  max_files: number,
  max_arg_bytes: number
): string[][] => {
  const batches: string[][] = []
  let current: string[] = []
  let current_bytes = 0

  for (const p of paths) {
    const bytes = Buffer.byteLength(p, 'utf8') + 1
    if (
      current.length > 0 &&
      (current.length >= max_files || current_bytes + bytes > max_arg_bytes)
    ) {
      batches.push(current)
      current = []
      current_bytes = 0
    }
    current.push(p)
    current_bytes += bytes
  }

  if (current.length > 0) {
    batches.push(current)
  }

  return batches
}

const get_base_ref = async (
  cwd: string
): Promise<{ ref: string; has_head: boolean }> => {
  try {
    await exec_git(['rev-parse', '--verify', 'HEAD'], cwd)
    return { ref: 'HEAD', has_head: true }
  } catch {
    const empty_tree_hash = (
      await exec_git(['hash-object', '-t', 'tree', '--stdin'], cwd, '')
    ).trim()
    return { ref: empty_tree_hash, has_head: false }
  }
}

const extract_diff_body = (raw_diff: string): string | null => {
  const diff_lines = raw_diff.split('\n')
  const at_at_index = diff_lines.findIndex((l) => l.startsWith('@@'))
  if (at_at_index === -1) {
    return null
  }

  return diff_lines
    .slice(at_at_index)
    .map((line) => {
      if (line.startsWith('@@')) {
        const match = line.match(/^(@@ .+? @@)/)
        if (match) {
          return match[1]
        }
      }
      return line
    })
    .join('\n')
}

const build_new_file_diff_block = (
  diff_path: string,
  buffer: Buffer
): string => {
  if (buffer.length === 0) {
    return (
      '\n### Created file: `' +
      diff_path +
      '`\n\n```diff\ndiff --git a/' +
      diff_path +
      ' b/' +
      diff_path +
      '\nnew file mode 100644\n--- /dev/null\n+++ b/' +
      diff_path +
      '\n```\n'
    )
  }

  const content = buffer.toString('utf8')
  const has_trailing_newline = content.endsWith('\n')
  const normalized = has_trailing_newline ? content.slice(0, -1) : content
  const lines = normalized.split('\n')
  const diff_body =
    `@@ -0,0 +1,${lines.length} @@\n` +
    lines.map((line) => `+${line}`).join('\n') +
    (has_trailing_newline ? '\n' : '\n\\ No newline at end of file\n')

  return (
    '\n### Created file: `' +
    diff_path +
    '`\n\n```diff\n--- /dev/null\n+++ b/' +
    diff_path +
    '\n' +
    diff_body +
    '```\n'
  )
}

const parse_raw_diff_entries = (
  raw_output: string
): Array<{
  old_mode: string
  new_mode: string
  status: string
  rel_path: string
}> => {
  const tokens = raw_output.split('\0')
  const entries: Array<{
    old_mode: string
    new_mode: string
    status: string
    rel_path: string
  }> = []

  let i = 0
  while (i < tokens.length) {
    const meta = tokens[i]
    if (!meta || !meta.startsWith(':')) {
      i++
      continue
    }

    const parts = meta.slice(1).split(' ')
    if (parts.length < 5) {
      i++
      continue
    }

    const [old_mode, new_mode, , , status] = parts
    const rel_path = tokens[i + 1]
    i += status.startsWith('R') || status.startsWith('C') ? 3 : 2

    if (rel_path) {
      entries.push({ old_mode, new_mode, status, rel_path })
    }
  }

  return entries
}

const prune_empty_parent_dirs = async (
  file_path: string,
  root_path: string
): Promise<void> => {
  const normalized_root = path.resolve(root_path)
  let current_dir = path.dirname(path.resolve(file_path))

  while (
    current_dir.startsWith(normalized_root + path.sep) &&
    current_dir !== normalized_root
  ) {
    try {
      const entries = await fs.promises.readdir(current_dir)
      if (entries.length > 0) break
      await fs.promises.rmdir(current_dir)
      current_dir = path.dirname(current_dir)
    } catch {
      break
    }
  }
}

const collect_folder_diffs = async (params: {
  folder: vscode.WorkspaceFolder
  is_multi_root: boolean
}): Promise<UncommittedFileChange[]> => {
  const cwd = params.folder.uri.fsPath
  const file_changes: UncommittedFileChange[] = []

  const { ref: base_ref } = await get_base_ref(cwd)

  let raw_diff_output = ''
  try {
    raw_diff_output = await exec_git(
      [
        '-c',
        'core.quotepath=false',
        'diff',
        '--raw',
        '--no-renames',
        '--relative',
        '-z',
        base_ref,
        '--',
        '.'
      ],
      cwd
    )
  } catch (err: any) {
    if (err.code === 1 && err.stdout) {
      raw_diff_output = err.stdout.toString()
    } else {
      throw err
    }
  }

  const untracked_output = await exec_git(
    [
      '-c',
      'core.quotepath=false',
      'ls-files',
      '-z',
      '--others',
      '--exclude-standard',
      '--',
      '.'
    ],
    cwd
  )

  const raw_entries = parse_raw_diff_entries(raw_diff_output)
  const untracked_rel_paths = untracked_output
    .split('\0')
    .filter((f) => f.length > 0)

  const seen_rel_paths = new Set<string>()

  const format_diff_path = (rel_path: string) => {
    const unix_rel_path = rel_path.replace(/\\/g, '/')
    return params.is_multi_root
      ? `${params.folder.name}/${unix_rel_path}`
      : unix_rel_path
  }

  for (const entry of raw_entries) {
    const { old_mode, new_mode, status, rel_path } = entry
    seen_rel_paths.add(rel_path)

    if (
      !REGULAR_FILE_MODES.has(old_mode) ||
      !REGULAR_FILE_MODES.has(new_mode)
    ) {
      continue
    }

    if (status !== 'M' && status !== 'A' && status !== 'D') {
      continue
    }

    if (is_binary_file(rel_path)) {
      continue
    }

    const abs_path = path.join(cwd, rel_path)
    const diff_path = format_diff_path(rel_path)

    if (status === 'A') {
      let stat: fs.Stats
      try {
        stat = await fs.promises.lstat(abs_path)
      } catch {
        continue
      }
      if (!stat.isFile()) {
        continue
      }

      const buffer = await fs.promises.readFile(abs_path)
      if (is_binary_file(abs_path, buffer)) {
        continue
      }

      file_changes.push({
        folder: params.folder,
        rel_path,
        abs_path,
        diff_path,
        kind: 'staged_new',
        diff_markdown: build_new_file_diff_block(diff_path, buffer)
      })
      continue
    }

    if (status === 'M') {
      let stat: fs.Stats
      try {
        stat = await fs.promises.lstat(abs_path)
      } catch {
        continue
      }
      if (!stat.isFile()) {
        continue
      }

      const buffer = await fs.promises.readFile(abs_path)
      if (is_binary_file(abs_path, buffer)) {
        continue
      }
    }

    let file_diff = ''
    try {
      file_diff = await exec_git(
        [
          '-c',
          'core.quotepath=false',
          '--literal-pathspecs',
          'diff',
          '--no-renames',
          '--no-ext-diff',
          '--no-textconv',
          '--no-color',
          '--relative',
          base_ref,
          '--',
          rel_path
        ],
        cwd
      )
    } catch (err: any) {
      if (err.code === 1 && err.stdout) {
        file_diff = err.stdout.toString()
      } else {
        throw err
      }
    }

    if (
      !file_diff ||
      /^Binary files /m.test(file_diff) ||
      /^GIT binary patch$/m.test(file_diff)
    ) {
      continue
    }

    const diff_body = extract_diff_body(file_diff)

    if (status === 'M') {
      if (!diff_body) {
        continue
      }

      file_changes.push({
        folder: params.folder,
        rel_path,
        abs_path,
        diff_path,
        kind: 'modified',
        diff_markdown:
          '\n### Updated file: `' +
          diff_path +
          '`\n\n```diff\n--- a/' +
          diff_path +
          '\n+++ b/' +
          diff_path +
          '\n' +
          diff_body +
          (diff_body.endsWith('\n') ? '' : '\n') +
          '```\n'
      })
    } else if (status === 'D') {
      let deleted_diff_markdown = ''
      if (diff_body) {
        deleted_diff_markdown =
          '\n### Deleted file: `' +
          diff_path +
          '`\n\n```diff\n--- a/' +
          diff_path +
          '\n+++ /dev/null\n' +
          diff_body +
          (diff_body.endsWith('\n') ? '' : '\n') +
          '```\n'
      } else if (file_diff.includes('deleted file mode ')) {
        deleted_diff_markdown =
          '\n### Deleted file: `' +
          diff_path +
          '`\n\n```diff\ndiff --git a/' +
          diff_path +
          ' b/' +
          diff_path +
          '\ndeleted file mode 100644\n--- a/' +
          diff_path +
          '\n+++ /dev/null\n```\n'
      } else {
        continue
      }
      file_changes.push({
        folder: params.folder,
        rel_path,
        abs_path,
        diff_path,
        kind: 'deleted',
        diff_markdown: deleted_diff_markdown
      })
    }
  }

  for (const rel_path of untracked_rel_paths) {
    if (seen_rel_paths.has(rel_path)) {
      continue
    }

    if (is_binary_file(rel_path)) {
      continue
    }

    const abs_path = path.join(cwd, rel_path)
    let stat: fs.Stats
    try {
      stat = await fs.promises.lstat(abs_path)
    } catch {
      continue
    }
    if (!stat.isFile()) {
      continue
    }

    const buffer = await fs.promises.readFile(abs_path)
    if (is_binary_file(abs_path, buffer)) {
      continue
    }

    const diff_path = format_diff_path(rel_path)
    file_changes.push({
      folder: params.folder,
      rel_path,
      abs_path,
      diff_path,
      kind: 'untracked',
      diff_markdown: build_new_file_diff_block(diff_path, buffer)
    })
  }

  return file_changes
}

const build_revert_plans = (
  file_changes: UncommittedFileChange[]
): FolderRevertPlan[] => {
  const plans_by_folder = new Map<vscode.WorkspaceFolder, FolderRevertPlan>()

  for (const file_change of file_changes) {
    let plan = plans_by_folder.get(file_change.folder)
    if (!plan) {
      plan = {
        folder: file_change.folder,
        tracked_rel_paths: [],
        deleted_rel_paths: [],
        staged_new_rel_paths: [],
        untracked_abs_paths: []
      }
      plans_by_folder.set(file_change.folder, plan)
    }

    if (file_change.kind === 'modified') {
      plan.tracked_rel_paths.push(file_change.rel_path)
    } else if (file_change.kind === 'deleted') {
      plan.tracked_rel_paths.push(file_change.rel_path)
      plan.deleted_rel_paths.push(file_change.rel_path)
    } else if (file_change.kind === 'staged_new') {
      plan.staged_new_rel_paths.push(file_change.rel_path)
    } else if (file_change.kind === 'untracked') {
      plan.untracked_abs_paths.push(file_change.abs_path)
    }
  }

  return Array.from(plans_by_folder.values())
}

const show_files_quick_pick = async (
  file_changes: UncommittedFileChange[]
): Promise<UncommittedFileChange[] | undefined> => {
  const show_diff_button: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('git-pull-request-go-to-changes'),
    tooltip: t('common.action.show-diff')
  }
  const go_to_file_button: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('go-to-file'),
    tooltip: t('common.go-to-file')
  }

  const quick_pick_items: Array<
    vscode.QuickPickItem & { file_change: UncommittedFileChange }
  > = file_changes.map((file_change) => {
    const dir_name = path.posix.dirname(file_change.diff_path)
    const display_dir = dir_name === '.' ? '' : dir_name

    const buttons: vscode.QuickInputButton[] = [show_diff_button]
    if (file_change.kind !== 'deleted') {
      buttons.push(go_to_file_button)
    }

    return {
      label: path.posix.basename(file_change.diff_path),
      description: display_dir,
      picked: true,
      file_change,
      buttons
    }
  })

  const quick_pick = vscode.window.createQuickPick<
    vscode.QuickPickItem & { file_change: UncommittedFileChange }
  >()
  quick_pick.canSelectMany = true
  quick_pick.matchOnDescription = true
  quick_pick.ignoreFocusOut = true
  quick_pick.title = t('command.review-uncommitted-changes-command.title')
  quick_pick.placeholder = t(
    'command.review-uncommitted-changes-command.placeholder'
  )
  quick_pick.items = quick_pick_items
  quick_pick.selectedItems = quick_pick_items

  const close_button: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('close'),
    tooltip: t('common.close')
  }
  quick_pick.buttons = [close_button]

  return new Promise<UncommittedFileChange[] | undefined>((resolve) => {
    let is_resolved = false

    quick_pick.onDidTriggerButton((button) => {
      if (button === close_button) {
        is_resolved = true
        resolve(undefined)
        quick_pick.hide()
      }
    })

    quick_pick.onDidTriggerItemButton(async (e) => {
      const uri = vscode.Uri.file(e.item.file_change.abs_path)
      if (e.button === go_to_file_button) {
        await vscode.window.showTextDocument(uri, { preview: true })
      } else if (e.button === show_diff_button) {
        await vscode.commands.executeCommand('git.openChange', uri)
      }
    })

    quick_pick.onDidAccept(() => {
      is_resolved = true
      resolve(quick_pick.selectedItems.map((item) => item.file_change))
      quick_pick.hide()
    })

    quick_pick.onDidHide(() => {
      if (!is_resolved) {
        resolve(undefined)
      }
      quick_pick.dispose()
    })

    quick_pick.show()
  })
}

const execute_revert_plans = async (
  revert_plans: FolderRevertPlan[]
): Promise<void> => {
  for (const plan of revert_plans) {
    const cwd = plan.folder.uri.fsPath

    if (plan.tracked_rel_paths.length > 0) {
      const batches = batch_paths(
        plan.tracked_rel_paths,
        MAX_FILES_PER_BATCH,
        MAX_BATCH_ARG_BYTES
      )
      for (const batch of batches) {
        try {
          await exec_git(
            [
              '--literal-pathspecs',
              'restore',
              '--source=HEAD',
              '--staged',
              '--worktree',
              '--',
              ...batch
            ],
            cwd
          )
        } catch {
          await exec_git(
            ['--literal-pathspecs', 'reset', 'HEAD', '--', ...batch],
            cwd
          )
          await exec_git(
            ['--literal-pathspecs', 'checkout', 'HEAD', '--', ...batch],
            cwd
          )
        }
      }

      // Deleted files must exist on disk so review changes can process them
      for (const rel_path of plan.deleted_rel_paths) {
        if (fs.existsSync(path.join(cwd, rel_path))) continue
        await exec_git(
          ['--literal-pathspecs', 'checkout', 'HEAD', '--', rel_path],
          cwd
        )
      }
    }

    if (plan.staged_new_rel_paths.length > 0) {
      const batches = batch_paths(
        plan.staged_new_rel_paths,
        MAX_FILES_PER_BATCH,
        MAX_BATCH_ARG_BYTES
      )
      for (const batch of batches) {
        await exec_git(
          ['--literal-pathspecs', 'rm', '--cached', '--force', '--', ...batch],
          cwd
        )
      }

      for (const rel_path of plan.staged_new_rel_paths) {
        const abs_path = path.join(cwd, rel_path)
        await fs.promises.unlink(abs_path).catch(() => {})
        await prune_empty_parent_dirs(abs_path, cwd)
      }
    }

    for (const abs_path of plan.untracked_abs_paths) {
      await fs.promises.unlink(abs_path).catch(() => {})
      await prune_empty_parent_dirs(abs_path, cwd)
    }
  }
}

export const review_uncommitted_changes_command = (params: {
  workspace_provider: WorkspaceProvider
}): vscode.Disposable => {
  return vscode.commands.registerCommand(
    'codeWebChat.reviewUncommittedChanges',
    async () => {
      if (get_review_changes_promise_resolve()) {
        vscode.window.showInformationMessage(
          t(
            'command.review-uncommitted-changes-command.disabled-during-preview'
          )
        )
        return
      }

      const workspace_folders = vscode.workspace.workspaceFolders
      if (!workspace_folders || workspace_folders.length === 0) {
        vscode.window.showErrorMessage(
          t('command.apply-response-command.error.no-workspace-folder')
        )
        return
      }

      try {
        await vscode.workspace.saveAll()

        const git_statuses = await Promise.all(
          workspace_folders.map((folder) => is_git_repository(folder))
        )

        if (!git_statuses.some(Boolean)) {
          vscode.window.showWarningMessage(
            t('common.warning.no-git-repository-found')
          )
          return
        }

        const is_multi_root = workspace_folders.length > 1
        const file_changes: UncommittedFileChange[] = []

        for (let i = 0; i < workspace_folders.length; i++) {
          if (!git_statuses[i]) continue

          const folder_changes = await collect_folder_diffs({
            folder: workspace_folders[i],
            is_multi_root
          })
          file_changes.push(...folder_changes)
        }

        if (file_changes.length === 0) {
          vscode.window.showInformationMessage(
            t('command.review-uncommitted-changes-command.info.no-changes')
          )
          return
        }

        const selected_changes = await show_files_quick_pick(file_changes)
        if (!selected_changes || selected_changes.length === 0) {
          return
        }

        const combined_diff_markdown = selected_changes
          .map((change) => change.diff_markdown)
          .join('')
        const revert_plans = build_revert_plans(selected_changes)

        params.workspace_provider.pause_file_watcher()
        try {
          await execute_revert_plans(revert_plans)
        } finally {
          params.workspace_provider.resume_file_watcher()
        }

        await apply_response({
          response: combined_diff_markdown,
          is_from_uncommitted_changes: true
        })
      } catch (error) {
        Logger.error({
          function_name: 'review_uncommitted_changes_command',
          message: 'Failed to review uncommitted changes',
          data: error
        })
        vscode.window.showErrorMessage(
          t('command.review-uncommitted-changes-command.error.failed', {
            error: error instanceof Error ? error.message : String(error)
          })
        )
      }
    }
  )
}
