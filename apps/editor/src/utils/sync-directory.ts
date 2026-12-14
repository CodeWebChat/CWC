import * as path from 'path'
import * as vscode from 'vscode'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'

const count_non_excluded_in_directory = async (params: {
  dir_uri: vscode.Uri
  root_path: string
  workspace_provider: WorkspaceProvider
}): Promise<number> => {
  let count = 0
  const entries = await vscode.workspace.fs.readDirectory(params.dir_uri)

  for (const [name, type] of entries) {
    const child_uri = vscode.Uri.joinPath(params.dir_uri, name)
    const workspace_root =
      params.workspace_provider.get_workspace_root_for_file(child_uri.fsPath) ||
      params.root_path
    const relative_path = path.relative(workspace_root, child_uri.fsPath)
    const is_symlink = (type & vscode.FileType.SymbolicLink) !== 0
    const is_directory = !is_symlink && (type & vscode.FileType.Directory) !== 0

    if (
      params.workspace_provider.is_excluded({
        relative_path: is_directory ? `${relative_path}/` : relative_path,
        workspace_root
      }) ||
      params.workspace_provider.is_ignored_by_patterns({
        file_path: child_uri.fsPath,
        is_directory
      })
    ) {
      continue
    }

    if (is_directory) {
      count += await count_non_excluded_in_directory({
        ...params,
        dir_uri: child_uri
      })
    } else {
      count++
    }
  }

  return count
}

const delete_non_excluded_in_directory = async (params: {
  dir_uri: vscode.Uri
  root_path: string
  workspace_provider: WorkspaceProvider
  progress?: vscode.Progress<{ message?: string; increment?: number }>
  _increment?: number
}): Promise<boolean> => {
  const entries = await vscode.workspace.fs.readDirectory(params.dir_uri)
  let deleted_any = false

  for (const [name, type] of entries) {
    const child_uri = vscode.Uri.joinPath(params.dir_uri, name)
    const workspace_root =
      params.workspace_provider.get_workspace_root_for_file(child_uri.fsPath) ||
      params.root_path
    const relative_path = path.relative(workspace_root, child_uri.fsPath)
    const is_symlink = (type & vscode.FileType.SymbolicLink) !== 0
    const is_directory = !is_symlink && (type & vscode.FileType.Directory) !== 0

    if (
      params.workspace_provider.is_excluded({
        relative_path: is_directory ? `${relative_path}/` : relative_path,
        workspace_root
      }) ||
      params.workspace_provider.is_ignored_by_patterns({
        file_path: child_uri.fsPath,
        is_directory
      })
    ) {
      continue
    }

    if (is_directory) {
      const child_deleted = await delete_non_excluded_in_directory({
        ...params,
        dir_uri: child_uri
      })
      if (child_deleted) {
        deleted_any = true
      }
    } else {
      await vscode.workspace.fs.delete(child_uri, { recursive: true })
      deleted_any = true
      if (params.progress && params._increment) {
        params.progress.report({ increment: params._increment })
      }
    }
  }

  const workspace_root =
    params.workspace_provider.get_workspace_root_for_file(
      params.dir_uri.fsPath
    ) || params.root_path
  const relative_path = path.relative(workspace_root, params.dir_uri.fsPath)
  const remaining = await vscode.workspace.fs.readDirectory(params.dir_uri)
  if (
    remaining.length === 0 &&
    (deleted_any ||
      !params.workspace_provider.is_directory_excluded_when_empty({
        relative_path,
        workspace_root
      }))
  ) {
    await vscode.workspace.fs.delete(params.dir_uri, { recursive: false })
    return true
  }

  return deleted_any
}

const count_sync_operations = async (params: {
  source_dir: vscode.Uri
  dest_dir: vscode.Uri
  root_path: string
  workspace_provider: WorkspaceProvider
}): Promise<number> => {
  let count = 0

  try {
    await vscode.workspace.fs.stat(params.dest_dir)
  } catch {
    return 1
  }

  const dest_entries = await vscode.workspace.fs.readDirectory(params.dest_dir)
  const source_entries = await vscode.workspace.fs.readDirectory(
    params.source_dir
  )
  const source_map = new Map(source_entries)

  for (const [name, type] of dest_entries) {
    if (!source_map.has(name)) {
      const dest_uri = vscode.Uri.joinPath(params.dest_dir, name)
      const workspace_root =
        params.workspace_provider.get_workspace_root_for_file(
          dest_uri.fsPath
        ) || params.root_path
      const relative_path = path.relative(workspace_root, dest_uri.fsPath)
      const is_symlink = (type & vscode.FileType.SymbolicLink) !== 0
      const is_directory =
        !is_symlink && (type & vscode.FileType.Directory) !== 0

      if (
        params.workspace_provider.is_excluded({
          relative_path: is_directory ? `${relative_path}/` : relative_path,
          workspace_root
        }) ||
        params.workspace_provider.is_ignored_by_patterns({
          file_path: dest_uri.fsPath,
          is_directory
        })
      ) {
        continue
      }
      if (is_directory) {
        count += await count_non_excluded_in_directory({
          dir_uri: dest_uri,
          root_path: params.root_path,
          workspace_provider: params.workspace_provider
        })
      } else {
        count++
      }
    }
  }

  for (const [name, type] of source_entries) {
    const source_uri = vscode.Uri.joinPath(params.source_dir, name)
    const dest_uri = vscode.Uri.joinPath(params.dest_dir, name)

    let dest_stat: vscode.FileStat | undefined
    try {
      dest_stat = await vscode.workspace.fs.stat(dest_uri)
    } catch {
      // Ignore
    }

    if (type === vscode.FileType.Directory) {
      if (dest_stat?.type === vscode.FileType.Directory) {
        count += await count_sync_operations({
          ...params,
          source_dir: source_uri,
          dest_dir: dest_uri
        })
      } else {
        count++
      }
    } else if (type === vscode.FileType.File) {
      count++
    }
  }

  return count
}

