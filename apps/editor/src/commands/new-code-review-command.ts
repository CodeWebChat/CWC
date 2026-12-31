import * as vscode from 'vscode'
import * as fs from 'fs'
import * as path from 'path'
import { execFile } from 'child_process'
import { apply_response } from '@/features/apply-response/apply-response'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { get_code_review_promise_resolve } from '@/features/apply-response/utils/code-review'
import { is_binary_file } from '@/utils/is-binary'
import { Logger } from '@shared/utils/logger'
import { t } from '@/i18n'

const REGULAR_FILE_MODES = new Set(['000000', '100644', '100755'])
const MAX_BUFFER_BYTES = 50 * 1024 * 1024
const COLLECT_CONCURRENCY = 16

const map_with_concurrency = async <T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length)
  let next_index = 0
  const worker_count = Math.min(limit, items.length)

  await Promise.all(
    Array.from({ length: worker_count }, async () => {
      while (next_index < items.length) {
        const current_index = next_index++
        results[current_index] = await mapper(items[current_index])
      }
    })
  )

  return results
}

type UncommittedFileKind = 'modified' | 'deleted' | 'staged_new' | 'untracked'

interface UncommittedFileChange {
  folder: vscode.WorkspaceFolder
  rel_path: string
  abs_path: string
  diff_path: string
  kind: UncommittedFileKind
  original_content: string
  current_content: string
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

const exec_git_buffer = (args: string[], cwd: string): Promise<Buffer> => {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'buffer',
        maxBuffer: MAX_BUFFER_BYTES
      },
      (error, stdout) => {
        if (error) {
          reject(error)
        } else {
          resolve(stdout)
        }
      }
    )
  })
}

