import * as crypto from 'crypto'
import * as vscode from 'vscode'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { CodeReviewListItem } from '@shared/types/code-review-list-item'
import { CodeReviewFile, PreparedFile } from '../types'
import { get_diff_stats } from '../diff-utils'
import { create_temp_files_with_original_content } from '../temp-file-manager'
import { code_review_document_provider } from '../virtual-document-provider'

export const create_original_uri = (sanitized_path: string): string => {
  const hash = crypto.createHash('md5').update(sanitized_path).digest('hex')
  return vscode.Uri.file(sanitized_path)
    .with({ scheme: 'cwc-code-review', query: `hash=${hash}` })
    .toString()
}

const recalculate_history_item_totals = (item: CodeReviewListItem) => {
  if (!item.files) {
    item.lines_added = 0
    item.lines_removed = 0
    return
  }
  item.lines_added = item.files
    .filter((f) => f.is_checked)
    .reduce((sum, f) => sum + f.lines_added, 0)
  item.lines_removed = item.files
    .filter((f) => f.is_checked)
    .reduce((sum, f) => sum + f.lines_removed, 0)
}

export type CreatePreparedFileParams = {
  file_path: string
  workspace_name?: string
  sanitized_path: string
  original_content: string
  new_content: string
  file_state?: 'new' | 'deleted'
  file_exists: boolean
  is_added_in_code_review?: boolean
  proposed_content?: string
}

export const build_prepared_file = (
  params: CreatePreparedFileParams
): PreparedFile => {
  const diff_stats = get_diff_stats({
    original_content: params.original_content,
    new_content: params.new_content
  })

  const reviewable_file: CodeReviewFile = {
    type: 'file',
    file_path: params.file_path,
    content: params.new_content,
    ...(params.proposed_content !== undefined
      ? { proposed_content: params.proposed_content }
      : {}),
    workspace_name: params.workspace_name,
    file_state: params.file_state,
    lines_added: diff_stats.lines_added,
    lines_removed: diff_stats.lines_removed,
    is_checked: true,
    ...(params.is_added_in_code_review !== undefined
      ? { is_added_in_code_review: params.is_added_in_code_review }
      : {})
  }

  return {
    reviewable_file,
    sanitized_path: params.sanitized_path,
    original_content: params.original_content,
    original_uri: create_original_uri(params.sanitized_path),
    file_exists: params.file_exists
  }
}

export type CodeReviewState = ReturnType<typeof create_code_review_state>

