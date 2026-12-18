import * as crypto from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { execFile } from 'child_process'
import * as vscode from 'vscode'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { PreparedFile, CodeReviewFile, PrecomputedGitBaseline } from './types'
import { get_diff_stats } from './diff-utils'
import { remove_directory_if_empty } from '../file-operations'
import { CodeReviewListItem } from '@shared/types/code-review-list-item'
import { create_temp_files_with_original_content } from './temp-file-manager'
import { normalize_path } from '@/utils/normalize-path'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import { resolve_workspace_root } from '../workspace'
import { create_safe_path } from '@/utils/path-sanitizer'
import { code_review_document_provider } from './virtual-document-provider'
import { get_code_review_promise_resolve } from './vscode-ui'
import { is_git_repository } from '@/utils/git-utils'
import { is_binary_file } from '@/utils/is-binary'

const MAX_EXTERNAL_FILE_BYTES = 5 * 1024 * 1024
const INTERNAL_WRITE_IGNORE_MS = 1500

const exec_git_buffer = (args: string[], cwd: string): Promise<Buffer> => {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'buffer',
        maxBuffer: 20 * 1024 * 1024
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

const is_git_ignored = (
  relative_path: string,
  cwd: string
): Promise<boolean> => {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['--literal-pathspecs', 'check-ignore', '-q', '--', relative_path],
      { cwd },
      (error) => {
        resolve(!error)
      }
    )
  })
}

export type SandboxFileChange = {
  file_path: string
  workspace_name?: string
  content: string
  file_state?: 'new' | 'deleted'
}

export let update_code_review_from_sandbox:
  | ((params: {
      changes: SandboxFileChange[]
      response?: string
    }) => Promise<boolean>)
  | undefined

export let toggle_file_code_review_state:
  | ((file: {
      file_path: string
      workspace_name?: string
      is_checked: boolean
    }) => Promise<void>)
  | undefined

export let discard_user_changes_in_code_review:
  | ((file: { file_path: string; workspace_name?: string }) => Promise<void>)
  | undefined

export let set_file_applied_with_patch_repair:
  | ((file: {
      file_path: string
      workspace_name?: string
      new_content?: string
    }) => void)
  | undefined

const recalculate_history_item_totals = (item: CodeReviewListItem) => {
  if (!item.files) {
    item.lines_added = 0
    item.lines_removed = 0
    return
  }
  item.lines_added = item.files
    .filter((f) => f.is_checked)
    .reduce((sum, f) => sum + f.lines_added, 0)
  item.lines_removed = item.files
    .filter((f) => f.is_checked)
    .reduce((sum, f) => sum + f.lines_removed, 0)
}
const update_code_review_list = (params: {
  prompt_view_provider: PromptViewProvider
  created_at: number | undefined
  updated_file: CodeReviewFile
}) => {
  if (!params.created_at) return

  const history = params.prompt_view_provider.code_review_list
  const item_to_update = history.find((i) => i.created_at === params.created_at)
  if (item_to_update) {
    if (!item_to_update.files) {
      item_to_update.files = []
    }
    const file_in_history_index = item_to_update.files.findIndex(
      (f) =>
        f.file_path === params.updated_file.file_path &&
        f.workspace_name === params.updated_file.workspace_name
    )

    if (file_in_history_index !== -1) {
      item_to_update.files[file_in_history_index] = params.updated_file
    } else {
      item_to_update.files.push(params.updated_file)
    }

    recalculate_history_item_totals(item_to_update)
    params.prompt_view_provider.update_code_review_list()
  }
}

