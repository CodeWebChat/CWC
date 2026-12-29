import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { normalize_path } from '@/utils/normalize-path'
import { is_binary_file } from '@/utils/is-binary'
import { CodeReviewFile, PreparedFile } from '../../types'
import { get_diff_stats } from '../../diff-utils'
import { create_temp_files_with_original_content } from '../../temp-file-manager'
import { code_review_document_provider } from '../../virtual-document-provider'
import { build_prepared_file, create_original_uri } from '../code-review-state'
import { WorkspaceListenerContext } from '../types'
import {
  DIRECTORY_CONCURRENCY,
  run_with_concurrency
} from '../utils/concurrency'
import {
  collect_directory_files,
  read_file_text_preferring_open_doc
} from '../utils/fs-utils'
import { enqueue_create_single_file } from './file-create-listener'

const preserve_orphaned_rename_restore_state = (params: {
  ctx: WorkspaceListenerContext
  removed_original_state?: OriginalFileState
  skip_path?: string
  skip_workspace_name?: string
}) => {
  const { ctx, removed_original_state, skip_path, skip_workspace_name } = params
  if (!removed_original_state?.file_path_to_restore) return

  const restore_path = removed_original_state.file_path_to_restore
  const restore_workspace_name =
    removed_original_state.restore_workspace_name ??
    removed_original_state.workspace_name

  if (
    skip_path !== undefined &&
    restore_path === skip_path &&
    restore_workspace_name === skip_workspace_name
  ) {
    return
  }

  const already_has_restore_os = ctx.params.original_states.some(
    (os) =>
      os.file_path === restore_path &&
      os.workspace_name === restore_workspace_name
  )
  if (!already_has_restore_os) {
    ctx.params.original_states.push({
      file_path: restore_path,
      content: removed_original_state.content,
      workspace_name: restore_workspace_name,
      is_added_in_code_review: removed_original_state.is_added_in_code_review,
      unstage_on_undo: removed_original_state.unstage_on_undo
    })
  }
}

const mark_renamed_entry_deleted = (
  ctx: WorkspaceListenerContext,
  existing: PreparedFile
) => {
  const old_path = existing.sanitized_path
  const previous_original_state = ctx.params.original_states.find(
    (os) =>
      os.file_path === existing.reviewable_file.file_path &&
      os.workspace_name === existing.reviewable_file.workspace_name
  )
  ctx.state.mark_existing_file_deleted(existing)
  if (!ctx.state.has_prepared_file_at_path(old_path)) {
    preserve_orphaned_rename_restore_state({
      ctx,
      removed_original_state: previous_original_state
    })
  }
}

const finalize_rename_pair = (params: {
  ctx: WorkspaceListenerContext
  created_file: CodeReviewFile
  deleted_file: CodeReviewFile
  rename_original_state: OriginalFileState
}) => {
  const { ctx, created_file, deleted_file, rename_original_state } = params
  if (
    ctx.state.check_and_remove_if_unmodified(
      created_file.file_path,
      created_file.workspace_name
    )
  ) {
    if (
      !ctx.state.check_and_remove_if_unmodified(
        deleted_file.file_path,
        deleted_file.workspace_name
      )
    ) {
      preserve_orphaned_rename_restore_state({
        ctx,
        removed_original_state: rename_original_state
      })
      ctx.state.notify_file_updated(deleted_file)
    }
    return
  }

  ctx.state.notify_file_updated(created_file)
  ctx.state.notify_file_updated(deleted_file)
}

