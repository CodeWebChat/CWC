import { FileInReviewChanges } from '@shared/types/file-in-review-changes'
import * as vscode from 'vscode'

export type PreviewDecision =
  | { jump_to: { file_path: string; workspace_name?: string } }
  | {
      accepted_files: FileInReviewChanges[]
      created_at?: number
      instructions?: string
      is_dropped?: boolean
    }

export type PreviewResult = {
  decision: PreviewDecision
  new_content: string
  original_uri: string
  active_file_uri?: string
  active_position?: vscode.Position
}

export type PreviewableFile = FileInReviewChanges & {
  content: string
}

export type PreparedFile = {
  reviewable_file: PreviewableFile
  sanitized_path: string
  original_content: string
  original_uri: string
  file_exists: boolean
  content_to_restore?: string
}
