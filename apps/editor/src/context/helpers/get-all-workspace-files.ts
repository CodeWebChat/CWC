import { WorkspaceProvider } from '../providers/workspace/workspace-provider'
import { format_workspace_display_path } from './format-workspace-display-path'

export const get_all_workspace_files = async (params: {
  workspace_provider: WorkspaceProvider
}): Promise<string[]> => {
  const files = await params.workspace_provider.find_all_workspace_files()
  return files.map((file_path) =>
    format_workspace_display_path({
      file_path,
      workspace_provider: params.workspace_provider
    })
  )
}
