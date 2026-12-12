import { createContext } from 'react'
import { Target } from '@shared/types/target'

type LayoutContextType = {
  can_undo: boolean
  has_git_repository: boolean
  has_changes_to_commit: boolean
  target: Target
  on_undo_click: () => void
  on_commit_click: () => void
  on_review_click: () => void
  on_run_agent_click: () => void
}

export const LayoutContext = createContext<LayoutContextType>({
  can_undo: false,
  has_git_repository: false,
  has_changes_to_commit: false,
  target: 'WEB',
  on_undo_click: () => {},
  on_commit_click: () => {},
  on_review_click: () => {},
  on_run_agent_click: () => {}
})
