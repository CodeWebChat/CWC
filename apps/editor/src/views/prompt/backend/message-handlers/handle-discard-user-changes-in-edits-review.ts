import { discard_user_changes_in_edits_review } from '@/features/apply-response/utils/edits-review'
import { DiscardUserChangesInEditsReviewMessage } from '../../types/messages'

export const handle_discard_user_changes_in_edits_review = async (
  message: DiscardUserChangesInEditsReviewMessage
) => {
  if (discard_user_changes_in_edits_review) {
    await discard_user_changes_in_edits_review({
      file_path: message.file_path,
      workspace_name: message.workspace_name
    })
  }
}
