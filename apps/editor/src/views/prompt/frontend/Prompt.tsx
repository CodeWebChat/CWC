import { useState } from 'react'
import { Main } from './Main'
import { Button as UiButton } from '@ui/components/editor/common/Button'
import { Page as UiPage } from '@ui/components/editor/prompt-view/Page'
import { EditWebConfigurationForm } from '@/views/shared/forms/EditWebConfigurationForm'
import { TextButton as UiTextButton } from '@ui/components/editor/common/TextButton'
import { Home } from './Home'
import styles from './Prompt.module.scss'
import cn from '@shared/utils/classnames'
import { post_message } from './utils/post-message'
import { ChangesReview as UiChangesReview } from '@ui/components/editor/prompt-view/ChangesReview'
import { Modal as UiModal } from '@ui/components/editor/prompt-view/modals/Modal'
import { ProgressModal as UiProgressModal } from '@ui/components/editor/prompt-view/modals/ProgressModal'
import { QRCodeModal as UiQRCodeModal } from '@ui/components/editor/prompt-view/modals/QRCodeModal'
import { AutoClosingModal as UiAutoClosingModal } from '@ui/components/editor/prompt-view/modals/AutoClosingModal'
import { use_panel } from './hooks/use-prompt'
import { LayoutContext } from './contexts/LayoutContext'
import { StashedChangesItem } from '@shared/types/stashed-changes-item'
import { Layout } from './components/Layout/Layout'
import { RecentDonations as UiRecentDonations } from '@ui/components/editor/prompt-view/RecentDonations/RecentDonations'
import { use_recent_donations } from './hooks/use-recent-donations'
import { RecentDonationsFooter } from './components/recent-donations/RecentDonationsFooter'
import { use_modal_manager } from './hooks/use-modal-manager'
import { use_stashed_changes } from './hooks/use-stashed-changes'
import { use_changes_review_manager } from './hooks/use-changes-review-manager'
import { use_editor_sync } from './hooks/use-editor-sync'
import { use_web_configuration_editing } from './hooks/use-web-configuration-editing'
import { use_api_configuration_editing } from './hooks/use-api-configuration-editing'
import { EditApiConfigurationForm } from '@/views/shared/forms/EditApiConfigurationForm'
import { use_cli_configuration_editing } from './hooks/use-cli-configuration-editing'
import { EditCliConfigurationForm } from '@/views/shared/forms/EditCliConfigurationForm/EditCliConfigurationForm'
import { use_translation } from './i18n/use-translation'

const vscode = acquireVsCodeApi()

