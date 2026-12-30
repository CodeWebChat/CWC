import * as vscode from 'vscode'
import type { CheckpointIcon } from '../types'
import {
  load_checkpoints_metadata,
  save_checkpoints_metadata
} from '../utils/checkpoints-metadata'

export const set_checkpoint_icon = async (params: {
  extension_context: vscode.ExtensionContext
  timestamp: number
  icon: CheckpointIcon
}) => {
  const checkpoints = await load_checkpoints_metadata(params.extension_context)

  const checkpoint_to_update = checkpoints.find(
    (c) => c.timestamp === params.timestamp
  )
  if (checkpoint_to_update) {
    checkpoint_to_update.icon =
      params.icon === 'default' ? undefined : params.icon
    await save_checkpoints_metadata({
      extension_context: params.extension_context,
      checkpoints
    })
  }
}
