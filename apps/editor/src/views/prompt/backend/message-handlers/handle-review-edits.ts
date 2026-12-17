import { edits_review_promise_resolve } from '@/features/apply-response/utils/edits-review'
import { ReviewEditsMessage } from '@/views/prompt/types/messages'

export const handle_review_edits = async (
  message: ReviewEditsMessage
): Promise<void> => {
  if (edits_review_promise_resolve) {
    edits_review_promise_resolve({
      accepted_files: message.files,
      created_at: message.created_at,
      changes_description: message.changes_description,
      is_dropped: message.is_dropped
    })
  }
}