const handle_rename_to_ignored_target = (params: {
  ctx: WorkspaceListenerContext
  old_uri: vscode.Uri
  new_uri: vscode.Uri
  old_workspace_folder?: vscode.WorkspaceFolder
  old_relative?: string
}): Promise<void> => {
  const { ctx, old_uri, new_uri, old_workspace_folder, old_relative } = params
  return ctx.queue.enqueue_paths_event(
    [old_uri.fsPath, new_uri.fsPath],
    async () => {
      if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
      if (!old_workspace_folder || !old_relative) return

      const existing = ctx.state.find_prepared_file_by_path(old_uri.fsPath)
      if (existing) {
        mark_renamed_entry_deleted(ctx, existing)
        return
      }

      const old_baseline = await ctx.git_baseline.get_file_state(
        old_uri.fsPath,
        old_workspace_folder,
        old_relative
      )
      if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
      if (old_baseline?.is_binary) return

      const old_in_git_repo = ctx.git_baseline.has_git_repo(
        old_workspace_folder.uri.fsPath
      )
      let original_content: string | undefined
      if (old_baseline) {
        if (!old_baseline.exists) return
        original_content = old_baseline.content
      } else if (!old_in_git_repo) {
        const read_result = await read_file_text_preferring_open_doc(
          new_uri.fsPath,
          { check_extension: false }
        )
        if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
        if (read_result.status !== 'ok') return
        original_content = read_result.content
      } else {
        return
      }

      ctx.state.add_deleted_file_entry({
        file_path: old_relative,
        workspace_name: old_workspace_folder.name,
        sanitized_path: old_uri.fsPath,
        original_content,
        require_non_empty_diff: true
      })
    }
  )
}

const handle_rename_onto_baseline_entry = async (params: {
  ctx: WorkspaceListenerContext
  old_uri: vscode.Uri
  old_workspace_folder: vscode.WorkspaceFolder
  old_relative: string
  new_workspace_folder: vscode.WorkspaceFolder
  new_relative: string
  new_content: string
  existing?: PreparedFile
  duplicate_at_new: PreparedFile
}): Promise<void> => {
  const {
    ctx,
    old_uri,
    old_workspace_folder,
    old_relative,
    new_workspace_folder,
    new_relative,
    new_content,
    existing,
    duplicate_at_new
  } = params

  duplicate_at_new.reviewable_file.is_checked = true
  duplicate_at_new.content_to_restore = undefined
  duplicate_at_new.reviewable_file.file_state = undefined
  duplicate_at_new.reviewable_file.content = new_content
  const restored_diff_stats = get_diff_stats({
    original_content: duplicate_at_new.original_content,
    new_content
  })
  duplicate_at_new.reviewable_file.lines_added = restored_diff_stats.lines_added
  duplicate_at_new.reviewable_file.lines_removed =
    restored_diff_stats.lines_removed

  const existing_new_os = ctx.params.original_states.find(
    (os) =>
      os.file_path === new_relative &&
      os.workspace_name === new_workspace_folder.name
  )

  if (existing) {
    const old_workspace_name = existing.reviewable_file.workspace_name
    const old_os_index = ctx.params.original_states.findIndex(
      (os) =>
        os.file_path === old_relative &&
        os.workspace_name === old_workspace_name
    )
    const previous_original_state =
      old_os_index !== -1 ? ctx.params.original_states[old_os_index] : undefined

    if (!existing_new_os) {
      ctx.params.original_states.push({
        file_path: new_relative,
        content: duplicate_at_new.original_content,
        workspace_name: new_workspace_folder.name,
        is_added_in_code_review:
          duplicate_at_new.reviewable_file.is_added_in_code_review,
        unstage_on_undo: previous_original_state?.unstage_on_undo
      })
    }

    if (!existing.file_exists) {
      ctx.state.remove_from_code_review(
        existing.reviewable_file.file_path,
        existing.reviewable_file.workspace_name
      )
      preserve_orphaned_rename_restore_state({
        ctx,
        removed_original_state: previous_original_state,
        skip_path: new_relative,
        skip_workspace_name: new_workspace_folder.name
      })
    } else {
      existing.reviewable_file.file_state = 'deleted'
      existing.reviewable_file.content = ''
      const old_diff_stats = get_diff_stats({
        original_content: existing.original_content,
        new_content: ''
      })
      existing.reviewable_file.lines_added = old_diff_stats.lines_added
      existing.reviewable_file.lines_removed = old_diff_stats.lines_removed
      if (previous_original_state) {
        previous_original_state.file_path_to_restore = undefined
        previous_original_state.restore_workspace_name = undefined
      }
      ctx.state.sync_or_remove_file(existing.reviewable_file)
    }
  } else {
    if (!existing_new_os) {
      ctx.params.original_states.push({
        file_path: new_relative,
        content: duplicate_at_new.original_content,
        workspace_name: new_workspace_folder.name,
        is_added_in_code_review:
          duplicate_at_new.reviewable_file.is_added_in_code_review
      })
    }

    const old_baseline = await ctx.git_baseline.get_file_state(
      old_uri.fsPath,
      old_workspace_folder,
      old_relative
    )
    if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
    const old_in_git_repo = ctx.git_baseline.has_git_repo(
      old_workspace_folder.uri.fsPath
    )
    const old_existed_in_baseline = old_baseline
      ? old_baseline.exists && !old_baseline.is_binary
      : !old_in_git_repo
    if (old_existed_in_baseline) {
      ctx.state.add_deleted_file_entry({
        file_path: old_relative,
        workspace_name: old_workspace_folder.name,
        sanitized_path: old_uri.fsPath,
        original_content: old_baseline ? old_baseline.content : new_content,
        require_non_empty_diff: true
      })
    }
  }

  ctx.state.sync_or_remove_file(duplicate_at_new.reviewable_file)
}

