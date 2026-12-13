import { FileInChangesReview } from '@shared/types/file-in-changes-review'
import * as vscode from 'vscode'

export type ChangesReviewDecision =
  | { jump_to: { file_path: string; workspace_name?: string } }
  | {
      accepted_files: FileInChangesReview[]
      created_at?: number
      overridden_instructions?: string
      is_dropped?: boolean
    }

export type ChangesReviewResult = {
  decision: ChangesReviewDecision
  new_content: string
  original_uri: string
  active_file_uri?: string
  active_position?: vscode.Position
}

export type ChangesReviewFile = FileInChangesReview & {
  content: string
}

export type PreparedFile = {
  reviewable_file: ChangesReviewFile
  sanitized_path: string
  original_content: string
  original_uri: string
  file_exists: boolean
  content_to_restore?: string
}
