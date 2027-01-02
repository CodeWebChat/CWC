import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { normalize_path } from '@/utils/normalize-path'
import { is_binary_file } from '@/utils/is-binary'
import { get_diff_stats } from '../../diff-utils'
import { build_prepared_file } from '../code-review-state'
import { WorkspaceListenerContext } from '../types'
import {
  DIRECTORY_CONCURRENCY,
  run_with_concurrency
} from '../utils/concurrency'
import {
  collect_workspace_directory_files,
  path_exists_with_exact_case,
  read_disk_text_file
} from '../utils/fs-utils'

const handle_external_file_change = (
  ctx: WorkspaceListenerContext,
  uri: vscode.Uri
): Promise<void> => {
  if (
    ctx.is_disposed() ||
    ctx.is_syncing_from_sandbox() ||
    uri.scheme !== 'file'
  ) {
    return Promise.resolve()
  }
  const abs_path = uri.fsPath
  if (ctx.is_recent_internal_write(abs_path)) return Promise.resolve()

  const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
  if (!workspace_folder) return Promise.resolve()

  const relative_path = normalize_path(
    vscode.workspace.asRelativePath(uri, false)
  )
  if (
    ctx.should_ignore_path(abs_path, relative_path, workspace_folder.uri.fsPath)
  ) {
    return Promise.resolve()
  }
  if (is_binary_file(abs_path)) return Promise.resolve()

  return ctx.queue.enqueue_path_event(abs_path, async () => {
    if (
      ctx.is_disposed() ||
      ctx.is_syncing_from_sandbox() ||
      ctx.is_recent_internal_write(abs_path)
    ) {
      return
    }

    const read_result = await read_disk_text_file(abs_path)
    if (
      read_result.status !== 'ok' ||
      ctx.is_disposed() ||
      ctx.is_syncing_from_sandbox()
    ) {
      return
    }

    const new_content = read_result.content
    const existing = ctx.state.find_prepared_file_by_path(abs_path)

    if (existing) {
      if (
        !existing.reviewable_file.is_checked &&
        new_content === existing.original_content
      ) {
        return
      }

      const prev_is_checked = existing.reviewable_file.is_checked
      const prev_file_state = existing.reviewable_file.file_state
      if (existing.reviewable_file.file_state === 'deleted') {
        existing.reviewable_file.file_state = existing.file_exists
          ? undefined
          : 'new'
      }

      const diff_stats = get_diff_stats({
        original_content: existing.original_content,
        new_content
      })

      if (
        prev_is_checked &&
        prev_file_state === existing.reviewable_file.file_state &&
        existing.reviewable_file.lines_added === diff_stats.lines_added &&
        existing.reviewable_file.lines_removed === diff_stats.lines_removed &&
        existing.reviewable_file.content === new_content
      ) {
        return
      }

      if (!existing.reviewable_file.is_checked) {
        existing.reviewable_file.is_checked = true
        existing.content_to_restore = undefined
      }

      existing.reviewable_file.lines_added = diff_stats.lines_added
      existing.reviewable_file.lines_removed = diff_stats.lines_removed
      existing.reviewable_file.content = new_content

      ctx.state.sync_or_remove_file(existing.reviewable_file)
      return
    }

    const baseline = await ctx.git_baseline.get_file_state(
      abs_path,
      workspace_folder,
      relative_path
    )
    if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
    if (!baseline || baseline.is_binary) return

    const original_content = baseline.content
    const is_new = !baseline.exists

    const prepared_file = build_prepared_file({
      file_path: relative_path,
      workspace_name: workspace_folder.name,
      sanitized_path: abs_path,
      original_content,
      new_content,
      file_state: is_new ? 'new' : undefined,
      file_exists: !is_new,
      is_added_in_code_review: true
    })

    if (
      prepared_file.reviewable_file.lines_added === 0 &&
      prepared_file.reviewable_file.lines_removed === 0
    ) {
      return
    }

    const original_state: OriginalFileState = {
      file_path: relative_path,
      content: original_content,
      file_state: is_new ? 'new' : undefined,
      workspace_name: workspace_folder.name,
      is_added_in_code_review: true
    }

    ctx.state.add_tracked_file({
      prepared_file,
      original_state,
      skip_unmodified_check: true
    })
  })
}

const handle_external_file_create = (
  ctx: WorkspaceListenerContext,
  uri: vscode.Uri
) => {
  if (
    ctx.is_disposed() ||
    ctx.is_syncing_from_sandbox() ||
    uri.scheme !== 'file'
  ) {
    return
  }
  const abs_path = uri.fsPath
  if (ctx.is_recent_internal_write(abs_path)) return

  const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
  if (!workspace_folder) return

  return (async () => {
    let stat: fs.Stats
    try {
      stat = await fs.promises.lstat(abs_path)
    } catch {
      return
    }
    if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return

    if (stat.isDirectory()) {
      const relative_dir = normalize_path(
        vscode.workspace.asRelativePath(uri, false)
      )
      if (
        ctx.should_ignore_path(
          abs_path,
          relative_dir,
          workspace_folder.uri.fsPath,
          true
        )
      ) {
        return
      }
      const dir_files = await collect_workspace_directory_files({
        root_dir: abs_path,
        workspace_root: workspace_folder.uri.fsPath,
        should_ignore_path: ctx.should_ignore_path,
        is_cancelled: ctx.is_disposed
      })
      if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
      await run_with_concurrency(
        dir_files,
        DIRECTORY_CONCURRENCY,
        async (file_path) => {
          await handle_external_file_change(ctx, vscode.Uri.file(file_path))
        }
      )
      return
    }

    if (stat.isFile()) {
      await handle_external_file_change(ctx, uri)
    }
  })()
}

