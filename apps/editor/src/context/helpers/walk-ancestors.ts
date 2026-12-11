import * as path from 'path'

export const is_within_root = (
  dir_path: string,
  workspace_root: string
): boolean => {
  if (dir_path === workspace_root) return true
  if (!dir_path.startsWith(workspace_root)) return false

  const last_char = workspace_root[workspace_root.length - 1]
  if (last_char === '/' || last_char === '\\' || last_char === path.sep) {
    return true
  }

  const next_char = dir_path[workspace_root.length]
  return next_char === '/' || next_char === '\\' || next_char === path.sep
}

export function* walk_ancestors(
  target_path: string,
  workspace_root: string
): Generator<string> {
  let dir_path = path.dirname(target_path)
  while (is_within_root(dir_path, workspace_root)) {
    yield dir_path
    const next_dir_path = path.dirname(dir_path)
    if (next_dir_path === dir_path) break
    dir_path = next_dir_path
  }
}
