import { WorkspaceProvider } from '../providers/workspace/workspace-provider'
import { SharedContextState } from '../shared-context-state'
import { format_workspace_display_path } from './format-workspace-display-path'

export const get_selected_files = (params: {
  workspace_provider: WorkspaceProvider
  shared_context_state: SharedContextState
}): string[] => {
  return params.shared_context_state
    .get_selected_files()
    .map((file_path) =>
      format_workspace_display_path(file_path, params.workspace_provider)
    )
}
