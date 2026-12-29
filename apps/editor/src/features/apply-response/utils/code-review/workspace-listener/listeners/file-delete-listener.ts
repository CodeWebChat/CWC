import * as path from 'path'
import * as vscode from 'vscode'
import { normalize_path } from '@/utils/normalize-path'
import { is_binary_file } from '@/utils/is-binary'
import { WorkspaceListenerContext } from '../types'
import { MAX_EXTERNAL_FILE_BYTES } from '../utils/fs-utils'

const register_will_delete_listener = (
  ctx: WorkspaceListenerContext
): vscode.Disposable => {
  return vscode.workspace.onWillDeleteFiles((event) => {
    const promise = (async () => {
      const process_uri = async (uri: vscode.Uri) => {
        try {
          const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
          if (!workspace_folder) return

          const stat = await vscode.workspace.fs.stat(uri)
          if ((stat.type & vscode.FileType.SymbolicLink) !== 0) {
            return
          }
          const is_directory = (stat.type & vscode.FileType.Directory) !== 0
          const relative_path = normalize_path(
            vscode.workspace.asRelativePath(uri, false)
          )
          if (
            ctx.should_ignore_path(
              uri.fsPath,
              relative_path,
              workspace_folder.uri.fsPath,
              is_directory
            )
          ) {
            return
          }

          if (is_directory) {
            const entries = await vscode.workspace.fs.readDirectory(uri)
            for (const [name] of entries) {
              if (name === '.git' || name === 'node_modules') continue
              await process_uri(vscode.Uri.joinPath(uri, name))
            }
          } else {
            if (
              is_binary_file(uri.fsPath) ||
              stat.size > MAX_EXTERNAL_FILE_BYTES
            ) {
              return
            }
            const content_bytes = await vscode.workspace.fs.readFile(uri)
            if (is_binary_file(uri.fsPath, content_bytes)) {
              return
            }
            const content = Buffer.from(content_bytes).toString('utf8')
            ctx.deleted_files_content_cache.set(uri.fsPath, content)
          }
        } catch {
          // Ignore
        }
      }

      for (const uri of event.files) {
        if (uri.scheme !== 'file') continue
        await process_uri(uri)
      }
    })()
    event.waitUntil(promise)
  })
}

const register_did_delete_listener = (
  ctx: WorkspaceListenerContext
): vscode.Disposable => {
  return vscode.workspace.onDidDeleteFiles((event) => {
    if (ctx.is_syncing_from_sandbox()) return
    const uris_to_process: vscode.Uri[] = []

    for (const uri of event.files) {
      if (uri.scheme !== 'file') continue

      let found_in_cache = false
      if (ctx.deleted_files_content_cache.has(uri.fsPath)) {
        uris_to_process.push(uri)
        found_in_cache = true
      }

      const prefix = uri.fsPath + path.sep
      for (const cached_path of ctx.deleted_files_content_cache.keys()) {
        if (cached_path.startsWith(prefix)) {
          uris_to_process.push(vscode.Uri.file(cached_path))
          found_in_cache = true
        }
      }
      for (const pf of ctx.params.prepared_files) {
        if (pf.sanitized_path.startsWith(prefix)) {
          uris_to_process.push(vscode.Uri.file(pf.sanitized_path))
          found_in_cache = true
        }
      }

      if (!found_in_cache) {
        uris_to_process.push(uri)
      }
    }

    const unique_uris = Array.from(
      new Set(uris_to_process.map((u) => u.fsPath))
    ).map((p) => vscode.Uri.file(p))

    for (const uri of unique_uris) {
      const deleted_file_path = uri.fsPath
      const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
      if (!workspace_folder) continue

      const relative_path = normalize_path(
        vscode.workspace.asRelativePath(uri, false)
      )

      if (
        ctx.should_ignore_path(
          deleted_file_path,
          relative_path,
          workspace_folder.uri.fsPath
        ) ||
        is_binary_file(deleted_file_path)
      ) {
        ctx.deleted_files_content_cache.delete(deleted_file_path)
        continue
      }

      void ctx.queue.enqueue_path_event(deleted_file_path, async () => {
        if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return

        const existing = ctx.state.find_prepared_file_by_path(deleted_file_path)

        if (existing) {
          ctx.deleted_files_content_cache.delete(deleted_file_path)
          if (
            !existing.reviewable_file.is_checked &&
            existing.reviewable_file.file_state === 'new'
          ) {
            return
          }
          ctx.state.mark_existing_file_deleted(existing)
          return
        }

        const original_content = await ctx.resolve_deleted_original_content({
          abs_path: deleted_file_path,
          workspace_folder,
          relative_path
        })
        if (
          original_content === undefined ||
          ctx.is_disposed() ||
          ctx.is_syncing_from_sandbox()
        ) {
          return
        }

        ctx.state.add_deleted_file_entry({
          file_path: relative_path,
          workspace_name: workspace_folder.name,
          sanitized_path: deleted_file_path,
          original_content
        })
      })
    }
  })
}

export const register_file_delete_listeners = (
  ctx: WorkspaceListenerContext
): vscode.Disposable[] => {
  return [register_will_delete_listener(ctx), register_did_delete_listener(ctx)]
}
