import * as vscode from 'vscode'
import { SettingsViewProvider } from '@/views/settings/backend/settings-view-provider'

export const handle_get_select_all_code_review_descriptions_by_default = async (
  provider: SettingsViewProvider
): Promise<void> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  const default_enabled = config.inspect<boolean>(
    'selectAllCodeReviewDescriptionsByDefault'
  )!.defaultValue!
  const enabled =
    config.get<boolean>('selectAllCodeReviewDescriptionsByDefault') ??
    default_enabled
  provider.postMessage({
    command: 'SELECT_ALL_CODE_REVIEW_DESCRIPTIONS_BY_DEFAULT',
    enabled
  })
}