export const Prompt = () => {
  const { t } = use_translation()
  const {
    active_view,
    set_active_view,
    main_view_scroll_reset_key,
    set_main_view_scroll_reset_key,
    version,
    is_connected,
    ask_about_context_instructions,
    edit_files_instructions,
    target,
    web_prompt_type,
    api_prompt_type,
    cli_prompt_type,
    chat_input_focus_key,
    set_chat_input_focus_key,
    chat_input_focus_and_select_key,
    set_chat_input_focus_and_select_key,
    can_undo,
    send_with_shift_enter,
    handle_instructions_change,
    handle_web_prompt_type_change,
    handle_api_prompt_type_change,
    handle_cli_prompt_type_change,
    handle_target_change,
    handle_paste_image,
    handle_open_image,
    handle_paste_long_text,
    handle_open_pasted_text,
    handle_paste_url,
    is_recording,
    handle_set_recording_state,
    is_setup_complete,
    setup_progress,
    handle_tab_change,
    handle_new_tab,
    handle_tab_delete,
    handle_tabs_reorder,
    handle_tab_restore,
    voice_input_push_to_talk,
    is_modern_ui,
    selected_files_token_count,
    edit_instructions_token_count,
    ask_instructions_token_count,
    handle_preview_prompt,
    api_configurations,
    set_api_configurations,
    handle_changes_click,
    handle_commit_click,
    handle_skill_click,
    handle_agentic_search,
    update_info,
    targets_order,
    handle_targets_reorder
  } = use_panel(vscode)

  const {
    currently_open_file_path,
    current_selection,
    currently_open_file_text,
    selected_files,
    workspace_folder_count,
    has_git_repository,
    has_changes_to_commit
  } = use_editor_sync(vscode)

  const {
    items_in_changes_review,
    set_items_in_changes_review,
    instructions,
    overridden_instructions,
    changes_review_item_created_at,
    handle_discard_user_changes_in_changes_review,
    api_configuration_details,
    cli_configuration_details,
    web_configuration_details,
    is_from_agentic_cli,
    is_from_review_changes_command
  } = use_changes_review_manager(vscode)

  const {
    stashed_changes,
    set_stashed_changes,
    selected_history_item_created_at,
    set_selected_history_item_created_at,
    handle_remove_stashed_changes_item
  } = use_stashed_changes(vscode)

  const {
    updating_web_configuration,
    set_updating_web_configuration,
    set_updated_web_configuration,
    edit_web_configuration_back_click_handler,
    edit_web_configuration_save_handler,
    handle_preview_web_configuration,
    set_is_new_web_configuration,
    set_web_configuration_insertion_index
  } = use_web_configuration_editing(vscode)

  const {
    updating_api_configuration,
    set_updating_api_configuration,
    set_updated_api_configuration,
    edit_api_configuration_back_click_handler,
    edit_api_configuration_save_handler,
    set_is_new_api_configuration,
    set_api_configuration_insertion_index
  } = use_api_configuration_editing(vscode)

  const {
    updating_cli_configuration,
    set_updating_cli_configuration,
    set_updated_cli_configuration,
    edit_cli_configuration_back_click_handler,
    edit_cli_configuration_save_handler,
    set_is_new_cli_configuration,
    set_cli_configuration_insertion_index
  } = use_cli_configuration_editing(vscode)

  const {
    progress_state,
    set_progress_state,
    auto_closing_modal_data,
    set_auto_closing_modal_data,
    modal_data,
    set_modal_data,
    is_changes_review_ongoing_modal_visible,
    set_is_changes_review_ongoing_modal_visible
  } = use_modal_manager()

  const [active_qr_wallet, set_active_qr_wallet] = useState<{
    name: string
    address: string
  }>()

  const { viewing_donations, set_viewing_donations, ...donations_state } =
    use_recent_donations(vscode)

  if (
    ask_about_context_instructions === undefined ||
    edit_files_instructions === undefined ||
    !version ||
    target === undefined ||
    web_prompt_type === undefined ||
    is_connected === undefined ||
    api_prompt_type === undefined ||
    cli_prompt_type === undefined ||
    current_selection === undefined ||
    workspace_folder_count === undefined
  ) {
    return null
  }

  if (workspace_folder_count === 0) {
    return (
      <div
        style={{
          padding: '4px 12px 4px 18px'
        }}
      >
        {t('configurations.no-folder-opened')}
      </div>
    )
  }

  const get_current_instructions_state = () => {
    const prompt_type =
      target === 'WEB'
        ? web_prompt_type
        : target === 'API'
          ? api_prompt_type
          : cli_prompt_type
    if (prompt_type === 'ask') return ask_about_context_instructions
    if (prompt_type === 'edit') return edit_files_instructions
    return undefined
  }

  const handle_history_click = () => {
    post_message(vscode, {
      command: 'EXECUTE_COMMAND',
      command_id: 'codeWebChat.history'
    })
  }

  const handle_undo_click = () => {
    post_message(vscode, {
      command: 'UNDO'
    })
  }

  const handle_stashed_changes_item_click = (item: StashedChangesItem) => {
    post_message(vscode, {
      command: 'APPLY_RESPONSE_FROM_HISTORY',
      response: item.response,
      instructions: item.instructions,
      overridden_instructions: item.overridden_instructions,
      files: item.files,
      created_at: item.created_at,
      api_configuration_details: item.api_configuration_details,
      cli_configuration_details: item.cli_configuration_details,
      web_configuration_details: item.web_configuration_details,
      is_from_agentic_cli: item.is_from_agentic_cli,
      is_from_review_changes_command: item.is_from_review_changes_command,
      tab_id: item.tab_id
    })
  }

  const handle_pasted_lines_click = (
    path: string,
    start?: string,
    end?: string
  ) => {
    post_message(vscode, {
      command: 'OPEN_FILE_AND_SELECT',
      file_path: path,
      start,
      end
    })
  }

  const handle_open_website = (url: string) => {
    post_message(vscode, {
      command: 'OPEN_WEBSITE',
      url
    })
  }

  const handle_commit_action_click = () => {
    post_message(vscode, {
      command: 'EXECUTE_COMMAND',
      command_id: 'codeWebChat.generateCommitMessageAndCommit'
    })
  }

  const handle_review_action_click = () => {
    post_message(vscode, {
      command: 'EXECUTE_COMMAND',
      command_id: 'codeWebChat.reviewChanges'
    })
  }

  const handle_run_agent_action_click = () => {
    post_message(vscode, {
      command: 'EXECUTE_COMMAND',
      command_id: 'codeWebChat.runAgentInTerminal'
    })
  }

  const layout_context_value = {
    can_undo,
    has_git_repository,
    has_changes_to_commit,
    target,
    on_undo_click: handle_undo_click,
    on_commit_click: handle_commit_action_click,
    on_review_click: handle_review_action_click,
    on_run_agent_click: handle_run_agent_action_click
  }

  const current_state = get_current_instructions_state()

  const is_main_slot_hidden =
    !!updating_web_configuration ||
    !!updating_api_configuration ||
    !!updating_cli_configuration ||
    viewing_donations ||
    !!items_in_changes_review

  return (
    <LayoutContext.Provider value={layout_context_value}>
      <div data-modern-ui={is_modern_ui}>
        <div
          className={cn(styles.slot, {
            [styles['slot--hidden']]: is_main_slot_hidden
          })}
        >
          <Layout
            on_history_click={handle_history_click}
            on_donate_click={() => set_viewing_donations(true)}
            is_home_active={active_view === 'home'}
          >
            <div
              className={cn(styles.content, {
                [styles['content--hidden']]: active_view !== 'main'
              })}
            >
              <Main
                has_update={update_info.is_available}
                api_configurations={api_configurations}
                set_api_configurations={set_api_configurations}
                scroll_reset_key={main_view_scroll_reset_key}
                are_keyboard_shortcuts_disabled={
                  !!updating_web_configuration ||
                  !!updating_api_configuration ||
                  !!updating_cli_configuration ||
                  !!items_in_changes_review ||
                  active_view === 'home'
                }
                vscode={vscode}
                on_web_configuration_edit={(web_configuration) => {
                  post_message(vscode, {
                    command: 'UPDATE_LAST_USED_WEB_CONFIGURATION',
                    web_configuration_name: web_configuration.name!
                  })
                  set_updating_web_configuration(web_configuration)
                  set_updated_web_configuration(web_configuration)
                  set_is_new_web_configuration(false)
                  set_web_configuration_insertion_index(undefined)
                }}
                on_api_configuration_edit={(api_configuration) => {
                  set_updating_api_configuration(api_configuration)
                  set_updated_api_configuration(api_configuration)
                  set_is_new_api_configuration(false)
                  set_api_configuration_insertion_index(undefined)
                }}
                on_cli_configuration_edit={(cli_configuration) => {
                  set_updating_cli_configuration(cli_configuration)
                  set_updated_cli_configuration(cli_configuration)
                  set_is_new_cli_configuration(false)
                  set_cli_configuration_insertion_index(undefined)
                }}
                is_connected={is_connected}
                on_show_home={() => {
                  post_message(vscode, { command: 'REQUEST_RETURN_HOME' })
                }}
                ask_instructions={
                  ask_about_context_instructions.instructions[
                    ask_about_context_instructions.active_index
                  ] || ''
                }
                edit_instructions={
                  edit_files_instructions.instructions[
                    edit_files_instructions.active_index
                  ] || ''
                }
                set_instructions={handle_instructions_change}
                target={target}
                web_prompt_type={web_prompt_type}
                api_prompt_type={api_prompt_type}
                cli_prompt_type={cli_prompt_type}
                currently_open_file_path={currently_open_file_path}
                current_selection={current_selection}
                on_web_prompt_type_change={handle_web_prompt_type_change}
                on_api_prompt_type_change={handle_api_prompt_type_change}
                on_cli_prompt_type_change={handle_cli_prompt_type_change}
                stashed_changes={stashed_changes}
                on_stashed_changes_item_click={
                  handle_stashed_changes_item_click
                }
                selected_history_item_created_at={
                  selected_history_item_created_at
                }
                on_selected_history_item_change={
                  set_selected_history_item_created_at
                }
                on_stashed_changes_item_remove={
                  handle_remove_stashed_changes_item
                }
                chat_input_focus_and_select_key={
                  chat_input_focus_and_select_key
                }
                chat_input_focus_key={chat_input_focus_key}
                selected_files={selected_files}
                send_with_shift_enter={send_with_shift_enter}
                on_pasted_lines_click={handle_pasted_lines_click}
                currently_open_file_text={currently_open_file_text}
                on_open_website={handle_open_website}
                on_paste_image={handle_paste_image}
                on_open_image={handle_open_image}
                on_paste_long_text={handle_paste_long_text}
                on_open_pasted_text={handle_open_pasted_text}
                on_paste_url={handle_paste_url}
                is_recording={is_recording}
                on_recording_started={() => handle_set_recording_state(true)}
                on_recording_finished={() => handle_set_recording_state(false)}
                is_setup_complete={is_setup_complete}
                setup_progress={setup_progress}
                tabs_count={current_state?.instructions.length ?? 0}
                active_tab_index={current_state?.active_index ?? 0}
                on_tab_change={handle_tab_change}
                on_new_tab={handle_new_tab}
                on_tab_delete={handle_tab_delete}
                on_tabs_reorder={handle_tabs_reorder}
                on_tab_restore={handle_tab_restore}
                voice_input_push_to_talk={voice_input_push_to_talk}
                selected_files_token_count={selected_files_token_count}
                edit_instructions_token_count={edit_instructions_token_count}
                ask_instructions_token_count={ask_instructions_token_count}
                on_preview_prompt={handle_preview_prompt}
                on_changes_click={handle_changes_click}
                on_commit_click={handle_commit_click}
                on_skill_click={handle_skill_click}
                on_agentic_search={handle_agentic_search}
                on_run_browser={() => {
                  post_message(vscode, { command: 'RUN_BROWSER' })
                }}
              />
            </div>
            <div
              className={cn(styles.content, {
                [styles['content--hidden']]: active_view !== 'home'
              })}
            >
              <Home
                vscode={vscode}
                is_active={active_view === 'home'}
                is_connected={is_connected}
                targets_order={targets_order}
                on_targets_reorder={handle_targets_reorder}
                web_prompt_type={web_prompt_type}
                api_prompt_type={api_prompt_type}
                cli_prompt_type={cli_prompt_type}
                on_web_click={() => {
                  set_active_view('main')
                  set_main_view_scroll_reset_key((k) => k + 1)
                  handle_target_change('WEB')
                  set_chat_input_focus_and_select_key((k) => k + 1)
                }}
                on_api_click={() => {
                  set_active_view('main')
                  set_main_view_scroll_reset_key((k) => k + 1)
                  handle_target_change('API')
                  set_chat_input_focus_and_select_key((k) => k + 1)
                }}
                on_cli_click={() => {
                  set_active_view('main')
                  set_main_view_scroll_reset_key((k) => k + 1)
                  handle_target_change('CLI')
                  set_chat_input_focus_and_select_key((k) => k + 1)
                }}
                version={version}
                is_setup_complete={is_setup_complete}
                on_donate_click={() => set_viewing_donations(true)}
                update_info={update_info}
                stashed_changes={stashed_changes}
                on_stashed_changes_item_click={
                  handle_stashed_changes_item_click
                }
                on_stashed_changes_item_remove={
                  handle_remove_stashed_changes_item
                }
                selected_history_item_created_at={
                  selected_history_item_created_at
                }
                on_selected_history_item_change={
                  set_selected_history_item_created_at
                }
              />
            </div>
          </Layout>
        </div>

        {updating_web_configuration && (
          <div
            className={cn(styles.slot, {
              [styles['slot--hidden']]: !!items_in_changes_review
            })}
          >
            <UiPage
              left_actions={[
                {
                  icon: 'chevron-left',
                  on_click: edit_web_configuration_back_click_handler
                }
              ]}
              footer_slot={
                <div className={styles['edit-web-configuration-footer']}>
                  <UiButton on_click={edit_web_configuration_save_handler}>
                    {t('configurations.save')}
                  </UiButton>
                </div>
              }
              title={t('configurations.edit-chatbot')}
              header_slot={
                <UiTextButton
                  on_click={handle_preview_web_configuration}
                  disabled={
                    !is_connected ||
                    (web_prompt_type === 'edit' && selected_files.length === 0)
                  }
                >
                  {t('configurations.preview')}
                </UiTextButton>
              }
            >
              <EditWebConfigurationForm
                web_configuration={updating_web_configuration}
                on_update={set_updated_web_configuration}
                pick_model={(chatbot_name, current_model_id) => {
                  post_message(vscode, {
                    command: 'PICK_MODEL',
                    chatbot_name,
                    current_model_id
                  })
                }}
                pick_chatbot={(chatbot_id) => {
                  post_message(vscode, { command: 'PICK_CHATBOT', chatbot_id })
                }}
                pick_reasoning_effort={(supported_efforts, current_effort) => {
                  post_message(vscode, {
                    command: 'PICK_REASONING_EFFORT',
                    supported_efforts,
                    current_effort
                  })
                }}
              />
            </UiPage>
          </div>
        )}

        {updating_api_configuration && (
          <div
            className={cn(styles.slot, {
              [styles['slot--hidden']]: !!items_in_changes_review
            })}
          >
            <UiPage
              left_actions={[
                {
                  icon: 'chevron-left',
                  on_click: edit_api_configuration_back_click_handler
                }
              ]}
              footer_slot={
                <div className={styles['edit-web-configuration-footer']}>
                  <UiButton on_click={edit_api_configuration_save_handler}>
                    {t('configurations.save')}
                  </UiButton>
                </div>
              }
              title={t('configurations.edit-model')}
            >
              <EditApiConfigurationForm
                api_configuration={updating_api_configuration}
                on_update={set_updated_api_configuration}
                pick_provider={(current) => {
                  post_message(vscode, {
                    command: 'PICK_PROVIDER',
                    current_provider_name: current
                  })
                }}
                pick_model={(provider, current) => {
                  post_message(vscode, {
                    command: 'PICK_API_MODEL',
                    provider_name: provider,
                    current_model: current
                  })
                }}
                pick_reasoning_effort={(provider, model, current) => {
                  post_message(vscode, {
                    command: 'PICK_API_REASONING_EFFORT',
                    provider_name: provider,
                    model,
                    current_effort: current
                  })
                }}
              />
            </UiPage>
          </div>
        )}

        {updating_cli_configuration && (
          <div
            className={cn(styles.slot, {
              [styles['slot--hidden']]: !!items_in_changes_review
            })}
          >
            <UiPage
              left_actions={[
                {
                  icon: 'chevron-left',
                  on_click: edit_cli_configuration_back_click_handler
                }
              ]}
              footer_slot={
                <div className={styles['edit-web-configuration-footer']}>
                  <UiButton on_click={edit_cli_configuration_save_handler}>
                    {t('configurations.save')}
                  </UiButton>
                </div>
              }
              title={t('configurations.edit-agent')}
            >
              <EditCliConfigurationForm
                cli_configuration={updating_cli_configuration}
                on_update={set_updated_cli_configuration}
                pick_agent={(agent_id) => {
                  post_message(vscode, { command: 'PICK_AGENT', agent_id })
                }}
                pick_example_flags={(agent) => {
                  post_message(vscode, { command: 'PICK_EXAMPLE_FLAGS', agent })
                }}
              />
            </UiPage>
          </div>
        )}

        {viewing_donations && (
          <div className={styles.slot}>
            <UiPage
              title={t('recent-donations.title')}
              left_actions={[
                {
                  icon: 'chevron-left',
                  on_click: () => set_viewing_donations(false)
                }
              ]}
              footer_slot={
                <RecentDonationsFooter
                  on_close={() => set_viewing_donations(false)}
                />
              }
            >
              <UiRecentDonations
                donations={donations_state.donations}
                is_fetching={donations_state.is_fetching}
                on_fetch_next_page={donations_state.on_fetch_next_page}
                has_more={donations_state.has_more}
                on_show_qr_code={set_active_qr_wallet}
                translations={{
                  about: t('recent-donations.about'),
                  platforms: t('recent-donations.platforms'),
                  wallets: t('recent-donations.wallets'),
                  scan_qr: t('recent-donations.scan-qr')
                }}
              />
            </UiPage>
          </div>
        )}

        {items_in_changes_review && (
          <div className={styles.slot}>
            <UiPage
              title={t('changes-review.title')}
              left_actions={[
                {
                  icon: 'chevron-left',
                  on_click: () => {
                    post_message(vscode, {
                      command: 'REVIEW_CHANGES',
                      files: []
                    })
                  }
                }
              ]}
              right_actions={
                items_in_changes_review.some((f) => f.type === 'file')
                  ? [
                      {
                        icon: 'close',
                        on_click: () => {
                          if (changes_review_item_created_at) {
                            set_stashed_changes((prev) =>
                              prev.filter(
                                (i) =>
                                  i.created_at !==
                                  changes_review_item_created_at
                              )
                            )
                          }
                          set_selected_history_item_created_at(undefined)
                          post_message(vscode, {
                            command: 'REVIEW_CHANGES',
                            files: [],
                            created_at: changes_review_item_created_at,
                            is_dropped: true
                          })
                        }
                      },
                      {
                        icon: 'check',
                        disabled:
                          items_in_changes_review.filter(
                            (f) => f.type === 'file' && f.is_checked
                          ).length === 0 ||
                          items_in_changes_review.some(
                            (f) => f.type === 'file' && f.is_applying
                          ),
                        on_click: () => {
                          const kept_files = items_in_changes_review.filter(
                            (f) => f.type === 'file' && f.is_checked
                          ) as any
                          set_stashed_changes([])
                          set_selected_history_item_created_at(undefined)
                          post_message(vscode, {
                            command: 'REVIEW_CHANGES',
                            files: kept_files,
                            created_at: changes_review_item_created_at,
                            overridden_instructions
                          })
                        }
                      }
                    ]
                  : undefined
              }
            >
              <UiChangesReview
                items={items_in_changes_review}
                instructions={instructions}
                overridden_instructions={overridden_instructions}
                on_edit_overridden_instructions={(current_value) => {
                  post_message(vscode, {
                    command: 'EDIT_OVERRIDDEN_INSTRUCTIONS',
                    current_value,
                    original_instructions: instructions,
                    created_at: changes_review_item_created_at
                  })
                }}
                translations={{
                  failed_to_apply_changes_to_file: t(
                    'changes-review.failed-to-apply-changes-to-file'
                  ),
                  files_failed_to_apply_changes: t(
                    'changes-review.files-failed-to-apply-changes'
                  ),
                  files_applied_with_fallback: t(
                    'changes-review.files-applied-with-fallback'
                  ),
                  fix: t('changes-review.fix'),
                  fix_all: t('changes-review.fix-all'),
                  no_changes_to_review_yet: t(
                    'changes-review.no-changes-to-review-yet'
                  ),
                  edit: t('action.edit'),
                  describe_changes: t('changes-review.describe-changes')
                }}
                api_configuration_details={api_configuration_details}
                cli_configuration_details={cli_configuration_details}
                web_configuration_details={web_configuration_details}
                has_multiple_workspaces={workspace_folder_count > 1}
                is_from_agentic_cli={is_from_agentic_cli}
                is_from_review_changes_command={is_from_review_changes_command}
                on_focus_file={(file) => {
                  post_message(vscode, {
                    command: 'FOCUS_ON_FILE_IN_CHANGES_REVIEW',
                    file_path: file.file_path,
                    workspace_name: file.workspace_name
                  })
                }}
                on_go_to_file={(file) => {
                  post_message(vscode, {
                    command: 'GO_TO_FILE',
                    file_path: file.file_path
                  })
                }}
                on_toggle_file={(file) => {
                  set_items_in_changes_review((current_items) =>
                    current_items?.map((f) =>
                      f.type === 'file' &&
                      f.file_path === file.file_path &&
                      f.workspace_name === file.workspace_name
                        ? { ...f, is_checked: file.is_checked }
                        : f
                    )
                  )
                  post_message(vscode, {
                    command: 'TOGGLE_FILE_IN_CHANGES_REVIEW',
                    file_path: file.file_path,
                    workspace_name: file.workspace_name,
                    is_checked: file.is_checked
                  })
                }}
                on_discard_user_changes={
                  handle_discard_user_changes_in_changes_review
                }
                on_patch_repair={(file) => {
                  post_message(vscode, {
                    command: 'PATCH_REPAIR_FILE_IN_CHANGES_REVIEW',
                    file_path: file.file_path,
                    workspace_name: file.workspace_name,
                    force_model_selection: file.force_model_selection
                  })
                }}
                on_cancel_patch_repair={(file) => {
                  post_message(vscode, {
                    command: 'CANCEL_PATCH_REPAIR_FILE_IN_CHANGES_REVIEW',
                    file_path: file.file_path,
                    workspace_name: file.workspace_name
                  })
                }}
                on_preview_generated_code={(file) => {
                  post_message(vscode, {
                    command: 'PREVIEW_GENERATED_CODE',
                    file_path: file.file_path,
                    workspace_name: file.workspace_name,
                    content: file.content
                  })
                }}
                on_fix_all_failed={(files, is_auto_run) => {
                  post_message(vscode, {
                    command: 'FIX_ALL_FAILED_FILES',
                    files,
                    is_auto_run
                  })
                }}
              />
            </UiPage>
          </div>
        )}

        {is_changes_review_ongoing_modal_visible && (
          <div className={styles.slot}>
            <UiModal
              title={t('modals.new-response-title')}
              content_slot={<div>{t('modals.new-response-content')}</div>}
              on_background_click={() => {
                set_is_changes_review_ongoing_modal_visible(false)
                post_message(vscode, {
                  command: 'CHANGES_REVIEW_SWITCH_CHOICE',
                  choice: undefined
                })
              }}
              footer_slot={
                <>
                  <UiButton
                    is_secondary
                    on_click={() => {
                      set_is_changes_review_ongoing_modal_visible(false)
                      post_message(vscode, {
                        command: 'CHANGES_REVIEW_SWITCH_CHOICE'
                      })
                    }}
                  >
                    {t('configurations.close')}
                  </UiButton>
                  <UiButton
                    on_click={() => {
                      set_is_changes_review_ongoing_modal_visible(false)
                      post_message(vscode, {
                        command: 'CHANGES_REVIEW_SWITCH_CHOICE',
                        choice: 'Switch'
                      })
                    }}
                  >
                    {t('configurations.switch')}
                  </UiButton>
                </>
              }
            />
          </div>
        )}

        {progress_state && (
          <div className={styles.slot}>
            <UiProgressModal
              title={progress_state.title}
              subtitle={progress_state.subtitle}
              progress={progress_state.progress}
              tokens_per_second={progress_state.tokens_per_second}
              delay_visibility={progress_state.delay_visibility}
              on_cancel={
                progress_state.cancellable
                  ? () => {
                      set_progress_state(undefined)
                      post_message(vscode, { command: 'CANCEL_API_REQUEST' })
                    }
                  : undefined
              }
            />
          </div>
        )}

        {active_qr_wallet && (
          <div className={styles.slot}>
            <UiQRCodeModal
              title={active_qr_wallet.name}
              value={active_qr_wallet.address}
              on_close={() => set_active_qr_wallet(undefined)}
            />
          </div>
        )}

        {auto_closing_modal_data && (
          <div className={styles.slot}>
            <UiAutoClosingModal
              title={auto_closing_modal_data.title}
              description={auto_closing_modal_data.description}
              duration={3000}
              on_close={() => {
                set_auto_closing_modal_data(undefined)
                set_chat_input_focus_key((k) => k + 1)
              }}
              non_dismissable={auto_closing_modal_data.non_dismissable}
            />
          </div>
        )}

        {modal_data && (
          <div
            className={styles.slot}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                set_modal_data(undefined)
                set_chat_input_focus_key((k) => k + 1)
              }
            }}
          >
            <UiModal
              title={modal_data.title}
              description={modal_data.description}
              on_background_click={() => {
                set_modal_data(undefined)
                set_chat_input_focus_key((k) => k + 1)
              }}
              footer_slot={
                <UiButton
                  on_click={() => {
                    set_modal_data(undefined)
                    set_chat_input_focus_key((k) => k + 1)
                  }}
                  is_focused={true}
                >
                  {t('configurations.close')}
                </UiButton>
              }
            />
          </div>
        )}
      </div>
    </LayoutContext.Provider>
  )
}
