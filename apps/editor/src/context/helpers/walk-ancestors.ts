import * as path from 'path'

export const is_within_root = (params: {
  dir_path: string
  workspace_root: string
}): boolean => {
  if (params.dir_path === params.workspace_root) return true
  if (!params.dir_path.startsWith(params.workspace_root)) return false

  const last_char = params.workspace_root[params.workspace_root.length - 1]
  if (last_char === '/' || last_char === '\\' || last_char === path.sep) {
    return true
  }

  const next_char = params.dir_path[params.workspace_root.length]
  return next_char === '/' || next_char === '\\' || next_char === path.sep
}

export function* walk_ancestors(params: {
  target_path: string
  workspace_root: string
}): Generator<string> {
  let dir_path = path.dirname(params.target_path)
  while (is_within_root({ dir_path, workspace_root: params.workspace_root })) {
    yield dir_path
    const next_dir_path = path.dirname(dir_path)
    if (next_dir_path === dir_path) break
    dir_path = next_dir_path
  }
}
