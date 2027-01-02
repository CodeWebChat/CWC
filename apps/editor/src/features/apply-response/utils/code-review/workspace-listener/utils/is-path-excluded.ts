import { WorkspaceContext } from '@/context/workspace-context'

export const is_path_excluded_from_code_review = (params: {
  workspace_context: WorkspaceContext
  abs_path: string
  relative_path: string
  workspace_root: string
  is_directory?: boolean
}): boolean => {
  const { relative_path, is_directory = false } = params
  if (relative_path === '.git' || relative_path.startsWith('.git/')) {
    return true
  }
  const excluded_target =
    is_directory && relative_path && !relative_path.endsWith('/')
      ? `${relative_path}/`
      : relative_path
  return (
    params.workspace_context.is_ignored_by_patterns({
      file_path: params.abs_path,
      is_directory
    }) ||
    params.workspace_context.is_excluded({
      relative_path: excluded_target,
      workspace_root: params.workspace_root
    })
  )
}
