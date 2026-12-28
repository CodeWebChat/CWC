import * as vscode from 'vscode'
import { create_code_review_state } from './code-review-state'
import {
  SandboxFileChange,
  SetupWorkspaceListenersParams,
  WorkspaceListenerContext
} from './types'
import { create_path_event_queue } from './utils/concurrency'
import { INTERNAL_WRITE_IGNORE_MS } from './utils/fs-utils'
import { create_git_baseline_tracker } from './utils/git-baseline'
import { register_text_document_listener } from './listeners/text-document-listener'
import { register_file_create_listener } from './listeners/file-create-listener'
import { register_file_delete_listeners } from './listeners/file-delete-listener'
import { register_file_rename_listener } from './listeners/file-rename-listener'
import { register_fs_watcher_listeners } from './listeners/fs-watcher-listener'
import {
  create_discard_user_changes_action,
  create_set_file_applied_with_patch_repair_action,
  create_toggle_file_state_action
} from './actions/code-review-actions'
import { create_update_code_review_from_sandbox_action } from './actions/sandbox-sync'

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

export const setup_workspace_listeners = async (
  params: SetupWorkspaceListenersParams
) => {
  const deleted_files_content_cache = new Map<string, string>()
  const internal_write_timestamps = new Map<string, number>()
  let is_syncing_from_sandbox = false
  let is_disposed = false

  const is_path_excluded = (
    abs_path: string,
    relative_path: string,
    workspace_root: string,
    is_directory = false
  ): boolean => {
    if (relative_path === '.git' || relative_path.startsWith('.git/')) {
      return true
    }
    const excluded_target =
      is_directory && relative_path && !relative_path.endsWith('/')
        ? `${relative_path}/`
        : relative_path
    return (
      params.workspace_provider.is_ignored_by_patterns({
        file_path: abs_path,
        is_directory
      }) ||
      params.workspace_provider.is_excluded({
        relative_path: excluded_target,
        workspace_root
      })
    )
  }

  const git_baseline = await create_git_baseline_tracker({
    precomputed_git_baseline: params.precomputed_git_baseline,
    prepared_files: params.prepared_files,
    is_path_excluded
  })

  const should_ignore_path = (
    abs_path: string,
    relative_path: string,
    workspace_root: string,
    is_directory = false
  ): boolean => {
    if (
      params.is_from_code_review_command &&
      !git_baseline.has_git_repo(workspace_root)
    ) {
      return true
    }
    return is_path_excluded(
      abs_path,
      relative_path,
      workspace_root,
      is_directory
    )
  }

  const mark_internal_write = (file_path: string) => {
    internal_write_timestamps.set(file_path, Date.now())
  }

  const clear_internal_write = (file_path: string) => {
    internal_write_timestamps.delete(file_path)
  }

  const is_recent_internal_write = (file_path: string): boolean => {
    const ts = internal_write_timestamps.get(file_path)
    return ts !== undefined && Date.now() - ts < INTERNAL_WRITE_IGNORE_MS
  }

  const run_internal_write = async (
    file_path: string,
    operation: () => Promise<void>
  ): Promise<void> => {
    mark_internal_write(file_path)
    params.workspace_provider.pause_file_watcher()
    try {
      await operation()
      mark_internal_write(file_path)
    } finally {
      params.workspace_provider.resume_file_watcher()
    }
  }

  const resolve_deleted_original_content = async ({
    abs_path,
    workspace_folder,
    relative_path
  }: {
    abs_path: string
    workspace_folder: vscode.WorkspaceFolder
    relative_path: string
  }): Promise<string | undefined> => {
    const cached_content = deleted_files_content_cache.get(abs_path)
    if (cached_content !== undefined) {
      deleted_files_content_cache.delete(abs_path)
      if (
        git_baseline.has_git_repo(workspace_folder.uri.fsPath) &&
        (await git_baseline.is_ignored(
          relative_path,
          workspace_folder.uri.fsPath
        ))
      ) {
        return undefined
      }
      return cached_content
    }

    const baseline = await git_baseline.get_file_state(
      abs_path,
      workspace_folder,
      relative_path
    )
    if (!baseline || !baseline.exists || baseline.is_binary) {
      return undefined
    }
    return baseline.content
  }

  const state = create_code_review_state({
    prepared_files: params.prepared_files,
    original_states: params.original_states,
    prompt_view_provider: params.prompt_view_provider,
    created_at: params.created_at
  })

  const queue = create_path_event_queue(() => is_disposed)

  const ctx: WorkspaceListenerContext = {
    params,
    state,
    git_baseline,
    queue,
    deleted_files_content_cache,
    is_disposed: () => is_disposed,
    is_syncing_from_sandbox: () => is_syncing_from_sandbox,
    set_syncing_from_sandbox: (value) => {
      is_syncing_from_sandbox = value
    },
    should_ignore_path,
    mark_internal_write,
    clear_internal_write,
    is_recent_internal_write,
    run_internal_write,
    resolve_deleted_original_content
  }

  const disposables: vscode.Disposable[] = [
    ...register_file_delete_listeners(ctx),
    register_text_document_listener(ctx),
    register_file_create_listener(ctx),
    register_file_rename_listener(ctx),
    ...register_fs_watcher_listeners(ctx)
  ]

  discard_user_changes_in_code_review = create_discard_user_changes_action(ctx)
  toggle_file_code_review_state = create_toggle_file_state_action(ctx)
  set_file_applied_with_patch_repair =
    create_set_file_applied_with_patch_repair_action(ctx)
  update_code_review_from_sandbox =
    create_update_code_review_from_sandbox_action(ctx)

  const dispose = () => {
    is_disposed = true
    for (const disposable of disposables) {
      disposable.dispose()
    }
    toggle_file_code_review_state = undefined
    discard_user_changes_in_code_review = undefined
    set_file_applied_with_patch_repair = undefined
    update_code_review_from_sandbox = undefined
  }

  return { dispose }
}
