import { toggle_file_code_review_state } from '@/features/apply-response/utils/code-review'
import { ToggleFileInCodeReviewMessage } from '../../types/messages'

export const handle_toggle_file_in_code_review = async (
  message: ToggleFileInCodeReviewMessage
) => {
  if (toggle_file_code_review_state) {
    await toggle_file_code_review_state({
      file_path: message.file_path,
      workspace_name: message.workspace_name,
      is_checked: message.is_checked
    })
  }
}
