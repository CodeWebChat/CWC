import { discard_user_changes_in_code_review } from '@/features/apply-response/utils/code-review'
import { DiscardUserChangesInCodeReviewMessage } from '../../types/messages'

export const handle_discard_user_changes_in_code_review = async (
  message: DiscardUserChangesInCodeReviewMessage
) => {
  if (discard_user_changes_in_code_review) {
    await discard_user_changes_in_code_review({
      file_path: message.file_path,
      workspace_name: message.workspace_name
    })
  }
}
