import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import {
  prepare_staged_changes,
  GitRepository
} from '../../../utils/git-repository-utils'
import { build_commit_message_prompt } from '../utils/build-commit-message-prompt'
import { CommitMessageDetails } from '../../../utils/commit-message-details'
import { normalize_path } from '@/utils/normalize-path'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import { FilesCollector } from '@/utils/files-collector'
import { WebSocketManager } from '@/services/websocket-manager'

export const get_prompt_data = async (params: {
  repository: GitRepository
  stage_all_if_none_staged: boolean
  selection_state?: { files?: string[] }
  extension_context: vscode.ExtensionContext
  workspace_provider: WorkspaceProvider
  websocket_manager: WebSocketManager
  files_staged_by_action?: boolean
  is_single_change_flow?: boolean
  skip_context_prompt?: boolean
}) => {
  await vscode.workspace.saveAll()
  await params.repository.status()

  CommitMessageDetails.clean_up_stale_data({
    extension_context: params.extension_context,
    repository: params.repository
  })

  const current_empty_stage =
    (params.repository.state.indexChanges || []).length === 0
  const was_empty_stage = current_empty_stage || !!params.files_staged_by_action
  const working_tree_changes = params.repository.state.workingTreeChanges || []
  const is_single_change =
    params.is_single_change_flow !== undefined
      ? params.is_single_change_flow
      : current_empty_stage && working_tree_changes.length === 1
  const diff = await prepare_staged_changes({
    repository: params.repository,
    stage_all_if_none_staged: params.stage_all_if_none_staged,
    selection_state: params.selection_state,
    workspace_provider: params.workspace_provider,
    extension_context: params.extension_context,
    websocket_manager: params.websocket_manager
  })
  if (!diff) return null

  const diff_file_paths: string[] = []
  const file_diffs = diff.split(/^diff --git /m).filter((d) => d.trim() !== '')
  for (const file_diff_content of file_diffs) {
    const full_file_diff = 'diff --git ' + file_diff_content
    const lines = full_file_diff.split('\n')
    const old_path_line = lines.find((l) => l.startsWith('--- a/'))
    const new_path_line = lines.find((l) => l.startsWith('+++ b/'))

    const old_path = old_path_line
      ? old_path_line.substring('--- a/'.length)
      : undefined
    const new_path = new_path_line
      ? new_path_line.substring('+++ b/'.length)
      : undefined

    let file_path: string | undefined
    if (new_path && new_path !== '/dev/null') {
      file_path = new_path
    } else if (old_path && old_path !== '/dev/null') {
      file_path = old_path
    } else {
      const match = lines[0]?.match(/^diff --git a\/(.*) b\/(.*)$/)
      if (match) {
        file_path = match[2]
      }
    }
    if (file_path && !diff_file_paths.includes(file_path)) {
      diff_file_paths.push(file_path)
    }
  }

  const workspace_root = params.repository.rootUri.fsPath
  const all_changes_reviews =
    CommitMessageDetails.load_all(params.extension_context)[workspace_root] ||
    []

  const relevant_changes_reviews = all_changes_reviews.filter((cr) =>
    cr.files.some((file) => {
      const rel_path = path.isAbsolute(file)
        ? normalize_path(path.relative(workspace_root, file))
        : normalize_path(file)
      return (
        diff_file_paths.includes(rel_path) || diff_file_paths.includes(file)
      )
    })
  )

  const context_files_set = new Set<string>()
  for (const cr of relevant_changes_reviews) {
    for (const f of cr.selected_files || []) {
      const rel_path = path.isAbsolute(f)
        ? normalize_path(path.relative(workspace_root, f))
        : normalize_path(f)
      if (!diff_file_paths.includes(rel_path) && !diff_file_paths.includes(f)) {
        const abs_path = path.isAbsolute(f)
          ? f
          : path.join(workspace_root, rel_path)
        try {
          if (fs.statSync(abs_path).isFile()) {
            context_files_set.add(rel_path)
          }
        } catch {
          // Ignore non-existent or inaccessible paths
        }
      }
    }
  }

  const context_files = Array.from(context_files_set)

  const absolute_context_files = context_files.map((f) =>
    path.join(workspace_root, f)
  )

  const sorted_files = FilesCollector.sort_context_files({
    workspace_provider: params.workspace_provider,
    files: absolute_context_files
  })

  const context_files_part1 = sorted_files.other_files.map((f) =>
    normalize_path(path.relative(workspace_root, f))
  )
  const context_files_part2 = sorted_files.recent_files.map((f) =>
    normalize_path(path.relative(workspace_root, f))
  )

  const prompt_diffs_only = await build_commit_message_prompt({
    diff,
    repository: params.repository,
    workspace_provider: params.workspace_provider,
    diffs_only: true
  })

  const prompt_whole_files = await build_commit_message_prompt({
    diff,
    repository: params.repository,
    workspace_provider: params.workspace_provider,
    diffs_only: false
  })

  let prompt_whole_files_with_context:
    | {
        api_prompt: string
        api_prompt_part1: string
        api_prompt_part2: string
        chatbot_prompt: string
        cli_prompt: string
      }
    | undefined = undefined

  if (
    (context_files_part1.length > 0 || context_files_part2.length > 0) &&
    !params.skip_context_prompt
  ) {
    prompt_whole_files_with_context = await build_commit_message_prompt({
      diff,
      repository: params.repository,
      context_files_part1,
      context_files_part2,
      workspace_provider: params.workspace_provider
    })
  }

  return {
    repository: params.repository,
    was_empty_stage,
    prompt_diffs_only,
    prompt_whole_files,
    prompt_whole_files_with_context,
    is_single_change,
    staged_files: diff_file_paths
  }
}
