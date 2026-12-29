import * as fs from 'fs'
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
  read_disk_text_file,
  read_file_text_preferring_open_doc
} from '../utils/fs-utils'

export const enqueue_create_single_file = (
  ctx: WorkspaceListenerContext,
  uri: vscode.Uri,
  options?: { allow_overwrite_existing?: boolean }
): Promise<void> => {
  if (
    ctx.is_disposed() ||
    ctx.is_syncing_from_sandbox() ||
    uri.scheme !== 'file'
  ) {
    return Promise.resolve()
  }

  const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
  if (!workspace_folder) return Promise.resolve()

  const file_path = uri.fsPath
  const relative_path = normalize_path(
    vscode.workspace.asRelativePath(uri, false)
  )

  if (
    ctx.should_ignore_path(
      file_path,
      relative_path,
      workspace_folder.uri.fsPath
    ) ||
    is_binary_file(file_path)
  ) {
    return Promise.resolve()
  }

  return ctx.queue.enqueue_path_event(file_path, async () => {
    if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return

    const existing = ctx.state.find_prepared_file_by_path(file_path)

    if (existing) {
      if (
        existing.reviewable_file.is_checked &&
        existing.reviewable_file.file_state !== 'deleted' &&
        !options?.allow_overwrite_existing
      ) {
        return
      }
      const read_result = options?.allow_overwrite_existing
        ? await read_file_text_preferring_open_doc(file_path)
        : await read_disk_text_file(file_path)
      if (
        read_result.status !== 'ok' ||
        ctx.is_disposed() ||
        ctx.is_syncing_from_sandbox()
      ) {
        return
      }
      const new_content = read_result.content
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

    let original_content = ''
    let is_new = true
    if (ctx.git_baseline.has_git_repo(workspace_folder.uri.fsPath)) {
      const baseline = await ctx.git_baseline.get_file_state(
        file_path,
        workspace_folder,
        relative_path
      )
      if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
      if (!baseline || baseline.is_binary) {
        return
      }
      original_content = baseline.content
      is_new = !baseline.exists
    }

    const read_result = options?.allow_overwrite_existing
      ? await read_file_text_preferring_open_doc(file_path)
      : await read_disk_text_file(file_path)
    if (
      read_result.status !== 'ok' ||
      ctx.is_disposed() ||
      ctx.is_syncing_from_sandbox()
    ) {
      return
    }
    const new_content = read_result.content
    const file_state = is_new ? 'new' : undefined

    const original_state: OriginalFileState = {
      file_path: relative_path,
      content: original_content,
      file_state,
      workspace_name: workspace_folder.name,
      is_added_in_code_review: true
    }

    const prepared_file = build_prepared_file({
      file_path: relative_path,
      workspace_name: workspace_folder.name,
      sanitized_path: file_path,
      original_content,
      new_content,
      file_state,
      file_exists: !is_new,
      is_added_in_code_review: true
    })

    ctx.state.add_tracked_file({ prepared_file, original_state })
  })
}

export const register_file_create_listener = (
  ctx: WorkspaceListenerContext
): vscode.Disposable => {
  return vscode.workspace.onDidCreateFiles(async (event) => {
    if (ctx.is_syncing_from_sandbox()) return
    for (const uri of event.files) {
      if (uri.scheme !== 'file') continue

      const workspace_folder = vscode.workspace.getWorkspaceFolder(uri)
      if (!workspace_folder) continue

      let stat: fs.Stats
      try {
        stat = await fs.promises.lstat(uri.fsPath)
      } catch {
        continue
      }
      if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return

      if (stat.isDirectory()) {
        const relative_dir = normalize_path(
          vscode.workspace.asRelativePath(uri, false)
        )
        if (
          ctx.should_ignore_path(
            uri.fsPath,
            relative_dir,
            workspace_folder.uri.fsPath,
            true
          )
        ) {
          continue
        }
        const dir_files = await collect_workspace_directory_files({
          root_dir: uri.fsPath,
          workspace_root: workspace_folder.uri.fsPath,
          should_ignore_path: ctx.should_ignore_path,
          is_cancelled: ctx.is_disposed
        })
        if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
        await run_with_concurrency(
          dir_files,
          DIRECTORY_CONCURRENCY,
          async (file_path) => {
            await enqueue_create_single_file(ctx, vscode.Uri.file(file_path))
          }
        )
      } else if (stat.isFile()) {
        await enqueue_create_single_file(ctx, uri)
      }
    }
  })
}
