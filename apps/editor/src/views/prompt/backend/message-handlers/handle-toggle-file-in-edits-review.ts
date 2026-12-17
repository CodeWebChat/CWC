import { toggle_file_edits_review_state } from '@/features/apply-response/utils/edits-review'
import { ToggleFileInEditsReviewMessage } from '../../types/messages'

export const handle_toggle_file_in_edits_review = async (
  message: ToggleFileInEditsReviewMessage
) => {
  if (toggle_file_edits_review_state) {
    await toggle_file_edits_review_state({
      file_path: message.file_path,
      workspace_name: message.workspace_name,
      is_checked: message.is_checked
    })
  }
}
