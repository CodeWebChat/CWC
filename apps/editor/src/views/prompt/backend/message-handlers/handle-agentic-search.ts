import * as vscode from 'vscode'
import { PromptViewProvider } from '../prompt-view-provider'
import { Logger } from '@shared/utils/logger'
import { t } from '@/i18n'
import { agentic_search } from '@/features/agentic-search'
import { LAST_AGENTIC_SEARCH_QUERY_STATE_KEY } from '@/constants/state-keys'
import { get_code_review_promise_resolve } from '@/features/apply-response/utils/code-review/vscode-ui'

export const handle_agentic_search = async (
  prompt_view_provider: PromptViewProvider
) => {
  if (get_code_review_promise_resolve()) {
    vscode.window.showInformationMessage(
      t('feature.agentic-search.info.disabled-during-code-review')
    )
    return
  }

  if (prompt_view_provider.agentic_search_state.in_progress) {
    vscode.window.showInformationMessage(t('common.info.search-in-progress'))
    return
  }

  const current_instructions = prompt_view_provider.current_instructions.trim()

  if (!current_instructions) {
    vscode.window.showWarningMessage(
      t('views.common.handlers.common.instructions-cannot-be-empty')
    )
    return
  }

  const last_query_state =
    prompt_view_provider.extension_context.workspaceState.get<{
      instructions: string
      query: string
    }>(LAST_AGENTIC_SEARCH_QUERY_STATE_KEY)

  let initial_query = current_instructions
  if (
    last_query_state &&
    typeof last_query_state === 'object' &&
    last_query_state.instructions === current_instructions
  ) {
    initial_query = last_query_state.query
  }

  const config = vscode.workspace.getConfiguration('codeWebChat')
  const default_auto_context_confirmation = config.inspect<boolean>(
    'agenticSearchAutoContextConfirmation'
  )!.defaultValue!
  const auto_context_confirmation =
    config.get<boolean>('agenticSearchAutoContextConfirmation') ??
    default_auto_context_confirmation
  const default_auto_context_additional_instructions = config.inspect<boolean>(
    'agenticSearchAutoContextAdditionalInstructions'
  )!.defaultValue!
  const auto_context_additional_instructions =
    config.get<boolean>('agenticSearchAutoContextAdditionalInstructions') ??
    default_auto_context_additional_instructions

  prompt_view_provider.agentic_search_state.in_progress = true
  try {
    const result = await agentic_search({
      workspace_provider: prompt_view_provider.workspace_provider,
      extension_context: prompt_view_provider.extension_context,
      websocket_manager: prompt_view_provider.websocket_server_instance,
      prompt_view_provider,
      query: initial_query,
      current_instructions,
      completed_tasks:
        prompt_view_provider.prompt_type === 'edit'
          ? prompt_view_provider.completed_tasks
          : undefined,
      skip_prompt_if_not_empty: true,
      skip_additional_instructions_prompt:
        !auto_context_additional_instructions,
      skip_results_confirmation: !auto_context_confirmation,
      hide_finished_notification: !auto_context_confirmation,
      abort_signal: prompt_view_provider.agentic_search_state.abort_signal
    })

    if (!result || result === 'back') return

    const currently_selected =
      prompt_view_provider.workspace_provider.get_selected_files()

    const unchecked_paths = result.matched_paths.filter(
      (file_path) => !result.selected_paths.includes(file_path)
    )

    const paths_to_apply = [
      ...new Set([
        ...currently_selected.filter((p) => !unchecked_paths.includes(p)),
        ...result.selected_paths
      ])
    ]

    await prompt_view_provider.workspace_provider.set_selected_files(
      paths_to_apply
    )

    Logger.info({
      message: `Selected ${result.selected_paths.length} files from agentic search.`,
      data: { paths: result.selected_paths }
    })

    if (!auto_context_confirmation) {
      const newly_selected_count = result.selected_paths.filter(
        (p) => !currently_selected.includes(p)
      ).length
      const seconds =
        result.duration_ms !== undefined
          ? Math.round(result.duration_ms / 1000)
          : undefined

      prompt_view_provider.send_message({
        command: 'SHOW_MODAL',
        title: t('views.prompt.handlers.handle-agentic-search.context-updated'),
        description:
          seconds !== undefined
            ? newly_selected_count === 0
              ? t(
                  'views.prompt.handlers.handle-agentic-search.finished-all-already-selected',
                  { seconds }
                )
              : newly_selected_count === 1
                ? t(
                    'views.prompt.handlers.handle-agentic-search.finished-with-new-selection',
                    { seconds }
                  )
                : t(
                    'views.prompt.handlers.handle-agentic-search.finished-with-new-selections',
                    { count: newly_selected_count, seconds }
                  )
            : undefined
      })
    } else {
      vscode.window.showInformationMessage(t('common.success.context-updated'))
    }
  } finally {
    prompt_view_provider.agentic_search_state.in_progress = false
  }
}
