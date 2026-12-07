import * as vscode from 'vscode'
import { UpdateAgenticSearchAutoContextAdditionalInstructionsMessage } from '@/views/settings/types/messages'

export const handle_update_agentic_search_auto_context_additional_instructions =
  async (
    message: UpdateAgenticSearchAutoContextAdditionalInstructionsMessage
  ): Promise<void> => {
    const config = vscode.workspace.getConfiguration('codeWebChat')
    await config.update(
      'agenticSearchAutoContextAdditionalInstructions',
      message.enabled,
      vscode.ConfigurationTarget.Global
    )
  }
