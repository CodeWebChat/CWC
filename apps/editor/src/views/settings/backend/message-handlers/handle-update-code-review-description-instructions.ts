import * as vscode from 'vscode'
import { UpdateCodeReviewDescriptionInstructionsMessage } from '@/views/settings/types/messages'

export const handle_update_code_review_description_instructions = async (
  message: UpdateCodeReviewDescriptionInstructionsMessage
): Promise<void> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  const default_instructions =
    config.inspect<string>('codeReviewDescriptionInstructions')?.defaultValue ||
    ''
  await config.update(
    'codeReviewDescriptionInstructions',
    message.instructions === '' || message.instructions === default_instructions
      ? undefined
      : message.instructions,
    vscode.ConfigurationTarget.Global
  )
}
