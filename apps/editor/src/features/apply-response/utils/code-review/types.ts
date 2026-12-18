import { FileInCodeReview } from '@shared/types/file-in-code-review'
import * as vscode from 'vscode'

export type CodeReviewDecision =
  | { jump_to: { file_path: string; workspace_name?: string } }
  | {
      accepted_files: FileInCodeReview[]
      created_at?: number
      code_review_description?: string
      is_dropped?: boolean
    }

export type CodeReviewResult = {
  decision: CodeReviewDecision
  new_content: string
  original_uri: string
  active_file_uri?: string
  active_position?: vscode.Position
}

export type CodeReviewFile = FileInCodeReview & {
  content: string
}

export type PreparedFile = {
  reviewable_file: CodeReviewFile
  sanitized_path: string
  original_content: string
  original_uri: string
  file_exists: boolean
  content_to_restore?: string
}

export type PrecomputedGitBaseline = {
  repo_roots: Map<string, string>
  is_clean: boolean
}
