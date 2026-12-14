import * as path from 'path'
import * as vscode from 'vscode'
import { get_checkpoints_storage_key } from './get-checkpoints-storage-key'

export const get_checkpoint_path = (params: {
  timestamp: number
  extension_context: vscode.ExtensionContext
}): string => {
  const workspace_hash = get_checkpoints_storage_key(params.extension_context)
  return path.join(
    params.extension_context.globalStorageUri.fsPath,
    'checkpoints',
    workspace_hash,
    params.timestamp.toString()
  )
}
