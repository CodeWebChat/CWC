import * as vscode from 'vscode'
import {
  accept_checkpoint,
  create_checkpoint,
  delete_checkpoint,
  get_checkpoints,
  restore_checkpoint
} from '@/features/checkpoints/actions'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { WorkspaceContext } from '@/context/workspace-context'
import { get_code_review_promise_resolve } from './utils/code-review'
import { build_history_files } from './utils/code-review/build-history-files'
import {
  code_review_handler,
  ongoing_code_review_cleanup_promise
} from './utils/code-review-handler'
import {
  process_response,
  ApplyResponseArgs,
  get_apply_response_output_channel
} from './response-processor'
import { CodeReviewListItem } from '@shared/types/code-review-list-item'
import { FileInCodeReview } from '@shared/types/file-in-code-review'
import { PromptViewApiCallsManager } from '@/services/prompt-view-api-calls-manager'
import { t } from '@/i18n'
import {
  code_review_document_provider,
  CwcCodeReviewProvider
} from './utils/code-review/virtual-document-provider'
import { get_all_workspace_files } from '@/context/helpers/get-all-workspace-files'
import { is_response_applicable } from '@/utils/is-response-applicable'
import {
  parse_response,
  PatchRepairItem,
  CodeReviewDescriptionItem
} from './utils/response-parser'
import { parse_code_review_description } from './utils/response-parser/parsers'
import { Checkpoint } from '@/features/checkpoints/types'
import { get_invalid_file_path } from './utils/file-checks'
import { WebSocketManager } from '@/services/websocket-manager'
import { handle_patch_repair } from './response-processor/handlers/patch-repair-handler'
import {
  capture_tab_groups,
  restore_tab_groups,
  SavedTabGroups
} from './utils/tab-group-manager'
import { AgenticSearchState } from '@/features/agentic-search'
import { CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY } from '@/constants/state-keys'
import { update_undo_button_state } from './utils/state-manager'
import { Logger } from '@shared/utils/logger'
import {
  get_workspace_map_and_default,
  resolve_workspace_root
} from './utils/workspace'
import { create_safe_path } from '@/utils/path-sanitizer'

let is_in_progress = false
let initialization_mutex = Promise.resolve()
export type { ApplyResponseArgs }

export type ApplyFromClipboardArgs = {
  instructions?: string
  web_configuration_details?: any
  tab_id?: number
}

let apply_response_instance:
  | ((args: ApplyResponseArgs) => Promise<boolean>)
  | null = null
let apply_from_clipboard_instance:
  | ((args?: ApplyFromClipboardArgs) => Promise<boolean>)
  | null = null
let command_lifecycle_promise: Promise<void> | null = null
let resolve_command_lifecycle: (() => void) | null = null
const sandbox_sessions_by_created_at = new Map<
  number,
  {
    sandbox_dir?: string
    on_code_review_started?: () => void
    on_code_review_finished?: (result: {
      is_kept: boolean
      is_dropped?: boolean
    }) => void
  }
>()