const handle_tracked_file_rename = async (params: {
  ctx: WorkspaceListenerContext
  existing: PreparedFile
  old_uri: vscode.Uri
  new_uri: vscode.Uri
  old_workspace_folder: vscode.WorkspaceFolder
  old_relative: string
  new_workspace_folder: vscode.WorkspaceFolder
  new_relative: string
  new_content: string
}): Promise<void> => {
  const {
    ctx,
    existing,
    old_uri,
    new_uri,
    old_workspace_folder,
    old_relative,
    new_workspace_folder,
    new_relative,
    new_content
  } = params

  const new_is_git_ignored =
    ctx.git_baseline.has_git_repo(new_workspace_folder.uri.fsPath) &&
    (await ctx.git_baseline.is_ignored(
      new_relative,
      new_workspace_folder.uri.fsPath
    ))
  if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return

  if (new_is_git_ignored) {
    mark_renamed_entry_deleted(ctx, existing)
    return
  }

  const was_existing_file = existing.file_exists
  const old_workspace_name = existing.reviewable_file.workspace_name
  const old_os_index = ctx.params.original_states.findIndex(
    (os) =>
      os.file_path === old_relative && os.workspace_name === old_workspace_name
  )
  const previous_original_state =
    old_os_index !== -1 ? ctx.params.original_states[old_os_index] : undefined
  if (old_os_index !== -1) {
    ctx.params.original_states.splice(old_os_index, 1)
  }

  code_review_document_provider.deleteContent(
    vscode.Uri.parse(existing.original_uri)
  )

  existing.sanitized_path = new_uri.fsPath
  existing.original_uri = create_original_uri(new_uri.fsPath)
  existing.file_exists = false
  existing.content_to_restore = undefined
  existing.reviewable_file.is_checked = true
  existing.reviewable_file.file_path = new_relative
  existing.reviewable_file.workspace_name = new_workspace_folder.name
  existing.reviewable_file.file_state = 'new'
  existing.reviewable_file.content = new_content

  const old_original_content = existing.original_content
  existing.original_content = ''
  create_temp_files_with_original_content([existing])

  const diff_stats_updated = get_diff_stats({
    original_content: '',
    new_content
  })
  existing.reviewable_file.lines_added = diff_stats_updated.lines_added
  existing.reviewable_file.lines_removed = diff_stats_updated.lines_removed

  if (!was_existing_file) {
    ctx.state.notify_file_removed(old_relative, old_workspace_name)

    ctx.params.original_states.push({
      file_path: new_relative,
      content: previous_original_state?.file_path_to_restore
        ? previous_original_state.content
        : '',
      file_state: 'new',
      workspace_name: new_workspace_folder.name,
      file_path_to_restore: previous_original_state?.file_path_to_restore,
      restore_workspace_name: previous_original_state?.restore_workspace_name,
      is_added_in_code_review: existing.reviewable_file.is_added_in_code_review,
      unstage_on_undo: previous_original_state?.unstage_on_undo
    })

    ctx.state.sync_or_remove_file(existing.reviewable_file)
    return
  }

  const deleted_prepared = build_prepared_file({
    file_path: old_relative,
    workspace_name:
      old_workspace_folder.name ??
      old_workspace_name ??
      existing.reviewable_file.workspace_name,
    sanitized_path: old_uri.fsPath,
    original_content: old_original_content,
    new_content: '',
    file_state: 'deleted',
    file_exists: true,
    is_added_in_code_review: existing.reviewable_file.is_added_in_code_review
  })

  ctx.params.prepared_files.push(deleted_prepared)
  create_temp_files_with_original_content([deleted_prepared])

  const rename_original_state: OriginalFileState = {
    file_path: new_relative,
    content: old_original_content,
    file_state: 'new',
    workspace_name: new_workspace_folder.name,
    file_path_to_restore: old_relative,
    restore_workspace_name: old_workspace_folder.name,
    is_added_in_code_review: existing.reviewable_file.is_added_in_code_review,
    unstage_on_undo: previous_original_state?.unstage_on_undo
  }
  ctx.params.original_states.push(rename_original_state)

  finalize_rename_pair({
    ctx,
    created_file: existing.reviewable_file,
    deleted_file: deleted_prepared.reviewable_file,
    rename_original_state
  })
}

