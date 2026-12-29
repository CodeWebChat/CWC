import * as vscode from 'vscode'
import { WorkspaceContext } from '@/context/workspace-context'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { create_checkpoint } from '@/features/checkpoints/actions'
import { get_code_review_promise_resolve } from '@/features/apply-response/utils/code-review'
import { has_git_repository } from '@/utils/git-utils'
import { t } from '@/i18n'

export const create_new_checkpoint_command = (params: {
  extension_context: vscode.ExtensionContext
  workspace_context: WorkspaceContext
  prompt_view_provider: PromptViewProvider
}): vscode.Disposable => {
  return vscode.commands.registerCommand(
    'codeWebChat.createNewCheckpoint',
    async () => {
      if (get_code_review_promise_resolve()) {
        vscode.window.showInformationMessage(
          t('feature.checkpoints.disabled-during-code-review')
        )
        return
      }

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

      await create_checkpoint({
        workspace_context: params.workspace_context,
        extension_context: params.extension_context,
        prompt_view_provider: params.prompt_view_provider
      })
    }
  )
}
