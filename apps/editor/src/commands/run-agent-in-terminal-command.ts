import * as vscode from 'vscode'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import { open_agentic_cli_in_terminal } from '@/utils/agentic-cli-invocation/invoke-agentic-cli'
import {
  LAST_SELECTED_WORKSPACE_IN_AGENTIC_CLI_STATE_KEY,
  LAST_USED_AGENT_IN_TERMINAL_STATE_KEY
} from '@/constants/state-keys'

export const run_agent_in_terminal_command = (params: {
  workspace_provider: WorkspaceProvider
  extension_context: vscode.ExtensionContext
}) => {
  return vscode.commands.registerCommand(
    'codeWebChat.runAgentInTerminal',
    async () => {
      await open_agentic_cli_in_terminal({
        workspace_provider: params.workspace_provider,
        extension_context: params.extension_context,
        agent_state_key: LAST_USED_AGENT_IN_TERMINAL_STATE_KEY,
        last_selected_workspace_state_key:
          LAST_SELECTED_WORKSPACE_IN_AGENTIC_CLI_STATE_KEY
      })
    }
  )
}
