import { WorkspaceProvider } from '../providers/workspace/workspace-provider'
import { format_workspace_display_path } from './format-workspace-display-path'

export const get_all_workspace_files = async (params: {
  workspace_provider: WorkspaceProvider
}): Promise<string[]> => {
  const file_paths: string[] = []

  for (const root_path of params.workspace_provider.get_workspace_roots()) {
    const files = await params.workspace_provider.find_all_files(root_path)
    for (const file_path of files) {
      file_paths.push(
        format_workspace_display_path(file_path, params.workspace_provider)
      )
    }
  }

  return file_paths
}
