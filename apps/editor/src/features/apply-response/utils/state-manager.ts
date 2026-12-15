import * as vscode from 'vscode'
import {
  LAST_REVIEWED_CHANGES_EDITOR_STATE_STATE_KEY,
  LAST_REVIEWED_CHANGES_STATE_KEY,
  LAST_REVIEWED_CLIPBOARD_CONTENT_STATE_KEY,
  LAST_REVIEW_CHANGES_DESCRIPTION_STATE_KEY
} from '@/constants/state-keys'
import { OriginalFileState } from '../types/original-file-state'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'

export const update_undo_button_state = (params: {
  extension_context: vscode.ExtensionContext
  prompt_view_provider: PromptViewProvider
  states: OriginalFileState[] | null
  reviewed_content?: string | null
  original_editor_state?: {
    file_path: string
    position: { line: number; character: number }
  } | null
  changes_description?: string | null
}) => {
  if (params.states && params.states.length > 0) {
    params.extension_context.workspaceState.update(
      LAST_REVIEWED_CHANGES_STATE_KEY,
      params.states
    )
    params.extension_context.workspaceState.update(
      LAST_REVIEWED_CLIPBOARD_CONTENT_STATE_KEY,
      params.reviewed_content
    )
    params.extension_context.workspaceState.update(
      LAST_REVIEWED_CHANGES_EDITOR_STATE_STATE_KEY,
      params.original_editor_state
    )
    params.extension_context.workspaceState.update(
      LAST_REVIEW_CHANGES_DESCRIPTION_STATE_KEY,
      params.changes_description
    )
    params.prompt_view_provider.set_undo_button_state(true)
  } else {
    params.extension_context.workspaceState.update(
      LAST_REVIEWED_CHANGES_STATE_KEY,
      null
    )
    params.extension_context.workspaceState.update(
      LAST_REVIEWED_CLIPBOARD_CONTENT_STATE_KEY,
      null
    )
    params.extension_context.workspaceState.update(
      LAST_REVIEWED_CHANGES_EDITOR_STATE_STATE_KEY,
      null
    )
    params.extension_context.workspaceState.update(
      LAST_REVIEW_CHANGES_DESCRIPTION_STATE_KEY,
      null
    )
    params.prompt_view_provider.set_undo_button_state(false)
  }
}
