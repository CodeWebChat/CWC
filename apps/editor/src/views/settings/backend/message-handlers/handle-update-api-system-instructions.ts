import * as vscode from 'vscode'
import { UpdateApiSystemInstructionsMessage } from '../../types/messages'

export const handle_update_api_system_instructions = async (
  message: UpdateApiSystemInstructionsMessage
): Promise<void> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  const default_instructions =
    config.inspect<string>('apiSystemInstructions')?.defaultValue || ''
  await config.update(
    'apiSystemInstructions',
    message.instructions === '' || message.instructions === default_instructions
      ? undefined
      : message.instructions,
    vscode.ConfigurationTarget.Global
  )
}
