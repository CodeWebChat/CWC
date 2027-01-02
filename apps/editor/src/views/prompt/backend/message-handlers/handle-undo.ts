import * as vscode from 'vscode'
import {
  LAST_REVIEWED_CHANGES_STATE_KEY,
  LAST_REVIEWED_CLIPBOARD_CONTENT_STATE_KEY,
  LAST_CODE_REVIEW_DESCRIPTION_STATE_KEY
} from '@/constants/state-keys'
import { t } from '@/i18n'
import { run_without_auto_code_review } from '@/features/auto-code-review/suspension'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { undo_files } from '@/features/apply-response/utils/file-operations'
import { CommitMessageDetails } from '@/utils/commit-message-details'
import { Logger } from '@shared/utils/logger'

export const handle_undo = async (
  prompt_view_provider: PromptViewProvider
): Promise<void> => {
  const extension_context = prompt_view_provider.extension_context
  const original_states = extension_context.workspaceState.get<
    OriginalFileState[]
  >(LAST_REVIEWED_CHANGES_STATE_KEY)
  const code_review_description = extension_context.workspaceState.get<
    string | undefined
  >(LAST_CODE_REVIEW_DESCRIPTION_STATE_KEY)

  if (!original_states || original_states.length === 0) {
    vscode.window.showInformationMessage(
      t('views.prompt.handlers.handle-undo.no-recent-changes-to-undo')
    )
    return
  }

  try {
    const success = await run_without_auto_code_review(() =>
      undo_files({ original_states })
    )

    if (!success) {
      return
    }

    if (code_review_description) {
      CommitMessageDetails.remove({
        extension_context,
        code_review_description
      })
    }

    extension_context.workspaceState.update(
      LAST_REVIEWED_CHANGES_STATE_KEY,
      null
    )
    extension_context.workspaceState.update(
      LAST_REVIEWED_CLIPBOARD_CONTENT_STATE_KEY,
      null
    )
    extension_context.workspaceState.update(
      LAST_CODE_REVIEW_DESCRIPTION_STATE_KEY,
      null
    )
    prompt_view_provider.set_undo_button_state(false)
    prompt_view_provider.send_message({
      command: 'SHOW_AUTO_CLOSING_MODAL',
      title: 'Changes undone successfully'
    })
  } catch (error) {
    Logger.error({
      function_name: 'handle_undo',
      message: 'Error during undo.',
      data: error
    })
  }
}
