export type FileInChangesReview = {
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
  is_added_in_changes_review?: boolean
  is_pure_rename?: boolean
  renamed_from?: string
  renamed_from_workspace?: string
}

export type TextContentInChangesReview = {
  type: 'text'
  content: string
}

export type InlineFileInChangesReview = {
  type: 'inline-file'
  content: string
  language?: string
}

export type ItemInChangesReview =
  | FileInChangesReview
  | TextContentInChangesReview
  | InlineFileInChangesReview
