import * as vscode from 'vscode'
import * as fs from 'fs'
import * as path from 'path'
import { SandboxFileChange } from '@/features/apply-response/utils/code-review/workspace-listener'
import { get_all_files } from './generate-diff-markdown'

const split_sandbox_rel_path = (
  unix_rel_path: string
): { file_path: string; workspace_name?: string; workspace_fs_path?: string } => {
  const workspace_folders = vscode.workspace.workspaceFolders || []
  if (workspace_folders.length <= 1) {
    return {
      file_path: unix_rel_path,
      workspace_fs_path: workspace_folders[0]
        ? path.join(workspace_folders[0].uri.fsPath, unix_rel_path)
        : undefined
    }
  }

  const parts = unix_rel_path.split('/')
  const ws_name = parts[0]
  const folder = workspace_folders.find((f) => f.name === ws_name)
  if (folder) {
    const rel_path = parts.slice(1).join('/')
    return {
      file_path: rel_path,
      workspace_name: folder.name,
      workspace_fs_path: path.join(folder.uri.fsPath, rel_path)
    }
  }

  return {
    file_path: unix_rel_path,
    workspace_fs_path: path.join(workspace_folders[0].uri.fsPath, unix_rel_path)
  }
}

export const compute_sandbox_changes = async (
  sandbox_dir: string,
  file_mappings: Map<string, { original: string; dest_rel: string }>
): Promise<SandboxFileChange[]> => {
  const changes: SandboxFileChange[] = []
  const temp_files = await get_all_files(sandbox_dir)

  for (const temp_file of temp_files) {
    const rel_path = path.relative(sandbox_dir, temp_file)
    const unix_rel_path = rel_path.replace(/\\/g, '/')
    const temp_file_resolved = path.resolve(temp_file)

    let mapping = file_mappings.get(temp_file)
    if (!mapping) {
      for (const [dest_path, map] of file_mappings.entries()) {
        if (path.resolve(dest_path) === temp_file_resolved) {
          mapping = map
          break
        }
      }
    }

    let new_content: string
    try {
      new_content = await fs.promises.readFile(temp_file, 'utf-8')
    } catch {
      continue
    }

    const { file_path, workspace_name } = split_sandbox_rel_path(unix_rel_path)

    if (mapping) {
      const original_content = await fs.promises
        .readFile(mapping.original, 'utf-8')
        .catch(() => '')
      if (original_content !== new_content) {
        changes.push({
          file_path,
          workspace_name,
          content: new_content
        })
      }
    } else {
      changes.push({
        file_path,
        workspace_name,
        content: new_content,
        file_state: 'new'
      })
    }
  }

  for (const [dest_path, mapping] of file_mappings.entries()) {
    const normalized_dest = path.resolve(dest_path)
    const is_kept = temp_files.some((t) => path.resolve(t) === normalized_dest)
    if (!is_kept) {
      const { file_path, workspace_name } = split_sandbox_rel_path(
        mapping.dest_rel
      )
      changes.push({
        file_path,
        workspace_name,
        content: '',
        file_state: 'deleted'
      })
    }
  }

  return changes
}

export const refresh_sandbox_baseline = async (
  sandbox_dir: string,
  file_mappings: Map<string, { original: string; dest_rel: string }>
) => {
  const temp_files = await get_all_files(sandbox_dir).catch(() => [])
  const all_rel_paths = new Set<string>()

  for (const mapping of file_mappings.values()) {
    all_rel_paths.add(mapping.dest_rel)
  }
  for (const temp_file of temp_files) {
    all_rel_paths.add(path.relative(sandbox_dir, temp_file).replace(/\\/g, '/'))
  }

  file_mappings.clear()
  const updated_files: string[] = []

  for (const unix_rel_path of all_rel_paths) {
    const { workspace_fs_path } = split_sandbox_rel_path(unix_rel_path)
    const rel_segments = unix_rel_path.split('/')
    const sandbox_file_path = path.join(sandbox_dir, ...rel_segments)
    const original_backup_path = path.join(
      sandbox_dir,
      '.cwc',
      'originals',
      ...rel_segments
    )

    if (workspace_fs_path && fs.existsSync(workspace_fs_path)) {
      await fs.promises.mkdir(path.dirname(original_backup_path), {
        recursive: true
      })
      await fs.promises.copyFile(workspace_fs_path, original_backup_path)
      file_mappings.set(sandbox_file_path, {
        original: original_backup_path,
        dest_rel: unix_rel_path
      })
      updated_files.push(unix_rel_path)
    } else {
      await fs.promises.rm(original_backup_path, { force: true }).catch(() => {})
    }
  }

  try {
    const metadata_path = path.join(sandbox_dir, '.cwc', 'metadata.json')
    const metadata_content = await fs.promises.readFile(metadata_path, 'utf-8')
    const metadata = JSON.parse(metadata_content)
    metadata.files = updated_files
    await fs.promises.writeFile(
      metadata_path,
      JSON.stringify(metadata),
      'utf-8'
    )
  } catch {
    // Ignore
  }
}
