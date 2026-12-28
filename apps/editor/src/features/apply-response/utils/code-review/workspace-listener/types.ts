import * as vscode from 'vscode'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import { PreparedFile, PrecomputedGitBaseline } from '../types'
import { CodeReviewState } from './code-review-state'
import { GitBaselineTracker } from './utils/git-baseline'
import { PathEventQueue } from './utils/concurrency'

export type SandboxFileChange = {
  file_path: string
  workspace_name?: string
  content: string
  file_state?: 'new' | 'deleted'
}

export type SetupWorkspaceListenersParams = {
  prepared_files: PreparedFile[]
  original_states: OriginalFileState[]
  prompt_view_provider: PromptViewProvider
  workspace_map: Map<string, string>
  default_workspace: string
  created_at?: number
  workspace_provider: WorkspaceProvider
  is_from_code_review_command?: boolean
  precomputed_git_baseline?: PrecomputedGitBaseline
}

export type WorkspaceListenerContext = {
  params: SetupWorkspaceListenersParams
  state: CodeReviewState
  git_baseline: GitBaselineTracker
  queue: PathEventQueue
  deleted_files_content_cache: Map<string, string>
  is_disposed: () => boolean
  is_syncing_from_sandbox: () => boolean
  set_syncing_from_sandbox: (value: boolean) => void
  should_ignore_path: (
    abs_path: string,
    relative_path: string,
    workspace_root: string,
    is_directory?: boolean
  ) => boolean
  mark_internal_write: (file_path: string) => void
  clear_internal_write: (file_path: string) => void
  is_recent_internal_write: (file_path: string) => boolean
  run_internal_write: (
    file_path: string,
    operation: () => Promise<void>
  ) => Promise<void>
  resolve_deleted_original_content: (params: {
    abs_path: string
    workspace_folder: vscode.WorkspaceFolder
    relative_path: string
  }) => Promise<string | undefined>
}
