import * as vscode from 'vscode'
import { t } from '@/i18n'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import {
  ApiConfigurationDetails,
  CliConfigurationDetails,
  WebConfigurationDetails
} from '@shared/types/code-review-list-item'
import { setup_workspace_listeners } from './workspace-listener'
import { prepare_files_from_original_states } from './file-preparer'
import { parse_response } from '../response-parser/response-parser'
import {
  create_temp_files_with_original_content,
  cleanup_temp_files
} from './temp-file-manager'
import {
  close_code_review_diff_editors,
  set_active_code_review_sandbox_dir,
  show_diff_with_actions,
  wait_for_code_review_decision
} from './vscode-ui'
import { PreparedFile, CodeReviewFile, PrecomputedGitBaseline } from './types'
import { ItemInCodeReview } from '@shared/types/file-in-code-review'
import { WorkspaceContext } from '@/context/workspace-context'
import { get_workspace_map_and_default } from '../workspace'

const append_text = (items: ItemInCodeReview[], content: string) => {
  const last_item = items[items.length - 1]
  if (last_item?.type === 'text') {
    last_item.content += `\n\n${content}`
  } else {
    items.push({ type: 'text', content })
  }
}

const to_fenced_code_block = (content: string, language = '') => {
  const backtick_runs = content.match(/`+/g) ?? []
  const fence = '`'.repeat(
    Math.max(3, ...backtick_runs.map((run) => run.length + 1))
  )
  return `${fence}${language}\n${content}\n${fence}`
}

