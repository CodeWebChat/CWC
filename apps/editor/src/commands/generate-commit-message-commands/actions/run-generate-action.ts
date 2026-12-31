import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { get_repository_for_commit } from '../../../utils/git-repository-utils'
import { get_commit_message_api_configuration } from '../utils/get-commit-message-config'
import { generate_commit_message_with_api } from '../utils/generate-commit-message-with-api'
import { t } from '@/i18n'
import axios from 'axios'
import { CommitMessageDetails } from '../../../utils/commit-message-details'
import { MAX_CODE_REVIEW_DESCRIPTION_CHARS_IN_COMMIT_MESSAGE } from '@/constants/values'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { WorkspaceContext } from '@/context/workspace-context'
import { create_checkpoint } from '@/features/checkpoints/actions'
import { AsciiTree } from '../../../utils/ascii-tree'
import {
  LAST_ATTACH_ASCII_TREE_STATE_KEY,
  get_last_used_web_configuration_key,
  LAST_USED_COMMIT_MESSAGE_ACTION_STATE_KEY,
  LAST_USE_CONTEXT_FILES_STATE_KEY,
  LAST_USED_AGENT_FOR_COMMIT_MESSAGE_STATE_KEY,
  LAST_SELECTED_WORKSPACE_FOR_COMMIT_MESSAGE_STATE_KEY,
  LAST_ACCEPTED_COMMIT_MESSAGE_STATE_KEY,
  LAST_SELECTED_UNSTAGED_FILES_FOR_COMMIT_MESSAGE_STATE_KEY
} from '@/constants/state-keys'
import { get_prompt_data } from './get-prompt-data'
import { display_token_count } from '@shared/utils/display-token-count'
import { is_prompt_empty_or_only_symbols } from '@shared/utils/simplify-prompt-symbols'
import { show_configurations_quick_pick } from '@/utils/show-configurations-quick-pick'
import { WebSocketManager } from '@/services/websocket-manager'
import { get_code_review_promise_resolve } from '@/features/apply-response/utils/code-review'
import { normalize_path } from '@/utils/normalize-path'
import { show_incomplete_setup_warning } from '@/utils/show-missing-configuration-notification'
import { ConfigWebConfigurationFormat } from '@/utils/web-configuration-format-converters'
import { get_error_message } from '@/utils/get-error-message'
import { strip_wrapping_quotes } from '../utils/strip-wrapping-quotes'
import { invoke_agentic_cli } from '@/utils/agentic-cli-invocation'

const truncate_code_review_description = (text: string): string => {
  if (text.length <= MAX_CODE_REVIEW_DESCRIPTION_CHARS_IN_COMMIT_MESSAGE)
    return text
  return (
    text.substring(0, MAX_CODE_REVIEW_DESCRIPTION_CHARS_IN_COMMIT_MESSAGE) +
    '...'
  )
}

let is_generating_commit_message = false

