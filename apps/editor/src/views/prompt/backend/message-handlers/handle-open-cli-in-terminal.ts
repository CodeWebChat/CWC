import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { open_agentic_cli_in_terminal } from '@/utils/agentic-cli-invocation/invoke-agentic-cli'
import { LAST_SELECTED_WORKSPACE_IN_AGENTIC_CLI_STATE_KEY } from '@/constants/state-keys'
import { OpenCliInTerminalMessage } from '@/views/prompt/types/messages'

export const handle_open_cli_in_terminal = async (
  prompt_view_provider: PromptViewProvider,
  message: OpenCliInTerminalMessage
): Promise<void> => {
  await open_agentic_cli_in_terminal({
    workspace_provider: prompt_view_provider.workspace_provider,
    extension_context: prompt_view_provider.extension_context,
    cli_configuration_name: message.cli_configuration_name,
    last_selected_workspace_state_key:
      LAST_SELECTED_WORKSPACE_IN_AGENTIC_CLI_STATE_KEY
  })
}
