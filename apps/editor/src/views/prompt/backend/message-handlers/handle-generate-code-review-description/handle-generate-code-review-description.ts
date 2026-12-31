import * as fs from 'fs'
import * as vscode from 'vscode'
import axios from 'axios'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { GenerateCodeReviewDescriptionMessage } from '@/views/prompt/types/messages'
import { t } from '@/i18n'
import {
  get_last_used_web_configuration_key,
  LAST_USED_CODE_REVIEW_DESCRIPTION_ACTION_STATE_KEY,
  LAST_USE_CONTEXT_FILES_FOR_CODE_REVIEW_DESCRIPTION_STATE_KEY,
  LAST_SELECTED_WORKSPACE_FOR_CODE_REVIEW_DESCRIPTION_STATE_KEY,
  LAST_USED_AGENT_FOR_CODE_REVIEW_DESCRIPTION_STATE_KEY
} from '@/constants/state-keys'
import { display_token_count } from '@shared/utils/display-token-count'
import { show_configurations_quick_pick } from '@/utils/show-configurations-quick-pick'
import { show_incomplete_setup_warning } from '@/utils/show-missing-configuration-notification'
import { ConfigWebConfigurationFormat } from '@/utils/web-configuration-format-converters'
import { get_error_message } from '@/utils/get-error-message'
import { strip_wrapping_quotes } from '@/commands/generate-commit-message-commands/utils/strip-wrapping-quotes'
import { invoke_agentic_cli } from '@/utils/agentic-cli-invocation'
import { FilesCollector } from '@/utils/files-collector'
import { build_code_review_description_prompt } from './utils/build-code-review-description-prompt'
import { get_code_review_description_api_configuration } from './utils/get-code-review-description-config'
import { generate_code_review_description_with_api } from './utils/generate-code-review-description-with-api'

