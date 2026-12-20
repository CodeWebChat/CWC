import * as vscode from 'vscode'
import {
  LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY,
  TEMPORARY_CHECKPOINT_STATE_KEY
} from '@/constants/state-keys'
import { get_checkpoint_path } from '@/features/checkpoints/utils'
import { get_checkpoints } from '@/features/checkpoints/actions'
import { Logger } from '@shared/utils/logger'
import type { Checkpoint } from '@/features/checkpoints/types'
import { t } from '@/i18n'
import { save_checkpoints_metadata } from '@/features/checkpoints/utils/checkpoints-metadata'

export const clear_all_checkpoints = async (
  extension_context: vscode.ExtensionContext
) => {
  const clear_task = async () => {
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
    const temp_checkpoint = extension_context.workspaceState.get<Checkpoint>(
      TEMPORARY_CHECKPOINT_STATE_KEY
    )
    if (temp_checkpoint) {
      try {
        const checkpoint_path = get_checkpoint_path({
          timestamp: temp_checkpoint.timestamp,
          extension_context
        })
        await vscode.workspace.fs.delete(vscode.Uri.file(checkpoint_path), {
          recursive: true
        })
      } catch (error) {
        Logger.warn({
          function_name: 'clear_all_checkpoints',
          message: 'Could not delete temporary checkpoint file',
          data: error
        })
      }
    }
    await extension_context.workspaceState.update(
      TEMPORARY_CHECKPOINT_STATE_KEY,
      undefined
    )
    await extension_context.workspaceState.update(
      LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY,
      undefined
    )

    await save_checkpoints_metadata({
      extension_context,
      checkpoints: []
    })
  }
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: t('command.history-command.progress.clearing-all'),
      cancellable: false
    },
    clear_task
  )
}
