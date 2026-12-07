import * as vscode from 'vscode'
import { UpdateAgenticSearchAutoContextConfirmationMessage } from '@/views/settings/types/messages'

export const handle_update_agentic_search_auto_context_confirmation = async (
  message: UpdateAgenticSearchAutoContextConfirmationMessage
): Promise<void> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  await config.update(
    'agenticSearchAutoContextConfirmation',
    message.enabled,
    vscode.ConfigurationTarget.Global
  )
}
