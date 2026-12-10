import * as path from 'path'

export function* walk_ancestors(
  target_path: string,
  workspace_root: string
): Generator<string> {
  let dir_path = path.dirname(target_path)
  while (dir_path.startsWith(workspace_root)) {
    yield dir_path
    const next_dir_path = path.dirname(dir_path)
    if (next_dir_path === dir_path) break
    dir_path = next_dir_path
  }
}
