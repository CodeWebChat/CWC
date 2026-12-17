import * as vscode from 'vscode'
import { SettingsViewProvider } from '@/views/settings/backend/settings-view-provider'

export const handle_get_code_review_description_instructions = async (
  provider: SettingsViewProvider
): Promise<void> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  const default_instructions =
    config.inspect<string>('codeReviewDescriptionInstructions')?.defaultValue ||
    ''
  const instructions =
    config.get<string>('codeReviewDescriptionInstructions') ||
    default_instructions
  provider.postMessage({
    command: 'CODE_REVIEW_DESCRIPTION_INSTRUCTIONS',
    instructions,
    default_instructions
  })
}
