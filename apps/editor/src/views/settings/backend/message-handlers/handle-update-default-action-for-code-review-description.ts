import * as vscode from 'vscode'
import { UpdateDefaultActionForCodeReviewDescriptionMessage } from '@/views/settings/types/messages'

export const handle_update_default_action_for_code_review_description = async (
  message: UpdateDefaultActionForCodeReviewDescriptionMessage
): Promise<void> => {
  await vscode.workspace
    .getConfiguration('codeWebChat')
    .update(
      'defaultActionForCodeReviewDescription',
      message.value,
      vscode.ConfigurationTarget.Global
    )
}
