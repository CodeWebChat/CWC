import { changes_review_promise_resolve } from '@/features/apply-response/utils/changes-review'
import { FocusOnFileInChangesReviewMessage } from '@/views/prompt/types/messages'

export const handle_focus_on_file_in_changes_review = (
  message: FocusOnFileInChangesReviewMessage
) => {
  if (changes_review_promise_resolve) {
    changes_review_promise_resolve({
      jump_to: {
        file_path: message.file_path,
        workspace_name: message.workspace_name
      }
    })
  }
}
