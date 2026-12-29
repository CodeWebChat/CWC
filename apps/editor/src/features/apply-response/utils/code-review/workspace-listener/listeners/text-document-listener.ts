import * as vscode from 'vscode'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { normalize_path } from '@/utils/normalize-path'
import { is_binary_file } from '@/utils/is-binary'
import { get_diff_stats } from '../../diff-utils'
import { build_prepared_file } from '../code-review-state'
import { WorkspaceListenerContext } from '../types'

const resolve_untracked_original_content = async (
  ctx: WorkspaceListenerContext,
  doc: vscode.TextDocument,
  workspace_folder: vscode.WorkspaceFolder,
  relative_path: string
): Promise<{ original_content: string; is_new: boolean } | undefined> => {
  const file_path = doc.uri.fsPath

  if (doc.isUntitled || ctx.git_baseline.is_baseline_deleted(file_path)) {
    return { original_content: '', is_new: true }
  }

  const uncommitted =
    ctx.git_baseline.get_baseline_uncommitted_content(file_path)
  if (uncommitted !== undefined) {
    return { original_content: uncommitted, is_new: false }
  }

  if (ctx.git_baseline.has_git_repo(workspace_folder.uri.fsPath)) {
    const baseline = await ctx.git_baseline.get_file_state(
      file_path,
      workspace_folder,
      relative_path
    )
    if (baseline) {
      if (baseline.is_binary) return undefined
      return {
        original_content: baseline.content,
        is_new: !baseline.exists
      }
    }
    if (ctx.params.is_from_code_review_command || !doc.isDirty) {
      return undefined
    }
  }

  try {
    const content_bytes = await vscode.workspace.fs.readFile(doc.uri)
    return {
      original_content: Buffer.from(content_bytes).toString('utf8'),
      is_new: false
    }
  } catch {
    return { original_content: '', is_new: true }
  }
}

export const register_text_document_listener = (
  ctx: WorkspaceListenerContext
): vscode.Disposable => {
  return vscode.workspace.onDidChangeTextDocument((event) => {
    if (ctx.is_syncing_from_sandbox()) return
    if (
      event.document.uri.scheme !== 'file' &&
      event.document.uri.scheme !== 'untitled'
    ) {
      return
    }
    if (event.contentChanges.length === 0) return

    const doc = event.document
    const changed_doc_path = doc.uri.fsPath
    if (ctx.is_recent_internal_write(changed_doc_path)) {
      if (!doc.isDirty) return
      ctx.clear_internal_write(changed_doc_path)
    }

    void ctx.queue.enqueue_path_event(changed_doc_path, async () => {
      if (ctx.is_disposed() || ctx.is_syncing_from_sandbox()) return

      const existing = ctx.state.find_prepared_file_by_path(changed_doc_path)

      if (existing) {
        const new_content = doc.getText()
        if (
          !existing.reviewable_file.is_checked &&
          new_content === existing.original_content
        ) {
          return
        }

        if (!existing.reviewable_file.is_checked) {
          existing.reviewable_file.is_checked = true
          existing.content_to_restore = undefined
        }

        if (existing.reviewable_file.file_state === 'deleted') {
          existing.reviewable_file.file_state = existing.file_exists
            ? undefined
            : 'new'
        }

        const diff_stats = get_diff_stats({
          original_content: existing.original_content,
          new_content
        })
        existing.reviewable_file.lines_added = diff_stats.lines_added
        existing.reviewable_file.lines_removed = diff_stats.lines_removed
        existing.reviewable_file.content = new_content

        ctx.state.sync_or_remove_file(existing.reviewable_file)
        return
      }

      const workspace_folder = vscode.workspace.getWorkspaceFolder(doc.uri)
      if (!workspace_folder) return

      const relative_path = normalize_path(
        vscode.workspace.asRelativePath(doc.uri, false)
      )

      if (
        ctx.should_ignore_path(
          changed_doc_path,
          relative_path,
          workspace_folder.uri.fsPath
        ) ||
        is_binary_file(changed_doc_path)
      ) {
        return
      }

      const resolved = await resolve_untracked_original_content(
        ctx,
        doc,
        workspace_folder,
        relative_path
      )
      if (!resolved || ctx.is_disposed() || ctx.is_syncing_from_sandbox()) {
        return
      }

      const { original_content, is_new } = resolved
      const new_content = doc.getText()
      const is_deleted =
        !is_new && new_content === '' && original_content !== ''

      const original_state: OriginalFileState = {
        file_path: relative_path,
        content: original_content,
        file_state: is_new ? 'new' : undefined,
        workspace_name: workspace_folder.name,
        is_added_in_code_review: true
      }

      const prepared_file = build_prepared_file({
        file_path: relative_path,
        workspace_name: workspace_folder.name,
        sanitized_path: changed_doc_path,
        original_content,
        new_content,
        file_state: is_deleted ? 'deleted' : is_new ? 'new' : undefined,
        file_exists: !is_new,
        is_added_in_code_review: true
      })

      ctx.state.add_tracked_file({ prepared_file, original_state })
    })
  })
}
