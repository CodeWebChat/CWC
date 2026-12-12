import { toggle_file_changes_review_state } from '@/features/apply-response/utils/changes-review'
import { ToggleFileInChangesReviewMessage } from '../../types/messages'

export const handle_toggle_file_in_changes_review = async (
  message: ToggleFileInChangesReviewMessage
) => {
  if (toggle_file_changes_review_state) {
    await toggle_file_changes_review_state({
      file_path: message.file_path,
      workspace_name: message.workspace_name,
      is_checked: message.is_checked
    })
  }
}
