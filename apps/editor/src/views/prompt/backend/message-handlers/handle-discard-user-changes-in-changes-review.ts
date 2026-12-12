import { discard_user_changes_in_changes_review } from '@/features/apply-response/utils/changes-review'
import { DiscardUserChangesInChangesReviewMessage } from '../../types/messages'

export const handle_discard_user_changes_in_changes_review = async (
  message: DiscardUserChangesInChangesReviewMessage
) => {
  if (discard_user_changes_in_changes_review) {
    await discard_user_changes_in_changes_review({
      file_path: message.file_path,
      workspace_name: message.workspace_name
    })
  }
}