export const run_generate_action = async (params: {
  should_commit: boolean
  source_control?: vscode.SourceControl
  extension_context: vscode.ExtensionContext
  prompt_view_provider: PromptViewProvider
  workspace_context: WorkspaceContext
  websocket_manager: WebSocketManager
  provided_text?: string
}) => {
  if (!vscode.workspace.isTrusted) {
    vscode.window.showWarningMessage(t('common.error.workspace-not-trusted'))
    return
  }

  if (is_generating_commit_message) {
    vscode.window.showInformationMessage(
      t('command.generate-commit-message-command.info.already-in-progress')
    )
    return
  }

  if (get_code_review_promise_resolve()) {
    vscode.window.showInformationMessage(
      t('command.generate-commit-message-command.disabled-during-code-review')
    )
    return
  }

  is_generating_commit_message = true
  try {
    let files_staged_by_action = false
    let is_single_change_flow = false
    let show_quick_pick = false
    let skip_default_manual = false
    let current_action: string | undefined = undefined

    const repository = await get_repository_for_commit({
      extension_context: params.extension_context,
      source_control: params.source_control
    })
    if (!repository) return

    const workspace_root = repository.rootUri.fsPath
    const saved_selection_state = params.extension_context.workspaceState.get<
      Record<string, string[]>
    >(LAST_SELECTED_UNSTAGED_FILES_FOR_COMMIT_MESSAGE_STATE_KEY, {})

    const selection_state: { files?: string[] } = {
      files: saved_selection_state[workspace_root]
    }

    while (true) {
      const data = await get_prompt_data({
        repository,
        stage_all_if_none_staged: !!params.source_control,
        selection_state,
        extension_context: params.extension_context,
        workspace_context: params.workspace_context,
        websocket_manager: params.websocket_manager,
        files_staged_by_action,
        is_single_change_flow: files_staged_by_action
          ? is_single_change_flow
          : undefined,
        skip_context_prompt: params.provided_text !== undefined
      })

      if (!data) return

      if (data.was_empty_stage && selection_state.files) {
        const saved = params.extension_context.workspaceState.get<
          Record<string, string[]>
        >(LAST_SELECTED_UNSTAGED_FILES_FOR_COMMIT_MESSAGE_STATE_KEY, {})
        saved[workspace_root] = selection_state.files
        await params.extension_context.workspaceState.update(
          LAST_SELECTED_UNSTAGED_FILES_FOR_COMMIT_MESSAGE_STATE_KEY,
          saved
        )
      }

      const {
        prompt_diffs_only,
        prompt_whole_files,
        prompt_whole_files_with_context,
        is_single_change,
        staged_files,
        was_empty_stage
      } = data

      if (was_empty_stage) {
        files_staged_by_action = true
        is_single_change_flow = is_single_change
      }

      let commit_message: string = ''

      if (params.provided_text !== undefined) {
        commit_message = params.provided_text
      } else {
        const show_back_button =
          was_empty_stage && !is_single_change_flow && !params.source_control

        const action_make_api = t('common.action.send-request')
        const action_invoke_agent = t('common.action.invoke-agent')
        const action_autofill_chatbot = t('common.action.autofill-chatbot')
        const action_enter_manually = t('common.action.enter-manually')
        const action_copy_prompt = t('common.action.copy-prompt')

        const config = vscode.workspace.getConfiguration('codeWebChat')
        const default_action_default = config.inspect<
          | 'ask'
          | 'send-request'
          | 'invoke-agent'
          | 'autofill-chatbot'
          | 'enter-manually'
          | 'copy-prompt'
        >('defaultActionForCommitMessage')!.defaultValue!
        const default_action =
          config.get<
            | 'ask'
            | 'send-request'
            | 'invoke-agent'
            | 'autofill-chatbot'
            | 'enter-manually'
            | 'copy-prompt'
          >('defaultActionForCommitMessage') ?? default_action_default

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

        const diffs_only_tokens = Math.ceil(
          prompt_diffs_only.api_prompt.length / 4
        )
        const whole_files_tokens = Math.ceil(
          prompt_whole_files.api_prompt.length / 4
        )
        const whole_files_with_context_tokens = prompt_whole_files_with_context
          ? Math.ceil(prompt_whole_files_with_context.api_prompt.length / 4)
          : whole_files_tokens
        const has_context_files =
          whole_files_with_context_tokens > whole_files_tokens

        let skip_default_action = false
        let go_back_to_prompt_data = false
        let action_completed = false
        let final_api_prompt: string | undefined = undefined
        let final_api_prompt_part1: string | undefined = undefined
        let final_api_prompt_part2: string | undefined = undefined
        let final_chatbot_prompt: string | undefined = undefined
        let final_cli_prompt: string | undefined = undefined

        let step: 'context' | 'action' | 'execute' = 'context'

        while (!action_completed) {
          if (step === 'context') {
            if (default_action === 'enter-manually' && !skip_default_manual) {
              current_action = 'manual'
              show_quick_pick = false
              step = 'execute'
              continue
            }

            final_api_prompt = prompt_whole_files.api_prompt
            final_api_prompt_part1 = prompt_whole_files.api_prompt_part1
            final_api_prompt_part2 = prompt_whole_files.api_prompt_part2
            final_chatbot_prompt = prompt_whole_files.chatbot_prompt
            final_cli_prompt = prompt_whole_files.cli_prompt

            const whole_files_with_context_label = t(
              'common.label.whole-files-with-context'
            )
            const whole_files_label = t('common.label.whole-files')
            const diffs_only_label = t('common.label.diffs-only')
            const last_selected_id =
              params.extension_context.workspaceState.get<string>(
                LAST_USE_CONTEXT_FILES_STATE_KEY,
                'whole-files-with-context'
              )

            const answer = await new Promise<string | undefined | 'back'>(
              (resolve) => {
                const quick_pick = vscode.window.createQuickPick<
                  vscode.QuickPickItem & { id?: string }
                >()

                const items: (vscode.QuickPickItem & { id?: string })[] = [
                  {
                    label: action_enter_manually,
                    id: 'manual'
                  },
                  {
                    label: '',
                    kind: vscode.QuickPickItemKind.Separator
                  }
                ]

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
                  'command.generate-commit-message-command.attach-context-files.title'
                )
                quick_pick.placeholder = t(
                  'common.placeholder.choose-what-to-include-in-prompt'
                )
                quick_pick.ignoreFocusOut = true
                const close_button = {
                  iconPath: new vscode.ThemeIcon('close'),
                  tooltip: t('common.close')
                }
                quick_pick.buttons = [
                  ...(show_back_button ? [vscode.QuickInputButtons.Back] : []),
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
                    resolve(show_back_button ? 'back' : undefined)
                  }
                  quick_pick.dispose()
                })

                quick_pick.show()
              }
            )

            if (answer === 'back') {
              if (was_empty_stage) {
                if (!show_back_button) {
                  await vscode.commands.executeCommand(
                    'git.unstageAll',
                    repository
                  )
                  return
                }
                await vscode.commands.executeCommand(
                  'git.unstageAll',
                  repository
                )
                files_staged_by_action = false
                is_single_change_flow = false
                skip_default_manual = false
                go_back_to_prompt_data = true
                break
              }
              return
            }

            if (answer === undefined) {
              if (was_empty_stage) {
                await vscode.commands.executeCommand(
                  'git.unstageAll',
                  repository
                )
              }
              return
            }

            params.extension_context.workspaceState.update(
              LAST_USE_CONTEXT_FILES_STATE_KEY,
              answer
            )

            if (answer === 'manual') {
              current_action = 'manual'
              show_quick_pick = false
              step = 'execute'
              continue
            }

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
                      ...(params.websocket_manager.is_connected_with_browser()
                        ? [{ label: action_autofill_chatbot, id: 'autofill' }]
                        : []),
                      { label: action_copy_prompt, id: 'copy' }
                    ]

                    const last_action_id =
                      params.extension_context.workspaceState.get<string>(
                        LAST_USED_COMMIT_MESSAGE_ACTION_STATE_KEY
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
                      'command.generate-commit-message-command.action-quick-pick.title'
                    )

                    const token_count = Math.ceil(final_api_prompt!.length / 4)
                    quick_pick.placeholder = t(
                      'command.generate-commit-message-command.action-quick-pick.placeholder',
                      { tokens: display_token_count(token_count) }
                    )

                    quick_pick.ignoreFocusOut = true

                    const close_button = {
                      iconPath: new vscode.ThemeIcon('close'),
                      tooltip: t('common.close')
                    }

                    quick_pick.buttons = [
                      vscode.QuickInputButtons.Back,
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
                        resolve('back')
                      }
                      quick_pick.dispose()
                    })

                    quick_pick.show()
                  }
                )

                if (current_action === 'back') {
                  current_action = undefined
                  step = 'context'
                  continue
                }

                if (!current_action) {
                  if (was_empty_stage) {
                    await vscode.commands.executeCommand(
                      'git.unstageAll',
                      repository
                    )
                  }
                  return
                }

                params.extension_context.workspaceState.update(
                  LAST_USED_COMMIT_MESSAGE_ACTION_STATE_KEY,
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
              if (was_empty_stage) {
                await vscode.commands.executeCommand(
                  'git.unstageAll',
                  repository
                )
              }
              return
            }

            if (action === 'autofill') {
              if (!params.websocket_manager.is_connected_with_browser()) {
                skip_default_action = true
                current_action = undefined
                step = 'action'
                continue
              }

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
                skip_default_action = true
                current_action = undefined
                step = 'action'
                continue
              }

              let selected_web_configuration_name: string | undefined

              const default_web_config = valid_web_configurations.find(
                (c: any) => c.isDefaultForCommitMessage
              )

              if (default_web_config) {
                selected_web_configuration_name = default_web_config.name
              } else if (valid_web_configurations.length === 1) {
                selected_web_configuration_name =
                  valid_web_configurations[0].name
              } else {
                const recents_key =
                  get_last_used_web_configuration_key('commit-message')
                const last_selected_name =
                  params.extension_context.workspaceState.get<string>(
                    recents_key
                  ) ??
                  params.extension_context.globalState.get<string>(recents_key)

                const result = await show_configurations_quick_pick({
                  items: valid_web_configurations,
                  type: 'web',
                  last_selected_id: last_selected_name,
                  show_back_button: true,
                  ignore_focus_out: true
                })

                if (result === 'back') {
                  current_action = undefined
                  if (
                    map_default_action_to_id(default_action) &&
                    !skip_default_action
                  ) {
                    step = 'context'
                    continue
                  }
                  step = 'action'
                  continue
                } else if (!result) {
                  if (was_empty_stage) {
                    await vscode.commands.executeCommand(
                      'git.unstageAll',
                      repository
                    )
                  }
                  return
                }
                selected_web_configuration_name = result.item.name

                if (selected_web_configuration_name) {
                  params.extension_context.workspaceState.update(
                    recents_key,
                    selected_web_configuration_name
                  )
                  params.extension_context.globalState.update(
                    recents_key,
                    selected_web_configuration_name
                  )
                }
              }

              if (selected_web_configuration_name) {
                const sent = await params.websocket_manager.initialize_chat({
                  text: final_chatbot_prompt!,
                  web_configuration_name: selected_web_configuration_name,
                  inject_apply_response_button: true
                })
                if (sent) {
                  vscode.window.showInformationMessage(
                    t('common.info.continue-in-browser')
                  )
                }
              }

              if (was_empty_stage) {
                await vscode.commands.executeCommand(
                  'git.unstageAll',
                  repository
                )
              }
              return
            }

            if (action === 'invoke-agent') {
              const invoke_cli_result = await invoke_agentic_cli({
                workspace_context: params.workspace_context,
                extension_context: params.extension_context,
                build_prompt: async () => final_cli_prompt!,
                notification_title: t(
                  'command.generate-commit-message-command.progress.title'
                ),
                execution_mode: 'headless',
                last_selected_workspace_state_key:
                  LAST_SELECTED_WORKSPACE_FOR_COMMIT_MESSAGE_STATE_KEY,
                agent_state_key: LAST_USED_AGENT_FOR_COMMIT_MESSAGE_STATE_KEY,
                default_agent_key: 'isDefaultForCommitMessage',
                show_back_button: true,
                isolate_in_temp_dir: true
              })

              if (invoke_cli_result === 'back') {
                current_action = undefined
                if (
                  map_default_action_to_id(default_action) &&
                  !skip_default_action
                ) {
                  step = 'context'
                  continue
                }
                step = 'action'
                continue
              }

              if (!invoke_cli_result) {
                if (was_empty_stage) {
                  await vscode.commands.executeCommand(
                    'git.unstageAll',
                    repository
                  )
                }
                return
              }

              let response_text = invoke_cli_result.agent_output
              const match = response_text.match(
                /\*\*Commit message:\*\*\s*([\s\S]*)/i
              )
              if (match) {
                response_text = match[1].trim()
              }
              response_text = strip_wrapping_quotes(response_text)
              response_text = response_text.replace(/[<>`$()]/g, '')

              if (!response_text.trim()) {
                vscode.window.showWarningMessage(
                  t(
                    'command.generate-commit-message-command.info.empty-response'
                  )
                )
                current_action = undefined
                step = 'action'
                continue
              }

              commit_message = response_text
              action_completed = true
            } else if (action === 'manual') {
              commit_message =
                params.extension_context.workspaceState.get<string>(
                  LAST_ACCEPTED_COMMIT_MESSAGE_STATE_KEY,
                  ''
                )
              action_completed = true
            } else {
              const api_configuration_data =
                await get_commit_message_api_configuration({
                  extension_context: params.extension_context,
                  show_back_button: true,
                  show_quick_pick
                })

              show_quick_pick = false

              if (api_configuration_data === 'back') {
                current_action = undefined
                if (
                  map_default_action_to_id(default_action) &&
                  !skip_default_action
                ) {
                  step = 'context'
                  continue
                }
                step = 'action'
                continue
              }

              if (!api_configuration_data) {
                if (was_empty_stage) {
                  await vscode.commands.executeCommand(
                    'git.unstageAll',
                    repository
                  )
                }
                return
              }

              try {
                commit_message = await generate_commit_message_with_api({
                  base_url: api_configuration_data.base_url,
                  provider: api_configuration_data.provider,
                  api_configuration: api_configuration_data.api_configuration,
                  part1: final_api_prompt_part1!,
                  part2: final_api_prompt_part2!
                })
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

        if (go_back_to_prompt_data) {
          continue
        }
      }

      const all_code_reviews =
        CommitMessageDetails.load_all(params.extension_context)[
          workspace_root
        ] || []

      const config = vscode.workspace.getConfiguration('codeWebChat')
      const default_select_code_review_descriptions = config.inspect<boolean>(
        'selectAllCodeReviewDescriptionsByDefault'
      )!.defaultValue!
      const select_code_review_descriptions_setting =
        config.get<boolean>('selectAllCodeReviewDescriptionsByDefault') ??
        default_select_code_review_descriptions

      const all_relevant_code_reviews = all_code_reviews
        .filter((cr) =>
          cr.files.some((file) => {
            const rel_path = path.isAbsolute(file)
              ? normalize_path(path.relative(workspace_root, file))
              : normalize_path(file)
            return (
              staged_files.includes(rel_path) || staged_files.includes(file)
            )
          })
        )
        .filter(
          (cr, index, self) =>
            index ===
            self.findIndex(
              (scr) =>
                scr.code_review_description === cr.code_review_description
            )
        )

      const relevant_code_reviews = all_relevant_code_reviews.filter(
        (cr) =>
          !is_prompt_empty_or_only_symbols({
            prompt: cr.code_review_description
          })
      )
      const empty_code_reviews = all_relevant_code_reviews.filter((cr) =>
        is_prompt_empty_or_only_symbols({ prompt: cr.code_review_description })
      )

      const get_tree_text_if_applicable = async (
        selected_code_reviews: typeof relevant_code_reviews,
        empty_code_reviews: typeof relevant_code_reviews,
        show_back_button: boolean
      ): Promise<string | undefined | 'back'> => {
        const selected_files_set = new Set<string>()
        for (const cr of [...selected_code_reviews, ...empty_code_reviews]) {
          for (const f of cr.selected_files || []) {
            const abs_path = path.isAbsolute(f)
              ? f
              : path.join(workspace_root, f)
            try {
              if (fs.statSync(abs_path).isFile()) {
                selected_files_set.add(f)
              }
            } catch {
              // Ignore non-existent or inaccessible paths
            }
          }
        }
        const selected_files_to_attach = Array.from(selected_files_set)

        if (selected_files_to_attach.length === 0) {
          return ''
        }

        const all_files_touched = selected_files_to_attach.every((f) => {
          const rel_path = normalize_path(vscode.workspace.asRelativePath(f))
          return staged_files.includes(rel_path) || staged_files.includes(f)
        })

        if (all_files_touched) {
          return ''
        }

        const config = vscode.workspace.getConfiguration('codeWebChat')
        const default_attach_tree = config.inspect<string>(
          'attachAsciiTreeOfContext'
        )!.defaultValue!
        const attach_tree_setting =
          config.get<string>('attachAsciiTreeOfContext') ?? default_attach_tree

        let attach_tree = false
        if (attach_tree_setting === 'always') {
          attach_tree = true
        } else if (attach_tree_setting === 'ask') {
          const attach_label = t(
            'command.generate-commit-message-command.attach-ascii-tree.attach'
          )
          const skip_label = t(
            'command.generate-commit-message-command.action.skip'
          )

          const last_selected_id =
            params.extension_context.workspaceState.get<string>(
              LAST_ATTACH_ASCII_TREE_STATE_KEY,
              'attach'
            )

          const answer = await new Promise<string | undefined | 'back'>(
            (resolve) => {
              const quick_pick = vscode.window.createQuickPick<
                vscode.QuickPickItem & { id: string }
              >()
              quick_pick.items = [
                { label: skip_label, id: 'skip' },
                { label: attach_label, id: 'attach' }
              ]
              quick_pick.activeItems = [
                quick_pick.items.find((i) => i.id === last_selected_id) ||
                  quick_pick.items[1]
              ]
              quick_pick.title = t(
                'command.generate-commit-message-command.attach-ascii-tree.title'
              )
              quick_pick.placeholder = t(
                'command.generate-commit-message-command.attach-ascii-tree.placeholder'
              )
              quick_pick.ignoreFocusOut = true
              const close_button = {
                iconPath: new vscode.ThemeIcon('close'),
                tooltip: t('common.close')
              }
              quick_pick.buttons = [
                ...(show_back_button ? [vscode.QuickInputButtons.Back] : []),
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
                  resolve(show_back_button ? 'back' : undefined)
                }
                quick_pick.dispose()
              })

              quick_pick.show()
            }
          )

          if (answer === undefined || answer === 'back') {
            return answer
          }

          await params.extension_context.workspaceState.update(
            LAST_ATTACH_ASCII_TREE_STATE_KEY,
            answer
          )
          attach_tree = answer === 'attach'
        }

        if (attach_tree) {
          const display_paths = selected_files_to_attach.map((p) =>
            normalize_path(vscode.workspace.asRelativePath(p))
          )
          return '\n\n' + AsciiTree.generate(display_paths)
        }

        return ''
      }

      let final_edited_message = commit_message
      let selected_code_reviews = select_code_review_descriptions_setting
        ? relevant_code_reviews
        : []
      let tree_text = ''

      let step:
        | 'edit_message'
        | 'select_code_review_descriptions'
        | 'attach_tree'
        | 'finish' = params.should_commit
        ? 'edit_message'
        : relevant_code_reviews.length > 0
          ? 'select_code_review_descriptions'
          : 'attach_tree'
      let is_cancelled = false
      let go_back = false

      while (step !== 'finish') {
        if (step === 'edit_message') {
          const edited = await new Promise<string | 'back' | undefined>(
            (resolve) => {
              const input_box = vscode.window.createInputBox()
              input_box.value = final_edited_message
              input_box.title = t(
                'command.generate-commit-message-command.input.title'
              )
              input_box.prompt = t(
                'command.generate-commit-message-command.input.prompt'
              )
              input_box.ignoreFocusOut = true

              const has_more_steps = relevant_code_reviews.length > 0
              const accept_button = {
                iconPath: new vscode.ThemeIcon(
                  has_more_steps ? 'arrow-right' : 'check'
                ),
                tooltip: has_more_steps
                  ? t('command.generate-commit-message-command.next')
                  : t('command.generate-commit-message-command.input.accept')
              }

              const close_button = {
                iconPath: new vscode.ThemeIcon('close'),
                tooltip: t('common.close')
              }

              input_box.buttons = [
                accept_button,
                close_button,
                ...(params.provided_text !== undefined
                  ? []
                  : [vscode.QuickInputButtons.Back])
              ]

              let is_resolved = false

              input_box.onDidTriggerButton((button) => {
                if (button === accept_button) {
                  is_resolved = true
                  resolve(input_box.value)
                  input_box.hide()
                } else if (button === close_button) {
                  is_resolved = true
                  resolve(undefined)
                  input_box.hide()
                } else if (button === vscode.QuickInputButtons.Back) {
                  is_resolved = true
                  resolve('back')
                  input_box.hide()
                }
              })

              input_box.onDidAccept(() => {
                is_resolved = true
                resolve(input_box.value)
                input_box.hide()
              })

              input_box.onDidHide(() => {
                if (!is_resolved) {
                  resolve(
                    params.provided_text !== undefined ? undefined : 'back'
                  )
                }
                input_box.dispose()
              })

              input_box.show()
            }
          )

          if (edited === 'back') {
            go_back = true
            break
          } else if (edited === undefined) {
            is_cancelled = true
            break
          } else {
            final_edited_message = edited
            step =
              relevant_code_reviews.length > 0
                ? 'select_code_review_descriptions'
                : 'attach_tree'
          }
        } else if (step === 'select_code_review_descriptions') {
          const picked = await new Promise<
            typeof relevant_code_reviews | undefined | 'back'
          >((resolve) => {
            const quick_pick = vscode.window.createQuickPick<
              vscode.QuickPickItem & {
                code_review: (typeof relevant_code_reviews)[0]
              }
            >()
            quick_pick.items = relevant_code_reviews.map((cr) => ({
              label: cr.code_review_description,
              code_review: cr
            }))
            quick_pick.selectedItems = quick_pick.items.filter((i) =>
              selected_code_reviews.includes(i.code_review)
            )
            quick_pick.canSelectMany = true
            quick_pick.title = t(
              'command.generate-commit-message-command.select-code-review-descriptions.title'
            )
            quick_pick.placeholder = t(
              'command.generate-commit-message-command.select-code-review-descriptions.placeholder'
            )
            quick_pick.ignoreFocusOut = true
            const close_button = {
              iconPath: new vscode.ThemeIcon('close'),
              tooltip: t('common.close')
            }
            quick_pick.buttons = [
              ...(params.provided_text !== undefined && !params.should_commit
                ? []
                : [vscode.QuickInputButtons.Back]),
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
              resolve(quick_pick.selectedItems.map((i) => i.code_review))
              quick_pick.hide()
            })

            quick_pick.onDidHide(() => {
              if (!is_resolved) {
                resolve(
                  params.provided_text !== undefined && !params.should_commit
                    ? undefined
                    : 'back'
                )
              }
              quick_pick.dispose()
            })

            quick_pick.show()
          })

          if (picked === 'back') {
            if (params.should_commit) {
              step = 'edit_message'
            } else {
              go_back = true
              break
            }
          } else if (picked === undefined) {
            is_cancelled = true
            break
          } else {
            selected_code_reviews = picked
            step = 'attach_tree'
          }
        } else if (step === 'attach_tree') {
          const can_go_back_in_wizard =
            relevant_code_reviews.length > 0 || params.should_commit
          const show_back_button =
            params.provided_text === undefined || can_go_back_in_wizard
          const result = await get_tree_text_if_applicable(
            selected_code_reviews,
            empty_code_reviews,
            show_back_button
          )
          if (result === 'back') {
            if (relevant_code_reviews.length > 0) {
              step = 'select_code_review_descriptions'
            } else if (params.should_commit) {
              step = 'edit_message'
            } else {
              go_back = true
              break
            }
          } else if (result === undefined) {
            is_cancelled = true
            break
          } else {
            tree_text = result
            step = 'finish'
          }
        }
      }

      if (go_back) {
        if (current_action === 'make-api') {
          show_quick_pick = true
        } else {
          if (current_action === 'manual') {
            skip_default_manual = true
          }
          current_action = undefined
        }
        continue
      }

      if (is_cancelled) {
        if (was_empty_stage) {
          await vscode.commands.executeCommand('git.unstageAll', repository)
        }
        break
      }

      if (params.should_commit) {
        const selected_code_review_descriptions_text =
          selected_code_reviews.length > 0
            ? '\n\n' +
              selected_code_reviews
                .map(
                  (cr) =>
                    `- ${truncate_code_review_description(cr.code_review_description)}`
                )
                .join('\n')
            : ''

        const commit_message_value =
          final_edited_message +
          selected_code_review_descriptions_text +
          tree_text
        repository.inputBox.value = commit_message_value
        await params.extension_context.workspaceState.update(
          LAST_ACCEPTED_COMMIT_MESSAGE_STATE_KEY,
          commit_message_value
        )
        await vscode.commands.executeCommand('git.commit', repository)
        CommitMessageDetails.remove_committed_files({
          extension_context: params.extension_context,
          workspace_root,
          code_review_descriptions: all_relevant_code_reviews.map(
            (cr) => cr.code_review_description
          ),
          committed_files: staged_files
        })

        const subject_line = commit_message_value.split('\n')[0].trim()
        create_checkpoint({
          workspace_context: params.workspace_context,
          extension_context: params.extension_context,
          prompt_view_provider: params.prompt_view_provider,
          trigger: 'commit',
          description: subject_line
        }).catch(() => {})
      } else {
        const code_review_descriptions_text =
          selected_code_reviews.length > 0
            ? '\n\n' +
              selected_code_reviews
                .map(
                  (cr) =>
                    `- ${truncate_code_review_description(cr.code_review_description)}`
                )
                .join('\n')
            : ''
        const commit_message_value =
          final_edited_message + code_review_descriptions_text + tree_text
        repository.inputBox.value = commit_message_value
        await params.extension_context.workspaceState.update(
          LAST_ACCEPTED_COMMIT_MESSAGE_STATE_KEY,
          commit_message_value
        )
      }

      const saved = params.extension_context.workspaceState.get<
        Record<string, string[]>
      >(LAST_SELECTED_UNSTAGED_FILES_FOR_COMMIT_MESSAGE_STATE_KEY, {})
      if (saved[workspace_root]) {
        delete saved[workspace_root]
        await params.extension_context.workspaceState.update(
          LAST_SELECTED_UNSTAGED_FILES_FOR_COMMIT_MESSAGE_STATE_KEY,
          saved
        )
      }

      break
    }
  } finally {
    is_generating_commit_message = false
  }
}
