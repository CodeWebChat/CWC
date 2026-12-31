import * as vscode from 'vscode'
import axios from 'axios'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import {
  LAST_REVIEWED_CHANGES_STATE_KEY,
  LAST_REVIEWED_CLIPBOARD_CONTENT_STATE_KEY,
  LAST_USED_PATCH_REPAIR_ACTION_STATE_KEY,
  LAST_SELECTED_WORKSPACE_FOR_PATCH_REPAIR_STATE_KEY,
  LAST_USED_AGENT_FOR_PATCH_REPAIR_STATE_KEY
} from '@/constants/state-keys'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { parse_response } from '@/features/apply-response/utils/response-parser'
import { ProvidersManager } from '@/services/providers-manager'
import {
  get_patch_repair_config,
  process_file
} from './utils/patch-repair-utils'
import { create_safe_path } from '@/utils/path-sanitizer'
import { Logger } from '@shared/utils/logger'
import { get_error_message } from '@/utils/get-error-message'
import { set_file_applied_with_patch_repair } from '@/features/apply-response/utils/code-review'
import {
  apply_response,
  apply_from_clipboard
} from '@/features/apply-response/apply-response'
import { t } from '@/i18n'
import { show_incomplete_setup_warning } from '@/utils/show-missing-configuration-notification'
import { show_configurations_quick_pick } from '@/utils/show-configurations-quick-pick'
import { get_last_used_web_configuration_key } from '@/constants/state-keys'
import {
  patch_repair_format_instructions,
  patch_repair_task_instructions,
  cli_edit_ask_requirements
} from '@/constants/instructions'
import { ConfigWebConfigurationFormat } from '@/utils/web-configuration-format-converters'
import { invoke_agentic_cli } from '@/utils/agentic-cli-invocation'
import { get_markdown_backticks } from '@/utils/get-markdown-backticks'

const in_progress_patch_repair_files = new Set<string>()

const get_patch_repair_file_key = (file: {
  file_path: string
  workspace_name?: string
}) => `${file.workspace_name || ''}:${file.file_path}`

