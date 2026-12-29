import * as vscode from 'vscode'
import type { Checkpoint } from '../types'
import { get_checkpoint_path } from '../utils'
import { t } from '@/i18n'
import { get_error_message } from '@/utils/get-error-message'
import {
  load_checkpoints_metadata,
  save_checkpoints_metadata
} from '../utils/checkpoints-metadata'

export type ActiveDeleteOperation = {
  finalize: () => Promise<void>
  timestamp: number
}

export const delete_checkpoint_with_undo = async (params: {
  extension_context: vscode.ExtensionContext
  checkpoint: Checkpoint
  get_active_operation: () => ActiveDeleteOperation | null
  set_active_operation: (op: ActiveDeleteOperation | null) => void
}): Promise<boolean> => {
  if (params.get_active_operation()) {
    await params.get_active_operation()!.finalize()
    params.set_active_operation(null)
  }

  const checkpoints = await load_checkpoints_metadata(params.extension_context)

  const updated_checkpoints = checkpoints.filter(
    (c) => c.timestamp !== params.checkpoint.timestamp
  )

  await save_checkpoints_metadata({
    extension_context: params.extension_context,
    checkpoints: updated_checkpoints
  })

  const finalize = async () => {
    try {
      const checkpoint_path = get_checkpoint_path({
        timestamp: params.checkpoint.timestamp,
        extension_context: params.extension_context
      })
      await vscode.workspace.fs.delete(vscode.Uri.file(checkpoint_path), {
        recursive: true
      })
    } catch (error) {
      vscode.window.showWarningMessage(
        t('feature.checkpoints.warning.could-not-delete', {
          error: get_error_message(error)
        })
      )
    }
  }

  const operation = { timestamp: params.checkpoint.timestamp, finalize }
  params.set_active_operation(operation)

  const undo_action = t('common.undo')
  const choice = await vscode.window.showInformationMessage(
    t('common.success.item-deleted', { item: 'Checkpoint' }),
    undo_action
  )

  const current_active_op = params.get_active_operation()

  if (
    current_active_op &&
    current_active_op.timestamp === operation.timestamp
  ) {
    if (choice === undo_action) {
      const current_checkpoints = await load_checkpoints_metadata(
        params.extension_context
      )

      current_checkpoints.push(params.checkpoint)
      current_checkpoints.sort((a, b) => b.timestamp - a.timestamp)

      await save_checkpoints_metadata({
        extension_context: params.extension_context,
        checkpoints: current_checkpoints
      })

      await vscode.window.showInformationMessage(
        t('feature.checkpoints.success.restored')
      )

      params.set_active_operation(null)
      return true
    } else {
      await operation.finalize()
      params.set_active_operation(null)
      return false
    }
  } else if (choice === undo_action) {
    await vscode.window.showInformationMessage(
      t('feature.checkpoints.error.could-not-undo')
    )
    return false
  }

  return false
}
