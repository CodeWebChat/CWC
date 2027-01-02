import { FileInCodeReview } from '@shared/types/file-in-code-review'
import * as vscode from 'vscode'
import type { GitBaselineTracker } from './workspace-listener/utils/git-baseline'

export type CodeReviewDecision =
  | { jump_to: { file_path: string; workspace_name?: string } }
  | {
      accepted_files: FileInCodeReview[]
      created_at?: number
      code_review_description?: string
      // The review was closed to make way for another operation
      is_interrupted?: boolean
    }

export type CodeReviewResult = {
  decision: CodeReviewDecision
  new_content: string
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

export type LiveReviewStart = {
  git_baseline: GitBaselineTracker
  changed_paths: string[]
}
