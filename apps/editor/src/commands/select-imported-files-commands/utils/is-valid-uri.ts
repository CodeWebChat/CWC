import * as path from 'path'
import * as vscode from 'vscode'
import { WorkspaceContext } from '@/context/workspace-context'

export const is_valid_uri = (
  uri_str: string,
  workspace_context: WorkspaceContext
): boolean => {
  const uri = vscode.Uri.parse(uri_str)
  const file_path = uri.fsPath
  const workspace_root =
    workspace_context.get_workspace_root_for_file(file_path)
  if (!workspace_root) return false
  const relative_path = path.relative(workspace_root, file_path)
  return (
    !workspace_context.is_ignored_by_patterns({
      file_path,
      is_directory: false
    }) && !workspace_context.is_excluded({ relative_path, workspace_root })
  )
}