export const code_review = async (params: {
  original_states: OriginalFileState[]
  prompt_view_provider: PromptViewProvider
  instructions?: string
  code_review_description?: string
  chat_response: string
  extension_context: vscode.ExtensionContext
  created_at?: number
  api_configuration_details?: ApiConfigurationDetails
  cli_configuration_details?: CliConfigurationDetails
  web_configuration_details?: WebConfigurationDetails
  workspace_context: WorkspaceContext
  is_from_agentic_cli?: boolean
  is_from_code_review_command?: boolean
  precomputed_git_baseline?: PrecomputedGitBaseline
  sandbox_dir?: string
  on_code_review_started?: () => void
  skip_finish_message?: boolean
}): Promise<{
  accepted_files: CodeReviewFile[]
  rejected_states: OriginalFileState[]
  created_at?: number
  code_review_description?: string
  is_dropped?: boolean
  active_editor_state?: {
    file_path: string
    position: vscode.Position
  }
} | null> => {
  if (!vscode.workspace.workspaceFolders?.length) {
    params.prompt_view_provider?.send_message({ command: 'HIDE_PROGRESS' })
    vscode.window.showErrorMessage(
      t('command.apply-response-command.error.no-workspace-folder')
    )
    return null
  }

  if (
    !params.original_states ||
    (params.original_states.length === 0 && !params.is_from_code_review_command)
  ) {
    params.prompt_view_provider?.send_message({ command: 'HIDE_PROGRESS' })
    return null
  }

  const { workspace_map, default_workspace } = get_workspace_map_and_default()

  let prepared_files: PreparedFile[] = []
  let listener_disposer: { dispose: () => void } | undefined

  try {
    prepared_files = await prepare_files_from_original_states({
      original_states: params.original_states,
      default_workspace,
      workspace_map
    })

    const is_single_root_folder_workspace =
      (vscode.workspace.workspaceFolders?.length ?? 0) <= 1

    const response_items = parse_response({
      response: params.chat_response,
      is_single_root_folder_workspace
    })

    const items_for_code_review: ItemInCodeReview[] = []

    if (response_items.length > 0) {
      const prepared_files_map = new Map<string, PreparedFile>()
      for (const pf of prepared_files) {
        const key = is_single_root_folder_workspace
          ? pf.reviewable_file.file_path
          : `${pf.reviewable_file.workspace_name || ''}:${
              pf.reviewable_file.file_path
            }`
        prepared_files_map.set(key, pf)
      }

      for (const item of response_items) {
        if (item.type === 'text') {
          append_text(items_for_code_review, item.content)
        } else if (item.type === 'inline-file') {
          append_text(
            items_for_code_review,
            to_fenced_code_block(item.content, item.language)
          )
        } else if (
          item.type === 'file' ||
          item.type === 'diff' ||
          item.type === 'code-at-cursor'
        ) {
          const key = is_single_root_folder_workspace
            ? item.file_path
            : `${item.workspace_name || ''}:${item.file_path}`
          const prepared_file = prepared_files_map.get(key)
          if (prepared_file) {
            items_for_code_review.push(prepared_file.reviewable_file)
            prepared_files_map.delete(key)
          }
          if (item.type === 'diff' && item.new_file_path) {
            const new_key = is_single_root_folder_workspace
              ? item.new_file_path
              : `${item.workspace_name || ''}:${item.new_file_path}`
            const new_prepared_file = prepared_files_map.get(new_key)
            if (new_prepared_file) {
              items_for_code_review.push(new_prepared_file.reviewable_file)
              prepared_files_map.delete(new_key)
            }
          }
        }
      }
      items_for_code_review.push(
        ...[...prepared_files_map.values()].map((pf) => pf.reviewable_file)
      )
    } else {
      items_for_code_review.push(
        ...prepared_files.map((p) => p.reviewable_file)
      )
    }

    if (prepared_files.length === 0 && !params.is_from_code_review_command) {
      params.prompt_view_provider?.send_message({ command: 'HIDE_PROGRESS' })
      return null
    }

    listener_disposer = await setup_workspace_listeners({
      prepared_files,
      original_states: params.original_states,
      prompt_view_provider: params.prompt_view_provider,
      workspace_map,
      default_workspace,
      created_at: params.created_at,
      workspace_context: params.workspace_context,
      is_from_code_review_command: params.is_from_code_review_command,
      precomputed_git_baseline: params.precomputed_git_baseline
    })

    create_temp_files_with_original_content(prepared_files)

    if (params.prompt_view_provider) {
      params.prompt_view_provider.active_code_review_context = {
        created_at: params.created_at,
        instructions: params.instructions,
        prepared_files,
        is_from_code_review_command: params.is_from_code_review_command
      }
      params.prompt_view_provider.send_message({
        command: 'HIDE_PROGRESS'
      })
      params.prompt_view_provider.send_message({
        command: 'CODE_REVIEW_STARTED',
        items: items_for_code_review,
        instructions: params.instructions,
        code_review_description: params.code_review_description,
        created_at: params.created_at,
        api_configuration_details: params.api_configuration_details,
        cli_configuration_details: params.cli_configuration_details,
        web_configuration_details: params.web_configuration_details,
        is_from_agentic_cli: params.is_from_agentic_cli,
        is_from_code_review_command: params.is_from_code_review_command
      })
      params.prompt_view_provider.update_code_review_list()
    }

    set_active_code_review_sandbox_dir(params.sandbox_dir)
    params.on_code_review_started?.()

    const code_review_items = prepared_files.map((file) => ({
      file,
      status: 'pending' as 'pending' | 'accepted' | 'rejected'
    }))

    let current_index = code_review_items.length > 0 ? 0 : -1
    const first_non_deleted_index = code_review_items.findIndex(
      (item) => item.file.reviewable_file.file_state !== 'deleted'
    )
    if (first_non_deleted_index !== -1) {
      current_index = first_non_deleted_index
    }

    while (
      params.is_from_code_review_command ||
      (current_index >= 0 && current_index < code_review_items.length)
    ) {
      const code_review_item =
        current_index >= 0 && current_index < code_review_items.length
          ? code_review_items[current_index]
          : undefined

      if (code_review_item && code_review_item.status !== 'pending') {
        current_index++
        continue
      }

      const result = code_review_item
        ? await show_diff_with_actions(code_review_item.file)
        : await wait_for_code_review_decision()

      for (let i = code_review_items.length - 1; i >= 0; i--) {
        if (!prepared_files.includes(code_review_items[i].file)) {
          code_review_items.splice(i, 1)
        }
      }
      for (const pf of prepared_files) {
        if (!code_review_items.some((item) => item.file === pf)) {
          code_review_items.push({
            file: pf,
            status: 'pending'
          })
        }
      }

      if (code_review_item) {
        code_review_item.file.reviewable_file.content = result.new_content
      }
      const { decision } = result

      if ('accepted_files' in decision) {
        listener_disposer?.dispose()
        listener_disposer = undefined

        const has_unsaved_editors = vscode.workspace.textDocuments.some(
          (doc) => doc.isDirty
        )
        if (has_unsaved_editors) {
          await vscode.workspace.saveAll()
          await new Promise((resolve) => setTimeout(resolve, 500))
        }

        const accepted_files_info = decision.accepted_files
        const accepted_file_identifiers = new Set(
          accepted_files_info.map(
            (file) => `${file.workspace_name || ''}:${file.file_path}`
          )
        )

        const accepted_files = prepared_files
          .filter((pf) => {
            const identifier = `${pf.reviewable_file.workspace_name || ''}:${
              pf.reviewable_file.file_path
            }`
            return accepted_file_identifiers.has(identifier)
          })
          .map((pf) => pf.reviewable_file)

        const rejected_states = prepared_files
          .filter((pf) => {
            const identifier = `${pf.reviewable_file.workspace_name || ''}:${
              pf.reviewable_file.file_path
            }`
            return !accepted_file_identifiers.has(identifier)
          })
          .map((item) => {
            return params.original_states.find(
              (state) =>
                state.file_path === item.reviewable_file.file_path &&
                state.workspace_name === item.reviewable_file.workspace_name
            )
          })
          .filter((state): state is OriginalFileState => state !== undefined)

        let active_editor_state:
          | { file_path: string; position: vscode.Position }
          | undefined

        if (result.active_file_uri && result.active_position) {
          const active_uri = result.active_file_uri
          const matching_prepared = prepared_files.find(
            (pf) => pf.original_uri === active_uri
          )

          active_editor_state = {
            file_path: matching_prepared
              ? matching_prepared.sanitized_path
              : vscode.Uri.parse(active_uri).fsPath,
            position: result.active_position
          }
        }

        return {
          accepted_files,
          rejected_states,
          created_at: decision.created_at,
          code_review_description: decision.code_review_description,
          is_dropped: decision.is_dropped,
          active_editor_state
        }
      }

      if ('jump_to' in decision) {
        const jump_target = decision.jump_to
        const new_index = code_review_items.findIndex(
          (item) =>
            item.file.reviewable_file.file_path === jump_target.file_path &&
            item.file.reviewable_file.workspace_name ===
              jump_target.workspace_name
        )

        if (new_index !== -1) {
          if (code_review_items[new_index].status !== 'pending') {
            code_review_items[new_index].status = 'pending'
          }
          current_index = new_index
        } else {
          current_index = params.is_from_code_review_command
            ? -1
            : current_index + 1
        }
        continue
      }
    }

    const accepted_files = code_review_items
      .filter((item) => item.status === 'accepted')
      .map((item) => item.file.reviewable_file)

    const rejected_items = code_review_items.filter(
      (item) => item.status === 'rejected'
    )
    const rejected_states = rejected_items
      .map((item) => {
        return params.original_states.find(
          (state) =>
            state.file_path === item.file.reviewable_file.file_path &&
            state.workspace_name === item.file.reviewable_file.workspace_name
        )
      })
      .filter((state): state is OriginalFileState => state !== undefined)

    return { accepted_files, rejected_states }
  } finally {
    set_active_code_review_sandbox_dir(undefined)
    listener_disposer?.dispose()
    await close_code_review_diff_editors(prepared_files)
    cleanup_temp_files(prepared_files)

    if (params.prompt_view_provider) {
      params.prompt_view_provider.active_code_review_context = undefined
      params.prompt_view_provider.cancel_all_patch_repairs()
      if (!params.skip_finish_message) {
        params.prompt_view_provider.send_message({
          command: 'CODE_REVIEW_FINISHED'
        })
      }
    }
  }
}
