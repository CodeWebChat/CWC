import { run_without_auto_code_review } from '@/features/auto-code-review/suspension'
import * as vscode from 'vscode'
import {
  LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY,
  CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
  CONTEXT_SELECTED_PATHS_STATE_KEY,
  COMPLETED_TASKS_STATE_KEY
} from '@/constants/state-keys'
import { WorkspaceContext } from '@/context/workspace-context'
import type { Checkpoint } from '../types'
import { create_checkpoint } from './create-checkpoint'
import { delete_checkpoint } from './delete-checkpoint'
import { get_checkpoints } from './get-checkpoints'
import { get_checkpoint_path } from '../utils'
import {
  has_workspace_snapshot_changed,
  restore_workspace_snapshot,
  validate_workspace_snapshot_restore
} from '@/utils/workspace-snapshot'
import { has_git_repository } from '@/utils/git-utils'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import {
  abort_ongoing_code_review,
  apply_response
} from '@/features/apply-response/apply-response'
import { CommitMessageDetails } from '@/utils/commit-message-details'
import { t } from '@/i18n'
import { get_error_message } from '@/utils/get-error-message'
import { CodeReviewListItem } from '@shared/types/code-review-list-item'
import { notify_checkpoints_changed } from '../utils/checkpoints-metadata'

const is_current_state_backed_up = async (params: {
  checkpoints: Checkpoint[]
  target_folder_keys: string[]
  extension_context: vscode.ExtensionContext
  prompt_view_provider: PromptViewProvider
}): Promise<boolean> => {
  const latest_checkpoint = params.checkpoints.find(
    (c) =>
      c.trigger !== 'before-agentic-search' &&
      c.trigger !== 'before-code-reviewed'
  )
  if (
    !latest_checkpoint ||
    params.target_folder_keys.some((key) => !latest_checkpoint.git_data?.[key])
  ) {
    return false
  }

  const checkpoint_dir_path = get_checkpoint_path({
    timestamp: latest_checkpoint.timestamp,
    extension_context: params.extension_context
  })

  try {
    const completed_tasks_data = await vscode.workspace.fs.readFile(
      vscode.Uri.joinPath(
        vscode.Uri.file(checkpoint_dir_path),
        'completed-tasks.json'
      )
    )
    if (
      new TextDecoder().decode(completed_tasks_data) !==
      JSON.stringify(params.prompt_view_provider.completed_tasks)
    ) {
      return false
    }
  } catch {
    return false
  }

  await vscode.workspace.saveAll()

  return !(await has_workspace_snapshot_changed({
    source_dir_path: checkpoint_dir_path,
    snapshot_data: {
      uses_git: latest_checkpoint.uses_git ?? false,
      git_data: latest_checkpoint.git_data
    }
  }))
}

