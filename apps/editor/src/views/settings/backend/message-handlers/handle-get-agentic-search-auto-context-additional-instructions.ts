import * as vscode from 'vscode'
import { SettingsViewProvider } from '@/views/settings/backend/settings-view-provider'

export const handle_get_agentic_search_auto_context_additional_instructions =
  async (provider: SettingsViewProvider): Promise<void> => {
    const config = vscode.workspace.getConfiguration('codeWebChat')
    const default_enabled = config.inspect<boolean>(
      'agenticSearchAutoContextAdditionalInstructions'
    )!.defaultValue!
    const enabled =
      config.get<boolean>('agenticSearchAutoContextAdditionalInstructions') ??
      default_enabled
    provider.postMessage({
      command: 'AGENTIC_SEARCH_AUTO_CONTEXT_ADDITIONAL_INSTRUCTIONS',
      enabled
    })
  }
