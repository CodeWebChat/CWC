export interface GitCheckpointData {
  branch: string
  commit_hash: string
}

export interface CheckpointTab {
  uri: string
  view_column: number
  is_active: boolean
  is_group_active: boolean
}

export type VisibleCheckpointTrigger =
  | 'manual'
  | 'code-reviewed'
  | 'before-checkpoint-restored'
  | 'commit'

export type HiddenCheckpointTrigger =
  | 'before-agentic-search'
  | 'before-code-reviewed'

export type CheckpointTrigger =
  | VisibleCheckpointTrigger
  | HiddenCheckpointTrigger

export type CheckpointIcon = 'default' | 'star' | 'heart'

export interface Checkpoint {
  timestamp: number
  trigger: CheckpointTrigger
  description?: string
  icon?: CheckpointIcon
  git_data?: Record<string, GitCheckpointData>
  uses_git: boolean
  code_review_item_created_at?: number
  selected_files: string[]
  active_tabs: CheckpointTab[]
}
