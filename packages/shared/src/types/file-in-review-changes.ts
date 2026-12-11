export type FileInReviewChanges = {
  type: 'file'
  file_path: string
  is_checked: boolean
  workspace_name?: string
  file_state?: 'new' | 'deleted'
  lines_added: number
  lines_removed: number
  diff_application_method?: 'recount' | 'search_and_replace'
  content?: string
  proposed_content?: string
  is_apply_failed?: boolean
  ai_content?: string
  is_applying?: boolean
  apply_status?: 'waiting' | 'thinking' | 'receiving' | 'done'
  apply_progress?: number
  apply_tokens_per_second?: number
  is_applied_with_patch_repair?: boolean
  is_added_in_review_changes?: boolean
  is_pure_rename?: boolean
  renamed_from?: string
  renamed_from_workspace?: string
}

export type TextContentInReviewChanges = {
  type: 'text'
  content: string
}

export type InlineFileInReviewChanges = {
  type: 'inline-file'
  content: string
  language?: string
}

export type ItemInReviewChanges =
  | FileInReviewChanges
  | TextContentInReviewChanges
  | InlineFileInReviewChanges