const handle_untracked_file_rename = async (params: {
  ctx: WorkspaceListenerContext
  old_uri: vscode.Uri
  new_uri: vscode.Uri
  old_workspace_folder: vscode.WorkspaceFolder
  old_relative: string
  new_workspace_folder: vscode.WorkspaceFolder
  new_relative: string
  new_content: string
}): Promise<void> => {
  const {
    ctx,
    old_uri,
    new_uri,
    old_workspace_folder,
    old_relative,
    new_workspace_folder,
    new_relative,
    new_content
  } = params

  const new_is_git_ignored =
    ctx.git_baseline.has_git_repo(new_workspace_folder.uri.fsPath) &&
    (await ctx.git_baseline.is_ignored(
      new_relative,
      new_workspace_folder.uri.fsPath
    ))
  if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return

  const old_baseline = await ctx.git_baseline.get_file_state(
    old_uri.fsPath,
    old_workspace_folder,
    old_relative
  )
  if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
  if (old_baseline?.is_binary) return

  const old_in_git_repo = ctx.git_baseline.has_git_repo(
    old_workspace_folder.uri.fsPath
  )
  const old_existed_in_baseline = old_baseline
    ? old_baseline.exists
    : !old_in_git_repo
  const old_original_content = old_baseline ? old_baseline.content : new_content

  if (new_is_git_ignored) {
    if (!old_existed_in_baseline) return
    ctx.state.add_deleted_file_entry({
      file_path: old_relative,
      workspace_name: old_workspace_folder.name,
      sanitized_path: old_uri.fsPath,
      original_content: old_original_content,
      require_non_empty_diff: true
    })
    return
  }

  const created_prepared = build_prepared_file({
    file_path: new_relative,
    workspace_name: new_workspace_folder.name,
    sanitized_path: new_uri.fsPath,
    original_content: '',
    new_content,
    file_state: 'new',
    file_exists: false,
    is_added_in_code_review: true
  })

  if (!old_existed_in_baseline) {
    ctx.state.add_tracked_file({
      prepared_file: created_prepared,
      original_state: {
        file_path: new_relative,
        content: '',
        file_state: 'new',
        workspace_name: new_workspace_folder.name,
        is_added_in_code_review: true
      }
    })
    return
  }

  const deleted_prepared = build_prepared_file({
    file_path: old_relative,
    workspace_name: old_workspace_folder.name,
    sanitized_path: old_uri.fsPath,
    original_content: old_original_content,
    new_content: '',
    file_state: 'deleted',
    file_exists: true,
    is_added_in_code_review: true
  })

  const rename_original_state: OriginalFileState = {
    file_path: new_relative,
    content: old_original_content,
    file_state: 'new',
    workspace_name: new_workspace_folder.name,
    file_path_to_restore: old_relative,
    restore_workspace_name: old_workspace_folder.name,
    is_added_in_code_review: true
  }
  ctx.params.original_states.push(rename_original_state)
  ctx.params.prepared_files.push(created_prepared, deleted_prepared)
  create_temp_files_with_original_content([created_prepared, deleted_prepared])

  finalize_rename_pair({
    ctx,
    created_file: created_prepared.reviewable_file,
    deleted_file: deleted_prepared.reviewable_file,
    rename_original_state
  })
}