export const create_code_review_state = (params: {
  prepared_files: PreparedFile[]
  original_states: OriginalFileState[]
  prompt_view_provider: PromptViewProvider
  created_at?: number
}) => {
  const find_history_item = (): CodeReviewListItem | undefined => {
    if (!params.created_at) return undefined
    return params.prompt_view_provider.code_review_list.find(
      (i) => i.created_at === params.created_at
    )
  }

  const update_history_list = (updated_file: CodeReviewFile) => {
    const item_to_update = find_history_item()
    if (!item_to_update) return

    if (!item_to_update.files) {
      item_to_update.files = []
    }
    const file_index = item_to_update.files.findIndex(
      (f) =>
        f.file_path === updated_file.file_path &&
        f.workspace_name === updated_file.workspace_name
    )

    if (file_index !== -1) {
      item_to_update.files[file_index] = updated_file
    } else {
      item_to_update.files.push(updated_file)
    }

    recalculate_history_item_totals(item_to_update)
    params.prompt_view_provider.update_code_review_list()
  }

  const remove_from_history_list = (
    file_path: string,
    workspace_name?: string
  ) => {
    const item_to_update = find_history_item()
    if (!item_to_update?.files) return

    item_to_update.files = item_to_update.files.filter(
      (f) => f.file_path !== file_path || f.workspace_name !== workspace_name
    )
    recalculate_history_item_totals(item_to_update)
    params.prompt_view_provider.update_code_review_list()
  }

  const set_history_file_checked = (
    file_path: string,
    workspace_name: string | undefined,
    is_checked: boolean
  ) => {
    const item_to_update = find_history_item()
    if (!item_to_update?.files) return

    const file_in_history = item_to_update.files.find(
      (f) => f.file_path === file_path && f.workspace_name === workspace_name
    )
    if (file_in_history) {
      file_in_history.is_checked = is_checked
      recalculate_history_item_totals(item_to_update)
      params.prompt_view_provider.update_code_review_list()
    }
  }

  const set_history_response = (response: string) => {
    const item_to_update = find_history_item()
    if (!item_to_update) return

    item_to_update.response = response
    params.prompt_view_provider.update_code_review_list()
  }

  const notify_file_updated = (file: CodeReviewFile) => {
    update_history_list(file)
    params.prompt_view_provider.send_message({
      command: 'UPDATE_FILE_IN_CODE_REVIEW',
      file
    })
  }

  const notify_file_removed = (file_path: string, workspace_name?: string) => {
    params.prompt_view_provider.send_message({
      command: 'REMOVE_FILE_FROM_CODE_REVIEW',
      file_path,
      workspace_name
    })
    remove_from_history_list(file_path, workspace_name)
  }

  const remove_from_code_review = (
    file_path: string,
    workspace_name?: string
  ) => {
    const pf_index = params.prepared_files.findIndex(
      (pf) =>
        pf.reviewable_file.file_path === file_path &&
        pf.reviewable_file.workspace_name === workspace_name
    )
    if (pf_index !== -1) {
      const [removed] = params.prepared_files.splice(pf_index, 1)
      code_review_document_provider.deleteContent(
        vscode.Uri.parse(removed.original_uri)
      )
    }

    const os_index = params.original_states.findIndex(
      (os) => os.file_path === file_path && os.workspace_name === workspace_name
    )
    if (os_index !== -1) params.original_states.splice(os_index, 1)

    notify_file_removed(file_path, workspace_name)
  }

  const check_and_remove_if_unmodified = (
    file_path: string,
    workspace_name?: string
  ): boolean => {
    const pf = params.prepared_files.find(
      (f) =>
        f.reviewable_file.file_path === file_path &&
        f.reviewable_file.workspace_name === workspace_name
    )
    if (!pf) return false

    if (
      pf.reviewable_file.is_added_in_code_review &&
      pf.reviewable_file.lines_added === 0 &&
      pf.reviewable_file.lines_removed === 0
    ) {
      remove_from_code_review(file_path, workspace_name)
      return true
    }
    return false
  }

  const sync_or_remove_file = (file: CodeReviewFile) => {
    if (!check_and_remove_if_unmodified(file.file_path, file.workspace_name)) {
      notify_file_updated(file)
    }
  }

  const mark_existing_file_deleted = (pf: PreparedFile) => {
    if (
      pf.reviewable_file.is_checked &&
      pf.reviewable_file.file_state === 'deleted' &&
      pf.reviewable_file.content === ''
    ) {
      return
    }

    if (!pf.reviewable_file.is_checked) {
      pf.reviewable_file.is_checked = true
      pf.content_to_restore = undefined
    }

    pf.reviewable_file.file_state = 'deleted'
    pf.reviewable_file.content = ''
    const diff_stats = get_diff_stats({
      original_content: pf.original_content,
      new_content: ''
    })
    pf.reviewable_file.lines_added = diff_stats.lines_added
    pf.reviewable_file.lines_removed = diff_stats.lines_removed

    sync_or_remove_file(pf.reviewable_file)
  }

  const add_tracked_file = (input: {
    prepared_file: PreparedFile
    original_state?: OriginalFileState
    skip_unmodified_check?: boolean
  }) => {
    const file = input.prepared_file.reviewable_file
    if (
      !input.skip_unmodified_check &&
      file.is_added_in_code_review &&
      file.lines_added === 0 &&
      file.lines_removed === 0
    ) {
      return
    }

    if (input.original_state) {
      params.original_states.push(input.original_state)
    }
    params.prepared_files.push(input.prepared_file)
    create_temp_files_with_original_content([input.prepared_file])

    notify_file_updated(file)
  }

  const add_deleted_file_entry = (input: {
    file_path: string
    workspace_name?: string
    sanitized_path: string
    original_content: string
    is_added_in_code_review?: boolean
    add_original_state?: boolean
    require_non_empty_diff?: boolean
  }): PreparedFile | undefined => {
    const prepared_file = build_prepared_file({
      file_path: input.file_path,
      workspace_name: input.workspace_name,
      sanitized_path: input.sanitized_path,
      original_content: input.original_content,
      new_content: '',
      file_state: 'deleted',
      file_exists: true,
      is_added_in_code_review: input.is_added_in_code_review ?? true
    })

    if (
      input.require_non_empty_diff &&
      prepared_file.reviewable_file.lines_added === 0 &&
      prepared_file.reviewable_file.lines_removed === 0
    ) {
      return undefined
    }

    add_tracked_file({
      prepared_file,
      original_state:
        input.add_original_state !== false
          ? {
              file_path: input.file_path,
              content: input.original_content,
              workspace_name: input.workspace_name,
              is_added_in_code_review: input.is_added_in_code_review ?? true
            }
          : undefined,
      skip_unmodified_check: input.require_non_empty_diff
    })

    return prepared_file
  }

  const find_prepared_file_by_path = (
    sanitized_path: string
  ): PreparedFile | undefined => {
    return params.prepared_files.find(
      (pf) => pf.sanitized_path === sanitized_path
    )
  }

  const find_prepared_file = (
    file_path: string,
    workspace_name?: string
  ): PreparedFile | undefined => {
    return params.prepared_files.find(
      (pf) =>
        pf.reviewable_file.file_path === file_path &&
        pf.reviewable_file.workspace_name === workspace_name
    )
  }

  const has_prepared_file_at_path = (sanitized_path: string): boolean => {
    return params.prepared_files.some(
      (pf) => pf.sanitized_path === sanitized_path
    )
  }

  return {
    update_history_list,
    remove_from_history_list,
    set_history_file_checked,
    set_history_response,
    notify_file_updated,
    notify_file_removed,
    remove_from_code_review,
    check_and_remove_if_unmodified,
    sync_or_remove_file,
    mark_existing_file_deleted,
    add_tracked_file,
    add_deleted_file_entry,
    find_prepared_file_by_path,
    find_prepared_file,
    has_prepared_file_at_path
  }
}
