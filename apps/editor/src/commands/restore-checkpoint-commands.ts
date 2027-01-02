import * as vscode from 'vscode'
import { WorkspaceContext } from '@/context/workspace-context'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import {
  get_checkpoints,
  restore_checkpoint
} from '@/features/checkpoints/actions'
import type {
  Checkpoint,
  VisibleCheckpointTrigger
} from '@/features/checkpoints/types'
import { LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY } from '@/constants/state-keys'
import { has_git_repository } from '@/utils/git-utils'
import { t } from '@/i18n'

export const find_adjacent_checkpoint = (params: {
  checkpoints: Checkpoint[]
  last_restored_timestamp?: number
  direction: 'older' | 'newer'
}): Checkpoint | undefined => {
  const visible_checkpoints = params.checkpoints
    .filter(
      (c): c is Checkpoint & { trigger: VisibleCheckpointTrigger } =>
        c.trigger !== 'before-agentic-search' &&
        c.trigger !== 'before-code-reviewed'
    )
    .sort((a, b) => b.timestamp - a.timestamp)

  if (visible_checkpoints.length === 0) {
    return undefined
  }

  if (params.last_restored_timestamp === undefined) {
    return params.direction === 'older' ? visible_checkpoints[0] : undefined
  }

  if (params.direction === 'older') {
    return visible_checkpoints.find(
      (c) => c.timestamp < params.last_restored_timestamp!
    )
  }

  for (let i = visible_checkpoints.length - 1; i >= 0; i--) {
    if (visible_checkpoints[i].timestamp > params.last_restored_timestamp) {
      return visible_checkpoints[i]
    }
  }

  return undefined
}

export const restore_checkpoint_commands = (params: {
  extension_context: vscode.ExtensionContext
  workspace_context: WorkspaceContext
  prompt_view_provider: PromptViewProvider
}): vscode.Disposable[] => {
  const restore_adjacent = async (direction: 'older' | 'newer') => {
    if (
      !vscode.workspace.workspaceFolders ||
      vscode.workspace.workspaceFolders.length === 0
    ) {
      vscode.window.showErrorMessage(
        t('feature.checkpoints.error.checkpoints-only-in-workspace')
      )
      return
    }

    if (!(await has_git_repository(vscode.workspace.workspaceFolders))) {
      vscode.window.showErrorMessage(
        t('feature.checkpoints.error.checkpoints-require-git')
      )
      return
    }

    const checkpoints = await get_checkpoints(params.extension_context)
    const last_restored_timestamp =
      params.extension_context.workspaceState.get<number>(
        LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY
      )

    const target_checkpoint = find_adjacent_checkpoint({
      checkpoints,
      last_restored_timestamp,
      direction
    })

    if (!target_checkpoint) {
      vscode.window.showInformationMessage(
        t(
          direction === 'older'
            ? 'feature.checkpoints.info.no-older-checkpoint'
            : 'feature.checkpoints.info.no-newer-checkpoint'
        )
      )
      return
    }

    await restore_checkpoint({
      checkpoint: target_checkpoint,
      workspace_context: params.workspace_context,
      extension_context: params.extension_context,
      prompt_view_provider: params.prompt_view_provider
    })
  }

  return [
    vscode.commands.registerCommand('codeWebChat.restoreOlderCheckpoint', () =>
      restore_adjacent('older')
    ),
    vscode.commands.registerCommand('codeWebChat.restoreNewerCheckpoint', () =>
      restore_adjacent('newer')
    ),
    vscode.commands.registerCommand(
      'codeWebChat.restoreLatestCheckpointDown',
      () => restore_adjacent('older')
    ),
    vscode.commands.registerCommand(
      'codeWebChat.restoreLatestCheckpointUp',
      () => restore_adjacent('newer')
    )
  ]
}
