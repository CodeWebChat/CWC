import { code_review_promise_resolve } from '@/features/apply-response/utils/code-review'
import { FocusOnFileInCodeReviewMessage } from '@/views/prompt/types/messages'

export const handle_focus_on_file_in_code_review = (
  message: FocusOnFileInCodeReviewMessage
) => {
  if (code_review_promise_resolve) {
    code_review_promise_resolve({
      jump_to: {
        file_path: message.file_path,
        workspace_name: message.workspace_name
      }
    })
  }
}
