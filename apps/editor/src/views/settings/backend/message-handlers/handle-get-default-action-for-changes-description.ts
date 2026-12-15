import * as vscode from 'vscode'
import { SettingsViewProvider } from '@/views/settings/backend/settings-view-provider'
import { DefaultActionForChangesDescription } from '@/views/settings/types/messages'

export const handle_get_default_action_for_changes_description = async (
  provider: SettingsViewProvider
): Promise<void> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  const default_value = config.inspect<DefaultActionForChangesDescription>(
    'defaultActionForChangesDescription'
  )!.defaultValue!
  const value =
    config.get<DefaultActionForChangesDescription>(
      'defaultActionForChangesDescription'
    ) ?? default_value
  provider.postMessage({
    command: 'DEFAULT_ACTION_FOR_CHANGES_DESCRIPTION',
    value
  })
}
