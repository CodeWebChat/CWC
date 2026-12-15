import * as vscode from 'vscode'
import { UpdateSelectAllChangesDescriptionsByDefaultMessage } from '@/views/settings/types/messages'

export const handle_update_select_all_changes_descriptions_by_default = async (
  message: UpdateSelectAllChangesDescriptionsByDefaultMessage
): Promise<void> => {
  await vscode.workspace
    .getConfiguration('codeWebChat')
    .update(
      'selectAllChangesDescriptionsByDefault',
      message.enabled,
      vscode.ConfigurationTarget.Global
    )
}
