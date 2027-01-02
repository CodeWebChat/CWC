import * as fs from 'fs'
import * as vscode from 'vscode'
import { Logger } from '@shared/utils/logger'
import { WorkspaceContext } from '@/context/workspace-context'
import { AgenticSearchState } from '@/features/agentic-search'
import { apply_response } from '@/features/apply-response/apply-response'
import {
  create_git_baseline_tracker,
  exec_git_buffer,
  GitBaselineTracker
} from '@/features/apply-response/utils/code-review/workspace-listener/utils/git-baseline'
import {
  collect_workspace_directory_files,
  read_disk_text_file
} from '@/features/apply-response/utils/code-review/workspace-listener/utils/fs-utils'
import { is_path_excluded_from_code_review } from '@/features/apply-response/utils/code-review/workspace-listener/utils/is-path-excluded'
import { is_binary_file } from '@/utils/is-binary'
import { normalize_path } from '@/utils/normalize-path'
import { t } from '@/i18n'
import {
  is_auto_code_review_suspended,
  set_on_auto_code_review_resume
} from './suspension'

// Lets git finish updating HEAD after it has written files
const DEBOUNCE_MS = 500

export const setup_auto_code_review = (params: {
  workspace_context: WorkspaceContext
  agentic_search_state: AgenticSearchState
}): vscode.Disposable => {
  const changed_paths = new Set<string>()
  let timeout: NodeJS.Timeout | undefined
  let is_evaluating = false

  const is_path_excluded = (
    abs_path: string,
    relative_path: string,
    workspace_root: string,
    is_directory = false
  ) =>
    is_path_excluded_from_code_review({
      workspace_context: params.workspace_context,
      abs_path,
      relative_path,
      workspace_root,
      is_directory
    })

  const get_heads = async (): Promise<string> => {
    const heads = await Promise.all(
      (vscode.workspace.workspaceFolders ?? []).map(async (folder) => {
        try {
          const head = await exec_git_buffer(
            ['rev-parse', 'HEAD'],
            folder.uri.fsPath
          )
          return head.toString('utf8').trim()
        } catch {
          return ''
        }
      })
    )
    return heads.join()
  }

  const create_baseline = async (excluded_paths?: Set<string>) => ({
    heads: await get_heads(),
    tracker: await create_git_baseline_tracker({
      excluded_paths,
      is_path_excluded
    })
  })

  let baseline = create_baseline()

  const is_file_changed = async (
    tracker: GitBaselineTracker,
    abs_path: string
  ): Promise<boolean> => {
    const uri = vscode.Uri.file(abs_path)
    const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
    if (!workspace_folder) return false

    const workspace_root = workspace_folder.uri.fsPath
    if (!tracker.has_git_repo(workspace_root)) return false

    const relative_path = normalize_path(
      vscode.workspace.asRelativePath(uri, false)
    )

    let stat: fs.Stats | undefined
    try {
      stat = await fs.promises.lstat(abs_path)
    } catch {
      // Deleted
    }

    const is_directory = !!stat?.isDirectory()
    if (
      is_path_excluded(abs_path, relative_path, workspace_root, is_directory)
    ) {
      return false
    }

    if (is_directory) {
      const files = await collect_workspace_directory_files({
        root_dir: abs_path,
        workspace_root,
        should_ignore_path: is_path_excluded,
        is_cancelled: () => false
      })
      for (const file of files) {
        if (await is_file_changed(tracker, file)) return true
      }
      return false
    }

    if (is_binary_file(abs_path)) return false

    const before = await tracker.get_file_state(
      abs_path,
      workspace_folder,
      relative_path
    )
    if (!before || before.is_binary) return false

    const document = vscode.workspace.textDocuments.find(
      (doc) => doc.uri.scheme == 'file' && doc.uri.fsPath == abs_path
    )

    if (document?.isDirty) {
      return !before.exists || document.getText() !== before.content
    }

    if (!stat) {
      if (before.exists) return true
      // A deleted directory is reported without its files
      return (
        tracker.get_uncommitted_children(`${abs_path}/`).length > 0 ||
        (await tracker.list_head_directory_files(relative_path, workspace_root))
          .length > 0
      )
    }

    const after = await read_disk_text_file(abs_path)
    if (after.status != 'ok') return false
    return !before.exists || after.content !== before.content
  }

  const evaluate = async () => {
    if (is_evaluating) return schedule()
    if (
      is_auto_code_review_suspended() ||
      params.agentic_search_state.in_progress
    ) {
      return
    }

    is_evaluating = true
    const paths = [...changed_paths]
    changed_paths.clear()

    try {
      let current = await baseline
      if ((await get_heads()) != current.heads) {
        baseline = create_baseline(new Set(paths))
        current = await baseline
      }

      const paths_to_review: string[] = []
      for (const path of paths) {
        if (await is_file_changed(current.tracker, path)) {
          paths_to_review.push(path)
        }
      }

      if (paths_to_review.length == 0 || is_auto_code_review_suspended()) return

      // Not awaited, as it resolves only once the code review is finished
      apply_response({
        response: '',
        original_states: [],
        is_from_code_review_command: true,
        live_review_start: {
          git_baseline: current.tracker,
          changed_paths: paths_to_review
        }
      }).catch(report_error)
    } catch (error) {
      report_error(error)
    } finally {
      is_evaluating = false
    }
  }

  const report_error = (error: unknown) => {
    Logger.error({
      function_name: 'setup_auto_code_review',
      message: 'Failed to start code review',
      data: error
    })
    vscode.window.showErrorMessage(
      t('command.code-review-command.error.failed', {
        error: error instanceof Error ? error.message : String(error)
      })
    )
  }

  const schedule = () => {
    clearTimeout(timeout)
    timeout = setTimeout(evaluate, DEBOUNCE_MS)
  }

  const handle_change = (uri: vscode.Uri) => {
    if (uri.scheme != 'file' || is_auto_code_review_suspended()) return
    const relative_path = normalize_path(
      vscode.workspace.asRelativePath(uri, false)
    )
    if (relative_path == '.git' || relative_path.startsWith('.git/')) return
    changed_paths.add(uri.fsPath)
    schedule()
  }

  set_on_auto_code_review_resume(() => {
    clearTimeout(timeout)
    changed_paths.clear()
    baseline = create_baseline()
    baseline.catch(report_error)
  })

  const watcher = vscode.workspace.createFileSystemWatcher('**/*')

  return vscode.Disposable.from(
    watcher,
    watcher.onDidCreate(handle_change),
    watcher.onDidChange(handle_change),
    watcher.onDidDelete(handle_change),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.contentChanges.length > 0) handle_change(event.document.uri)
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      baseline = create_baseline()
    }),
    { dispose: () => clearTimeout(timeout) }
  )
}
