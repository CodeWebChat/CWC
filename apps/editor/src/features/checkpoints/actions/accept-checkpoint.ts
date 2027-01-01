import * as vscode from 'vscode'
import { LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY } from '@/constants/state-keys'
import type { Checkpoint } from '../types'
import { get_checkpoint_path, get_incremented_description } from '../utils'
import { CodeReviewListItem } from '@shared/types/code-review-list-item'
import {
  load_checkpoints_metadata,
  save_checkpoints_metadata
} from '../utils/checkpoints-metadata'

export const accept_checkpoint = async (params: {
  extension_context: vscode.ExtensionContext
  checkpoint: Checkpoint
  history_for_checkpoint: CodeReviewListItem[]
  created_at_for_code_review?: number
  description?: string
}) => {
  const checkpoints = await load_checkpoints_metadata(params.extension_context)

  const checkpoint_index = checkpoints.findIndex(
    (c) => c.timestamp === params.checkpoint.timestamp
  )
  if (checkpoint_index !== -1) {
    const checkpoint_to_update = checkpoints[checkpoint_index]
    const old_timestamp = checkpoint_to_update.timestamp
    const new_timestamp = Math.max(Date.now(), old_timestamp + 1)
    const old_path = get_checkpoint_path({
      timestamp: old_timestamp,
      extension_context: params.extension_context
    })
    const new_path = get_checkpoint_path({
      timestamp: new_timestamp,
      extension_context: params.extension_context
    })
    try {
      await vscode.workspace.fs.rename(
        vscode.Uri.file(old_path),
        vscode.Uri.file(new_path)
      )
      checkpoint_to_update.timestamp = new_timestamp
    } catch (err) {
      console.error(
        `Failed to rename checkpoint directory for timestamp update:`,
        err
      )
      return
    }
    checkpoint_to_update.trigger = 'code-reviewed'
    checkpoint_to_update.code_review_item_created_at =
      params.created_at_for_code_review
    if ('description' in params) {
      const other_checkpoints = checkpoints
        .filter((_, i) => i !== checkpoint_index)
        .sort((a, b) => b.timestamp - a.timestamp)
      checkpoint_to_update.description = get_incremented_description({
        trigger: 'code-reviewed',
        description: params.description,
        checkpoints: other_checkpoints
      })
    }

    try {
      const history_file_path = vscode.Uri.joinPath(
        vscode.Uri.file(new_path),
        'stashed-changes.json'
      )
      await vscode.workspace.fs.writeFile(
        history_file_path,
        new TextEncoder().encode(JSON.stringify(params.history_for_checkpoint))
      )
    } catch (err) {
      console.error(`Failed to write stashed-changes.json:`, err)
    }

    checkpoints.sort((a, b) => b.timestamp - a.timestamp)

    await params.extension_context.workspaceState.update(
      LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY,
      undefined
    )

    await save_checkpoints_metadata({
      extension_context: params.extension_context,
      checkpoints
    })
  }
}