export const handle_generate_code_review_description = async (
  prompt_view_provider: PromptViewProvider,
  message: GenerateCodeReviewDescriptionMessage
): Promise<void> => {
  if (!vscode.workspace.isTrusted) {
    vscode.window.showWarningMessage(t('common.error.workspace-not-trusted'))
    return
  }

  if (prompt_view_provider.is_generating_code_review_description) {
    vscode.window.showInformationMessage(
      t(
        'views.prompt.handlers.handle-generate-code-review-description.info.already-in-progress'
      )
    )
    return
  }

  const active_context = prompt_view_provider.active_code_review_context
  if (!active_context || active_context.prepared_files.length === 0) {
    vscode.window.showWarningMessage(
      t('command.apply-response-command.warning.no-ongoing-code-review')
    )
    return
  }

  prompt_view_provider.is_generating_code_review_description = true
  try {
    const checked_identifiers = new Set(
      message.checked_files.map(
        (f) => `${f.workspace_name || ''}:${f.file_path}`
      )
    )

    const checked_prepared_files = active_context.prepared_files.filter((pf) =>
      checked_identifiers.has(
        `${pf.reviewable_file.workspace_name || ''}:${pf.reviewable_file.file_path}`
      )
    )

    const target_prepared_files =
      checked_prepared_files.length > 0
        ? checked_prepared_files
        : active_context.prepared_files

    const target_sanitized_paths = new Set(
      target_prepared_files.map((pf) => pf.sanitized_path)
    )

    let context_files_part1: string[] = []
    let context_files_part2: string[] = []
    if (!active_context.is_from_code_review_command) {
      const selected_paths = prompt_view_provider.workspace_context
        .get_all_selected_paths()
        .filter((p) => {
          if (target_sanitized_paths.has(p)) return false
          try {
            return fs.statSync(p).isFile()
          } catch {
            return false
          }
        })

      if (selected_paths.length > 0) {
        const sorted = FilesCollector.sort_context_files({
          workspace_context: prompt_view_provider.workspace_context,
          files: selected_paths
        })
        context_files_part1 = sorted.other_files
        context_files_part2 = sorted.recent_files
      }
    }

    const prompt_diffs_only = await build_code_review_description_prompt({
      prepared_files: target_prepared_files,
      workspace_context: prompt_view_provider.workspace_context,
      diffs_only: true
    })

    const prompt_whole_files = await build_code_review_description_prompt({
      prepared_files: target_prepared_files,
      workspace_context: prompt_view_provider.workspace_context,
      diffs_only: false
    })

    let prompt_whole_files_with_context:
      | {
          api_prompt: string
          api_prompt_part1: string
          api_prompt_part2: string
          chatbot_prompt: string
          cli_prompt: string
        }
      | undefined = undefined

    if (context_files_part1.length > 0 || context_files_part2.length > 0) {
      prompt_whole_files_with_context =
        await build_code_review_description_prompt({
          prepared_files: target_prepared_files,
          context_files_part1,
          context_files_part2,
          workspace_context: prompt_view_provider.workspace_context,
          diffs_only: false
        })
    }

    const action_make_api = t('common.action.send-request')
    const action_invoke_agent = t('common.action.invoke-agent')
    const action_autofill_chatbot = t('common.action.autofill-chatbot')
    const action_copy_prompt = t('common.action.copy-prompt')

    const config = vscode.workspace.getConfiguration('codeWebChat')
    const default_action_default = config.inspect<
      | 'ask'
      | 'send-request'
      | 'invoke-agent'
      | 'autofill-chatbot'
      | 'copy-prompt'
    >('defaultActionForCodeReviewDescription')!.defaultValue!
    const default_action =
      config.get<
        | 'ask'
        | 'send-request'
        | 'invoke-agent'
        | 'autofill-chatbot'
        | 'copy-prompt'
      >('defaultActionForCodeReviewDescription') ?? default_action_default

    const map_default_action_to_id = (
      action: typeof default_action
    ): string | undefined => {
      switch (action) {
        case 'send-request':
          return 'make-api'
        case 'invoke-agent':
          return 'invoke-agent'
        case 'autofill-chatbot':
          return 'autofill'
        case 'copy-prompt':
          return 'copy'
        default:
          return undefined
      }
    }

    const diffs_only_tokens = Math.ceil(prompt_diffs_only.api_prompt.length / 4)
    const whole_files_tokens = Math.ceil(
      prompt_whole_files.api_prompt.length / 4
    )
    const whole_files_with_context_tokens = prompt_whole_files_with_context
      ? Math.ceil(prompt_whole_files_with_context.api_prompt.length / 4)
      : whole_files_tokens
    const has_context_files =
      whole_files_with_context_tokens > whole_files_tokens
    const has_context_step =
      has_context_files || diffs_only_tokens < whole_files_tokens

    let show_quick_pick = false
    let current_action: string | undefined = undefined
    let skip_default_action = false
    let action_completed = false
    let final_api_prompt: string | undefined = undefined
    let final_api_prompt_part1: string | undefined = undefined
    let final_api_prompt_part2: string | undefined = undefined
    let final_chatbot_prompt: string | undefined = undefined
    let final_cli_prompt: string | undefined = undefined

    let step: 'context' | 'action' | 'execute' = 'context'

    while (!action_completed) {
      if (step === 'context') {
        final_api_prompt = prompt_whole_files.api_prompt
        final_api_prompt_part1 = prompt_whole_files.api_prompt_part1
        final_api_prompt_part2 = prompt_whole_files.api_prompt_part2
        final_chatbot_prompt = prompt_whole_files.chatbot_prompt
        final_cli_prompt = prompt_whole_files.cli_prompt

        if (has_context_step) {
          const whole_files_with_context_label = t(
            'common.label.whole-files-with-context'
          )
          const whole_files_label = t('common.label.whole-files')
          const diffs_only_label = t('common.label.diffs-only')
          const last_selected_id =
            prompt_view_provider.extension_context.workspaceState.get<string>(
              LAST_USE_CONTEXT_FILES_FOR_CODE_REVIEW_DESCRIPTION_STATE_KEY,
              'whole-files-with-context'
            )

          const answer = await new Promise<string | undefined>((resolve) => {
            const quick_pick = vscode.window.createQuickPick<
              vscode.QuickPickItem & { id: string }
            >()

            const items: (vscode.QuickPickItem & { id: string })[] = []

            if (diffs_only_tokens < whole_files_tokens) {
              items.push({
                label: diffs_only_label,
                description: display_token_count(diffs_only_tokens),
                id: 'diffs-only'
              })
            }

            items.push({
              label: whole_files_label,
              description: display_token_count(whole_files_tokens),
              id: 'whole-files'
            })

            if (has_context_files) {
              items.push({
                label: whole_files_with_context_label,
                description: display_token_count(
                  whole_files_with_context_tokens
                ),
                id: 'whole-files-with-context'
              })
            }

            quick_pick.items = items
            quick_pick.activeItems = [
              quick_pick.items.find((i) => i.id === last_selected_id) ||
                quick_pick.items[quick_pick.items.length - 1]
            ]
            quick_pick.title = t(
              'views.prompt.handlers.handle-generate-code-review-description.attach-context-files.title'
            )
            quick_pick.placeholder = t(
              'common.placeholder.choose-what-to-include-in-prompt'
            )
            const close_button = {
              iconPath: new vscode.ThemeIcon('close'),
              tooltip: t('common.close')
            }
            quick_pick.buttons = [close_button]

            let is_resolved = false

            quick_pick.onDidTriggerButton((button) => {
              if (button === close_button) {
                is_resolved = true
                resolve(undefined)
                quick_pick.hide()
              }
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

          if (answer === undefined) {
            return
          }

          prompt_view_provider.extension_context.workspaceState.update(
            LAST_USE_CONTEXT_FILES_FOR_CODE_REVIEW_DESCRIPTION_STATE_KEY,
            answer
          )

          if (
            answer === 'whole-files-with-context' &&
            prompt_whole_files_with_context
          ) {
            final_api_prompt = prompt_whole_files_with_context.api_prompt
            final_api_prompt_part1 =
              prompt_whole_files_with_context.api_prompt_part1
            final_api_prompt_part2 =
              prompt_whole_files_with_context.api_prompt_part2
            final_chatbot_prompt =
              prompt_whole_files_with_context.chatbot_prompt
            final_cli_prompt = prompt_whole_files_with_context.cli_prompt
          } else if (answer === 'diffs-only') {
            final_api_prompt = prompt_diffs_only.api_prompt
            final_api_prompt_part1 = prompt_diffs_only.api_prompt_part1
            final_api_prompt_part2 = prompt_diffs_only.api_prompt_part2
            final_chatbot_prompt = prompt_diffs_only.chatbot_prompt
            final_cli_prompt = prompt_diffs_only.cli_prompt
          }
        }
        step = 'action'
      } else if (step === 'action') {
        if (!current_action) {
          const mapped_default = !skip_default_action
            ? map_default_action_to_id(default_action)
            : undefined

          if (mapped_default) {
            current_action = mapped_default
          } else {
            skip_default_action = false
            current_action = await new Promise<string | undefined | 'back'>(
              (resolve) => {
                const quick_pick = vscode.window.createQuickPick<
                  vscode.QuickPickItem & { id: string }
                >()
                quick_pick.items = [
                  { label: action_make_api, id: 'make-api' },
                  { label: action_invoke_agent, id: 'invoke-agent' },
                  ...(prompt_view_provider.websocket_server_instance.is_connected_with_browser()
                    ? [{ label: action_autofill_chatbot, id: 'autofill' }]
                    : []),
                  { label: action_copy_prompt, id: 'copy' }
                ]

                const last_action_id =
                  prompt_view_provider.extension_context.workspaceState.get<string>(
                    LAST_USED_CODE_REVIEW_DESCRIPTION_ACTION_STATE_KEY
                  )

                const active_item = last_action_id
                  ? quick_pick.items.find((i) => i.id === last_action_id)
                  : undefined

                if (active_item) {
                  quick_pick.activeItems = [active_item]
                } else if (quick_pick.items.length > 0) {
                  quick_pick.activeItems = [quick_pick.items[0]]
                }

                quick_pick.title = t(
                  'views.prompt.handlers.handle-generate-code-review-description.action-quick-pick.title'
                )

                const token_count = Math.ceil(final_api_prompt!.length / 4)
                quick_pick.placeholder = t(
                  'command.generate-commit-message-command.action-quick-pick.placeholder',
                  { tokens: display_token_count(token_count) }
                )

                quick_pick.ignoreFocusOut = has_context_step

                const close_button = {
                  iconPath: new vscode.ThemeIcon('close'),
                  tooltip: t('common.close')
                }

                quick_pick.buttons = [
                  ...(has_context_step ? [vscode.QuickInputButtons.Back] : []),
                  close_button
                ]

                let is_resolved = false

                quick_pick.onDidTriggerButton((button) => {
                  if (button === vscode.QuickInputButtons.Back) {
                    is_resolved = true
                    resolve('back')
                    quick_pick.hide()
                  } else if (button === close_button) {
                    is_resolved = true
                    resolve(undefined)
                    quick_pick.hide()
                  }
                })

                quick_pick.onDidAccept(() => {
                  is_resolved = true
                  resolve(quick_pick.selectedItems[0]?.id)
                  quick_pick.hide()
                })

                quick_pick.onDidHide(() => {
                  if (!is_resolved) {
                    resolve(has_context_step ? 'back' : undefined)
                  }
                  quick_pick.dispose()
                })

                quick_pick.show()
              }
            )

            if (current_action === 'back') {
              current_action = undefined
              if (has_context_step) {
                step = 'context'
                continue
              }
              return
            }

            if (!current_action) {
              return
            }

            prompt_view_provider.extension_context.workspaceState.update(
              LAST_USED_CODE_REVIEW_DESCRIPTION_ACTION_STATE_KEY,
              current_action
            )
          }
        }

        step = 'execute'
      } else if (step === 'execute') {
        const action = current_action

        if (action === 'copy') {
          await vscode.env.clipboard.writeText(final_chatbot_prompt!)
          vscode.window.showInformationMessage(
            t('common.info.copied-to-clipboard', {
              item: 'Prompt',
              tokens: display_token_count(
                Math.ceil(final_api_prompt!.length / 4)
              )
            })
          )
          return
        }

        if (action === 'autofill') {
          if (
            !prompt_view_provider.websocket_server_instance.is_connected_with_browser()
          ) {
            skip_default_action = true
            current_action = undefined
            step = 'action'
            continue
          }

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
            skip_default_action = true
            current_action = undefined
            step = 'action'
            continue
          }

          let selected_web_configuration_name: string | undefined

          const default_web_config = valid_web_configurations.find(
            (c) => c.isDefaultForCodeReviewDescription
          )

          if (default_web_config) {
            selected_web_configuration_name = default_web_config.name
          } else if (valid_web_configurations.length === 1) {
            selected_web_configuration_name = valid_web_configurations[0].name
          } else {
            const recents_key = get_last_used_web_configuration_key(
              'code-review-description'
            )
            const last_selected_name =
              prompt_view_provider.extension_context.workspaceState.get<string>(
                recents_key
              ) ??
              prompt_view_provider.extension_context.globalState.get<string>(
                recents_key
              )

            const result = await show_configurations_quick_pick({
              items: valid_web_configurations,
              type: 'web',
              last_selected_id: last_selected_name,
              show_back_button: true,
              ignore_focus_out: true
            })

            if (result === 'back') {
              current_action = undefined
              if (default_action !== 'ask' && !skip_default_action) {
                if (has_context_step) {
                  step = 'context'
                  continue
                }
                return
              }
              step = 'action'
              continue
            } else if (!result) {
              return
            }
            selected_web_configuration_name = result.item.name

            if (selected_web_configuration_name) {
              prompt_view_provider.extension_context.workspaceState.update(
                recents_key,
                selected_web_configuration_name
              )
              prompt_view_provider.extension_context.globalState.update(
                recents_key,
                selected_web_configuration_name
              )
            }
          }

          if (selected_web_configuration_name) {
            const sent =
              await prompt_view_provider.websocket_server_instance.initialize_chat(
                {
                  text: final_chatbot_prompt!,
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

        if (action === 'invoke-agent') {
          const invoke_cli_result = await invoke_agentic_cli({
            workspace_context: prompt_view_provider.workspace_context,
            extension_context: prompt_view_provider.extension_context,
            build_prompt: async () => final_cli_prompt!,
            notification_title: t(
              'views.prompt.handlers.handle-generate-code-review-description.progress.title'
            ),
            execution_mode: 'headless',
            last_selected_workspace_state_key:
              LAST_SELECTED_WORKSPACE_FOR_CODE_REVIEW_DESCRIPTION_STATE_KEY,
            agent_state_key:
              LAST_USED_AGENT_FOR_CODE_REVIEW_DESCRIPTION_STATE_KEY,
            default_agent_key: 'isDefaultForCodeReviewDescription',
            show_back_button: true,
            isolate_in_temp_dir: true
          })

          if (invoke_cli_result === 'back') {
            current_action = undefined
            if (default_action !== 'ask' && !skip_default_action) {
              if (has_context_step) {
                step = 'context'
                continue
              }
              return
            }
            step = 'action'
            continue
          }

          if (!invoke_cli_result) {
            return
          }

          let response_text = invoke_cli_result.agent_output
          const match = response_text.match(
            /\*\*Code review description:\*\*\s*([\s\S]*)/i
          )
          if (match) {
            response_text = match[1].trim()
          }
          response_text = strip_wrapping_quotes(response_text)

          if (!response_text.trim()) {
            vscode.window.showWarningMessage(
              t('command.generate-commit-message-command.info.empty-response')
            )
            current_action = undefined
            step = 'action'
            continue
          }

          await prompt_view_provider.apply_code_review_description(
            response_text
          )
          action_completed = true
        } else {
          const api_configuration_data =
            await get_code_review_description_api_configuration({
              extension_context: prompt_view_provider.extension_context,
              show_back_button: true,
              show_quick_pick
            })

          show_quick_pick = false

          if (api_configuration_data === 'back') {
            current_action = undefined
            if (default_action !== 'ask' && !skip_default_action) {
              if (has_context_step) {
                step = 'context'
                continue
              }
              return
            }
            step = 'action'
            continue
          }

          if (!api_configuration_data) {
            return
          }

          try {
            const description = await generate_code_review_description_with_api(
              {
                base_url: api_configuration_data.base_url,
                provider: api_configuration_data.provider,
                api_configuration: api_configuration_data.api_configuration,
                part1: final_api_prompt_part1!,
                part2: final_api_prompt_part2!
              }
            )
            await prompt_view_provider.apply_code_review_description(
              description
            )
            action_completed = true
          } catch (error) {
            const error_msg = get_error_message(error)
            if (
              axios.isCancel(error) ||
              error_msg === 'Operation cancelled by user'
            ) {
              show_quick_pick = true
              continue
            } else {
              if (error_msg === 'API returned an empty response') {
                vscode.window.showWarningMessage(
                  t(
                    'command.generate-commit-message-command.info.empty-response'
                  )
                )
              }
              show_quick_pick = true
              continue
            }
          }
        }
      }
    }
  } finally {
    prompt_view_provider.is_generating_code_review_description = false
  }
}
