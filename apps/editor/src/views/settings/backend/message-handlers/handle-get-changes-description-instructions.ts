import * as vscode from 'vscode'
import { SettingsViewProvider } from '@/views/settings/backend/settings-view-provider'

export const handle_get_changes_description_instructions = async (
  provider: SettingsViewProvider
): Promise<void> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  const default_instructions =
    config.inspect<string>('changesDescriptionInstructions')?.defaultValue || ''
  const instructions =
    config.get<string>('changesDescriptionInstructions') || default_instructions
  provider.postMessage({
    command: 'CHANGES_DESCRIPTION_INSTRUCTIONS',
    instructions,
    default_instructions
  })
}
