import * as vscode from 'vscode'
import { SettingsViewProvider } from '@/views/settings/backend/settings-view-provider'
import { DefaultActionForCodeReviewDescription } from '@/views/settings/types/messages'

export const handle_get_default_action_for_code_review_description = async (
  provider: SettingsViewProvider
): Promise<void> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  const default_value = config.inspect<DefaultActionForCodeReviewDescription>(
    'defaultActionForCodeReviewDescription'
  )!.defaultValue!
  const value =
    config.get<DefaultActionForCodeReviewDescription>(
      'defaultActionForCodeReviewDescription'
    ) ?? default_value
  provider.postMessage({
    command: 'DEFAULT_ACTION_FOR_CODE_REVIEW_DESCRIPTION',
    value
  })
}
