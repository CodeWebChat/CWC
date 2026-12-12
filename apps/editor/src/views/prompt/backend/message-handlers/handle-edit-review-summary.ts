import * as vscode from 'vscode'
import { t } from '@/i18n'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { EditReviewSummaryMessage } from '@/views/prompt/types/messages'

export const handle_edit_review_summary = async (
  prompt_view_provider: PromptViewProvider,
  message: EditReviewSummaryMessage
): Promise<void> => {
  const input = await vscode.window.showInputBox({
    title: t('views.prompt.handlers.handle-edit-review-summary.title'),
    prompt: t('views.prompt.handlers.handle-edit-review-summary.prompt'),
    value: message.current_value || '',
    placeHolder: t(
      'views.prompt.handlers.handle-edit-review-summary.placeholder'
    )
  })

  if (input === undefined) {
    return
  }

  const trimmed = input.trim()
  const review_summary = trimmed.length > 0 ? trimmed : undefined

  if (message.created_at !== undefined) {
    prompt_view_provider.stashed_changes =
      prompt_view_provider.stashed_changes.map((item) =>
        item.created_at === message.created_at
          ? { ...item, review_summary }
          : item
      )
    prompt_view_provider.update_stashed_changes()
  }

  prompt_view_provider.send_message({
    command: 'REVIEW_SUMMARY_UPDATED',
    review_summary
  })
}