const restore_checkpoint_snapshot = async (params: {
  checkpoint: Checkpoint
  workspace_context: WorkspaceContext
  extension_context: vscode.ExtensionContext
  prompt_view_provider: PromptViewProvider
  options?: {
    skip_confirmation?: boolean
    hide_notification?: boolean
  }
}) => {
  const workspace_folders = vscode.workspace.workspaceFolders
  if (!workspace_folders || !(await has_git_repository(workspace_folders))) {
    return false
  }

  const operation_in_progress =
    params.extension_context.workspaceState.get<number>(
      CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY
    )
  if (operation_in_progress && Date.now() - operation_in_progress < 60 * 1000) {
    vscode.window.showWarningMessage(
      t('feature.checkpoints.warning.operation-in-progress')
    )
    return false
  }

  let is_complete = true

  const main_task = async () => {
    if (params.prompt_view_provider.code_review_switch_choice_resolver) {
      params.prompt_view_provider.code_review_switch_choice_resolver(undefined)
    }
    await abort_ongoing_code_review()

    params.workspace_context.pause_file_watcher()
    try {
      const open_files = (params.checkpoint.active_tabs ?? []).map((tab) => ({
        uri: vscode.Uri.parse(tab.uri),
        viewColumn: tab.view_column as vscode.ViewColumn,
        isActive: tab.is_active && tab.is_group_active
      }))

      const checkpoint_dir_path = get_checkpoint_path({
        timestamp: params.checkpoint.timestamp,
        extension_context: params.extension_context
      })

      if (!params.options?.skip_confirmation) {
        let target_folder_keys: string[]
        try {
          target_folder_keys = await validate_workspace_snapshot_restore({
            source_dir_path: checkpoint_dir_path,
            snapshot_data: {
              uses_git: params.checkpoint.uses_git ?? false,
              git_data: params.checkpoint.git_data
            }
          })
        } catch (err) {
          vscode.window.showErrorMessage(
            t('feature.checkpoints.error.restore-failed', {
              error: get_error_message(err)
            })
          )
          throw err
        }

        const is_backed_up = await is_current_state_backed_up({
          checkpoints: await get_checkpoints(params.extension_context),
          target_folder_keys,
          extension_context: params.extension_context,
          prompt_view_provider: params.prompt_view_provider
        })

        if (!is_backed_up) {
          const backup = await create_checkpoint({
            workspace_context: params.workspace_context,
            extension_context: params.extension_context,
            prompt_view_provider: params.prompt_view_provider,
            trigger: 'before-checkpoint-restored'
          })
          const is_incomplete = target_folder_keys.some(
            (key) => !backup?.git_data?.[key]
          )
          if (!backup || is_incomplete) {
            if (backup) {
              await delete_checkpoint({
                extension_context: params.extension_context,
                checkpoint_to_delete: backup,
                prompt_view_provider: params.prompt_view_provider
              })
            }
            const error = t('feature.checkpoints.error.backup-not-created')
            vscode.window.showErrorMessage(
              t('feature.checkpoints.error.restore-failed', { error })
            )
            throw new Error(error)
          }
        }
      }

      try {
        await params.extension_context.workspaceState.update(
          CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
          Date.now()
        )

        is_complete = await restore_workspace_snapshot({
          source_dir_path: checkpoint_dir_path,
          snapshot_data: {
            uses_git: params.checkpoint.uses_git ?? false,
            git_data: params.checkpoint.git_data
          }
        })

        if (
          params.checkpoint.trigger === 'code-reviewed' &&
          params.checkpoint.description
        ) {
          CommitMessageDetails.remove({
            extension_context: params.extension_context,
            code_review_description: params.checkpoint.description
          })
        }

        let loaded_history: CodeReviewListItem[] = []
        try {
          const history_file_path = vscode.Uri.joinPath(
            vscode.Uri.file(checkpoint_dir_path),
            'stashed-changes.json'
          )
          const history_data =
            await vscode.workspace.fs.readFile(history_file_path)
          loaded_history = JSON.parse(
            new TextDecoder().decode(history_data)
          ).map((item: any) => ({
            ...item,
            instructions: item.instructions ?? item.raw_instructions,
            code_review_description:
              item.code_review_description ??
              item.overridden_instructions ??
              item.review_summary
          }))
        } catch {
          // Ignore
        }

        if (loaded_history.length > 0) {
          params.prompt_view_provider.code_review_list = loaded_history
          params.prompt_view_provider.update_code_review_list()
        } else if (
          params.checkpoint.trigger !== 'before-code-reviewed' &&
          params.checkpoint.trigger !== 'before-agentic-search'
        ) {
          params.prompt_view_provider.code_review_list = []
          params.prompt_view_provider.update_code_review_list()
        }

        if (params.checkpoint.trigger !== 'before-agentic-search') {
          let loaded_completed_tasks: string[] | undefined
          try {
            const completed_tasks_file_path = vscode.Uri.joinPath(
              vscode.Uri.file(checkpoint_dir_path),
              'completed-tasks.json'
            )
            const completed_tasks_data = await vscode.workspace.fs.readFile(
              completed_tasks_file_path
            )
            loaded_completed_tasks = JSON.parse(
              new TextDecoder().decode(completed_tasks_data)
            )
          } catch {
            // Ignore
          }

          if (loaded_completed_tasks !== undefined) {
            params.prompt_view_provider.completed_tasks = loaded_completed_tasks
            await params.extension_context.workspaceState.update(
              COMPLETED_TASKS_STATE_KEY,
              loaded_completed_tasks
            )
            params.prompt_view_provider.send_message({
              command: 'COMPLETED_TASKS',
              completed_tasks: loaded_completed_tasks
            })
          } else {
            params.prompt_view_provider.completed_tasks = []
            await params.extension_context.workspaceState.update(
              COMPLETED_TASKS_STATE_KEY,
              []
            )
            params.prompt_view_provider.send_message({
              command: 'COMPLETED_TASKS',
              completed_tasks: []
            })
          }
        }

        if (params.checkpoint.trigger !== 'before-agentic-search') {
          const active_file = open_files.find((f) => f.isActive)

          for (const file of open_files) {
            if (active_file && file === active_file) {
              continue
            }
            try {
              await vscode.workspace.fs.stat(file.uri)
              const doc = await vscode.workspace.openTextDocument(file.uri)
              await vscode.window.showTextDocument(doc, {
                viewColumn: file.viewColumn,
                preserveFocus: true,
                preview: false
              })
            } catch {
              // Ignore
            }
          }

          if (active_file) {
            try {
              await vscode.workspace.fs.stat(active_file.uri)
              const doc = await vscode.workspace.openTextDocument(
                active_file.uri
              )
              await vscode.window.showTextDocument(doc, {
                viewColumn: active_file.viewColumn,
                preserveFocus: false,
                preview: false
              })
            } catch {
              // Ignore
            }
          }
        }

        if (params.checkpoint.trigger !== 'before-agentic-search') {
          await params.extension_context.workspaceState.update(
            CONTEXT_SELECTED_PATHS_STATE_KEY,
            params.checkpoint.selected_files
          )
          params.workspace_context.load_selected_files_state()
        }

        params.prompt_view_provider.send_token_count()

        await params.extension_context.workspaceState.update(
          CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
          undefined
        )

        if (params.checkpoint.trigger !== 'before-agentic-search') {
          await params.extension_context.workspaceState.update(
            LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY,
            params.checkpoint.timestamp
          )
          notify_checkpoints_changed()
        }

        if (
          params.checkpoint.trigger === 'code-reviewed' &&
          params.checkpoint.code_review_item_created_at &&
          loaded_history.length > 0
        ) {
          const item_to_review = loaded_history.find(
            (item) =>
              item.created_at == params.checkpoint.code_review_item_created_at
          )
          if (item_to_review) {
            apply_response({
              response: item_to_review.response,
              instructions: item_to_review.instructions,
              files_with_content: item_to_review.files,
              created_at: item_to_review.created_at,
              api_configuration_details:
                item_to_review.api_configuration_details,
              cli_configuration_details:
                item_to_review.cli_configuration_details,
              web_configuration_details:
                item_to_review.web_configuration_details,
              is_from_agentic_cli: item_to_review.is_from_agentic_cli,
              is_from_code_review_command:
                item_to_review.is_from_code_review_command
            })
          }
        }
      } catch (err) {
        await params.extension_context.workspaceState.update(
          CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
          undefined
        )
        vscode.window.showErrorMessage(
          t('feature.checkpoints.error.restore-failed', {
            error: get_error_message(err)
          })
        )
        throw err
      }
    } finally {
      params.workspace_context.resume_file_watcher()
    }
  }

  try {
    if (params.options?.hide_notification) {
      await main_task()
    } else {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: t('feature.checkpoints.progress.restoring'),
          cancellable: false
        },
        main_task
      )
    }
  } catch {
    return false
  }

  if (is_complete && !params.options?.hide_notification) {
    vscode.window.showInformationMessage(
      t('feature.checkpoints.success.restored')
    )
  }

  return is_complete
}

export const restore_checkpoint = (
  params: Parameters<typeof restore_checkpoint_snapshot>[0]
) => run_without_auto_code_review(() => restore_checkpoint_snapshot(params))
