import * as vscode from 'vscode'
import {
  CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
  LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY
} from '@/constants/state-keys'
import { get_checkpoint_path } from '../utils'
import { get_checkpoints } from './get-checkpoints'
import { Logger } from '@shared/utils/logger'
import { t } from '@/i18n'
import { save_checkpoints_metadata } from '../utils/checkpoints-metadata'

export const clear_all_checkpoints = async (
  extension_context: vscode.ExtensionContext
) => {
  const operation_in_progress = extension_context.workspaceState.get<number>(
    CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY
  )
  if (operation_in_progress && Date.now() - operation_in_progress < 60 * 1000) {
    vscode.window.showWarningMessage(
      t('feature.checkpoints.warning.operation-in-progress')
    )
    return
  }

  const clear_task = async () => {
    await extension_context.workspaceState.update(
      CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
      Date.now()
    )
    try {
      const checkpoints = await get_checkpoints(extension_context)

      for (const checkpoint of checkpoints) {
        try {
          const checkpoint_path = get_checkpoint_path({
            timestamp: checkpoint.timestamp,
            extension_context
          })
          await vscode.workspace.fs.delete(vscode.Uri.file(checkpoint_path), {
            recursive: true
          })
        } catch (error) {
          Logger.warn({
            function_name: 'clear_all_checkpoints',
            message: 'Could not delete checkpoint file',
            data: error
          })
        }
      }
      await extension_context.workspaceState.update(
        LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY,
        undefined
      )

      await save_checkpoints_metadata({
        extension_context,
        checkpoints: []
      })
    } finally {
      await extension_context.workspaceState.update(
        CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
        undefined
      )
    }
  }
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: t('feature.checkpoints.progress.clearing-all'),
      cancellable: false
    },
    clear_task
  )
}
