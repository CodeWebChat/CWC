import * as vscode from 'vscode'
import { SettingsViewProvider } from '@/views/settings/backend/settings-view-provider'

export const handle_get_api_system_instructions = async (
  provider: SettingsViewProvider
): Promise<void> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  const default_instructions =
    config.inspect<string>('apiSystemInstructions')?.defaultValue || ''
  const instructions =
    config.get<string>('apiSystemInstructions') || default_instructions
  provider.postMessage({
    command: 'API_SYSTEM_INSTRUCTIONS',
    instructions,
    default_instructions
  })
}
