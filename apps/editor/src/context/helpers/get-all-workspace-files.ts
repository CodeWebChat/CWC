import { WorkspaceContext } from '../workspace-context'
import { format_workspace_display_path } from './format-workspace-display-path'

export const get_all_workspace_files = async (params: {
  workspace_context: WorkspaceContext
}): Promise<string[]> => {
  const files = await params.workspace_context.find_all_workspace_files()
  return files.map((file_path) =>
    format_workspace_display_path({
      file_path,
      workspace_context: params.workspace_context
    })
  )
}
