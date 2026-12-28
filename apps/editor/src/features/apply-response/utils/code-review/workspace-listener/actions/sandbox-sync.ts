import * as fs from 'fs'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { create_safe_path } from '@/utils/path-sanitizer'
import { PreparedFile } from '../../types'
import { get_diff_stats } from '../../diff-utils'
import { create_temp_files_with_original_content } from '../../temp-file-manager'
import { get_code_review_promise_resolve } from '../../vscode-ui'
import { resolve_workspace_root } from '../../../workspace'
import { build_prepared_file } from '../code-review-state'
import { SandboxFileChange, WorkspaceListenerContext } from '../types'
import {
  delete_file_and_prune_dirs,
  write_file_content
} from '../utils/fs-utils'

const remove_stale_sandbox_files = async (
  ctx: WorkspaceListenerContext,
  incoming_keys: Set<string>
): Promise<void> => {
  for (const pf of [...ctx.params.prepared_files]) {
    if (pf.reviewable_file.is_added_in_code_review) continue
    const key = `${pf.reviewable_file.workspace_name || ''}:${pf.reviewable_file.file_path}`
    if (incoming_keys.has(key)) continue

    const workspace_root = resolve_workspace_root({
      workspace_name: pf.reviewable_file.workspace_name,
      workspace_map: ctx.params.workspace_map,
      default_workspace: ctx.params.default_workspace
    })

    if (pf.reviewable_file.is_checked) {
      ctx.mark_internal_write(pf.sanitized_path)
      if (!pf.file_exists) {
        await delete_file_and_prune_dirs(pf.sanitized_path, workspace_root)
      } else {
        await write_file_content(pf.sanitized_path, pf.original_content)
      }
      ctx.mark_internal_write(pf.sanitized_path)
    }

    ctx.state.remove_from_code_review(
      pf.reviewable_file.file_path,
      pf.reviewable_file.workspace_name
    )
  }
}

const apply_change_to_existing_file = async (params: {
  ctx: WorkspaceListenerContext
  existing: PreparedFile
  change: SandboxFileChange
  sanitized_path: string
  workspace_root: string
}): Promise<void> => {
  const { ctx, existing, change, sanitized_path, workspace_root } = params

  if (change.file_state === 'deleted') {
    if (
      existing.reviewable_file.file_state === 'deleted' &&
      existing.reviewable_file.content === ''
    ) {
      return
    }

    existing.reviewable_file.file_state = 'deleted'
    existing.reviewable_file.content = ''
    existing.reviewable_file.proposed_content = ''
    existing.content_to_restore = ''

    const diff_stats = get_diff_stats({
      original_content: existing.original_content,
      new_content: ''
    })
    existing.reviewable_file.lines_added = diff_stats.lines_added
    existing.reviewable_file.lines_removed = diff_stats.lines_removed

    if (existing.reviewable_file.is_checked) {
      ctx.mark_internal_write(sanitized_path)
      await delete_file_and_prune_dirs(sanitized_path, workspace_root)
      ctx.mark_internal_write(sanitized_path)
    }

    ctx.state.notify_file_updated(existing.reviewable_file)
    return
  }

  const target_file_state = existing.file_exists ? undefined : 'new'
  if (
    existing.reviewable_file.content === change.content &&
    existing.reviewable_file.file_state === target_file_state
  ) {
    return
  }

  existing.reviewable_file.file_state = target_file_state
  existing.reviewable_file.content = change.content
  existing.reviewable_file.proposed_content = change.content
  existing.content_to_restore = change.content

  const diff_stats = get_diff_stats({
    original_content: existing.original_content,
    new_content: change.content
  })
  existing.reviewable_file.lines_added = diff_stats.lines_added
  existing.reviewable_file.lines_removed = diff_stats.lines_removed

  if (existing.reviewable_file.is_checked) {
    ctx.mark_internal_write(sanitized_path)
    await write_file_content(sanitized_path, change.content)
    ctx.mark_internal_write(sanitized_path)
  }

  ctx.state.notify_file_updated(existing.reviewable_file)
}

const apply_new_sandbox_change = async (params: {
  ctx: WorkspaceListenerContext
  change: SandboxFileChange
  sanitized_path: string
  workspace_root: string
}): Promise<void> => {
  const { ctx, change, sanitized_path, workspace_root } = params

  let original_content = ''
  let file_existed = false
  if (fs.existsSync(sanitized_path)) {
    file_existed = true
    try {
      original_content = await fs.promises.readFile(sanitized_path, 'utf8')
    } catch {
      original_content = ''
    }
  }

  if (change.file_state === 'deleted' && !file_existed) {
    return
  }

  const is_new = !file_existed && change.file_state !== 'deleted'
  const file_state =
    change.file_state === 'deleted' ? 'deleted' : is_new ? 'new' : undefined
  const new_content = change.file_state === 'deleted' ? '' : change.content

  const new_original_state: OriginalFileState = {
    file_path: change.file_path,
    content: original_content,
    workspace_name: change.workspace_name,
    file_state
  }

  const new_prepared_file = build_prepared_file({
    file_path: change.file_path,
    workspace_name: change.workspace_name,
    sanitized_path,
    original_content,
    new_content,
    proposed_content: new_content,
    file_state,
    file_exists: !is_new
  })

  ctx.params.original_states.push(new_original_state)
  ctx.params.prepared_files.push(new_prepared_file)
  create_temp_files_with_original_content([new_prepared_file])

  ctx.mark_internal_write(sanitized_path)
  if (change.file_state === 'deleted') {
    await delete_file_and_prune_dirs(sanitized_path, workspace_root)
  } else {
    await write_file_content(sanitized_path, new_content)
  }
  ctx.mark_internal_write(sanitized_path)

  ctx.state.notify_file_updated(new_prepared_file.reviewable_file)
}

export const create_update_code_review_from_sandbox_action = (
  ctx: WorkspaceListenerContext
) => {
  return async ({
    changes,
    response
  }: {
    changes: SandboxFileChange[]
    response?: string
  }): Promise<boolean> => {
    ctx.set_syncing_from_sandbox(true)
    ctx.params.workspace_provider.pause_file_watcher()
    try {
      const incoming_keys = new Set(
        changes.map((c) => `${c.workspace_name || ''}:${c.file_path}`)
      )

      await remove_stale_sandbox_files(ctx, incoming_keys)

      for (const change of changes) {
        const workspace_root = resolve_workspace_root({
          workspace_name: change.workspace_name,
          workspace_map: ctx.params.workspace_map,
          default_workspace: ctx.params.default_workspace
        })
        const sanitized_path = create_safe_path(
          workspace_root,
          change.file_path
        )
        if (!sanitized_path) continue

        const existing = ctx.state.find_prepared_file_by_path(sanitized_path)
        if (existing) {
          await apply_change_to_existing_file({
            ctx,
            existing,
            change,
            sanitized_path,
            workspace_root
          })
        } else {
          await apply_new_sandbox_change({
            ctx,
            change,
            sanitized_path,
            workspace_root
          })
        }
      }

      if (response !== undefined) {
        ctx.state.set_history_response(response)
      }

      if (ctx.params.prepared_files.length === 0) {
        const resolve_fn = get_code_review_promise_resolve()
        if (resolve_fn) {
          resolve_fn({ accepted_files: [] })
          return true
        }
      }

      return false
    } finally {
      ctx.params.workspace_provider.resume_file_watcher()
      ctx.set_syncing_from_sandbox(false)
    }
  }
}