const read_git_blob = async (
  ref: string,
  unix_rel_path: string,
  cwd: string
): Promise<Buffer | null> => {
  const object_spec = `${ref}:./${unix_rel_path}`
  try {
    return await exec_git_buffer(['cat-file', '--filters', object_spec], cwd)
  } catch {
    try {
      return await exec_git_buffer(['cat-file', 'blob', object_spec], cwd)
    } catch {
      return null
    }
  }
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

const collect_folder_changes = async (params: {
  folder: vscode.WorkspaceFolder
  is_multi_root: boolean
}): Promise<{
  repo_root: string
  file_changes: UncommittedFileChange[]
  is_clean: boolean
} | null> => {
  const cwd = params.folder.uri.fsPath
  const file_changes: UncommittedFileChange[] = []

  const diff_args = (ref: string) => [
    '-c',
    'core.quotepath=false',
    'diff',
    '--raw',
    '--no-renames',
    '--relative',
    '-z',
    ref,
    '--',
    '.'
  ]

  const [toplevel_res, head_diff_res, untracked_res] = await Promise.all([
    exec_git(['rev-parse', '--show-toplevel'], cwd)
      .then((stdout) => stdout.trim())
      .catch(() => null),
    exec_git(diff_args('HEAD'), cwd)
      .then((stdout) => ({ ok: true as const, stdout }))
      .catch((err: any) =>
        err.code === 1 && err.stdout
          ? { ok: true as const, stdout: err.stdout.toString() as string }
          : { ok: false as const, error: err }
      ),
    exec_git(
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
      .then((stdout) => ({ ok: true as const, stdout }))
      .catch((error) => ({ ok: false as const, error }))
  ])

  if (!toplevel_res) {
    return null
  }

  const repo_root = path.resolve(toplevel_res)

  if (!untracked_res.ok) {
    throw untracked_res.error
  }

  let base_ref = 'HEAD'
  let raw_diff_output = ''

  if (head_diff_res.ok) {
    raw_diff_output = head_diff_res.stdout
  } else {
    const resolved_base = await get_base_ref(cwd)
    base_ref = resolved_base.ref
    if (resolved_base.has_head) {
      throw head_diff_res.error
    }
    try {
      raw_diff_output = await exec_git(diff_args(base_ref), cwd)
    } catch (err: any) {
      if (err.code === 1 && err.stdout) {
        raw_diff_output = err.stdout.toString()
      } else {
        throw err
      }
    }
  }

  const raw_entries = parse_raw_diff_entries(raw_diff_output)
  const untracked_rel_paths = untracked_res.stdout
    .split('\0')
    .filter((f) => f.length > 0)

  if (raw_entries.length === 0 && untracked_rel_paths.length === 0) {
    return {
      repo_root,
      file_changes: [],
      is_clean: true
    }
  }

  const seen_rel_paths = new Set<string>(raw_entries.map((e) => e.rel_path))

  const format_diff_path = (unix_rel_path: string) =>
    params.is_multi_root
      ? `${params.folder.name}/${unix_rel_path}`
      : unix_rel_path

  const raw_results = await map_with_concurrency(
    raw_entries,
    COLLECT_CONCURRENCY,
    async (entry): Promise<UncommittedFileChange | null> => {
      const { old_mode, new_mode, status, rel_path } = entry

      if (
        !REGULAR_FILE_MODES.has(old_mode) ||
        !REGULAR_FILE_MODES.has(new_mode)
      ) {
        return null
      }

      if (status !== 'M' && status !== 'A' && status !== 'D') {
        return null
      }

      if (is_binary_file(rel_path)) {
        return null
      }

      const unix_rel_path = rel_path.replace(/\\/g, '/')
      const abs_path = path.join(cwd, rel_path)
      const diff_path = format_diff_path(unix_rel_path)

      if (status === 'A') {
        let stat: fs.Stats
        try {
          stat = await fs.promises.lstat(abs_path)
        } catch {
          return null
        }
        if (!stat.isFile()) {
          return null
        }

        let buffer: Buffer
        try {
          buffer = await fs.promises.readFile(abs_path)
        } catch {
          return null
        }
        if (is_binary_file(abs_path, buffer)) {
          return null
        }

        return {
          folder: params.folder,
          rel_path: unix_rel_path,
          abs_path,
          diff_path,
          kind: 'staged_new',
          original_content: '',
          current_content: buffer.toString('utf8')
        }
      }

      if (status === 'M') {
        let stat: fs.Stats
        try {
          stat = await fs.promises.lstat(abs_path)
        } catch {
          return null
        }
        if (!stat.isFile()) {
          return null
        }

        const [current_buffer, head_buffer] = await Promise.all([
          fs.promises.readFile(abs_path).catch(() => null),
          read_git_blob(base_ref, unix_rel_path, cwd)
        ])
        if (!current_buffer) {
          return null
        }
        if (is_binary_file(abs_path, current_buffer)) {
          return null
        }
        if (!head_buffer || is_binary_file(abs_path, head_buffer)) {
          return null
        }

        const original_content = head_buffer.toString('utf8')
        const current_content = current_buffer.toString('utf8')
        if (original_content === current_content) {
          return null
        }

        return {
          folder: params.folder,
          rel_path: unix_rel_path,
          abs_path,
          diff_path,
          kind: 'modified',
          original_content,
          current_content
        }
      }

      if (status === 'D') {
        const head_buffer = await read_git_blob(base_ref, unix_rel_path, cwd)
        if (!head_buffer || is_binary_file(abs_path, head_buffer)) {
          return null
        }

        return {
          folder: params.folder,
          rel_path: unix_rel_path,
          abs_path,
          diff_path,
          kind: 'deleted',
          original_content: head_buffer.toString('utf8'),
          current_content: ''
        }
      }

      return null
    }
  )

  for (const change of raw_results) {
    if (change) {
      file_changes.push(change)
    }
  }

  const filtered_untracked = untracked_rel_paths.filter(
    (rel_path) => !seen_rel_paths.has(rel_path) && !is_binary_file(rel_path)
  )

  const untracked_results = await map_with_concurrency(
    filtered_untracked,
    COLLECT_CONCURRENCY,
    async (rel_path): Promise<UncommittedFileChange | null> => {
      const abs_path = path.join(cwd, rel_path)
      let stat: fs.Stats
      try {
        stat = await fs.promises.lstat(abs_path)
      } catch {
        return null
      }
      if (!stat.isFile()) {
        return null
      }

      let buffer: Buffer
      try {
        buffer = await fs.promises.readFile(abs_path)
      } catch {
        return null
      }
      if (is_binary_file(abs_path, buffer)) {
        return null
      }

      const unix_rel_path = rel_path.replace(/\\/g, '/')
      const diff_path = format_diff_path(unix_rel_path)
      return {
        folder: params.folder,
        rel_path: unix_rel_path,
        abs_path,
        diff_path,
        kind: 'untracked',
        original_content: '',
        current_content: buffer.toString('utf8')
      }
    }
  )

  for (const change of untracked_results) {
    if (change) {
      file_changes.push(change)
    }
  }

  return {
    repo_root,
    file_changes,
    is_clean: false
  }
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
      picked: false,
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
  quick_pick.title = t('command.code-review-command.title')
  quick_pick.placeholder = t('command.code-review-command.placeholder')
  quick_pick.items = quick_pick_items
  quick_pick.selectedItems = []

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

let is_preparing_code_review = false

export const new_code_review_command = (): vscode.Disposable => {
  return vscode.commands.registerCommand(
    'codeWebChat.newCodeReview',
    async () => {
      if (is_preparing_code_review || get_code_review_promise_resolve()) {
        vscode.window.showInformationMessage(
          t('command.code-review-command.disabled-during-code-review')
        )
        return
      }

      is_preparing_code_review = true
      try {
        const workspace_folders = vscode.workspace.workspaceFolders
        if (!workspace_folders || workspace_folders.length === 0) {
          vscode.window.showErrorMessage(
            t('command.apply-response-command.error.no-workspace-folder')
          )
          return
        }

        try {
          if (vscode.workspace.textDocuments.some((doc) => doc.isDirty)) {
            await vscode.workspace.saveAll()
          }

          const is_multi_root = workspace_folders.length > 1
          const folder_results = await Promise.all(
            workspace_folders.map((folder) =>
              collect_folder_changes({
                folder,
                is_multi_root
              })
            )
          )

          const git_repo_roots = new Map<string, string>()
          const file_changes: UncommittedFileChange[] = []
          let is_git_clean = true

          for (let i = 0; i < workspace_folders.length; i++) {
            const result = folder_results[i]
            if (!result) continue

            git_repo_roots.set(
              workspace_folders[i].uri.fsPath,
              result.repo_root
            )
            file_changes.push(...result.file_changes)
            if (!result.is_clean) {
              is_git_clean = false
            }
          }

          if (git_repo_roots.size === 0) {
            vscode.window.showWarningMessage(
              t('common.warning.no-git-repository-found')
            )
            return
          }

          let selected_changes: UncommittedFileChange[] = []

          if (file_changes.length > 0) {
            const picked = await show_files_quick_pick(file_changes)
            if (!picked) {
              return
            }
            if (get_code_review_promise_resolve()) {
              vscode.window.showInformationMessage(
                t('command.code-review-command.disabled-during-code-review')
              )
              return
            }
            selected_changes = picked
            if (vscode.workspace.textDocuments.some((doc) => doc.isDirty)) {
              await vscode.workspace.saveAll()
            }
          }

          const original_states: OriginalFileState[] = (
            await map_with_concurrency(
              selected_changes,
              COLLECT_CONCURRENCY,
              async (change): Promise<OriginalFileState | null> => {
                let current_content = change.current_content
                let file_state: OriginalFileState['file_state'] =
                  change.kind === 'deleted'
                    ? 'deleted'
                    : change.kind === 'staged_new' ||
                        change.kind === 'untracked'
                      ? 'new'
                      : undefined

                try {
                  current_content = await fs.promises.readFile(
                    change.abs_path,
                    'utf8'
                  )
                  if (
                    change.kind !== 'staged_new' &&
                    change.kind !== 'untracked'
                  ) {
                    if (current_content === change.original_content) {
                      return null
                    }
                    if (change.kind === 'deleted') {
                      file_state = undefined
                    }
                  }
                } catch (err: any) {
                  if (err?.code === 'ENOENT') {
                    if (
                      change.kind === 'staged_new' ||
                      change.kind === 'untracked'
                    ) {
                      return null
                    }
                    file_state = 'deleted'
                    current_content = ''
                  }
                }

                return {
                  file_path: change.rel_path,
                  workspace_name: change.folder.name,
                  content: change.original_content,
                  file_state,
                  proposed_content: current_content,
                  current_content,
                  unstage_on_undo:
                    change.kind !== 'untracked' ? true : undefined
                }
              }
            )
          ).filter((state): state is OriginalFileState => state !== null)

          await apply_response({
            response: '',
            original_states,
            is_from_code_review_command: true,
            precomputed_git_baseline: {
              repo_roots: git_repo_roots,
              is_clean: is_git_clean
            }
          })
        } catch (error) {
          Logger.error({
            function_name: 'new_code_review_command',
            message: 'Failed to review uncommitted changes',
            data: error
          })
          vscode.window.showErrorMessage(
            t('command.code-review-command.error.failed', {
              error: error instanceof Error ? error.message : String(error)
            })
          )
        }
      } finally {
        is_preparing_code_review = false
      }
    }
  )
}