const enqueue_delete_single_file = (
  ctx: WorkspaceListenerContext,
  uri: vscode.Uri
): Promise<void> => {
  if (
    ctx.is_disposed() ||
    ctx.is_syncing_from_sandbox() ||
    uri.scheme !== 'file'
  ) {
    return Promise.resolve()
  }
  const abs_path = uri.fsPath
  if (ctx.is_recent_internal_write(abs_path)) return Promise.resolve()

  const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
  if (!workspace_folder) return Promise.resolve()

  const relative_path = normalize_path(
    vscode.workspace.asRelativePath(uri, false)
  )
  if (
    ctx.should_ignore_path(abs_path, relative_path, workspace_folder.uri.fsPath)
  ) {
    return Promise.resolve()
  }
  if (is_binary_file(abs_path)) return Promise.resolve()

  return ctx.queue.enqueue_path_event(abs_path, async () => {
    if (
      ctx.is_disposed() ||
      ctx.is_syncing_from_sandbox() ||
      ctx.is_recent_internal_write(abs_path)
    ) {
      return
    }
    if (
      await path_exists_with_exact_case(abs_path, workspace_folder.uri.fsPath)
    ) {
      return
    }

    const existing = ctx.state.find_prepared_file_by_path(abs_path)

    if (existing) {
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
      abs_path,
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
      sanitized_path: abs_path,
      original_content,
      require_non_empty_diff: true
    })
  })
}

const handle_external_file_delete = (
  ctx: WorkspaceListenerContext,
  uri: vscode.Uri
) => {
  if (
    ctx.is_disposed() ||
    ctx.is_syncing_from_sandbox() ||
    uri.scheme !== 'file'
  ) {
    return
  }
  const abs_path = uri.fsPath
  if (ctx.is_recent_internal_write(abs_path)) return

  const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
  if (!workspace_folder) return

  const relative_path = normalize_path(
    vscode.workspace.asRelativePath(uri, false)
  )
  if (relative_path === '.git' || relative_path.startsWith('.git/')) {
    return
  }
  if (
    ctx.params.is_from_code_review_command &&
    !ctx.git_baseline.has_git_repo(workspace_folder.uri.fsPath)
  ) {
    return
  }

  return (async () => {
    if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return

    const prefix = abs_path + path.sep
    const child_paths = new Set<string>()

    for (const pf of ctx.params.prepared_files) {
      if (pf.sanitized_path.startsWith(prefix)) {
        child_paths.add(pf.sanitized_path)
      }
    }
    for (const cached_path of ctx.git_baseline.get_uncommitted_children(
      prefix
    )) {
      child_paths.add(cached_path)
    }
    for (const cached_path of ctx.deleted_files_content_cache.keys()) {
      if (cached_path.startsWith(prefix)) {
        child_paths.add(cached_path)
      }
    }

    const is_known_single_file =
      ctx.state.has_prepared_file_at_path(abs_path) ||
      ctx.git_baseline.has_baseline_uncommitted_content(abs_path) ||
      ctx.deleted_files_content_cache.has(abs_path)

    if (
      !is_known_single_file &&
      !is_binary_file(abs_path) &&
      ctx.git_baseline.has_git_repo(workspace_folder.uri.fsPath) &&
      !ctx.should_ignore_path(
        abs_path,
        relative_path,
        workspace_folder.uri.fsPath,
        true
      )
    ) {
      const git_children = await ctx.git_baseline.list_head_directory_files(
        relative_path,
        workspace_folder.uri.fsPath
      )
      if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
      for (const rel_child of git_children) {
        child_paths.add(
          vscode.Uri.file(path.join(workspace_folder.uri.fsPath, rel_child))
            .fsPath
        )
      }
    }

    if (child_paths.size > 0) {
      await run_with_concurrency(
        Array.from(child_paths),
        DIRECTORY_CONCURRENCY,
        async (child_abs_path) => {
          await enqueue_delete_single_file(ctx, vscode.Uri.file(child_abs_path))
        }
      )
      return
    }

    await enqueue_delete_single_file(ctx, uri)
  })()
}

export const replay_path_change = (
  ctx: WorkspaceListenerContext,
  uri: vscode.Uri
) => {
  if (fs.existsSync(uri.fsPath)) {
    return handle_external_file_create(ctx, uri)
  }
  return handle_external_file_delete(ctx, uri)
}

export const register_fs_watcher_listeners = (
  ctx: WorkspaceListenerContext
): vscode.Disposable[] => {
  const fs_watcher = vscode.workspace.createFileSystemWatcher('**/*')
  const fs_create_listener = fs_watcher.onDidCreate((uri) =>
    handle_external_file_create(ctx, uri)
  )
  const fs_change_listener = fs_watcher.onDidChange((uri) =>
    handle_external_file_change(ctx, uri)
  )
  const fs_delete_listener = fs_watcher.onDidDelete((uri) =>
    handle_external_file_delete(ctx, uri)
  )

  return [
    fs_create_listener,
    fs_change_listener,
    fs_delete_listener,
    fs_watcher
  ]
}
