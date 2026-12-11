import * as vscode from 'vscode'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import { WebSocketManager } from '@/services/websocket-manager'
import { agentic_search, AgenticSearchState } from '@/features/agentic-search'
import { t } from '@/i18n'
import { Logger } from '@shared/utils/logger'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { get_review_changes_promise_resolve } from '@/features/apply-response/utils/review-changes/vscode-ui'

export const agentic_search_command = (params: {
  workspace_provider: WorkspaceProvider
  extension_context: vscode.ExtensionContext
  websocket_manager: WebSocketManager
  agentic_search_state: AgenticSearchState
  prompt_view_provider: PromptViewProvider
}): vscode.Disposable => {
  return vscode.commands.registerCommand(
    'codeWebChat.agenticSearch',
    async () => {
      if (get_review_changes_promise_resolve()) {
        vscode.window.showInformationMessage(
          t('feature.agentic-search.info.disabled-during-review-changes')
        )
        return
      }

      if (params.agentic_search_state.in_progress) {
        vscode.window.showInformationMessage(
          t('common.info.search-in-progress')
        )
        return
      }

      params.agentic_search_state.in_progress = true
      try {
        const result = await agentic_search({
          workspace_provider: params.workspace_provider,
          extension_context: params.extension_context,
          websocket_manager: params.websocket_manager,
          prompt_view_provider: params.prompt_view_provider,
          query: '',
          current_instructions: '',
          abort_signal: params.agentic_search_state.abort_signal
        })

        if (!result || result === 'back') return

        const currently_selected =
          params.workspace_provider.get_selected_files()

        const unchecked_paths = result.matched_paths.filter(
          (file_path) => !result.selected_paths.includes(file_path)
        )

        const paths_to_apply = [
          ...new Set([
            ...currently_selected.filter((p) => !unchecked_paths.includes(p)),
            ...result.selected_paths
          ])
        ]

        await params.workspace_provider.set_selected_files(paths_to_apply)

        Logger.info({
          message: `Selected ${result.selected_paths.length} files from agentic search.`,
          data: { paths: result.selected_paths }
        })

        vscode.window.showInformationMessage(
          t('common.success.context-updated')
        )
      } finally {
        params.agentic_search_state.in_progress = false
      }
    }
  )
}
