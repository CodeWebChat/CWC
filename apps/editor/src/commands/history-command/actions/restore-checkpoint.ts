import * as vscode from 'vscode'
import {
  TEMPORARY_CHECKPOINT_STATE_KEY,
  LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY,
  CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
  CONTEXT_SELECTED_PATHS_STATE_KEY,
  COMPLETED_TASKS_STATE_KEY
} from '@/constants/state-keys'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import type { Checkpoint } from '@/features/checkpoints/types'
import {
  create_checkpoint,
  delete_checkpoint,
  get_checkpoints
} from '@/features/checkpoints/actions'
import { create_temporary_checkpoint } from './create-temporary-checkpoint'
import { get_checkpoint_path } from '@/features/checkpoints/utils'
import { restore_workspace_snapshot } from '@/utils/workspace-snapshot'
import { has_git_repository } from '@/utils/git-utils'
import { Logger } from '@shared/utils/logger'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { code_review_promise_resolve } from '@/features/apply-response/utils/code-review'
import { ongoing_code_review_cleanup_promise } from '@/features/apply-response/utils/code-review-handler'
import { apply_response } from '@/features/apply-response/apply-response'
import { CommitMessageDetails } from '@/utils/commit-message-details'
import { t } from '@/i18n'
import { get_error_message } from '@/utils/get-error-message'
import { CodeReviewListItem } from '@shared/types/code-review-list-item'

