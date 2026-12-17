import * as vscode from 'vscode'
import { UpdateSelectAllCodeReviewDescriptionsByDefaultMessage } from '@/views/settings/types/messages'

export const handle_update_select_all_code_review_descriptions_by_default =
  async (
    message: UpdateSelectAllCodeReviewDescriptionsByDefaultMessage
  ): Promise<void> => {
    await vscode.workspace
      .getConfiguration('codeWebChat')
      .update(
        'selectAllCodeReviewDescriptionsByDefault',
        message.enabled,
        vscode.ConfigurationTarget.Global
      )
  }
