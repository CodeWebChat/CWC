import * as fs from 'fs'
import * as vscode from 'vscode'
import { get_diff_stats } from '../../diff-utils'
import { resolve_workspace_root } from '../../../workspace'
import { WorkspaceListenerContext } from '../types'
import {
  delete_file_and_prune_dirs,
  write_file_content
} from '../utils/fs-utils'

export const create_discard_user_changes_action = (
  ctx: WorkspaceListenerContext
) => {
  return async ({
    file_path,
    workspace_name
  }: {
    file_path: string
    workspace_name?: string
  }): Promise<void> => {
    const file_to_discard = ctx.state.find_prepared_file(
      file_path,
      workspace_name
    )

    if (
      !file_to_discard ||
      file_to_discard.reviewable_file.proposed_content === undefined ||
      file_to_discard.reviewable_file.is_pure_rename
    ) {
      return
    }

    if (file_to_discard.reviewable_file.is_applied_with_patch_repair) {
      file_to_discard.reviewable_file.is_applied_with_patch_repair = false
    }

    const proposed = file_to_discard.reviewable_file.proposed_content

    await ctx.run_internal_write(file_to_discard.sanitized_path, async () => {
      await write_file_content(file_to_discard.sanitized_path, proposed)
    })

    if (file_to_discard.reviewable_file.file_state === 'deleted') {
      file_to_discard.reviewable_file.file_state = file_to_discard.file_exists
        ? undefined
        : 'new'
    }
    file_to_discard.reviewable_file.content = proposed
    if (file_to_discard.content_to_restore !== undefined) {
      file_to_discard.content_to_restore = proposed
    }

    const diff_stats = get_diff_stats({
      original_content: file_to_discard.original_content,
      new_content: proposed
    })
    file_to_discard.reviewable_file.lines_added = diff_stats.lines_added
    file_to_discard.reviewable_file.lines_removed = diff_stats.lines_removed

    ctx.state.notify_file_updated(file_to_discard.reviewable_file)
  }
}

export const create_toggle_file_state_action = (
  ctx: WorkspaceListenerContext
) => {
  return async ({
    file_path,
    workspace_name,
    is_checked
  }: {
    file_path: string
    workspace_name?: string
    is_checked: boolean
  }): Promise<void> => {
    const file_to_toggle = ctx.state.find_prepared_file(
      file_path,
      workspace_name
    )

    if (!file_to_toggle) return

    if (
      !is_checked &&
      file_to_toggle.reviewable_file.is_added_in_code_review &&
      file_to_toggle.reviewable_file.file_state === 'deleted'
    ) {
      await ctx.run_internal_write(file_to_toggle.sanitized_path, async () => {
        await write_file_content(
          file_to_toggle.sanitized_path,
          file_to_toggle.original_content
        )
      })

      ctx.state.remove_from_code_review(file_path, workspace_name)
      return
    }

    file_to_toggle.reviewable_file.is_checked = is_checked
    ctx.state.set_history_file_checked(file_path, workspace_name, is_checked)

    if (file_to_toggle.reviewable_file.is_pure_rename) {
      return
    }

    const workspace_root = resolve_workspace_root({
      workspace_name: file_to_toggle.reviewable_file.workspace_name,
      workspace_map: ctx.params.workspace_map,
      default_workspace: ctx.params.default_workspace
    })

    await ctx.run_internal_write(file_to_toggle.sanitized_path, async () => {
      if (!is_checked) {
        if (fs.existsSync(file_to_toggle.sanitized_path)) {
          const document = await vscode.workspace.openTextDocument(
            vscode.Uri.file(file_to_toggle.sanitized_path)
          )
          file_to_toggle.content_to_restore = document.getText()
        }

        if (file_to_toggle.reviewable_file.file_state === 'new') {
          await delete_file_and_prune_dirs(
            file_to_toggle.sanitized_path,
            workspace_root
          )
        } else {
          await write_file_content(
            file_to_toggle.sanitized_path,
            file_to_toggle.original_content
          )
        }
      } else {
        if (file_to_toggle.reviewable_file.file_state === 'deleted') {
          await delete_file_and_prune_dirs(
            file_to_toggle.sanitized_path,
            workspace_root
          )
        } else {
          await write_file_content(
            file_to_toggle.sanitized_path,
            file_to_toggle.content_to_restore ??
              file_to_toggle.reviewable_file.content
          )
        }
      }
    })
  }
}

export const create_set_file_applied_with_patch_repair_action = (
  ctx: WorkspaceListenerContext
) => {
  return ({
    file_path,
    workspace_name,
    new_content
  }: {
    file_path: string
    workspace_name?: string
    new_content?: string
  }): void => {
    const file = ctx.state.find_prepared_file(file_path, workspace_name)
    if (!file) return

    file.reviewable_file.is_applied_with_patch_repair = true

    if (new_content !== undefined) {
      file.reviewable_file.content = new_content
      file.reviewable_file.proposed_content = new_content
      const diff_stats = get_diff_stats({
        original_content: file.original_content,
        new_content
      })
      file.reviewable_file.lines_added = diff_stats.lines_added
      file.reviewable_file.lines_removed = diff_stats.lines_removed
    }

    ctx.state.notify_file_updated(file.reviewable_file)
  }
}