const handle_file_rename = (
  ctx: WorkspaceListenerContext,
  old_uri: vscode.Uri,
  new_uri: vscode.Uri
): Promise<void> => {
  if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) {
    return Promise.resolve()
  }

  const old_workspace_folder = vscode.workspace.getWorkspaceFolder(old_uri)
  const new_workspace_folder = vscode.workspace.getWorkspaceFolder(new_uri)
  if (!old_workspace_folder && !new_workspace_folder) {
    return Promise.resolve()
  }

  const old_relative = old_workspace_folder
    ? normalize_path(vscode.workspace.asRelativePath(old_uri, false))
    : undefined
  const new_relative = new_workspace_folder
    ? normalize_path(vscode.workspace.asRelativePath(new_uri, false))
    : undefined

  const is_old_tracked = ctx.state.has_prepared_file_at_path(old_uri.fsPath)
  const is_old_ignored =
    !is_old_tracked &&
    (!old_workspace_folder ||
      !old_relative ||
      is_binary_file(old_uri.fsPath) ||
      ctx.should_ignore_path(
        old_uri.fsPath,
        old_relative,
        old_workspace_folder.uri.fsPath
      ))

  const is_new_ignored =
    !new_workspace_folder ||
    !new_relative ||
    is_binary_file(new_uri.fsPath) ||
    ctx.should_ignore_path(
      new_uri.fsPath,
      new_relative,
      new_workspace_folder.uri.fsPath
    )

  if (is_old_ignored && is_new_ignored) {
    return Promise.resolve()
  }

  if (is_old_ignored && !is_new_ignored) {
    return enqueue_create_single_file(ctx, new_uri, {
      allow_overwrite_existing: true
    })
  }

  if (is_new_ignored && !is_old_ignored) {
    return handle_rename_to_ignored_target({
      ctx,
      old_uri,
      new_uri,
      old_workspace_folder,
      old_relative
    })
  }

  if (
    !old_workspace_folder ||
    !old_relative ||
    !new_workspace_folder ||
    !new_relative
  ) {
    return Promise.resolve()
  }

  return ctx.queue.enqueue_paths_event(
    [old_uri.fsPath, new_uri.fsPath],
    async () => {
      if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return

      const existing = ctx.state.find_prepared_file_by_path(old_uri.fsPath)
      const duplicate_at_new = ctx.params.prepared_files.find(
        (pf) => pf !== existing && pf.sanitized_path === new_uri.fsPath
      )

      const read_result = await read_file_text_preferring_open_doc(
        new_uri.fsPath
      )
      if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return
      if (read_result.status === 'skip') return
      if (read_result.status === 'missing' && !existing) return
      const new_content = read_result.status === 'ok' ? read_result.content : ''

      if (duplicate_at_new && duplicate_at_new.file_exists) {
        await handle_rename_onto_baseline_entry({
          ctx,
          old_uri,
          old_workspace_folder,
          old_relative,
          new_workspace_folder,
          new_relative,
          new_content,
          existing,
          duplicate_at_new
        })
        return
      }

      if (duplicate_at_new) {
        const duplicate_os = ctx.params.original_states.find(
          (os) =>
            os.file_path === duplicate_at_new.reviewable_file.file_path &&
            os.workspace_name ===
              duplicate_at_new.reviewable_file.workspace_name
        )
        ctx.state.remove_from_code_review(
          duplicate_at_new.reviewable_file.file_path,
          duplicate_at_new.reviewable_file.workspace_name
        )
        preserve_orphaned_rename_restore_state({
          ctx,
          removed_original_state: duplicate_os
        })
      }

      if (existing) {
        await handle_tracked_file_rename({
          ctx,
          existing,
          old_uri,
          new_uri,
          old_workspace_folder,
          old_relative,
          new_workspace_folder,
          new_relative,
          new_content
        })
      } else {
        await handle_untracked_file_rename({
          ctx,
          old_uri,
          new_uri,
          old_workspace_folder,
          old_relative,
          new_workspace_folder,
          new_relative,
          new_content
        })
      }
    }
  )
}