export const setup_workspace_listeners = async (params: {
  prepared_files: PreparedFile[]
  original_states: OriginalFileState[]
  prompt_view_provider: PromptViewProvider
  workspace_map: Map<string, string>
  default_workspace: string
  created_at?: number
  workspace_provider: WorkspaceProvider
  is_from_code_review_command?: boolean
  precomputed_git_baseline?: PrecomputedGitBaseline
}) => {
  const deleted_files_content_cache = new Map<string, string>()
  const baseline_uncommitted_contents = new Map<string, string>()
  const baseline_deleted_files = new Set<string>()
  const git_repo_roots = new Map<string, string>()
  const internal_write_timestamps = new Map<string, number>()
  const pending_path_ops = new Map<string, Promise<void>>()
  let is_syncing_from_sandbox = false
  let is_disposed = false

  const mark_internal_write = (file_path: string) => {
    internal_write_timestamps.set(file_path, Date.now())
  }

  const is_recent_internal_write = (file_path: string): boolean => {
    const ts = internal_write_timestamps.get(file_path)
    return ts !== undefined && Date.now() - ts < INTERNAL_WRITE_IGNORE_MS
  }

  const enqueue_paths_event = (
    file_paths: string[],
    task: () => Promise<void>
  ) => {
    const unique_paths = Array.from(new Set(file_paths))
    const prev = Promise.all(
      unique_paths.map((p) => pending_path_ops.get(p) ?? Promise.resolve())
    )
    const next = prev
      .then(() => {
        if (!is_disposed) {
          return task()
        }
      })
      .catch(() => {
        // Ignore
      })
    for (const p of unique_paths) {
      pending_path_ops.set(p, next)
      next.finally(() => {
        if (pending_path_ops.get(p) === next) {
          pending_path_ops.delete(p)
        }
      })
    }
  }

  const enqueue_path_event = (file_path: string, task: () => Promise<void>) => {
    enqueue_paths_event([file_path], task)
  }

  const should_ignore_path = (
    abs_path: string,
    relative_path: string,
    workspace_root: string
  ): boolean => {
    if (
      params.is_from_code_review_command &&
      !git_repo_roots.has(workspace_root)
    ) {
      return true
    }
    if (relative_path === '.git' || relative_path.startsWith('.git/')) {
      return true
    }
    return (
      params.workspace_provider.is_ignored_by_patterns({
        file_path: abs_path,
        is_directory: false
      }) ||
      params.workspace_provider.is_excluded({
        relative_path,
        workspace_root
      })
    )
  }

  const get_baseline_file_state = async (
    abs_path: string,
    workspace_folder: vscode.WorkspaceFolder,
    relative_path: string
  ): Promise<
    { exists: boolean; content: string; is_binary?: boolean } | undefined
  > => {
    if (baseline_deleted_files.has(abs_path)) {
      return { exists: false, content: '' }
    }
    if (baseline_uncommitted_contents.has(abs_path)) {
      return {
        exists: true,
        content: baseline_uncommitted_contents.get(abs_path)!
      }
    }
    if (git_repo_roots.has(workspace_folder.uri.fsPath)) {
      try {
        const buffer = await exec_git_buffer(
          ['cat-file', 'blob', `HEAD:./${relative_path}`],
          workspace_folder.uri.fsPath
        )
        if (is_binary_file(abs_path, buffer)) {
          return { exists: true, content: '', is_binary: true }
        }
        return { exists: true, content: buffer.toString('utf8') }
      } catch {
        if (await is_git_ignored(relative_path, workspace_folder.uri.fsPath)) {
          return undefined
        }
        return { exists: false, content: '' }
      }
    }
    return undefined
  }

  if (params.precomputed_git_baseline?.is_clean) {
    for (const [cwd, repo_root] of params.precomputed_git_baseline.repo_roots) {
      git_repo_roots.set(cwd, repo_root)
    }
  } else {
    const workspace_folders = vscode.workspace.workspaceFolders ?? []
    await Promise.all(
      workspace_folders.map(async (folder) => {
        const cwd = folder.uri.fsPath
        let repo_root: string
        if (params.precomputed_git_baseline) {
          const known_root = params.precomputed_git_baseline.repo_roots.get(cwd)
          if (!known_root) return
          repo_root = known_root
        } else {
          if (!(await is_git_repository(folder))) return
          repo_root = cwd
          try {
            const toplevel_buf = await exec_git_buffer(
              ['rev-parse', '--show-toplevel'],
              cwd
            )
            const toplevel = toplevel_buf.toString('utf8').trim()
            if (toplevel) {
              repo_root = path.resolve(toplevel)
            }
          } catch {
            // Fallback to workspace folder
          }
        }
        git_repo_roots.set(cwd, repo_root)
        try {
          const status_buf = await exec_git_buffer(
            [
              '-c',
              'core.quotepath=false',
              'status',
              '--porcelain',
              '-z',
              '-uall',
              '--',
              '.'
            ],
            cwd
          )
          const tokens = status_buf.toString('utf8').split('\0')
          let i = 0
          while (i < tokens.length) {
            const token = tokens[i]
            if (!token || token.length < 4) {
              i++
              continue
            }
            const xy = token.slice(0, 2)
            const rel_path = token.slice(3)
            const is_rename_or_copy =
              xy[0] === 'R' || xy[0] === 'C' || xy[1] === 'R' || xy[1] === 'C'
            const orig_rel_path = is_rename_or_copy ? tokens[i + 1] : undefined
            i += is_rename_or_copy ? 2 : 1

            if (
              orig_rel_path &&
              (xy[0] === 'R' || xy[1] === 'R') &&
              !is_binary_file(orig_rel_path)
            ) {
              const orig_abs_path = vscode.Uri.file(
                path.join(repo_root, orig_rel_path)
              ).fsPath
              if (
                !params.prepared_files.some(
                  (pf) => pf.sanitized_path === orig_abs_path
                ) &&
                !fs.existsSync(orig_abs_path)
              ) {
                baseline_deleted_files.add(orig_abs_path)
              }
            }

            const abs_path = vscode.Uri.file(
              path.join(repo_root, rel_path)
            ).fsPath
            if (
              params.prepared_files.some((pf) => pf.sanitized_path === abs_path)
            ) {
              continue
            }
            const rel_from_cwd = normalize_path(path.relative(cwd, abs_path))
            if (should_ignore_path(abs_path, rel_from_cwd, cwd)) {
              continue
            }
            if (is_binary_file(rel_path)) {
              continue
            }

            if (xy[1] === 'D' || (xy[0] === 'D' && !fs.existsSync(abs_path))) {
              baseline_deleted_files.add(abs_path)
              continue
            }

            try {
              const stat = await fs.promises.lstat(abs_path)
              if (!stat.isFile() || stat.size > MAX_EXTERNAL_FILE_BYTES) {
                continue
              }
              const buffer = await fs.promises.readFile(abs_path)
              if (is_binary_file(abs_path, buffer)) {
                continue
              }
              baseline_uncommitted_contents.set(
                abs_path,
                buffer.toString('utf8')
              )
            } catch {
              // Ignore unreadable files
            }
          }
        } catch {
          // Ignore git status failures
        }
      })
    )
  }

  const remove_from_code_review = (
    file_path: string,
    workspace_name?: string
  ) => {
    const pf_index = params.prepared_files.findIndex(
      (pf) =>
        pf.reviewable_file.file_path === file_path &&
        pf.reviewable_file.workspace_name === workspace_name
    )
    if (pf_index !== -1) params.prepared_files.splice(pf_index, 1)

    const os_index = params.original_states.findIndex(
      (os) => os.file_path === file_path && os.workspace_name === workspace_name
    )
    if (os_index !== -1) params.original_states.splice(os_index, 1)

    params.prompt_view_provider.send_message({
      command: 'REMOVE_FILE_FROM_CODE_REVIEW',
      file_path,
      workspace_name
    })

    if (params.created_at) {
      const history = params.prompt_view_provider.code_review_list
      const item_to_update = history.find(
        (i) => i.created_at === params.created_at
      )
      if (item_to_update && item_to_update.files) {
        item_to_update.files = item_to_update.files.filter(
          (f) =>
            f.file_path !== file_path || f.workspace_name !== workspace_name
        )
        recalculate_history_item_totals(item_to_update)
        params.prompt_view_provider.update_code_review_list()
      }
    }
  }

  const check_and_remove_if_unmodified = (
    file_path: string,
    workspace_name?: string
  ): boolean => {
    const pf = params.prepared_files.find(
      (f) =>
        f.reviewable_file.file_path === file_path &&
        f.reviewable_file.workspace_name === workspace_name
    )
    if (!pf) return false

    if (
      pf.reviewable_file.is_added_in_code_review &&
      pf.reviewable_file.lines_added === 0 &&
      pf.reviewable_file.lines_removed === 0
    ) {
      remove_from_code_review(file_path, workspace_name)
      return true
    }
    return false
  }

  const file_will_delete_listener = vscode.workspace.onWillDeleteFiles(
    (event) => {
      const promise = (async () => {
        const process_uri = async (uri: vscode.Uri) => {
          try {
            const stat = await vscode.workspace.fs.stat(uri)
            if (stat.type === vscode.FileType.Directory) {
              const entries = await vscode.workspace.fs.readDirectory(uri)
              for (const [name] of entries) {
                await process_uri(vscode.Uri.joinPath(uri, name))
              }
            } else {
              if (
                is_binary_file(uri.fsPath) ||
                stat.size > MAX_EXTERNAL_FILE_BYTES
              ) {
                return
              }
              const contentBytes = await vscode.workspace.fs.readFile(uri)
              if (is_binary_file(uri.fsPath, contentBytes)) {
                return
              }
              const content = Buffer.from(contentBytes).toString('utf8')
              deleted_files_content_cache.set(uri.fsPath, content)
            }
          } catch {
            // Ignore
          }
        }

        for (const uri of event.files) {
          if (uri.scheme !== 'file') continue
          await process_uri(uri)
        }
      })()
      event.waitUntil(promise)
    }
  )

  const text_document_change_listener =
    vscode.workspace.onDidChangeTextDocument(async (event) => {
      if (is_syncing_from_sandbox) return
      if (
        event.document.uri.scheme !== 'file' &&
        event.document.uri.scheme !== 'untitled'
      )
        return

      if (event.contentChanges.length === 0) return

      const doc = event.document
      const changed_doc_path = doc.uri.fsPath
      if (is_recent_internal_write(changed_doc_path)) {
        if (!doc.isDirty) return
        internal_write_timestamps.delete(changed_doc_path)
      }

      enqueue_path_event(changed_doc_path, async () => {
        if (is_disposed || is_syncing_from_sandbox) return

        const changed_file_in_code_review = params.prepared_files.find(
          (pf) => pf.sanitized_path === changed_doc_path
        )

        if (changed_file_in_code_review) {
          const new_content = doc.getText()
          const original_content = changed_file_in_code_review.original_content
          if (
            !changed_file_in_code_review.reviewable_file.is_checked &&
            new_content === original_content
          ) {
            return
          }
          const diff_stats = get_diff_stats({
            original_content,
            new_content
          })

          changed_file_in_code_review.reviewable_file.lines_added =
            diff_stats.lines_added
          changed_file_in_code_review.reviewable_file.lines_removed =
            diff_stats.lines_removed
          if (changed_file_in_code_review.reviewable_file.is_checked) {
            changed_file_in_code_review.reviewable_file.content = new_content
          }

          if (
            check_and_remove_if_unmodified(
              changed_file_in_code_review.reviewable_file.file_path,
              changed_file_in_code_review.reviewable_file.workspace_name
            )
          ) {
            return
          }

          update_code_review_list({
            prompt_view_provider: params.prompt_view_provider,
            created_at: params.created_at,
            updated_file: changed_file_in_code_review.reviewable_file
          })

          params.prompt_view_provider.send_message({
            command: 'UPDATE_FILE_IN_CODE_REVIEW',
            file: changed_file_in_code_review.reviewable_file
          })
          return
        }

        const workspace_folder = vscode.workspace.getWorkspaceFolder(doc.uri)
        if (!workspace_folder) return

        const file_path = doc.uri.fsPath
        const relative_path = normalize_path(
          vscode.workspace.asRelativePath(doc.uri, false)
        )

        if (
          should_ignore_path(
            file_path,
            relative_path,
            workspace_folder.uri.fsPath
          ) ||
          is_binary_file(file_path)
        ) {
          return
        }

        let original_content = ''
        let is_new = false
        if (doc.isUntitled) {
          is_new = true
        } else if (baseline_deleted_files.has(file_path)) {
          is_new = true
        } else if (baseline_uncommitted_contents.has(file_path)) {
          original_content = baseline_uncommitted_contents.get(file_path)!
        } else if (git_repo_roots.has(workspace_folder.uri.fsPath)) {
          const baseline = await get_baseline_file_state(
            file_path,
            workspace_folder,
            relative_path
          )
          if (baseline) {
            if (baseline.is_binary) return
            original_content = baseline.content
            is_new = !baseline.exists
          } else if (params.is_from_code_review_command || !doc.isDirty) {
            return
          } else {
            try {
              const contentBytes = await vscode.workspace.fs.readFile(doc.uri)
              original_content = Buffer.from(contentBytes).toString('utf8')
            } catch {
              is_new = true
            }
          }
        } else {
          try {
            const contentBytes = await vscode.workspace.fs.readFile(doc.uri)
            original_content = Buffer.from(contentBytes).toString('utf8')
          } catch {
            is_new = true // File on disk does not exist, but buffer does.
          }
        }

        if (is_disposed || is_syncing_from_sandbox) return

        const new_content = doc.getText()

        const new_original_state: OriginalFileState = {
          file_path: relative_path,
          content: original_content,
          file_state: is_new ? 'new' : undefined,
          workspace_name: workspace_folder.name,
          is_added_in_code_review: true
        }

        const diff_stats = get_diff_stats({
          original_content: original_content,
          new_content: new_content
        })

        const sanitized_file_path = doc.uri.fsPath
        const hash = crypto
          .createHash('md5')
          .update(sanitized_file_path)
          .digest('hex')
        const original_uri = vscode.Uri.file(sanitized_file_path)
          .with({ scheme: 'cwc-code-review', query: `hash=${hash}` })
          .toString()
        const is_deleted =
          !is_new && new_content === '' && original_content !== ''

        const reviewable_file: CodeReviewFile = {
          type: 'file',
          file_path: relative_path,
          content: new_content,
          workspace_name: workspace_folder.name,
          file_state: is_deleted ? 'deleted' : is_new ? 'new' : undefined,
          lines_added: diff_stats.lines_added,
          lines_removed: diff_stats.lines_removed,
          is_checked: true,
          is_added_in_code_review: true
        }

        const new_prepared_file: PreparedFile = {
          reviewable_file,
          sanitized_path: sanitized_file_path,
          original_content: original_content,
          original_uri,
          file_exists: !is_new
        }

        params.original_states.push(new_original_state)
        params.prepared_files.push(new_prepared_file)
        create_temp_files_with_original_content([new_prepared_file])

        if (
          check_and_remove_if_unmodified(
            new_prepared_file.reviewable_file.file_path,
            new_prepared_file.reviewable_file.workspace_name
          )
        ) {
          return
        }

        update_code_review_list({
          prompt_view_provider: params.prompt_view_provider,
          created_at: params.created_at,
          updated_file: new_prepared_file.reviewable_file
        })
        params.prompt_view_provider.send_message({
          command: 'UPDATE_FILE_IN_CODE_REVIEW',
          file: new_prepared_file.reviewable_file
        })
      })
    })

  const file_delete_listener = vscode.workspace.onDidDeleteFiles((event) => {
    if (is_syncing_from_sandbox) return
    const uris_to_process: vscode.Uri[] = []

    for (const uri of event.files) {
      if (uri.scheme !== 'file') continue

      let found_in_cache = false
      if (deleted_files_content_cache.has(uri.fsPath)) {
        uris_to_process.push(uri)
        found_in_cache = true
      }

      const prefix = uri.fsPath + path.sep
      for (const cached_path of deleted_files_content_cache.keys()) {
        if (cached_path.startsWith(prefix)) {
          uris_to_process.push(vscode.Uri.file(cached_path))
          found_in_cache = true
        }
      }

      if (!found_in_cache) {
        uris_to_process.push(uri)
      }
    }

    const unique_uris = Array.from(
      new Set(uris_to_process.map((u) => u.fsPath))
    ).map((p) => vscode.Uri.file(p))

    for (const uri of unique_uris) {
      const deleted_file_path = uri.fsPath
      const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
      if (!workspace_folder) continue

      const relative_path = normalize_path(
        vscode.workspace.asRelativePath(uri, false)
      )

      if (
        should_ignore_path(
          deleted_file_path,
          relative_path,
          workspace_folder.uri.fsPath
        ) ||
        is_binary_file(deleted_file_path)
      ) {
        deleted_files_content_cache.delete(deleted_file_path)
        continue
      }

      enqueue_path_event(deleted_file_path, async () => {
        if (is_disposed || is_syncing_from_sandbox) return

        const deleted_file_in_code_review = params.prepared_files.find(
          (pf) => pf.sanitized_path === deleted_file_path
        )

        if (!deleted_file_in_code_review) {
          const new_content = ''

          const cached_content =
            deleted_files_content_cache.get(deleted_file_path)
          let original_content_for_undo = ''
          if (cached_content !== undefined) {
            deleted_files_content_cache.delete(deleted_file_path)
            if (
              git_repo_roots.has(workspace_folder.uri.fsPath) &&
              (await is_git_ignored(relative_path, workspace_folder.uri.fsPath))
            ) {
              return
            }
            if (is_disposed || is_syncing_from_sandbox) return
            original_content_for_undo = cached_content
          } else {
            const baseline = await get_baseline_file_state(
              deleted_file_path,
              workspace_folder,
              relative_path
            )
            if (is_disposed || is_syncing_from_sandbox) return
            if (!baseline || !baseline.exists || baseline.is_binary) {
              return
            }
            original_content_for_undo = baseline.content
          }

          const new_original_state: OriginalFileState = {
            file_path: relative_path,
            content: original_content_for_undo,
            workspace_name: workspace_folder.name,
            is_added_in_code_review: true
          }

          const diff_stats = get_diff_stats({
            original_content: original_content_for_undo,
            new_content: new_content
          })

          const sanitized_file_path = deleted_file_path
          const hash = crypto
            .createHash('md5')
            .update(sanitized_file_path)
            .digest('hex')
          const original_uri = vscode.Uri.file(sanitized_file_path)
            .with({ scheme: 'cwc-code-review', query: `hash=${hash}` })
            .toString()

          const reviewable_file: CodeReviewFile = {
            type: 'file',
            file_path: relative_path,
            content: new_content,
            workspace_name: workspace_folder.name,
            file_state: 'deleted',
            lines_added: diff_stats.lines_added,
            lines_removed: diff_stats.lines_removed,
            is_checked: true,
            is_added_in_code_review: true
          }

          const new_prepared_file: PreparedFile = {
            reviewable_file,
            sanitized_path: sanitized_file_path,
            original_content: original_content_for_undo,
            original_uri,
            file_exists: true
          }

          params.original_states.push(new_original_state)
          params.prepared_files.push(new_prepared_file)
          create_temp_files_with_original_content([new_prepared_file])

          if (
            check_and_remove_if_unmodified(
              new_prepared_file.reviewable_file.file_path,
              new_prepared_file.reviewable_file.workspace_name
            )
          ) {
            return
          }

          update_code_review_list({
            prompt_view_provider: params.prompt_view_provider,
            created_at: params.created_at,
            updated_file: new_prepared_file.reviewable_file
          })
          params.prompt_view_provider.send_message({
            command: 'UPDATE_FILE_IN_CODE_REVIEW',
            file: new_prepared_file.reviewable_file
          })
        } else {
          deleted_files_content_cache.delete(deleted_file_path)
          if (
            deleted_file_in_code_review.reviewable_file.file_state ===
              'deleted' &&
            deleted_file_in_code_review.reviewable_file.content === ''
          ) {
            return
          }

          deleted_file_in_code_review.reviewable_file.file_state = 'deleted'
          deleted_file_in_code_review.reviewable_file.content = ''
          const diff_stats = get_diff_stats({
            original_content: deleted_file_in_code_review.original_content,
            new_content: ''
          })
          deleted_file_in_code_review.reviewable_file.lines_added =
            diff_stats.lines_added
          deleted_file_in_code_review.reviewable_file.lines_removed =
            diff_stats.lines_removed

          if (
            check_and_remove_if_unmodified(
              deleted_file_in_code_review.reviewable_file.file_path,
              deleted_file_in_code_review.reviewable_file.workspace_name
            )
          ) {
            return
          }

          update_code_review_list({
            prompt_view_provider: params.prompt_view_provider,
            created_at: params.created_at,
            updated_file: deleted_file_in_code_review.reviewable_file
          })
          params.prompt_view_provider.send_message({
            command: 'UPDATE_FILE_IN_CODE_REVIEW',
            file: deleted_file_in_code_review.reviewable_file
          })
        }
      })
    }
  })

  const file_created_listener = vscode.workspace.onDidCreateFiles(
    async (event) => {
      if (is_syncing_from_sandbox) return
      for (const uri of event.files) {
        if (uri.scheme !== 'file') continue

        const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
        if (!workspace_folder) continue

        const file_path = uri.fsPath
        const relative_path = normalize_path(
          vscode.workspace.asRelativePath(uri, false)
        )

        if (
          should_ignore_path(
            file_path,
            relative_path,
            workspace_folder.uri.fsPath
          ) ||
          is_binary_file(file_path)
        ) {
          continue
        }

        enqueue_path_event(file_path, async () => {
          if (is_disposed || is_syncing_from_sandbox) return

          // Avoid duplicates if already tracked
          if (
            params.prepared_files.some((pf) => pf.sanitized_path === file_path)
          ) {
            return
          }

          if (
            git_repo_roots.has(workspace_folder.uri.fsPath) &&
            (await is_git_ignored(relative_path, workspace_folder.uri.fsPath))
          ) {
            return
          }
          if (is_disposed || is_syncing_from_sandbox) return

          let stat: fs.Stats
          try {
            stat = await fs.promises.lstat(file_path)
          } catch {
            return
          }
          if (!stat.isFile() || stat.size > MAX_EXTERNAL_FILE_BYTES) {
            return
          }

          let buffer: Buffer
          try {
            buffer = await fs.promises.readFile(file_path)
          } catch {
            return
          }
          if (is_binary_file(file_path, buffer)) {
            return
          }
          if (is_disposed || is_syncing_from_sandbox) return

          const new_content = buffer.toString('utf8')

          const original_content = ''
          const is_new = true

          const new_original_state: OriginalFileState = {
            file_path: relative_path,
            content: original_content,
            file_state: is_new ? 'new' : undefined,
            workspace_name: workspace_folder.name,
            is_added_in_code_review: true
          }

          const diff_stats = get_diff_stats({
            original_content: original_content,
            new_content: new_content
          })

          const sanitized_file_path = uri.fsPath
          const hash = crypto
            .createHash('md5')
            .update(sanitized_file_path)
            .digest('hex')
          const original_uri = vscode.Uri.file(sanitized_file_path)
            .with({ scheme: 'cwc-code-review', query: `hash=${hash}` })
            .toString()

          const reviewable_file: CodeReviewFile = {
            type: 'file',
            file_path: relative_path,
            content: new_content,
            workspace_name: workspace_folder.name,
            file_state: 'new',
            lines_added: diff_stats.lines_added,
            lines_removed: diff_stats.lines_removed,
            is_checked: true,
            is_added_in_code_review: true
          }

          const new_prepared_file: PreparedFile = {
            reviewable_file,
            sanitized_path: sanitized_file_path,
            original_content: original_content,
            original_uri,
            file_exists: false
          }

          params.original_states.push(new_original_state)
          params.prepared_files.push(new_prepared_file)

          // Create temp file with the original (empty) content for diff view
          create_temp_files_with_original_content([new_prepared_file])

          if (
            check_and_remove_if_unmodified(
              new_prepared_file.reviewable_file.file_path,
              new_prepared_file.reviewable_file.workspace_name
            )
          ) {
            return
          }

          update_code_review_list({
            prompt_view_provider: params.prompt_view_provider,
            created_at: params.created_at,
            updated_file: new_prepared_file.reviewable_file
          })

          // Notify the prompt view to include this file in the code review UI
          params.prompt_view_provider.send_message({
            command: 'UPDATE_FILE_IN_CODE_REVIEW',
            file: new_prepared_file.reviewable_file
          })
        })
      }
    }
  )

  const file_renamed_listener = vscode.workspace.onDidRenameFiles(
    async (event) => {
      if (is_syncing_from_sandbox) return
      for (const { oldUri, newUri } of event.files) {
        if (oldUri.scheme !== 'file' || newUri.scheme !== 'file') continue

        // Skip directories (best effort)
        try {
          const stat = fs.statSync(newUri.fsPath)
          if (stat.isDirectory()) {
            continue
          }
        } catch {
          // If stat fails, proceed as file rename
        }

        const old_workspace_folder = vscode.workspace.getWorkspaceFolder(oldUri)
        const new_workspace_folder = vscode.workspace.getWorkspaceFolder(newUri)
        if (!new_workspace_folder) {
          continue
        }

        const old_relative = normalize_path(
          vscode.workspace.asRelativePath(oldUri, false)
        )
        const new_relative = normalize_path(
          vscode.workspace.asRelativePath(newUri, false)
        )

        enqueue_paths_event([oldUri.fsPath, newUri.fsPath], async () => {
          if (is_disposed || is_syncing_from_sandbox) return

          // Find existing tracked file by old path
          const existing = params.prepared_files.find(
            (pf) => pf.sanitized_path === oldUri.fsPath
          )

          if (existing) {
            // Read new file content (post-rename)
            let new_content = ''
            try {
              const doc = await vscode.workspace.openTextDocument(newUri)
              new_content = doc.getText()
            } catch {
              new_content = ''
            }
            if (is_disposed || is_syncing_from_sandbox) return
            const duplicate_at_new = params.prepared_files.find(
              (pf) => pf !== existing && pf.sanitized_path === newUri.fsPath
            )
            if (duplicate_at_new) {
              remove_from_code_review(
                duplicate_at_new.reviewable_file.file_path,
                duplicate_at_new.reviewable_file.workspace_name
              )
            }

            const was_existing_file = existing.file_exists
            const old_workspace_name = existing.reviewable_file.workspace_name
            const old_os_index = params.original_states.findIndex(
              (os) =>
                os.file_path === old_relative &&
                os.workspace_name === old_workspace_name
            )
            const previous_original_state =
              old_os_index !== -1
                ? params.original_states[old_os_index]
                : undefined
            if (old_os_index !== -1) {
              params.original_states.splice(old_os_index, 1)
            }

            code_review_document_provider.deleteContent(
              vscode.Uri.parse(existing.original_uri)
            )

            const newHash = crypto
              .createHash('md5')
              .update(newUri.fsPath)
              .digest('hex')
            // Update existing entry to point to the new path
            existing.sanitized_path = newUri.fsPath
            existing.original_uri = vscode.Uri.file(newUri.fsPath)
              .with({ scheme: 'cwc-code-review', query: `hash=${newHash}` })
              .toString()
            existing.file_exists = false
            existing.reviewable_file.file_path = new_relative
            existing.reviewable_file.workspace_name = new_workspace_folder.name
            existing.reviewable_file.file_state = 'new'
            existing.reviewable_file.content = new_content

            const old_original_content = existing.original_content
            existing.original_content = ''
            create_temp_files_with_original_content([existing])

            const diff_stats_updated = get_diff_stats({
              original_content: '',
              new_content
            })
            existing.reviewable_file.lines_added =
              diff_stats_updated.lines_added
            existing.reviewable_file.lines_removed =
              diff_stats_updated.lines_removed

            if (!was_existing_file) {
              params.prompt_view_provider.send_message({
                command: 'REMOVE_FILE_FROM_CODE_REVIEW',
                file_path: old_relative,
                workspace_name: old_workspace_name
              })
              if (params.created_at) {
                const history = params.prompt_view_provider.code_review_list
                const item_to_update = history.find(
                  (i) => i.created_at === params.created_at
                )
                if (item_to_update && item_to_update.files) {
                  item_to_update.files = item_to_update.files.filter(
                    (f) =>
                      f.file_path !== old_relative ||
                      f.workspace_name !== old_workspace_name
                  )
                  recalculate_history_item_totals(item_to_update)
                  params.prompt_view_provider.update_code_review_list()
                }
              }

              params.original_states.push({
                file_path: new_relative,
                content: previous_original_state?.file_path_to_restore
                  ? previous_original_state.content
                  : '',
                file_state: 'new',
                workspace_name: new_workspace_folder.name,
                file_path_to_restore:
                  previous_original_state?.file_path_to_restore,
                restore_workspace_name:
                  previous_original_state?.restore_workspace_name,
                is_added_in_code_review:
                  existing.reviewable_file.is_added_in_code_review,
                unstage_on_undo: previous_original_state?.unstage_on_undo
              })

              if (
                !check_and_remove_if_unmodified(
                  existing.reviewable_file.file_path,
                  existing.reviewable_file.workspace_name
                )
              ) {
                update_code_review_list({
                  prompt_view_provider: params.prompt_view_provider,
                  created_at: params.created_at,
                  updated_file: existing.reviewable_file
                })
                params.prompt_view_provider.send_message({
                  command: 'UPDATE_FILE_IN_CODE_REVIEW',
                  file: existing.reviewable_file
                })
              }
            } else {
              // Also add a synthetic "deleted" entry for the old path so UI shows delete+create
              // Use the original content we already have for accurate stats and restoration
              const oldSanitized = oldUri.fsPath
              const oldHash = crypto
                .createHash('md5')
                .update(oldSanitized)
                .digest('hex')
              const oldOriginalUri = vscode.Uri.file(oldSanitized)
                .with({
                  scheme: 'cwc-code-review',
                  query: `hash=${oldHash}`
                })
                .toString()

              const deleted_diff_stats = get_diff_stats({
                original_content: old_original_content,
                new_content: ''
              })

              const deleted_code_review_file: CodeReviewFile = {
                type: 'file',
                file_path: old_relative,
                content: '',
                workspace_name:
                  old_workspace_folder?.name ??
                  old_workspace_name ??
                  existing.reviewable_file.workspace_name,
                file_state: 'deleted',
                lines_added: deleted_diff_stats.lines_added,
                lines_removed: deleted_diff_stats.lines_removed,
                is_checked: true,
                is_added_in_code_review:
                  existing.reviewable_file.is_added_in_code_review
              }

              const deleted_prepared: PreparedFile = {
                reviewable_file: deleted_code_review_file,
                sanitized_path: oldSanitized,
                original_content: old_original_content,
                original_uri: oldOriginalUri,
                file_exists: true
              }

              params.prepared_files.push(deleted_prepared)
              create_temp_files_with_original_content([deleted_prepared])

              // Track state for downstream consumers (rename grouping)
              params.original_states.push({
                file_path: new_relative,
                content: old_original_content,
                file_state: 'new',
                workspace_name: new_workspace_folder.name,
                file_path_to_restore: old_relative,
                restore_workspace_name: old_workspace_folder?.name,
                is_added_in_code_review:
                  existing.reviewable_file.is_added_in_code_review,
                unstage_on_undo: previous_original_state?.unstage_on_undo
              })

              if (
                check_and_remove_if_unmodified(
                  existing.reviewable_file.file_path,
                  existing.reviewable_file.workspace_name
                )
              ) {
                check_and_remove_if_unmodified(
                  deleted_prepared.reviewable_file.file_path,
                  deleted_prepared.reviewable_file.workspace_name
                )
              } else {
                // Notify UI
                update_code_review_list({
                  prompt_view_provider: params.prompt_view_provider,
                  created_at: params.created_at,
                  updated_file: existing.reviewable_file
                })
                params.prompt_view_provider.send_message({
                  command: 'UPDATE_FILE_IN_CODE_REVIEW',
                  file: existing.reviewable_file
                })
                update_code_review_list({
                  prompt_view_provider: params.prompt_view_provider,
                  created_at: params.created_at,
                  updated_file: deleted_prepared.reviewable_file
                })
                params.prompt_view_provider.send_message({
                  command: 'UPDATE_FILE_IN_CODE_REVIEW',
                  file: deleted_prepared.reviewable_file
                })
              }
            }
          } else {
            // Not previously tracked: treat rename as delete (old) + create (new)
            if (
              is_binary_file(newUri.fsPath) ||
              is_binary_file(oldUri.fsPath) ||
              should_ignore_path(
                newUri.fsPath,
                new_relative,
                new_workspace_folder.uri.fsPath
              ) ||
              (old_workspace_folder
                ? should_ignore_path(
                    oldUri.fsPath,
                    old_relative,
                    old_workspace_folder.uri.fsPath
                  )
                : params.workspace_provider.is_ignored_by_patterns({
                    file_path: oldUri.fsPath,
                    is_directory: false
                  }) ||
                  params.workspace_provider.is_excluded({
                    relative_path: old_relative,
                    workspace_root: undefined
                  }))
            ) {
              return
            }

            const duplicate_at_new = params.prepared_files.find(
              (pf) => pf.sanitized_path === newUri.fsPath
            )
            if (duplicate_at_new) {
              remove_from_code_review(
                duplicate_at_new.reviewable_file.file_path,
                duplicate_at_new.reviewable_file.workspace_name
              )
            }

            const old_baseline = old_workspace_folder
              ? await get_baseline_file_state(
                  oldUri.fsPath,
                  old_workspace_folder,
                  old_relative
                )
              : undefined
            if (is_disposed || is_syncing_from_sandbox) return
            if (old_baseline?.is_binary) {
              return
            }

            // Read new file content (post-rename)
            let new_content = ''
            try {
              const doc = await vscode.workspace.openTextDocument(newUri)
              new_content = doc.getText()
            } catch {
              new_content = ''
            }
            if (is_disposed || is_syncing_from_sandbox) return
            const old_existed_in_baseline = old_baseline
              ? old_baseline.exists
              : true
            const old_original_content = old_baseline
              ? old_baseline.content
              : new_content

            // New entry for the new path (as created)
            const newSanitized = newUri.fsPath
            const newHash = crypto
              .createHash('md5')
              .update(newSanitized)
              .digest('hex')
            const newOriginalUri = vscode.Uri.file(newSanitized)
              .with({ scheme: 'cwc-code-review', query: `hash=${newHash}` })
              .toString()

            const create_diff_stats = get_diff_stats({
              original_content: '',
              new_content
            })

            const created_code_review_file: CodeReviewFile = {
              type: 'file',
              file_path: new_relative,
              content: new_content,
              workspace_name: new_workspace_folder.name,
              file_state: 'new',
              lines_added: create_diff_stats.lines_added,
              lines_removed: create_diff_stats.lines_removed,
              is_checked: true,
              is_added_in_code_review: true
            }

            const created_prepared: PreparedFile = {
              reviewable_file: created_code_review_file,
              sanitized_path: newSanitized,
              original_content: '',
              original_uri: newOriginalUri,
              file_exists: false
            }

            if (!old_existed_in_baseline) {
              params.original_states.push({
                file_path: new_relative,
                content: '',
                file_state: 'new',
                workspace_name: new_workspace_folder.name,
                is_added_in_code_review: true
              })
              params.prepared_files.push(created_prepared)
              create_temp_files_with_original_content([created_prepared])

              if (
                !check_and_remove_if_unmodified(
                  created_code_review_file.file_path,
                  created_code_review_file.workspace_name
                )
              ) {
                update_code_review_list({
                  prompt_view_provider: params.prompt_view_provider,
                  created_at: params.created_at,
                  updated_file: created_code_review_file
                })
                params.prompt_view_provider.send_message({
                  command: 'UPDATE_FILE_IN_CODE_REVIEW',
                  file: created_code_review_file
                })
              }
            } else {
              const oldSanitized = oldUri.fsPath
              const oldHash = crypto
                .createHash('md5')
                .update(oldSanitized)
                .digest('hex')
              const oldOriginalUri = vscode.Uri.file(oldSanitized)
                .with({
                  scheme: 'cwc-code-review',
                  query: `hash=${oldHash}`
                })
                .toString()

              const deleted_diff_stats = get_diff_stats({
                original_content: old_original_content,
                new_content: ''
              })

              const deleted_code_review_file: CodeReviewFile = {
                type: 'file',
                file_path: old_relative,
                content: '',
                workspace_name:
                  old_workspace_folder?.name ?? new_workspace_folder.name,
                file_state: 'deleted',
                lines_added: deleted_diff_stats.lines_added,
                lines_removed: deleted_diff_stats.lines_removed,
                is_checked: true,
                is_added_in_code_review: true
              }

              const deleted_prepared: PreparedFile = {
                reviewable_file: deleted_code_review_file,
                sanitized_path: oldSanitized,
                original_content: old_original_content,
                original_uri: oldOriginalUri,
                file_exists: true
              }

              params.original_states.push({
                file_path: new_relative,
                content: old_original_content,
                file_state: 'new',
                workspace_name: new_workspace_folder.name,
                file_path_to_restore: old_relative,
                restore_workspace_name: old_workspace_folder?.name,
                is_added_in_code_review: true
              })
              params.prepared_files.push(created_prepared, deleted_prepared)

              create_temp_files_with_original_content([
                created_prepared,
                deleted_prepared
              ])

              if (
                check_and_remove_if_unmodified(
                  created_code_review_file.file_path,
                  created_code_review_file.workspace_name
                )
              ) {
                check_and_remove_if_unmodified(
                  deleted_code_review_file.file_path,
                  deleted_code_review_file.workspace_name
                )
              } else {
                // Notify UI
                update_code_review_list({
                  prompt_view_provider: params.prompt_view_provider,
                  created_at: params.created_at,
                  updated_file: created_code_review_file
                })
                params.prompt_view_provider.send_message({
                  command: 'UPDATE_FILE_IN_CODE_REVIEW',
                  file: created_code_review_file
                })
                update_code_review_list({
                  prompt_view_provider: params.prompt_view_provider,
                  created_at: params.created_at,
                  updated_file: deleted_code_review_file
                })
                params.prompt_view_provider.send_message({
                  command: 'UPDATE_FILE_IN_CODE_REVIEW',
                  file: deleted_code_review_file
                })
              }
            }
          }
        })
      }
    }
  )

  const handle_external_file_change = (uri: vscode.Uri) => {
    if (is_disposed || is_syncing_from_sandbox || uri.scheme !== 'file') return
    const abs_path = uri.fsPath
    if (is_recent_internal_write(abs_path)) return

    const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
    if (!workspace_folder) return

    const relative_path = normalize_path(
      vscode.workspace.asRelativePath(uri, false)
    )
    if (
      should_ignore_path(abs_path, relative_path, workspace_folder.uri.fsPath)
    ) {
      return
    }
    if (is_binary_file(abs_path)) return

    enqueue_path_event(abs_path, async () => {
      if (
        is_disposed ||
        is_syncing_from_sandbox ||
        is_recent_internal_write(abs_path)
      ) {
        return
      }

      let stat: fs.Stats
      try {
        stat = await fs.promises.lstat(abs_path)
      } catch {
        return
      }
      if (!stat.isFile() || stat.size > MAX_EXTERNAL_FILE_BYTES) {
        return
      }

      let buffer: Buffer
      try {
        buffer = await fs.promises.readFile(abs_path)
      } catch {
        return
      }
      if (is_binary_file(abs_path, buffer)) return
      if (is_disposed || is_syncing_from_sandbox) return

      const new_content = buffer.toString('utf8')
      const existing = params.prepared_files.find(
        (pf) => pf.sanitized_path === abs_path
      )

      if (existing) {
        if (
          !existing.reviewable_file.is_checked &&
          new_content === existing.original_content
        ) {
          return
        }

        const prev_file_state = existing.reviewable_file.file_state
        if (existing.reviewable_file.file_state === 'deleted') {
          existing.reviewable_file.file_state = existing.file_exists
            ? undefined
            : 'new'
        }

        const diff_stats = get_diff_stats({
          original_content: existing.original_content,
          new_content
        })

        if (
          prev_file_state === existing.reviewable_file.file_state &&
          existing.reviewable_file.lines_added === diff_stats.lines_added &&
          existing.reviewable_file.lines_removed === diff_stats.lines_removed &&
          existing.reviewable_file.content === new_content
        ) {
          return
        }

        existing.reviewable_file.lines_added = diff_stats.lines_added
        existing.reviewable_file.lines_removed = diff_stats.lines_removed
        if (existing.reviewable_file.is_checked) {
          existing.reviewable_file.content = new_content
        }

        if (
          check_and_remove_if_unmodified(
            existing.reviewable_file.file_path,
            existing.reviewable_file.workspace_name
          )
        ) {
          return
        }

        update_code_review_list({
          prompt_view_provider: params.prompt_view_provider,
          created_at: params.created_at,
          updated_file: existing.reviewable_file
        })
        params.prompt_view_provider.send_message({
          command: 'UPDATE_FILE_IN_CODE_REVIEW',
          file: existing.reviewable_file
        })
      } else {
        const baseline = await get_baseline_file_state(
          abs_path,
          workspace_folder,
          relative_path
        )
        if (is_disposed || is_syncing_from_sandbox) return
        if (!baseline || baseline.is_binary) return

        const original_content = baseline.content
        const is_new = !baseline.exists

        const diff_stats = get_diff_stats({
          original_content,
          new_content
        })
        if (diff_stats.lines_added === 0 && diff_stats.lines_removed === 0) {
          return
        }

        const new_original_state: OriginalFileState = {
          file_path: relative_path,
          content: original_content,
          file_state: is_new ? 'new' : undefined,
          workspace_name: workspace_folder.name,
          is_added_in_code_review: true
        }

        const hash = crypto.createHash('md5').update(abs_path).digest('hex')
        const original_uri = vscode.Uri.file(abs_path)
          .with({ scheme: 'cwc-code-review', query: `hash=${hash}` })
          .toString()

        const reviewable_file: CodeReviewFile = {
          type: 'file',
          file_path: relative_path,
          content: new_content,
          workspace_name: workspace_folder.name,
          file_state: is_new ? 'new' : undefined,
          lines_added: diff_stats.lines_added,
          lines_removed: diff_stats.lines_removed,
          is_checked: true,
          is_added_in_code_review: true
        }

        const new_prepared_file: PreparedFile = {
          reviewable_file,
          sanitized_path: abs_path,
          original_content,
          original_uri,
          file_exists: !is_new
        }

        params.original_states.push(new_original_state)
        params.prepared_files.push(new_prepared_file)
        create_temp_files_with_original_content([new_prepared_file])

        update_code_review_list({
          prompt_view_provider: params.prompt_view_provider,
          created_at: params.created_at,
          updated_file: reviewable_file
        })
        params.prompt_view_provider.send_message({
          command: 'UPDATE_FILE_IN_CODE_REVIEW',
          file: reviewable_file
        })
      }
    })
  }

  const handle_external_file_delete = (uri: vscode.Uri) => {
    if (is_disposed || is_syncing_from_sandbox || uri.scheme !== 'file') return
    const abs_path = uri.fsPath
    if (is_recent_internal_write(abs_path)) return

    const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
    if (!workspace_folder) return

    const relative_path = normalize_path(
      vscode.workspace.asRelativePath(uri, false)
    )
    if (
      should_ignore_path(abs_path, relative_path, workspace_folder.uri.fsPath)
    ) {
      return
    }
    if (is_binary_file(abs_path)) return

    enqueue_path_event(abs_path, async () => {
      if (
        is_disposed ||
        is_syncing_from_sandbox ||
        is_recent_internal_write(abs_path)
      ) {
        return
      }
      if (fs.existsSync(abs_path)) return

      const existing = params.prepared_files.find(
        (pf) => pf.sanitized_path === abs_path
      )

      if (existing) {
        if (
          !existing.reviewable_file.is_checked &&
          existing.reviewable_file.file_state === 'new'
        ) {
          return
        }

        if (
          existing.reviewable_file.file_state === 'deleted' &&
          existing.reviewable_file.content === ''
        ) {
          return
        }

        existing.reviewable_file.file_state = 'deleted'
        existing.reviewable_file.content = ''
        const diff_stats = get_diff_stats({
          original_content: existing.original_content,
          new_content: ''
        })
        existing.reviewable_file.lines_added = diff_stats.lines_added
        existing.reviewable_file.lines_removed = diff_stats.lines_removed

        if (
          check_and_remove_if_unmodified(
            existing.reviewable_file.file_path,
            existing.reviewable_file.workspace_name
          )
        ) {
          return
        }

        update_code_review_list({
          prompt_view_provider: params.prompt_view_provider,
          created_at: params.created_at,
          updated_file: existing.reviewable_file
        })
        params.prompt_view_provider.send_message({
          command: 'UPDATE_FILE_IN_CODE_REVIEW',
          file: existing.reviewable_file
        })
      } else {
        const cached_content = deleted_files_content_cache.get(abs_path)
        let original_content: string
        if (cached_content !== undefined) {
          deleted_files_content_cache.delete(abs_path)
          if (
            git_repo_roots.has(workspace_folder.uri.fsPath) &&
            (await is_git_ignored(relative_path, workspace_folder.uri.fsPath))
          ) {
            return
          }
          if (is_disposed || is_syncing_from_sandbox) return
          original_content = cached_content
        } else {
          const baseline = await get_baseline_file_state(
            abs_path,
            workspace_folder,
            relative_path
          )
          if (is_disposed || is_syncing_from_sandbox) return
          if (!baseline || !baseline.exists || baseline.is_binary) return
          original_content = baseline.content
        }

        const diff_stats = get_diff_stats({
          original_content,
          new_content: ''
        })
        if (diff_stats.lines_added === 0 && diff_stats.lines_removed === 0) {
          return
        }

        const new_original_state: OriginalFileState = {
          file_path: relative_path,
          content: original_content,
          workspace_name: workspace_folder.name,
          is_added_in_code_review: true
        }

        const hash = crypto.createHash('md5').update(abs_path).digest('hex')
        const original_uri = vscode.Uri.file(abs_path)
          .with({ scheme: 'cwc-code-review', query: `hash=${hash}` })
          .toString()

        const reviewable_file: CodeReviewFile = {
          type: 'file',
          file_path: relative_path,
          content: '',
          workspace_name: workspace_folder.name,
          file_state: 'deleted',
          lines_added: diff_stats.lines_added,
          lines_removed: diff_stats.lines_removed,
          is_checked: true,
          is_added_in_code_review: true
        }

        const new_prepared_file: PreparedFile = {
          reviewable_file,
          sanitized_path: abs_path,
          original_content,
          original_uri,
          file_exists: true
        }

        params.original_states.push(new_original_state)
        params.prepared_files.push(new_prepared_file)
        create_temp_files_with_original_content([new_prepared_file])

        update_code_review_list({
          prompt_view_provider: params.prompt_view_provider,
          created_at: params.created_at,
          updated_file: reviewable_file
        })
        params.prompt_view_provider.send_message({
          command: 'UPDATE_FILE_IN_CODE_REVIEW',
          file: reviewable_file
        })
      }
    })
  }

  const fs_watcher = vscode.workspace.createFileSystemWatcher('**/*')
  const fs_create_listener = fs_watcher.onDidCreate(handle_external_file_change)
  const fs_change_listener = fs_watcher.onDidChange(handle_external_file_change)
  const fs_delete_listener = fs_watcher.onDidDelete(handle_external_file_delete)

  discard_user_changes_in_code_review = async ({
    file_path,
    workspace_name
  }) => {
    const file_to_discard = params.prepared_files.find(
      (f) =>
        f.reviewable_file.file_path === file_path &&
        f.reviewable_file.workspace_name === workspace_name
    )

    if (
      !file_to_discard ||
      file_to_discard.reviewable_file.proposed_content === undefined
    ) {
      return
    }

    if (file_to_discard.reviewable_file.is_pure_rename) return

    if (file_to_discard.reviewable_file.is_applied_with_patch_repair) {
      file_to_discard.reviewable_file.is_applied_with_patch_repair = false
    }

    const proposed = file_to_discard.reviewable_file.proposed_content

    mark_internal_write(file_to_discard.sanitized_path)
    params.workspace_provider.pause_file_watcher()
    try {
      await fs.promises.mkdir(path.dirname(file_to_discard.sanitized_path), {
        recursive: true
      })
      await vscode.workspace.fs.writeFile(
        vscode.Uri.file(file_to_discard.sanitized_path),
        new Uint8Array(Buffer.from(proposed, 'utf8'))
      )
      mark_internal_write(file_to_discard.sanitized_path)
    } finally {
      params.workspace_provider.resume_file_watcher()
    }

    if (file_to_discard.reviewable_file.file_state === 'deleted') {
      file_to_discard.reviewable_file.file_state = file_to_discard.file_exists
        ? undefined
        : 'new'
    }
    file_to_discard.reviewable_file.content = proposed
    if (file_to_discard.content_to_restore !== undefined) {
      file_to_discard.content_to_restore = proposed
    }

    const diff_stats = get_diff_stats({
      original_content: file_to_discard.original_content,
      new_content: proposed
    })
    file_to_discard.reviewable_file.lines_added = diff_stats.lines_added
    file_to_discard.reviewable_file.lines_removed = diff_stats.lines_removed

    update_code_review_list({
      prompt_view_provider: params.prompt_view_provider,
      created_at: params.created_at,
      updated_file: file_to_discard.reviewable_file
    })

    params.prompt_view_provider.send_message({
      command: 'UPDATE_FILE_IN_CODE_REVIEW',
      file: file_to_discard.reviewable_file
    })
  }

  toggle_file_code_review_state = async ({
    file_path,
    workspace_name,
    is_checked
  }) => {
    const file_to_toggle = params.prepared_files.find(
      (f) =>
        f.reviewable_file.file_path === file_path &&
        f.reviewable_file.workspace_name === workspace_name
    )

    if (!file_to_toggle) return

    if (
      !is_checked &&
      file_to_toggle.reviewable_file.is_added_in_code_review &&
      file_to_toggle.reviewable_file.file_state === 'deleted'
    ) {
      mark_internal_write(file_to_toggle.sanitized_path)
      params.workspace_provider.pause_file_watcher()
      try {
        await fs.promises.mkdir(path.dirname(file_to_toggle.sanitized_path), {
          recursive: true
        })
        await vscode.workspace.fs.writeFile(
          vscode.Uri.file(file_to_toggle.sanitized_path),
          new Uint8Array(Buffer.from(file_to_toggle.original_content, 'utf8'))
        )
        mark_internal_write(file_to_toggle.sanitized_path)
      } finally {
        params.workspace_provider.resume_file_watcher()
      }

      code_review_document_provider.deleteContent(
        vscode.Uri.parse(file_to_toggle.original_uri)
      )
      remove_from_code_review(file_path, workspace_name)
      return
    }

    file_to_toggle.reviewable_file.is_checked = is_checked

    if (file_to_toggle.reviewable_file.is_pure_rename) {
      if (params.created_at) {
        const history = params.prompt_view_provider.code_review_list
        const item_to_update = history.find(
          (i) => i.created_at === params.created_at
        )
        if (item_to_update && item_to_update.files) {
          const file_in_history = item_to_update.files.find(
            (f) =>
              f.file_path === file_path && f.workspace_name === workspace_name
          )
          if (file_in_history) {
            file_in_history.is_checked = is_checked
            recalculate_history_item_totals(item_to_update)
            params.prompt_view_provider.update_code_review_list()
          }
        }
      }
      return
    }

    if (params.created_at) {
      const history = params.prompt_view_provider.code_review_list
      const item_to_update = history.find(
        (i) => i.created_at === params.created_at
      )
      if (item_to_update && item_to_update.files) {
        const file_in_history = item_to_update.files.find(
          (f) =>
            f.file_path === file_path && f.workspace_name === workspace_name
        )
        if (file_in_history) {
          file_in_history.is_checked = is_checked
          recalculate_history_item_totals(item_to_update)
          params.prompt_view_provider.update_code_review_list()
        }
      }
    }

    const workspace_root = resolve_workspace_root({
      workspace_name: file_to_toggle.reviewable_file.workspace_name,
      workspace_map: params.workspace_map,
      default_workspace: params.default_workspace
    })

    mark_internal_write(file_to_toggle.sanitized_path)
    params.workspace_provider.pause_file_watcher()
    try {
      if (!is_checked) {
        // Before reverting, capture current content if file exists
        if (fs.existsSync(file_to_toggle.sanitized_path)) {
          const document = await vscode.workspace.openTextDocument(
            vscode.Uri.file(file_to_toggle.sanitized_path)
          )
          const current_content = document.getText()
          file_to_toggle.content_to_restore = current_content
        }

        if (file_to_toggle.reviewable_file.file_state === 'new') {
          try {
            if (fs.existsSync(file_to_toggle.sanitized_path)) {
              await vscode.workspace.fs.delete(
                vscode.Uri.file(file_to_toggle.sanitized_path)
              )
              await remove_directory_if_empty({
                dir_path: path.dirname(file_to_toggle.sanitized_path),
                workspace_root
              })
            }
          } catch {
            // Ignore
          }
        } else {
          await vscode.workspace.fs.writeFile(
            vscode.Uri.file(file_to_toggle.sanitized_path),
            new Uint8Array(Buffer.from(file_to_toggle.original_content, 'utf8'))
          )
        }
      } else {
        if (file_to_toggle.reviewable_file.file_state === 'deleted') {
          try {
            if (fs.existsSync(file_to_toggle.sanitized_path)) {
              await vscode.workspace.fs.delete(
                vscode.Uri.file(file_to_toggle.sanitized_path)
              )
              await remove_directory_if_empty({
                dir_path: path.dirname(file_to_toggle.sanitized_path),
                workspace_root
              })
            }
          } catch {
            // Ignore
          }
        } else {
          await vscode.workspace.fs.writeFile(
            vscode.Uri.file(file_to_toggle.sanitized_path),
            new Uint8Array(
              Buffer.from(
                file_to_toggle.content_to_restore ??
                  file_to_toggle.reviewable_file.content,
                'utf8'
              )
            )
          )
        }
      }
      mark_internal_write(file_to_toggle.sanitized_path)
    } finally {
      params.workspace_provider.resume_file_watcher()
    }
  }

  set_file_applied_with_patch_repair = ({
    file_path,
    workspace_name,
    new_content
  }) => {
    const file = params.prepared_files.find(
      (f) =>
        f.reviewable_file.file_path === file_path &&
        f.reviewable_file.workspace_name === workspace_name
    )
    if (file) {
      file.reviewable_file.is_applied_with_patch_repair = true

      if (new_content !== undefined) {
        file.reviewable_file.content = new_content
        file.reviewable_file.proposed_content = new_content
        const diff_stats = get_diff_stats({
          original_content: file.original_content,
          new_content
        })
        file.reviewable_file.lines_added = diff_stats.lines_added
        file.reviewable_file.lines_removed = diff_stats.lines_removed
      }

      update_code_review_list({
        prompt_view_provider: params.prompt_view_provider,
        created_at: params.created_at,
        updated_file: file.reviewable_file
      })

      params.prompt_view_provider.send_message({
        command: 'UPDATE_FILE_IN_CODE_REVIEW',
        file: file.reviewable_file
      })
    }
  }

  update_code_review_from_sandbox = async ({ changes, response }) => {
    is_syncing_from_sandbox = true
    params.workspace_provider.pause_file_watcher()
    try {
      const incoming_keys = new Set(
        changes.map((c) => `${c.workspace_name || ''}:${c.file_path}`)
      )

      for (const pf of [...params.prepared_files]) {
        if (pf.reviewable_file.is_added_in_code_review) continue
        const key = `${pf.reviewable_file.workspace_name || ''}:${pf.reviewable_file.file_path}`
        if (!incoming_keys.has(key)) {
          const workspace_root = resolve_workspace_root({
            workspace_name: pf.reviewable_file.workspace_name,
            workspace_map: params.workspace_map,
            default_workspace: params.default_workspace
          })

          if (pf.reviewable_file.is_checked) {
            mark_internal_write(pf.sanitized_path)
            if (!pf.file_exists) {
              try {
                if (fs.existsSync(pf.sanitized_path)) {
                  await vscode.workspace.fs.delete(
                    vscode.Uri.file(pf.sanitized_path)
                  )
                  await remove_directory_if_empty({
                    dir_path: path.dirname(pf.sanitized_path),
                    workspace_root
                  })
                }
              } catch {
                // Ignore
              }
            } else {
              await fs.promises.mkdir(path.dirname(pf.sanitized_path), {
                recursive: true
              })
              await vscode.workspace.fs.writeFile(
                vscode.Uri.file(pf.sanitized_path),
                new Uint8Array(Buffer.from(pf.original_content, 'utf8'))
              )
            }
            mark_internal_write(pf.sanitized_path)
          }

          code_review_document_provider.deleteContent(
            vscode.Uri.parse(pf.original_uri)
          )
          remove_from_code_review(
            pf.reviewable_file.file_path,
            pf.reviewable_file.workspace_name
          )
        }
      }

      for (const change of changes) {
        const workspace_root = resolve_workspace_root({
          workspace_name: change.workspace_name,
          workspace_map: params.workspace_map,
          default_workspace: params.default_workspace
        })
        const sanitized_path = create_safe_path(
          workspace_root,
          change.file_path
        )
        if (!sanitized_path) continue

        const existing = params.prepared_files.find(
          (pf) => pf.sanitized_path === sanitized_path
        )

        if (existing) {
          if (change.file_state === 'deleted') {
            if (
              existing.reviewable_file.file_state !== 'deleted' ||
              existing.reviewable_file.content !== ''
            ) {
              existing.reviewable_file.file_state = 'deleted'
              existing.reviewable_file.content = ''
              existing.reviewable_file.proposed_content = ''
              existing.content_to_restore = ''

              const diff_stats = get_diff_stats({
                original_content: existing.original_content,
                new_content: ''
              })
              existing.reviewable_file.lines_added = diff_stats.lines_added
              existing.reviewable_file.lines_removed = diff_stats.lines_removed

              if (existing.reviewable_file.is_checked) {
                mark_internal_write(sanitized_path)
                try {
                  if (fs.existsSync(sanitized_path)) {
                    await vscode.workspace.fs.delete(
                      vscode.Uri.file(sanitized_path)
                    )
                    await remove_directory_if_empty({
                      dir_path: path.dirname(sanitized_path),
                      workspace_root
                    })
                  }
                } catch {
                  // Ignore
                }
                mark_internal_write(sanitized_path)
              }

              update_code_review_list({
                prompt_view_provider: params.prompt_view_provider,
                created_at: params.created_at,
                updated_file: existing.reviewable_file
              })
              params.prompt_view_provider.send_message({
                command: 'UPDATE_FILE_IN_CODE_REVIEW',
                file: existing.reviewable_file
              })
            }
          } else {
            const target_file_state = existing.file_exists ? undefined : 'new'
            if (
              existing.reviewable_file.content !== change.content ||
              existing.reviewable_file.file_state !== target_file_state
            ) {
              existing.reviewable_file.file_state = target_file_state
              existing.reviewable_file.content = change.content
              existing.reviewable_file.proposed_content = change.content
              existing.content_to_restore = change.content

              const diff_stats = get_diff_stats({
                original_content: existing.original_content,
                new_content: change.content
              })
              existing.reviewable_file.lines_added = diff_stats.lines_added
              existing.reviewable_file.lines_removed = diff_stats.lines_removed

              if (existing.reviewable_file.is_checked) {
                mark_internal_write(sanitized_path)
                await fs.promises.mkdir(path.dirname(sanitized_path), {
                  recursive: true
                })
                await vscode.workspace.fs.writeFile(
                  vscode.Uri.file(sanitized_path),
                  new Uint8Array(Buffer.from(change.content, 'utf8'))
                )
                mark_internal_write(sanitized_path)
              }

              update_code_review_list({
                prompt_view_provider: params.prompt_view_provider,
                created_at: params.created_at,
                updated_file: existing.reviewable_file
              })
              params.prompt_view_provider.send_message({
                command: 'UPDATE_FILE_IN_CODE_REVIEW',
                file: existing.reviewable_file
              })
            }
          }
        } else {
          let original_content = ''
          let file_existed = false
          if (fs.existsSync(sanitized_path)) {
            file_existed = true
            try {
              original_content = await fs.promises.readFile(
                sanitized_path,
                'utf8'
              )
            } catch {
              original_content = ''
            }
          }

          if (change.file_state === 'deleted' && !file_existed) {
            continue
          }

          const is_new = !file_existed && change.file_state !== 'deleted'
          const file_state =
            change.file_state === 'deleted'
              ? 'deleted'
              : is_new
                ? 'new'
                : undefined
          const new_content =
            change.file_state === 'deleted' ? '' : change.content

          const new_original_state: OriginalFileState = {
            file_path: change.file_path,
            content: original_content,
            workspace_name: change.workspace_name,
            file_state
          }

          const diff_stats = get_diff_stats({
            original_content,
            new_content
          })

          const hash = crypto
            .createHash('md5')
            .update(sanitized_path)
            .digest('hex')
          const original_uri = vscode.Uri.file(sanitized_path)
            .with({ scheme: 'cwc-code-review', query: `hash=${hash}` })
            .toString()

          const reviewable_file: CodeReviewFile = {
            type: 'file',
            file_path: change.file_path,
            content: new_content,
            proposed_content: new_content,
            workspace_name: change.workspace_name,
            file_state,
            lines_added: diff_stats.lines_added,
            lines_removed: diff_stats.lines_removed,
            is_checked: true
          }

          const new_prepared_file: PreparedFile = {
            reviewable_file,
            sanitized_path,
            original_content,
            original_uri,
            file_exists: !is_new
          }

          params.original_states.push(new_original_state)
          params.prepared_files.push(new_prepared_file)
          create_temp_files_with_original_content([new_prepared_file])

          mark_internal_write(sanitized_path)
          if (change.file_state === 'deleted') {
            try {
              if (fs.existsSync(sanitized_path)) {
                await vscode.workspace.fs.delete(
                  vscode.Uri.file(sanitized_path)
                )
                await remove_directory_if_empty({
                  dir_path: path.dirname(sanitized_path),
                  workspace_root
                })
              }
            } catch {
              // Ignore
            }
          } else {
            await fs.promises.mkdir(path.dirname(sanitized_path), {
              recursive: true
            })
            await vscode.workspace.fs.writeFile(
              vscode.Uri.file(sanitized_path),
              new Uint8Array(Buffer.from(new_content, 'utf8'))
            )
          }
          mark_internal_write(sanitized_path)

          update_code_review_list({
            prompt_view_provider: params.prompt_view_provider,
            created_at: params.created_at,
            updated_file: reviewable_file
          })
          params.prompt_view_provider.send_message({
            command: 'UPDATE_FILE_IN_CODE_REVIEW',
            file: reviewable_file
          })
        }
      }

      if (params.created_at && response !== undefined) {
        const item_to_update =
          params.prompt_view_provider.code_review_list.find(
            (i) => i.created_at === params.created_at
          )
        if (item_to_update) {
          item_to_update.response = response
          params.prompt_view_provider.update_code_review_list()
        }
      }

      if (params.prepared_files.length === 0) {
        const resolve_fn = get_code_review_promise_resolve()
        if (resolve_fn) {
          resolve_fn({ accepted_files: [] })
          return true
        }
      }

      return false
    } finally {
      params.workspace_provider.resume_file_watcher()
      is_syncing_from_sandbox = false
    }
  }

  const dispose = () => {
    is_disposed = true
    file_will_delete_listener.dispose()
    text_document_change_listener.dispose()
    file_delete_listener.dispose()
    file_created_listener.dispose()
    file_renamed_listener.dispose()
    fs_create_listener.dispose()
    fs_change_listener.dispose()
    fs_delete_listener.dispose()
    fs_watcher.dispose()
    toggle_file_code_review_state = undefined
    discard_user_changes_in_code_review = undefined
    set_file_applied_with_patch_repair = undefined
    update_code_review_from_sandbox = undefined
  }

  return { dispose }
}
