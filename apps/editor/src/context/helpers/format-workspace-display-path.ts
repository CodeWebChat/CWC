import * as path from 'path'
import type { IWorkspaceProvider } from '../providers/workspace/workspace-provider'
import { normalize_path } from '@/utils/normalize-path'

export const format_workspace_display_path = (
  file_path: string,
  workspace_provider: Pick<
    IWorkspaceProvider,
    'get_workspace_roots' | 'get_workspace_root_for_file' | 'get_workspace_name'
  >
): string => {
  const workspace_root =
    workspace_provider.get_workspace_root_for_file(file_path)
  if (!workspace_root) {
    return normalize_path(file_path)
  }

  const relative_path = normalize_path(path.relative(workspace_root, file_path))

  if (workspace_provider.get_workspace_roots().length > 1) {
    const workspace_name = workspace_provider.get_workspace_name(workspace_root)
    return `${workspace_name}/${relative_path}`
  }

  return relative_path
}