const handle_directory_rename = async (
  ctx: WorkspaceListenerContext,
  old_uri: vscode.Uri,
  new_uri: vscode.Uri
): Promise<void> => {
  const old_workspace_folder = vscode.workspace.getWorkspaceFolder(old_uri)
  const new_workspace_folder = vscode.workspace.getWorkspaceFolder(new_uri)
  if (!old_workspace_folder && !new_workspace_folder) {
    return
  }

  const should_skip_dir = (current_new_dir: string): boolean => {
    const rel_inside = path.relative(new_uri.fsPath, current_new_dir)
    const current_old_dir = rel_inside
      ? path.join(old_uri.fsPath, rel_inside)
      : old_uri.fsPath

    const new_ignored =
      !new_workspace_folder ||
      ctx.should_ignore_path(
        current_new_dir,
        normalize_path(
          path.relative(new_workspace_folder.uri.fsPath, current_new_dir)
        ),
        new_workspace_folder.uri.fsPath,
        true
      )

    const old_ignored =
      !old_workspace_folder ||
      ctx.should_ignore_path(
        current_old_dir,
        normalize_path(
          path.relative(old_workspace_folder.uri.fsPath, current_old_dir)
        ),
        old_workspace_folder.uri.fsPath,
        true
      )

    return new_ignored && old_ignored
  }

  const new_file_paths = await collect_directory_files({
    root_dir: new_uri.fsPath,
    should_skip_dir,
    is_cancelled: ctx.is_disposed
  })
  if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return

  await run_with_concurrency(
    new_file_paths,
    DIRECTORY_CONCURRENCY,
    async (new_file_path) => {
      const rel_inside = path.relative(new_uri.fsPath, new_file_path)
      const old_file_path = path.join(old_uri.fsPath, rel_inside)
      await handle_file_rename(
        ctx,
        vscode.Uri.file(old_file_path),
        vscode.Uri.file(new_file_path)
      )
    }
  )
}

export const register_file_rename_listener = (
  ctx: WorkspaceListenerContext
): vscode.Disposable => {
  return vscode.workspace.onDidRenameFiles((event) => {
    if (ctx.is_syncing_from_sandbox()) return
    for (const { oldUri, newUri } of event.files) {
      if (oldUri.scheme !== 'file' || newUri.scheme !== 'file') continue

      let is_directory = false
      try {
        const stat = fs.lstatSync(newUri.fsPath)
        is_directory = stat.isDirectory()
      } catch {
        // If lstat fails, proceed as file rename
      }

      if (is_directory) {
        void handle_directory_rename(ctx, oldUri, newUri)
      } else {
        void handle_file_rename(ctx, oldUri, newUri)
      }
    }
  })
}
