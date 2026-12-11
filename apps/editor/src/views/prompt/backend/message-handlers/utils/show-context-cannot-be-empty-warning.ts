import * as vscode from 'vscode'
import { t } from '@/i18n'

export const show_context_cannot_be_empty_warning = (): void => {
  vscode.window.showWarningMessage(
    t(
      'views.common.handlers.utils.show-context-cannot-be-empty-warning.context-cannot-be-empty'
    )
  )
}