export const handle_patch_repair = async (params: {
  prompt_view_provider: PromptViewProvider
  files_to_fix: { file_path: string; workspace_name?: string }[]
  show_quick_pick?: boolean
  is_auto_run?: boolean
}): Promise<void> => {
  const files_to_fix = params.files_to_fix.filter(
    (f) => !in_progress_patch_repair_files.has(get_patch_repair_file_key(f))
  )

  if (files_to_fix.length === 0) {
    if (params.files_to_fix.length > 0) {
      vscode.window.showInformationMessage(
        t('views.prompt.handlers.handle-patch-repair.info.already-in-progress')
      )
    }
    return
  }

  const acquired_keys = files_to_fix.map(get_patch_repair_file_key)
  for (const key of acquired_keys) {
    in_progress_patch_repair_files.add(key)
  }

  let retry_remaining_files: { file_path: string; workspace_name?: string }[] =
    []

  try {
    const original_states =
      params.prompt_view_provider.extension_context.workspaceState.get<
        OriginalFileState[]
      >(LAST_REVIEWED_CHANGES_STATE_KEY)
    const last_response =
      params.prompt_view_provider.extension_context.workspaceState.get<string>(
        LAST_REVIEWED_CLIPBOARD_CONTENT_STATE_KEY
      )

    if (!original_states || !last_response) {
      vscode.window.showErrorMessage(
        t(
          'views.prompt.handlers.handle-patch-repair.error.patch-repair-context-not-found'
        )
      )
      return
    }

    const failed_files = original_states.filter((s) =>
      files_to_fix.some(
        (f) =>
          f.file_path === s.file_path && f.workspace_name === s.workspace_name
      )
    )

    if (failed_files.length === 0) {
      return
    }

    const successful_files = new Set<string>()

    const is_single_root_folder_workspace =
      (vscode.workspace.workspaceFolders?.length ?? 0) <= 1
    const parsed_response = parse_response({
      response: last_response,
      is_single_root_folder_workspace
    })

    const default_workspace_path =
      vscode.workspace.workspaceFolders?.[0]?.uri.fsPath

    const files_to_process = failed_files
      .map((file_state) => {
        const relevant_item = parsed_response.find((item) => {
          if (item.type === 'file' || item.type === 'code-at-cursor') {
            return (
              item.file_path === file_state.file_path &&
              (!item.workspace_name ||
                item.workspace_name === file_state.workspace_name)
            )
          }
          if (item.type === 'diff') {
            return (
              (item.file_path === file_state.file_path ||
                item.new_file_path === file_state.file_path) &&
              (!item.workspace_name ||
                item.workspace_name === file_state.workspace_name)
            )
          }
          return false
        })

        let instructions = ''
        if (
          relevant_item &&
          (relevant_item.type === 'file' ||
            relevant_item.type === 'diff' ||
            relevant_item.type === 'code-at-cursor')
        ) {
          instructions = relevant_item.content
        }

        let workspace_root = default_workspace_path!
        if (file_state.workspace_name) {
          const folder = vscode.workspace.workspaceFolders?.find(
            (f) => f.name === file_state.workspace_name
          )
          if (folder) workspace_root = folder.uri.fsPath
        }

        const safe_path = create_safe_path(workspace_root, file_state.file_path)

        return {
          file_state,
          instructions,
          safe_path
        }
      })
      .filter((item) => item.instructions && item.safe_path)

    if (files_to_process.length === 0) return

    const providers_manager = new ProvidersManager(
      params.prompt_view_provider.extension_context
    )

    const api_configurations = await providers_manager.get_api_configurations()

    let skip_action_quick_pick = false
    if (params.is_auto_run) {
      const default_config =
        await providers_manager.get_default_patch_repair_api_configuration()
      if (default_config || api_configurations.length === 1) {
        skip_action_quick_pick = true
      } else {
        return
      }
    }

    let action: string | undefined = 'make-api'

    if (skip_action_quick_pick) {
      action = 'make-api'
    } else {
      action = await new Promise<string | undefined>((resolve) => {
        const quick_pick = vscode.window.createQuickPick<
          vscode.QuickPickItem & { id: string }
        >()
        quick_pick.items = [
          {
            label: t('common.action.send-request'),
            id: 'make-api'
          },
          {
            label: t('common.action.invoke-agent'),
            id: 'invoke-agent'
          },
          ...(params.prompt_view_provider.websocket_server_instance.is_connected_with_browser()
            ? [
                {
                  label: t('common.action.autofill-chatbot'),
                  id: 'autofill'
                }
              ]
            : []),
          {
            label: t('common.action.copy-prompt'),
            id: 'copy'
          },
          {
            label: 'Apply from clipboard',
            id: 'apply-from-clipboard'
          }
        ]

        const last_action_id =
          params.prompt_view_provider.extension_context.workspaceState.get<string>(
            LAST_USED_PATCH_REPAIR_ACTION_STATE_KEY
          ) ??
          params.prompt_view_provider.extension_context.globalState.get<string>(
            LAST_USED_PATCH_REPAIR_ACTION_STATE_KEY
          )

        const active_item = last_action_id
          ? quick_pick.items.find((i) => i.id === last_action_id)
          : undefined

        if (active_item) {
          quick_pick.activeItems = [active_item]
        } else if (quick_pick.items.length > 0) {
          quick_pick.activeItems = [quick_pick.items[0]]
        }

        quick_pick.title = 'Patch Repair'
        quick_pick.placeholder = t(
          'common.action-quick-pick.placeholder.no-tokens'
        )
        quick_pick.buttons = [
          {
            iconPath: new vscode.ThemeIcon('close'),
            tooltip: t('common.close')
          }
        ]

        let is_resolved = false

        quick_pick.onDidTriggerButton(() => {
          quick_pick.hide()
        })

        quick_pick.onDidAccept(() => {
          is_resolved = true
          resolve(quick_pick.selectedItems[0]?.id)
          quick_pick.hide()
        })

        quick_pick.onDidHide(() => {
          if (!is_resolved) {
            resolve(undefined)
          }
          quick_pick.dispose()
        })

        quick_pick.show()
      })

      if (!action) return

      if (action !== 'apply-from-clipboard') {
        params.prompt_view_provider.extension_context.workspaceState.update(
          LAST_USED_PATCH_REPAIR_ACTION_STATE_KEY,
          action
        )
        params.prompt_view_provider.extension_context.globalState.update(
          LAST_USED_PATCH_REPAIR_ACTION_STATE_KEY,
          action
        )
      }
    }

    if (action === 'apply-from-clipboard') {
      await apply_from_clipboard()
      return
    }

    if (action === 'invoke-agent') {
      let cli_prompt = ''
      for (const item of files_to_process) {
        const backticks = get_markdown_backticks(item.file_state.content)
        const display_path =
          !is_single_root_folder_workspace && item.file_state.workspace_name
            ? `${item.file_state.workspace_name}/${item.file_state.file_path}`
            : item.file_state.file_path
        cli_prompt += `# File: \`${display_path}\`\n\n${backticks}\n${item.file_state.content}\n${backticks}\n\n${item.instructions}\n\n`
      }
      cli_prompt += `# Output formatting\n\n`
      cli_prompt += `${patch_repair_format_instructions}\n\n`
      cli_prompt += `# Requirements\n\n- ${cli_edit_ask_requirements.disable_tool_calling}\n\n`
      cli_prompt += `# Task\n\n${patch_repair_task_instructions}`

      const invoke_cli_result = await invoke_agentic_cli({
        workspace_context: params.prompt_view_provider.workspace_context,
        extension_context: params.prompt_view_provider.extension_context,
        build_prompt: async () => cli_prompt,
        notification_title: 'Patch Repair',
        execution_mode: 'headless',
        last_selected_workspace_state_key:
          LAST_SELECTED_WORKSPACE_FOR_PATCH_REPAIR_STATE_KEY,
        agent_state_key: LAST_USED_AGENT_FOR_PATCH_REPAIR_STATE_KEY,
        default_agent_key: 'isDefaultForPatchRepair',
        show_back_button: true,
        isolate_in_temp_dir: true
      })

      if (invoke_cli_result === 'back') {
        return handle_patch_repair({
          ...params,
          show_quick_pick: false,
          is_auto_run: false
        })
      }

      if (!invoke_cli_result) {
        return
      }

      await apply_response({
        response: invoke_cli_result.agent_output
      })
      return
    }

    if (action === 'copy') {
      let chatbot_prompt = ''
      for (const item of files_to_process) {
        const backticks = get_markdown_backticks(item.file_state.content)
        const display_path =
          !is_single_root_folder_workspace && item.file_state.workspace_name
            ? `${item.file_state.workspace_name}/${item.file_state.file_path}`
            : item.file_state.file_path
        chatbot_prompt += `# File: \`${display_path}\`\n\n${backticks}\n${item.file_state.content}\n${backticks}\n\n${item.instructions}\n\n`
      }
      chatbot_prompt += `# Output formatting\n\n`
      chatbot_prompt += `${patch_repair_format_instructions}\n\n`
      chatbot_prompt += `# Task\n\n${patch_repair_task_instructions}`

      await vscode.env.clipboard.writeText(chatbot_prompt)
      vscode.window.showInformationMessage(
        t('common.info.copied-to-clipboard', { item: 'Prompt' })
      )
      return
    }

    if (action === 'autofill') {
      const config = vscode.workspace.getConfiguration('codeWebChat')
      const default_web_configurations =
        config.inspect<ConfigWebConfigurationFormat[]>(
          'chatbots'
        )!.defaultValue!
      const all_web_configurations =
        config.get<ConfigWebConfigurationFormat[]>('chatbots') ??
        default_web_configurations
      const valid_web_configurations = all_web_configurations.filter(
        (c) => c.chatbot
      )

      if (valid_web_configurations.length === 0) {
        show_incomplete_setup_warning('web')
        return
      }

      let selected_web_configuration_name: string | undefined

      const default_web_config = valid_web_configurations.find(
        (c) => c.isDefaultForPatchRepair
      )

      if (default_web_config) {
        selected_web_configuration_name = default_web_config.name
      } else if (valid_web_configurations.length === 1) {
        selected_web_configuration_name = valid_web_configurations[0].name
      } else {
        const recents_key = get_last_used_web_configuration_key('patch-repair')
        const last_selected_name =
          params.prompt_view_provider.extension_context.workspaceState.get<string>(
            recents_key
          ) ??
          params.prompt_view_provider.extension_context.globalState.get<string>(
            recents_key
          )

        const result = await show_configurations_quick_pick({
          items: valid_web_configurations,
          type: 'web',
          last_selected_id: last_selected_name,
          show_back_button: true
        })

        if (result === 'back') {
          return handle_patch_repair({
            ...params,
            show_quick_pick: false,
            is_auto_run: false
          })
        }

        if (!result) {
          return
        }
        selected_web_configuration_name = result.item.name

        if (selected_web_configuration_name) {
          params.prompt_view_provider.extension_context.workspaceState.update(
            recents_key,
            selected_web_configuration_name
          )
          params.prompt_view_provider.extension_context.globalState.update(
            recents_key,
            selected_web_configuration_name
          )
        }
      }

      if (selected_web_configuration_name) {
        let chatbot_prompt = ''
        for (const item of files_to_process) {
          const backticks = get_markdown_backticks(item.file_state.content)
          const display_path =
            !is_single_root_folder_workspace && item.file_state.workspace_name
              ? `${item.file_state.workspace_name}/${item.file_state.file_path}`
              : item.file_state.file_path
          chatbot_prompt += `# File: \`${display_path}\`\n\n${backticks}\n${item.file_state.content}\n${backticks}\n\n${item.instructions}\n\n`
        }
        chatbot_prompt += `# Output formatting\n\n`
        chatbot_prompt += `${patch_repair_format_instructions}\n\n`
        chatbot_prompt += `# Task\n\n${patch_repair_task_instructions}`

        const sent =
          await params.prompt_view_provider.websocket_server_instance.initialize_chat(
            {
              text: chatbot_prompt,
              web_configuration_name: selected_web_configuration_name,
              inject_apply_response_button: true
            }
          )

        if (sent) {
          vscode.window.showInformationMessage(
            t('common.info.continue-in-browser')
          )
        }
      }

      return
    }

    const api_configuration_result = await get_patch_repair_config({
      providers_manager,
      show_quick_pick: params.show_quick_pick ?? false,
      extension_context: params.prompt_view_provider.extension_context,
      show_back_button: !skip_action_quick_pick
    })

    if (api_configuration_result === 'back') {
      return handle_patch_repair({
        ...params,
        show_quick_pick: false,
        is_auto_run: false
      })
    }

    if (!api_configuration_result) return

    const {
      provider: api_provider,
      api_configuration: patch_repair_api_configuration
    } = api_configuration_result

    const batch_abort_controllers: AbortController[] = []

    try {
      await Promise.all(
        files_to_process.map(
          async ({ file_state, instructions, safe_path }) => {
            if (!safe_path) return

            const file_path = file_state.file_path
            const workspace_name = file_state.workspace_name

            const abort_controller = new AbortController()
            batch_abort_controllers.push(abort_controller)

            params.prompt_view_provider.patch_repair_abort_controllers.push({
              controller: abort_controller,
              file_path,
              workspace_name
            })

            params.prompt_view_provider.send_message({
              command: 'UPDATE_FILE_PROGRESS',
              file_path,
              workspace_name,
              is_applying: true,
              apply_status: 'waiting'
            })

            const on_thinking_chunk = () => {
              params.prompt_view_provider.send_message({
                command: 'UPDATE_FILE_PROGRESS',
                file_path,
                workspace_name,
                is_applying: true,
                apply_status: 'thinking'
              })
            }

            const original_file_size = file_state.content.length
            const estimated_total_tokens = Math.ceil(original_file_size / 4)

            const on_chunk = (
              tokens_per_second: number,
              total_tokens: number
            ) => {
              let progress: number | undefined
              if (estimated_total_tokens > 0) {
                progress = Math.min(
                  Math.round((total_tokens / estimated_total_tokens) * 100),
                  100
                )
              }

              params.prompt_view_provider.send_message({
                command: 'UPDATE_FILE_PROGRESS',
                file_path,
                workspace_name,
                is_applying: true,
                apply_status: 'receiving',
                apply_progress: progress,
                apply_tokens_per_second: tokens_per_second
              })
            }

            try {
              const updated_content = await process_file({
                base_url: api_provider.base_url,
                api_key: api_provider.api_key,
                provider: api_provider,
                model: patch_repair_api_configuration.model,
                reasoning_effort:
                  patch_repair_api_configuration.reasoning_effort,
                file_path,
                file_content: file_state.content,
                instruction: instructions,
                abort_signal: abort_controller.signal,
                on_chunk,
                on_thinking_chunk
              })

              if (updated_content) {
                params.prompt_view_provider.send_message({
                  command: 'UPDATE_FILE_PROGRESS',
                  file_path,
                  workspace_name,
                  is_applying: true,
                  apply_status: 'done',
                  apply_progress: 100
                })

                const original_ends_with_newline =
                  file_state.content.endsWith('\n')
                const updated_ends_with_newline = updated_content.endsWith('\n')

                let final_content = updated_content
                if (original_ends_with_newline && !updated_ends_with_newline) {
                  final_content = updated_content + '\n'
                } else if (
                  !original_ends_with_newline &&
                  updated_ends_with_newline
                ) {
                  final_content = updated_content.slice(0, -1)
                }

                if (set_file_applied_with_patch_repair) {
                  set_file_applied_with_patch_repair({
                    file_path,
                    workspace_name,
                    new_content: final_content
                  })
                }

                if (file_state.file_path_to_restore) {
                  let old_workspace_root = default_workspace_path!
                  const old_workspace_name =
                    file_state.restore_workspace_name ?? workspace_name
                  if (old_workspace_name) {
                    const folder = vscode.workspace.workspaceFolders?.find(
                      (f) => f.name === old_workspace_name
                    )
                    if (folder) old_workspace_root = folder.uri.fsPath
                  }
                  const old_safe_path = create_safe_path(
                    old_workspace_root,
                    file_state.file_path_to_restore
                  )
                  if (old_safe_path) {
                    try {
                      await vscode.workspace.fs.delete(
                        vscode.Uri.file(old_safe_path)
                      )
                    } catch {
                      // Ignore
                    }
                  }
                }

                await vscode.workspace.fs.writeFile(
                  vscode.Uri.file(safe_path),
                  new Uint8Array(Buffer.from(final_content, 'utf8'))
                )

                successful_files.add(
                  workspace_name ? `${workspace_name}:${file_path}` : file_path
                )
              }
            } catch (error) {
              const error_msg = get_error_message(error)
              if (
                !axios.isCancel(error) &&
                error_msg !== 'User cancelled the operation' &&
                error_msg !=
                  'Batch operation failed, triggering configuration selection.' &&
                error_msg !== 'Code review finished.'
              ) {
                Logger.error({
                  function_name: 'handle_patch_repair',
                  message: 'Error during process_file',
                  data: { error, file_path }
                })

                vscode.window.showErrorMessage(
                  t(
                    'views.prompt.handlers.handle-patch-repair.error.applying-changes-generic-error',
                    {
                      msg: error_msg
                    }
                  )
                )
              }

              if (
                error_msg !== 'Code review finished.' &&
                error_msg !== 'User cancelled the operation'
              ) {
                batch_abort_controllers.forEach((controller) => {
                  controller.abort(
                    'Batch operation failed, triggering configuration selection.'
                  )
                })
              }

              throw error
            } finally {
              params.prompt_view_provider.send_message({
                command: 'UPDATE_FILE_PROGRESS',
                file_path,
                workspace_name,
                is_applying: false
              })

              const index =
                params.prompt_view_provider.patch_repair_abort_controllers.findIndex(
                  (s) => s.controller === abort_controller
                )
              if (index > -1) {
                params.prompt_view_provider.patch_repair_abort_controllers.splice(
                  index,
                  1
                )
              }
            }
          }
        )
      )
    } catch (error) {
      const error_msg = get_error_message(error)
      if (
        error_msg === 'Code review finished.' ||
        error_msg === 'User cancelled the operation'
      ) {
        return
      }

      const remaining_files = files_to_fix.filter((f) => {
        const key = f.workspace_name
          ? `${f.workspace_name}:${f.file_path}`
          : f.file_path
        return !successful_files.has(key)
      })

      if (remaining_files.length > 0) {
        retry_remaining_files = remaining_files
      }
    }
  } finally {
    for (const key of acquired_keys) {
      in_progress_patch_repair_files.delete(key)
    }
  }

  if (retry_remaining_files.length > 0) {
    await handle_patch_repair({
      prompt_view_provider: params.prompt_view_provider,
      files_to_fix: retry_remaining_files,
      show_quick_pick: true
    })
  }
}
