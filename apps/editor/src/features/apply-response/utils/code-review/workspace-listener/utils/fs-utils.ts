import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { normalize_path } from '@/utils/normalize-path'
import { is_binary_file } from '@/utils/is-binary'
import { remove_directory_if_empty } from '../../../file-operations'

export const MAX_EXTERNAL_FILE_BYTES = 5 * 1024 * 1024
export const INTERNAL_WRITE_IGNORE_MS = 1500

export type TextFileReadResult =
  | { status: 'ok'; content: string }
  | { status: 'skip' }
  | { status: 'missing' }

const realpath_native = (target_path: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    fs.realpath.native(target_path, (error, resolved) => {
      if (error) {
        reject(error)
      } else {
        resolve(resolved)
      }
    })
  })
}

export const path_exists_with_exact_case = async (
  abs_path: string,
  workspace_root: string
): Promise<boolean> => {
  let stat: fs.Stats
  try {
    stat = await fs.promises.lstat(abs_path)
  } catch {
    return false
  }
  if (
    stat.isSymbolicLink() ||
    (process.platform !== 'darwin' && process.platform !== 'win32')
  ) {
    return true
  }
  try {
    const [real_root, real_path] = await Promise.all([
      realpath_native(workspace_root),
      realpath_native(abs_path)
    ])
    const expected_rel = normalize_path(path.relative(workspace_root, abs_path))
    const actual_rel = normalize_path(path.relative(real_root, real_path))
    if (expected_rel.toLowerCase() !== actual_rel.toLowerCase()) {
      return true
    }
    return expected_rel === actual_rel
  } catch {
    return true
  }
}

export const collect_directory_files = async (params: {
  root_dir: string
  should_skip_dir: (dir_abs_path: string) => boolean
  is_cancelled: () => boolean
}): Promise<string[]> => {
  const files: string[] = []
  const walk = async (current_dir: string) => {
    if (params.is_cancelled() || params.should_skip_dir(current_dir)) {
      return
    }
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(current_dir, {
        withFileTypes: true
      })
    } catch {
      return
    }
    for (const entry of entries) {
      if (params.is_cancelled()) return
      if (entry.isSymbolicLink()) continue
      if (entry.name === '.git' || entry.name === 'node_modules') continue
      const full_path = path.join(current_dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full_path)
      } else if (entry.isFile()) {
        files.push(full_path)
      }
    }
  }
  await walk(params.root_dir)
  return files
}

export const collect_workspace_directory_files = async (params: {
  root_dir: string
  workspace_root: string
  should_ignore_path: (
    abs_path: string,
    relative_path: string,
    workspace_root: string,
    is_directory?: boolean
  ) => boolean
  is_cancelled: () => boolean
}): Promise<string[]> => {
  return collect_directory_files({
    root_dir: params.root_dir,
    is_cancelled: params.is_cancelled,
    should_skip_dir: (dir_path) => {
      const rel = normalize_path(path.relative(params.workspace_root, dir_path))
      return params.should_ignore_path(
        dir_path,
        rel,
        params.workspace_root,
        true
      )
    }
  })
}

export const read_disk_text_file = async (
  file_path: string,
  options?: { check_extension?: boolean }
): Promise<TextFileReadResult> => {
  let stat: fs.Stats
  try {
    stat = await fs.promises.lstat(file_path)
  } catch {
    return { status: 'missing' }
  }
  if (!stat.isFile() || stat.size > MAX_EXTERNAL_FILE_BYTES) {
    return { status: 'skip' }
  }
  let buffer: Buffer
  try {
    buffer = await fs.promises.readFile(file_path)
  } catch {
    return { status: 'missing' }
  }
  if (
    options?.check_extension === false
      ? is_binary_file('', buffer)
      : is_binary_file(file_path, buffer)
  ) {
    return { status: 'skip' }
  }
  return { status: 'ok', content: buffer.toString('utf8') }
}

export const read_file_text_preferring_open_doc = async (
  file_path: string,
  options?: { check_extension?: boolean }
): Promise<TextFileReadResult> => {
  const open_doc = vscode.workspace.textDocuments.find(
    (d) => d.uri.fsPath === file_path
  )
  if (open_doc) {
    return { status: 'ok', content: open_doc.getText() }
  }
  return read_disk_text_file(file_path, options)
}

export const write_file_content = async (
  file_path: string,
  content: string
): Promise<void> => {
  await fs.promises.mkdir(path.dirname(file_path), {
    recursive: true
  })
  await vscode.workspace.fs.writeFile(
    vscode.Uri.file(file_path),
    new Uint8Array(Buffer.from(content, 'utf8'))
  )
}

export const delete_file_and_prune_dirs = async (
  file_path: string,
  workspace_root: string
): Promise<void> => {
  try {
    if (fs.existsSync(file_path)) {
      await vscode.workspace.fs.delete(vscode.Uri.file(file_path))
      await remove_directory_if_empty({
        dir_path: path.dirname(file_path),
        workspace_root
      })
    }
  } catch {
    // Ignore
  }
}