export const restore_checkpoint = async (params: {
  checkpoint: Checkpoint
  workspace_provider: WorkspaceProvider
  extension_context: vscode.ExtensionContext
  prompt_view_provider: PromptViewProvider
  options?: {
    skip_confirmation?: boolean
    hide_notification?: boolean
  }
}) => {
  const workspace_folders = vscode.workspace.workspaceFolders
  if (!workspace_folders || !(await has_git_repository(workspace_folders))) {
    return
  }

  const operation_in_progress =
    params.extension_context.workspaceState.get<number>(
      CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY
    )
  if (operation_in_progress && Date.now() - operation_in_progress < 60 * 1000) {
    vscode.window.showWarningMessage(
      t('feature.checkpoints.warning.operation-in-progress')
    )
    return
  }

  const main_task = async (
    progress: vscode.Progress<{ message?: string; increment?: number }>
  ) => {
    params.workspace_provider.pause_file_watcher()
    try {
      if (
        params.checkpoint.trigger === 'changes-reviewed' &&
        params.checkpoint.description
      ) {
        CommitMessageDetails.remove({
          extension_context: params.extension_context,
          code_review_description: params.checkpoint.description
        })
      }

      const open_files = (params.checkpoint.active_tabs ?? []).map((tab) => ({
        uri: vscode.Uri.parse(tab.uri),
        viewColumn: tab.view_column as vscode.ViewColumn,
        isActive: tab.is_active && tab.is_group_active
      }))

      let temp_checkpoint: Checkpoint | undefined
      try {
        if (code_review_promise_resolve) {
          code_review_promise_resolve({ accepted_files: [] })
          if (ongoing_code_review_cleanup_promise) {
            await ongoing_code_review_cleanup_promise
          }
        }

        if (!params.options?.skip_confirmation) {
          const checkpoints = await get_checkpoints(params.extension_context)
          if (
            checkpoints.length > 0 &&
            checkpoints[0].trigger !== 'before-checkpoint-restored'
          ) {
            await create_checkpoint({
              workspace_provider: params.workspace_provider,
              extension_context: params.extension_context,
              prompt_view_provider: params.prompt_view_provider,
              trigger: 'before-checkpoint-restored'
            })
          }

          const old_temp_checkpoint =
            params.extension_context.workspaceState.get<Checkpoint>(
              TEMPORARY_CHECKPOINT_STATE_KEY
            )
          if (old_temp_checkpoint) {
            try {
              const checkpoint_path = get_checkpoint_path({
                timestamp: old_temp_checkpoint.timestamp,
                extension_context: params.extension_context
              })
              await vscode.workspace.fs.delete(
                vscode.Uri.file(checkpoint_path),
                {
                  recursive: true
                }
              )
            } catch (error) {
              Logger.warn({
                function_name: 'restore_checkpoint',
                message: 'Could not delete old temporary checkpoint file',
                data: error
              })
            }
          }

          temp_checkpoint = await create_temporary_checkpoint({
            workspace_provider: params.workspace_provider,
            extension_context: params.extension_context
          })
          await params.extension_context.workspaceState.update(
            TEMPORARY_CHECKPOINT_STATE_KEY,
            temp_checkpoint
          )
        }
      } catch (err) {
        vscode.window.showErrorMessage(
          t('command.history-command.error.create-temp-failed', {
            error: get_error_message(err)
          })
        )
        await params.extension_context.workspaceState.update(
          TEMPORARY_CHECKPOINT_STATE_KEY,
          undefined
        )
        return
      }

      try {
        await params.extension_context.workspaceState.update(
          CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
          Date.now()
        )

        const checkpoint_dir_path = get_checkpoint_path({
          timestamp: params.checkpoint.timestamp,
          extension_context: params.extension_context
        })

        await restore_workspace_snapshot({
          source_dir_path: checkpoint_dir_path,
          snapshot_data: {
            uses_git: params.checkpoint.uses_git ?? false,
            git_data: params.checkpoint.git_data
          },
          workspace_provider: params.workspace_provider,
          progress
        })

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
          params.checkpoint.trigger !== 'before-changes-reviewed' &&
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
          } else if (params.checkpoint.trigger !== 'temporary') {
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
          params.workspace_provider.load_selected_files_state()
        }

        params.prompt_view_provider.send_token_count()

        await params.extension_context.workspaceState.update(
          CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
          undefined
        )

        if (params.checkpoint.trigger === 'temporary') {
          await params.extension_context.workspaceState.update(
            LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY,
            undefined
          )
        } else if (params.checkpoint.trigger !== 'before-agentic-search') {
          await params.extension_context.workspaceState.update(
            LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY,
            params.checkpoint.timestamp
          )
        }

        if (
          params.checkpoint.trigger === 'changes-reviewed' &&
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
          t('command.history-command.error.restore-failed', {
            error: get_error_message(err)
          })
        )
        if (temp_checkpoint) {
          await delete_checkpoint({
            extension_context: params.extension_context,
            checkpoint_to_delete: temp_checkpoint,
            prompt_view_provider: params.prompt_view_provider
          })
          await params.extension_context.workspaceState.update(
            TEMPORARY_CHECKPOINT_STATE_KEY,
            undefined
          )
        }
        throw err
      }

      return temp_checkpoint
    } finally {
      params.workspace_provider.resume_file_watcher()
    }
  }

  const title = params.options?.skip_confirmation
    ? t('command.history-command.progress.reverting')
    : t('command.history-command.progress.restoring')
  let temp_check: Checkpoint | undefined
  try {
    if (params.options?.hide_notification) {
      temp_check = await main_task({ report: () => {} })
    } else {
      temp_check = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title,
          cancellable: false
        },
        main_task
      )
    }
  } catch {
    return
  }

  const message = params.options?.skip_confirmation
    ? t('command.history-command.success.reverted')
    : t('command.history-command.success.restored')

  if (temp_check) {
    const action_label = t('command.history-command.action.revert')
    let action: string | undefined
    if (!params.options?.hide_notification) {
      action = await vscode.window.showInformationMessage(message, action_label)
    }
    if (action === action_label) {
      await restore_checkpoint({
        checkpoint: temp_check,
        workspace_provider: params.workspace_provider,
        extension_context: params.extension_context,
        prompt_view_provider: params.prompt_view_provider,
        options: { skip_confirmation: true }
      })
      await params.extension_context.workspaceState.update(
        TEMPORARY_CHECKPOINT_STATE_KEY,
        undefined
      )
      await delete_checkpoint({
        extension_context: params.extension_context,
        checkpoint_to_delete: temp_check,
        prompt_view_provider: params.prompt_view_provider
      })
    }
  } else {
    if (!params.options?.hide_notification) {
      vscode.window.showInformationMessage(message)
    }
  }
}
