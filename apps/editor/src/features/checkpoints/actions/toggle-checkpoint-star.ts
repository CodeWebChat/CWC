import * as vscode from 'vscode'
import {
  load_checkpoints_metadata,
  save_checkpoints_metadata
} from '../utils/checkpoints-metadata'

export const toggle_checkpoint_star = async (params: {
  extension_context: vscode.ExtensionContext
  timestamp: number
}) => {
  const checkpoints = await load_checkpoints_metadata(params.extension_context)

  const checkpoint_to_update = checkpoints.find(
    (c) => c.timestamp === params.timestamp
  )
  if (checkpoint_to_update) {
    checkpoint_to_update.is_starred = !checkpoint_to_update.is_starred
    await save_checkpoints_metadata({
      extension_context: params.extension_context,
      checkpoints
    })
  }
}
