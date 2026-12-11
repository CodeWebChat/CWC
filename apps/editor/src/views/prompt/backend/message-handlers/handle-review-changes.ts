import { review_changes_promise_resolve } from '@/features/apply-response/utils/review-changes'
import { ReviewChangesMessage } from '@/views/prompt/types/messages'

export const handle_review_changes = async (
  message: ReviewChangesMessage
): Promise<void> => {
  if (review_changes_promise_resolve) {
    review_changes_promise_resolve({
      accepted_files: message.files,
      created_at: message.created_at,
      instructions: message.instructions,
      is_dropped: message.is_dropped
    })
  }
}
