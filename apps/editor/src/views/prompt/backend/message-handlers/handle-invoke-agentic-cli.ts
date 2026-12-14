import * as fs from 'fs'
import * as vscode from 'vscode'
import { t } from '@/i18n'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { invoke_agentic_cli } from '@/utils/agentic-cli-invocation'
import { show_agentic_cli_output_channel } from '@/utils/agentic-cli-invocation/invoke-agentic-cli'
import { build_cli_prompt } from './utils/build-cli-prompt'
import {
  get_last_used_cli_configuration_key,
  LAST_SELECTED_WORKSPACE_IN_AGENTIC_CLI_STATE_KEY
} from '@/constants/state-keys'
import { InvokeAgenticCliMessage } from '@/views/prompt/types/messages'
import { apply_response } from '@/features/apply-response/apply-response'
import { show_context_cannot_be_empty_warning } from './utils/show-context-cannot-be-empty-warning'

export const handle_invoke_agentic_cli = async (
  prompt_view_provider: PromptViewProvider,
  message: InvokeAgenticCliMessage
): Promise<void> => {
  const current_instructions = prompt_view_provider.current_instructions.trim()

  if (!current_instructions) {
    vscode.window.showWarningMessage(
      t('views.common.handlers.common.instructions-cannot-be-empty')
    )
    return
  }

  if (
    prompt_view_provider.cli_prompt_type === 'edit' &&
    !prompt_view_provider.workspace_provider.get_selected_files().length
  ) {
    show_context_cannot_be_empty_warning()
    return
  }

  const prompt_type = prompt_view_provider.cli_prompt_type
  const last_used_key = get_last_used_cli_configuration_key(prompt_type)

  const result = await invoke_agentic_cli({
    workspace_provider: prompt_view_provider.workspace_provider,
    extension_context: prompt_view_provider.extension_context,
    notification_title: t(
      'views.prompt.handlers.handle-invoke-agentic-cli.title'
    ),
    agent_state_key: last_used_key,
    last_selected_workspace_state_key:
      LAST_SELECTED_WORKSPACE_IN_AGENTIC_CLI_STATE_KEY,
    instructions: current_instructions,
    isolate_in_temp_dir: true,
    copy_selected_files: prompt_type === 'edit',
    generate_diff_for_temp_dir: prompt_type === 'edit',
    execution_mode:
      prompt_view_provider.cli_prompt_type === 'ask' ||
      prompt_view_provider.terminal_interactivity === 'interactive'
        ? 'interactive-terminal'
        : 'headless',
    cli_prompt_type: prompt_type,
    cli_configuration_name: message.cli_configuration_name,
    cli_configuration: message.cli_configuration,
    use_quick_pick: message.use_quick_pick,
    on_agent_selected: (name: string) => {
      prompt_view_provider.send_message({
        command: 'SELECTED_CLI_CONFIGURATION_CHANGED',
        prompt_type,
        name
      })
    },
    build_prompt: async (selected_root: string, temp_dir_path?: string) => {
      return build_cli_prompt({
        prompt_view_provider,
        selected_root,
        temp_dir_path
      })
    }
  })

  if (!result || result === 'back') {
    return
  }

  const { agent_output, cli_configuration_details, selected_root } = result

  if (
    agent_output !== undefined &&
    prompt_view_provider.cli_prompt_type === 'edit'
  ) {
    if (!fs.existsSync(selected_root)) {
      return
    }
    if (!agent_output.trim()) {
      show_agentic_cli_output_channel()
      return
    }

    const has_results = await apply_response({
      response: agent_output,
      instructions: current_instructions,
      is_from_agentic_cli: true,
      cli_configuration_details
    })

    if (!has_results) {
      show_agentic_cli_output_channel()
    }
  }
}
