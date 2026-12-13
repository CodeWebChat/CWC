import { changes_review_promise_resolve } from '@/features/apply-response/utils/changes-review'
import { ReviewChangesMessage } from '@/views/prompt/types/messages'

export const handle_review_changes = async (
  message: ReviewChangesMessage
): Promise<void> => {
  if (changes_review_promise_resolve) {
    changes_review_promise_resolve({
      accepted_files: message.files,
      created_at: message.created_at,
      overridden_instructions: message.overridden_instructions,
      is_dropped: message.is_dropped
    })
  }
}
