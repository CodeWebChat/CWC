import * as vscode from 'vscode'
import { UpdateDefaultActionForChangesDescriptionMessage } from '@/views/settings/types/messages'

export const handle_update_default_action_for_changes_description = async (
  message: UpdateDefaultActionForChangesDescriptionMessage
): Promise<void> => {
  await vscode.workspace
    .getConfiguration('codeWebChat')
    .update(
      'defaultActionForChangesDescription',
      message.value,
      vscode.ConfigurationTarget.Global
    )
}
