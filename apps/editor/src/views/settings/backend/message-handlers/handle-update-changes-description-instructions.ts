import * as vscode from 'vscode'
import { UpdateChangesDescriptionInstructionsMessage } from '@/views/settings/types/messages'

export const handle_update_changes_description_instructions = async (
  message: UpdateChangesDescriptionInstructionsMessage
): Promise<void> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  const default_instructions =
    config.inspect<string>('changesDescriptionInstructions')?.defaultValue || ''
  await config.update(
    'changesDescriptionInstructions',
    message.instructions === '' || message.instructions === default_instructions
      ? undefined
      : message.instructions,
    vscode.ConfigurationTarget.Global
  )
}