export const sync_directory = async (params: {
  source_dir: vscode.Uri
  dest_dir: vscode.Uri
  root_path: string
  workspace_provider: WorkspaceProvider
  progress?: vscode.Progress<{ message?: string; increment?: number }>
  _increment?: number
}) => {
  let dest_entries: [string, vscode.FileType][]
  try {
    dest_entries = await vscode.workspace.fs.readDirectory(params.dest_dir)
  } catch {
    await vscode.workspace.fs.copy(params.source_dir, params.dest_dir, {
      overwrite: true
    })
    if (params.progress && params._increment) {
      params.progress.report({ increment: params._increment })
    }
    return
  }

  const source_entries = await vscode.workspace.fs.readDirectory(
    params.source_dir
  )
  const source_map = new Map(source_entries)

  if (params.progress && params._increment === undefined) {
    const total_ops = await count_sync_operations(params)
    if (total_ops > 0) {
      params = { ...params, _increment: 100 / total_ops }
    } else {
      params = { ...params, _increment: 0 }
    }
  }

  for (const [name, type] of dest_entries) {
    if (!source_map.has(name)) {
      const dest_uri = vscode.Uri.joinPath(params.dest_dir, name)
      const workspace_root =
        params.workspace_provider.get_workspace_root_for_file(
          dest_uri.fsPath
        ) || params.root_path
      const relative_path = path.relative(workspace_root, dest_uri.fsPath)
      const is_symlink = (type & vscode.FileType.SymbolicLink) !== 0
      const is_directory =
        !is_symlink && (type & vscode.FileType.Directory) !== 0

      if (
        params.workspace_provider.is_excluded({
          relative_path: is_directory ? `${relative_path}/` : relative_path,
          workspace_root
        }) ||
        params.workspace_provider.is_ignored_by_patterns({
          file_path: dest_uri.fsPath,
          is_directory
        })
      ) {
        continue
      }

      if (is_directory) {
        await delete_non_excluded_in_directory({
          dir_uri: dest_uri,
          root_path: params.root_path,
          workspace_provider: params.workspace_provider,
          progress: params.progress,
          _increment: params._increment
        })
      } else {
        await vscode.workspace.fs.delete(dest_uri, { recursive: true })
        if (params.progress && params._increment) {
          params.progress.report({ increment: params._increment })
        }
      }
    }
  }

  for (const [name, type] of source_entries) {
    const source_uri = vscode.Uri.joinPath(params.source_dir, name)
    const dest_uri = vscode.Uri.joinPath(params.dest_dir, name)

    let dest_stat: vscode.FileStat | undefined
    try {
      dest_stat = await vscode.workspace.fs.stat(dest_uri)
    } catch {
      // Ignore
    }

    const source_stat = await vscode.workspace.fs.stat(source_uri)

    if (type === vscode.FileType.Directory) {
      if (dest_stat?.type === vscode.FileType.Directory) {
        await sync_directory({
          ...params,
          source_dir: source_uri,
          dest_dir: dest_uri,
          _increment: params._increment
        })
      } else {
        if (dest_stat) {
          await vscode.workspace.fs.delete(dest_uri, {
            recursive: true
          })
        }
        await vscode.workspace.fs.copy(source_uri, dest_uri, {
          overwrite: true
        })
        if (params.progress && params._increment) {
          params.progress.report({ increment: params._increment })
        }
      }
    } else if (type === vscode.FileType.File) {
      if (dest_stat?.type === vscode.FileType.File) {
        if (source_stat.mtime !== dest_stat.mtime) {
          await vscode.workspace.fs.copy(source_uri, dest_uri, {
            overwrite: true
          })
          if (params.progress && params._increment) {
            params.progress.report({ increment: params._increment })
          }
        }
      } else {
        if (dest_stat) {
          await vscode.workspace.fs.delete(dest_uri, {
            recursive: true
          })
        }
        await vscode.workspace.fs.copy(source_uri, dest_uri, {
          overwrite: true
        })
        if (params.progress && params._increment) {
          params.progress.report({ increment: params._increment })
        }
      }
    }
  }
}