export const setup_apply_response = (params: {
  extension_context: vscode.ExtensionContext
  prompt_view_provider: PromptViewProvider
  workspace_context: WorkspaceContext
  prompt_view_api_calls_manager: PromptViewApiCallsManager
  websocket_manager: WebSocketManager
  agentic_search_state: AgenticSearchState
}) => {
  params.extension_context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(
      CwcCodeReviewProvider.scheme,
      code_review_document_provider
    ),
    params.websocket_manager.on_apply_response((apply_msg) => {
      apply_from_clipboard({
        instructions:
          apply_msg.instructions ?? (apply_msg as any).raw_instructions,
        web_configuration_details: apply_msg.web_configuration_details,
        tab_id: apply_msg.tab_id
      })
    })
  )

  initialization_mutex = initialization_mutex.then(async () => {
    try {
      await params.extension_context.workspaceState.update(
        CHECKPOINT_OPERATION_IN_PROGRESS_STATE_KEY,
        undefined
      )

      const checkpoints = await get_checkpoints(params.extension_context)
      const interrupted_checkpoints = checkpoints.filter(
        (c) =>
          c.trigger === 'before-code-reviewed' ||
          c.trigger === 'before-agentic-search'
      )

      for (const tab_group of vscode.window.tabGroups.all) {
        for (const tab of tab_group.tabs) {
          if (
            (tab.input instanceof vscode.TabInputTextDiff &&
              (tab.input.original.scheme === 'cwc-code-review' ||
                tab.input.modified.scheme === 'cwc-code-review')) ||
            (tab.input instanceof vscode.TabInputText &&
              tab.input.uri.scheme === 'cwc-code-review')
          ) {
            try {
              await vscode.window.tabGroups.close(tab)
            } catch {
              // Ignore
            }
          }
        }
      }

      interrupted_checkpoints.reverse()
      for (const cp of interrupted_checkpoints) {
        try {
          await restore_checkpoint({
            checkpoint: cp,
            workspace_context: params.workspace_context,
            extension_context: params.extension_context,
            prompt_view_provider: params.prompt_view_provider,
            options: { skip_confirmation: true, hide_notification: true }
          })
        } catch (err) {
          console.error('Failed to restore interrupted checkpoint', err)
        } finally {
          await delete_checkpoint({
            extension_context: params.extension_context,
            prompt_view_provider: params.prompt_view_provider,
            checkpoint_to_delete: cp
          })
        }
      }

      update_undo_button_state({
        extension_context: params.extension_context,
        prompt_view_provider: params.prompt_view_provider,
        states: null
      })

      const filtered_code_review_list =
        params.prompt_view_provider.code_review_list.filter((item) =>
          item.files !== undefined
            ? item.files.length > 0
            : item.response.trim().length > 0
        )
      let is_history_changed =
        filtered_code_review_list.length !==
        params.prompt_view_provider.code_review_list.length
      params.prompt_view_provider.code_review_list = filtered_code_review_list
      for (const item of params.prompt_view_provider.code_review_list) {
        if (item.is_not_looked_at) {
          item.is_not_looked_at = false
          is_history_changed = true
        }
      }
      if (is_history_changed) {
        params.prompt_view_provider.update_code_review_list()
      }
    } catch (err) {
      Logger.error({
        function_name: 'setup_apply_response',
        message: 'Error during initialization',
        data: err
      })
    }
  })

  apply_response_instance = async (args: ApplyResponseArgs) => {
    const previous_mutex = initialization_mutex
    let release_mutex!: () => void
    initialization_mutex = new Promise((resolve) => {
      release_mutex = resolve
    })

    await previous_mutex

    let response: string | undefined
    let response_items: ReturnType<typeof parse_response> = []
    let is_intelligent_file_search_results = false
    let is_code_at_cursor = false
    let are_changes_accepted = true

    try {
      if (!vscode.workspace.workspaceFolders?.length) {
        vscode.window.showErrorMessage(
          t('command.apply-response-command.error.no-workspace-folder')
        )
        return false
      }

      response = args.response ?? ''
      if (
        !response &&
        !args.is_from_code_review_command &&
        !args.files_with_content?.length &&
        args.original_states === undefined
      ) {
        vscode.window.showErrorMessage(
          t('command.apply-response-command.error.response-missing')
        )
        return false
      }

      if (params.agentic_search_state.in_progress) {
        await params.agentic_search_state.cancel()
      }

      while (is_in_progress && !get_code_review_promise_resolve()) {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }

      const resolve_fn = get_code_review_promise_resolve()

      if (!resolve_fn) {
        params.prompt_view_provider.send_message({
          command: 'SHOW_PROGRESS',
          title: t('common.progress.code-review'),
          subtitle: t('common.progress.preparing'),
          delay_visibility: true
        })
      }

      if (args.original_states === undefined) {
        const is_single_root_folder_workspace =
          (vscode.workspace.workspaceFolders?.length ?? 0) <= 1

        const workspace_files = await get_all_workspace_files({
          workspace_context: params.workspace_context
        })

        response_items = parse_response({
          response,
          is_single_root_folder_workspace,
          workspace_files
        })
      }

      const invalid_file_path = get_invalid_file_path(response_items)

      if (invalid_file_path) {
        vscode.window.showErrorMessage(
          t('command.apply-response-command.error.file-not-found', {
            path: invalid_file_path
          })
        )
        params.prompt_view_provider.send_message({ command: 'HIDE_PROGRESS' })
        return false
      }

      const commit_message_item = response_items.find(
        (i) => i.type === 'commit-message'
      ) as any

      if (commit_message_item) {
        params.prompt_view_provider.send_message({ command: 'HIDE_PROGRESS' })
        await vscode.commands.executeCommand(
          'codeWebChat.internal.generateCommitMessageWithProvidedTextAndCommit',
          commit_message_item.message
        )
        if (args?.tab_id !== undefined) {
          params.websocket_manager.send_code_review_accepted(args.tab_id)
        }
        return true
      }

      const code_review_description_item = response_items.find(
        (i): i is CodeReviewDescriptionItem =>
          i.type === 'code-review-description'
      )

      if (code_review_description_item) {
        params.prompt_view_provider.send_message({ command: 'HIDE_PROGRESS' })
        const applied =
          await params.prompt_view_provider.handle_clipboard_code_review_description(
            {
              description: code_review_description_item.description,
              should_clear_clipboard: false
            }
          )
        if (applied && args?.tab_id !== undefined) {
          params.websocket_manager.send_code_review_accepted(args.tab_id)
        }
        return applied
      }

      is_intelligent_file_search_results = response_items.some(
        (i) => i.type === 'intelligent-file-search-results'
      )

      const patch_repair_items = response_items.filter(
        (item): item is PatchRepairItem => item.type === 'patch-repair'
      )

      if (patch_repair_items.length > 0) {
        params.prompt_view_provider.send_message({ command: 'HIDE_PROGRESS' })
        if (!resolve_fn) {
          return false
        }

        await handle_patch_repair({
          patch_items: patch_repair_items,
          prompt_view_provider: params.prompt_view_provider,
          workspace_context: params.workspace_context
        })
        if (args?.tab_id !== undefined) {
          params.websocket_manager.send_code_review_accepted(args.tab_id)
        }
        return true
      }

      is_code_at_cursor = response_items.some(
        (item) => item.type === 'code-at-cursor'
      )

      if (is_code_at_cursor) {
        params.prompt_view_provider.send_message({ command: 'HIDE_PROGRESS' })
        const item = response_items.find(
          (i) => i.type === 'code-at-cursor'
        ) as any

        await vscode.commands.executeCommand(
          'codeWebChat.internal.applyCodeAtCursor',
          {
            file_path: item.file_path,
            workspace_name: item.workspace_name,
            line: item.line,
            character: item.character,
            content: item.content
          }
        )
        if (args?.tab_id !== undefined) {
          params.websocket_manager.send_code_review_accepted(args.tab_id)
        }
        return true
      }

      const has_valid_blocks =
        (args?.files_with_content && args.files_with_content.length > 0) ||
        (args?.original_states && args.original_states.length > 0) ||
        response_items.some(
          (item) => item.type === 'file' || item.type === 'diff'
        )

      if (
        !has_valid_blocks &&
        !is_intelligent_file_search_results &&
        !is_code_at_cursor &&
        !commit_message_item &&
        !code_review_description_item &&
        patch_repair_items.length === 0
      ) {
        if ((args as any)?.is_from_agentic_cli) {
          params.prompt_view_provider.send_message({
            command: 'HIDE_PROGRESS'
          })
          return false
        }
      }

      if (resolve_fn && !is_intelligent_file_search_results) {
        let created_at_for_switch: number | undefined
        let did_push_code_review_list_item = false

        if (!args?.created_at && args?.original_states === undefined) {
          const new_item: CodeReviewListItem = {
            response,
            instructions: args?.instructions,
            created_at: Date.now(),
            api_configuration_details: args?.api_configuration_details,
            cli_configuration_details: args?.cli_configuration_details,
            web_configuration_details: args?.web_configuration_details,
            is_not_looked_at: true,
            is_from_agentic_cli: args?.is_from_agentic_cli,
            is_from_code_review_command: args?.is_from_code_review_command,
            tab_id: args?.tab_id
          }

          created_at_for_switch = new_item.created_at
          did_push_code_review_list_item = true
          params.prompt_view_provider.code_review_list.push(new_item)
          params.prompt_view_provider.update_code_review_list()
        } else {
          created_at_for_switch = args?.created_at
        }

        if (
          created_at_for_switch !== undefined &&
          (args?.sandbox_dir ||
            args?.on_code_review_started ||
            args?.on_code_review_finished)
        ) {
          sandbox_sessions_by_created_at.set(created_at_for_switch, {
            sandbox_dir: args.sandbox_dir,
            on_code_review_started: args.on_code_review_started,
            on_code_review_finished: args.on_code_review_finished
          })
        }

        if (params.prompt_view_provider.code_review_switch_choice_resolver) {
          params.prompt_view_provider.send_message({
            command: 'HIDE_PROGRESS'
          })
          return false
        }

        const choice = await new Promise<'Switch' | undefined>((resolve) => {
          params.prompt_view_provider.send_message({
            command: 'HIDE_PROGRESS'
          })
          params.prompt_view_provider.code_review_switch_choice_resolver =
            resolve
          params.prompt_view_provider.show_code_review_ongoing_modal()
        })
        params.prompt_view_provider.code_review_switch_choice_resolver =
          undefined

        if (choice === 'Switch') {
          if (!did_push_code_review_list_item && !created_at_for_switch) {
            let files_for_history: FileInCodeReview[] | undefined
            let total_lines_added: number | undefined
            let total_lines_removed: number | undefined
            if (args?.original_states?.length) {
              const history_data = await build_history_files({
                original_states: args.original_states
              })
              files_for_history = history_data.files_for_history
              total_lines_added = history_data.total_lines_added
              total_lines_removed = history_data.total_lines_removed
            }
            const new_item: CodeReviewListItem = {
              response,
              instructions: args?.instructions,
              created_at: Date.now(),
              lines_added: total_lines_added,
              lines_removed: total_lines_removed,
              files: files_for_history,
              api_configuration_details: args?.api_configuration_details,
              cli_configuration_details: args?.cli_configuration_details,
              web_configuration_details: args?.web_configuration_details,
              is_not_looked_at: true,
              is_from_agentic_cli: args?.is_from_agentic_cli,
              is_from_code_review_command: args?.is_from_code_review_command,
              tab_id: args?.tab_id
            }
            created_at_for_switch = new_item.created_at
            params.prompt_view_provider.code_review_list.push(new_item)
            params.prompt_view_provider.update_code_review_list()
          }
          params.prompt_view_provider.send_message({
            command: 'SHOW_PROGRESS',
            title: t('common.progress.code-review'),
            subtitle: t('common.progress.preparing')
          })
          args = { ...args, created_at: created_at_for_switch }
          resolve_fn({ accepted_files: [] })
          if (ongoing_code_review_cleanup_promise) {
            await ongoing_code_review_cleanup_promise
          }
          if (command_lifecycle_promise) {
            await command_lifecycle_promise
          }
        } else {
          return false
        }
      }

      const output_channel = get_apply_response_output_channel()
      output_channel.clear()
      output_channel.append(response)

      is_in_progress = true
    } catch (err) {
      params.prompt_view_provider.send_message({ command: 'HIDE_PROGRESS' })
      throw err
    } finally {
      release_mutex()
    }

    command_lifecycle_promise = new Promise((resolve) => {
      resolve_command_lifecycle = resolve
    })

    if (args?.created_at) {
      const target_created_at = args.created_at
      const existing = params.prompt_view_provider.code_review_list.find(
        (i) => i.created_at === target_created_at
      )
      if (existing && existing.is_not_looked_at !== false) {
        existing.is_not_looked_at = false
        params.prompt_view_provider.update_code_review_list({
          skip_webview_update: true
        })
      }
    }

    let before_checkpoint: Checkpoint | undefined
    let saved_tab_groups: SavedTabGroups | undefined

    try {
      if (!is_intelligent_file_search_results) {
        // Save current tab groups before entering code review
        saved_tab_groups = capture_tab_groups()

        const has_valid_blocks =
          (args?.files_with_content && args.files_with_content.length > 0) ||
          (args?.original_states && args.original_states.length > 0) ||
          response_items.some(
            (item) => item.type === 'file' || item.type === 'diff'
          )

        if (
          (has_valid_blocks || args?.is_from_code_review_command) &&
          !is_code_at_cursor &&
          args?.original_states === undefined
        ) {
          params.prompt_view_provider.send_message({
            command: 'SHOW_PROGRESS',
            title: t('common.progress.code-review'),
            subtitle: t('common.progress.creating-checkpoint')
          })

          before_checkpoint = await create_checkpoint({
            workspace_context: params.workspace_context,
            extension_context: params.extension_context,
            prompt_view_provider: params.prompt_view_provider,
            trigger: 'before-code-reviewed',
            description: args?.instructions,
            hide_notification: true
          })
        }
      }

      const selected_paths_before_apply =
        params.workspace_context.get_all_selected_paths()

      const code_review_data = await process_response({
        args,
        response: response!,
        response_items,
        extension_context: params.extension_context,
        prompt_view_provider: params.prompt_view_provider,
        workspace_context: params.workspace_context,
        websocket_manager: params.websocket_manager
      })

      if (!code_review_data) {
        if (args?.created_at) {
          params.prompt_view_provider.update_code_review_list()
        }
        params.prompt_view_provider.send_message({
          command: 'HIDE_PROGRESS'
        })
        if (is_intelligent_file_search_results && args?.tab_id !== undefined) {
          params.websocket_manager.send_code_review_accepted(args.tab_id)
        }
      }

      if (code_review_data) {
        let created_at_for_code_review = args?.created_at
        if (!args?.files_with_content) {
          const { files_for_history, total_lines_added, total_lines_removed } =
            await build_history_files({
              original_states: code_review_data.original_states
            })
          const history = params.prompt_view_provider.code_review_list

          const item_to_update =
            args?.created_at &&
            history.find((i) => i.created_at === args.created_at)

          if (item_to_update) {
            item_to_update.files = files_for_history
            item_to_update.lines_added = total_lines_added
            item_to_update.lines_removed = total_lines_removed
            if (args?.tab_id !== undefined) {
              item_to_update.tab_id = args.tab_id
            }
          } else {
            created_at_for_code_review = Date.now()
            const new_item: CodeReviewListItem = {
              response: code_review_data.response,
              instructions: args?.instructions,
              code_review_description: args?.code_review_description,
              created_at: created_at_for_code_review,
              lines_added: total_lines_added,
              lines_removed: total_lines_removed,
              files: files_for_history,
              api_configuration_details: args?.api_configuration_details,
              cli_configuration_details: args?.cli_configuration_details,
              web_configuration_details: args?.web_configuration_details,
              is_from_agentic_cli: args?.is_from_agentic_cli,
              is_from_code_review_command: args?.is_from_code_review_command,
              tab_id: args?.tab_id
            }

            history.push(new_item)
          }

          params.prompt_view_provider.update_code_review_list({
            skip_webview_update: true
          })
        }

        if (
          created_at_for_code_review !== undefined &&
          (args?.sandbox_dir ||
            args?.on_code_review_started ||
            args?.on_code_review_finished)
        ) {
          sandbox_sessions_by_created_at.set(created_at_for_code_review, {
            sandbox_dir: args.sandbox_dir,
            on_code_review_started: args.on_code_review_started,
            on_code_review_finished: args.on_code_review_finished
          })
        }

        const sandbox_session =
          created_at_for_code_review !== undefined
            ? sandbox_sessions_by_created_at.get(created_at_for_code_review)
            : undefined

        const history_for_checkpoint = [
          ...params.prompt_view_provider.code_review_list
        ]
        const code_review_result = await code_review_handler({
          selected_paths_before: selected_paths_before_apply,
          original_states: code_review_data.original_states,
          chat_response: code_review_data.response,
          prompt_view_provider: params.prompt_view_provider,
          workspace_context: params.workspace_context,
          extension_context: params.extension_context,
          original_editor_state: args?.original_editor_state,
          instructions: args?.instructions,
          code_review_description: args?.code_review_description,
          created_at: created_at_for_code_review,
          api_configuration_details: args?.api_configuration_details,
          cli_configuration_details: args?.cli_configuration_details,
          web_configuration_details: args?.web_configuration_details,
          is_code_at_cursor,
          is_from_agentic_cli: args?.is_from_agentic_cli,
          is_from_code_review_command: args?.is_from_code_review_command,
          precomputed_git_baseline: args?.precomputed_git_baseline,
          sandbox_dir: args?.sandbox_dir ?? sandbox_session?.sandbox_dir,
          on_code_review_started:
            args?.on_code_review_started ??
            sandbox_session?.on_code_review_started,
          on_kept: async ({ accepted_states, code_review_description }) => {
            if (!before_checkpoint && args?.original_states !== undefined) {
              const { workspace_map, default_workspace } =
                get_workspace_map_and_default()
              const exclude_paths = new Set<string>()
              const override_contents = new Map<string, string | null>()
              for (const state of accepted_states) {
                const workspace_root = resolve_workspace_root({
                  workspace_name: state.workspace_name,
                  workspace_map,
                  default_workspace
                })
                const safe_path = create_safe_path(
                  workspace_root,
                  state.file_path
                )
                if (safe_path) {
                  exclude_paths.add(safe_path)
                  if (
                    state.is_added_in_code_review &&
                    !state.file_path_to_restore
                  ) {
                    override_contents.set(
                      safe_path,
                      state.file_state === 'new' ? null : state.content
                    )
                  }
                }
                if (state.file_path_to_restore) {
                  const restore_workspace_root = resolve_workspace_root({
                    workspace_name:
                      state.restore_workspace_name ?? state.workspace_name,
                    workspace_map,
                    default_workspace
                  })
                  const restore_safe_path = create_safe_path(
                    restore_workspace_root,
                    state.file_path_to_restore
                  )
                  if (restore_safe_path) {
                    exclude_paths.add(restore_safe_path)
                    if (state.is_added_in_code_review) {
                      override_contents.set(restore_safe_path, state.content)
                    }
                  }
                }
              }
              before_checkpoint = await create_checkpoint({
                workspace_context: params.workspace_context,
                extension_context: params.extension_context,
                prompt_view_provider: params.prompt_view_provider,
                trigger: 'before-code-reviewed',
                description: code_review_description,
                hide_notification: true,
                exclude_paths,
                override_contents:
                  override_contents.size > 0 ? override_contents : undefined
              })
            }
          }
        })

        const tab_id =
          args?.tab_id ??
          (created_at_for_code_review !== undefined
            ? history_for_checkpoint.find(
                (item) => item.created_at === created_at_for_code_review
              )?.tab_id
            : undefined)

        if (code_review_result.is_kept) {
          params.prompt_view_api_calls_manager.cancel_all_requests()
          if (tab_id !== undefined) {
            params.websocket_manager.send_code_review_accepted(tab_id)
          }

          if (before_checkpoint) {
            const updated_history_for_checkpoint =
              created_at_for_code_review !== undefined
                ? history_for_checkpoint.map((item) =>
                    item.created_at === created_at_for_code_review
                      ? {
                          ...item,
                          code_review_description:
                            code_review_result.code_review_description
                        }
                      : item
                  )
                : history_for_checkpoint

            await accept_checkpoint({
              extension_context: params.extension_context,
              checkpoint: before_checkpoint,
              history_for_checkpoint: updated_history_for_checkpoint,
              created_at_for_code_review,
              description:
                code_review_result.code_review_description ?? args?.instructions
            })
          }

          before_checkpoint = undefined
        } else if (saved_tab_groups) {
          await restore_tab_groups(saved_tab_groups)
        }

        const on_code_review_finished =
          args?.on_code_review_finished ??
          sandbox_session?.on_code_review_finished

        on_code_review_finished?.({
          is_kept: code_review_result.is_kept,
          is_dropped: code_review_result.is_dropped
        })

        if (code_review_result.is_kept) {
          for (const [
            created_at,
            session
          ] of sandbox_sessions_by_created_at.entries()) {
            if (created_at !== created_at_for_code_review) {
              session.on_code_review_finished?.({
                is_kept: false,
                is_dropped: true
              })
            }
          }
          sandbox_sessions_by_created_at.clear()
        } else if (
          created_at_for_code_review !== undefined &&
          code_review_result.is_dropped
        ) {
          sandbox_sessions_by_created_at.delete(created_at_for_code_review)
        }

        are_changes_accepted = code_review_result.is_kept
      }
    } catch (err: any) {
      params.prompt_view_provider.send_message({
        command: 'HIDE_PROGRESS'
      })
      vscode.window.showErrorMessage(
        t('command.apply-response-command.error.applying-changes', {
          msg: err.message
        })
      )
      return false
    } finally {
      try {
        if (before_checkpoint) {
          await delete_checkpoint({
            extension_context: params.extension_context,
            prompt_view_provider: params.prompt_view_provider,
            checkpoint_to_delete: before_checkpoint
          })
        }
      } finally {
        is_in_progress = false
        if (resolve_command_lifecycle) {
          resolve_command_lifecycle()
          resolve_command_lifecycle = null
          command_lifecycle_promise = null
        }
      }
    }

    return are_changes_accepted
  }

  apply_from_clipboard_instance = async (args?: ApplyFromClipboardArgs) => {
    const clipboard_text = await vscode.env.clipboard.readText()
    if (!clipboard_text) {
      vscode.window.showInformationMessage(
        t('command.apply-response-command.info.clipboard-empty')
      )
      return false
    }

    const is_single_root_folder_workspace =
      (vscode.workspace.workspaceFolders?.length ?? 0) <= 1
    const workspace_files = await get_all_workspace_files({
      workspace_context: params.workspace_context
    })

    const is_applicable = is_response_applicable({
      response: clipboard_text,
      is_single_root_folder_workspace,
      workspace_files
    })

    if (!is_applicable) {
      vscode.window.showWarningMessage(
        t('command.apply-response-command.warning.no-valid-response')
      )
      return false
    }

    const code_review_description_item =
      parse_code_review_description(clipboard_text)
    if (code_review_description_item) {
      const applied =
        await params.prompt_view_provider.handle_clipboard_code_review_description(
          {
            description: code_review_description_item.description,
            should_clear_clipboard: true
          }
        )
      if (applied && args?.tab_id !== undefined) {
        params.websocket_manager.send_code_review_accepted(args.tab_id)
      }
      return applied
    }

    await vscode.env.clipboard.writeText('')
    await params.prompt_view_provider.check_clipboard_for_applicable_response()

    return apply_response({
      response: clipboard_text,
      instructions: args?.instructions,
      web_configuration_details: args?.web_configuration_details,
      tab_id: args?.tab_id
    })
  }
}

export const abort_ongoing_code_review = async (): Promise<void> => {
  while (is_in_progress && !get_code_review_promise_resolve()) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  const resolve_fn = get_code_review_promise_resolve()
  if (resolve_fn) {
    resolve_fn({ accepted_files: [] })
  }

  if (ongoing_code_review_cleanup_promise) {
    await ongoing_code_review_cleanup_promise
  }

  if (command_lifecycle_promise) {
    await command_lifecycle_promise
  }
}

export const apply_response = async (
  args: ApplyResponseArgs
): Promise<boolean> => {
  if (!apply_response_instance) {
    throw new Error('apply_response is not initialized')
  }
  return apply_response_instance(args)
}

export const apply_from_clipboard = async (
  args?: ApplyFromClipboardArgs
): Promise<boolean> => {
  if (!apply_from_clipboard_instance) {
    throw new Error('apply_from_clipboard is not initialized')
  }
  return apply_from_clipboard_instance(args)
}
