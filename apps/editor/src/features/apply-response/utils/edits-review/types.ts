import { FileInEditsReview } from '@shared/types/file-in-edits-review'
import * as vscode from 'vscode'

export type EditsReviewDecision =
  | { jump_to: { file_path: string; workspace_name?: string } }
  | {
      accepted_files: FileInEditsReview[]
      created_at?: number
      changes_description?: string
      is_dropped?: boolean
    }

export type EditsReviewResult = {
  decision: EditsReviewDecision
  new_content: string
  original_uri: string
  active_file_uri?: string
  active_position?: vscode.Position
}

export type EditsReviewFile = FileInEditsReview & {
  content: string
}

export type PreparedFile = {
  reviewable_file: EditsReviewFile
  sanitized_path: string
  original_content: string
  original_uri: string
  file_exists: boolean
  content_to_restore?: string
}
