import { edits_review_promise_resolve } from '@/features/apply-response/utils/edits-review'
import { FocusOnFileInEditsReviewMessage } from '@/views/prompt/types/messages'

export const handle_focus_on_file_in_edits_review = (
  message: FocusOnFileInEditsReviewMessage
) => {
  if (edits_review_promise_resolve) {
    edits_review_promise_resolve({
      jump_to: {
        file_path: message.file_path,
        workspace_name: message.workspace_name
      }
    })
  }
}
