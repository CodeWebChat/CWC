import * as vscode from 'vscode'
import axios from 'axios'
import { apply_reasoning_effort } from '@/utils/apply-reasoning-effort'
import { send_llm_message } from '@/utils/send-llm-message'
import { display_token_count } from '@shared/utils/display-token-count'
import { Logger } from '@shared/utils/logger'
import { strip_wrapping_quotes } from '@/commands/generate-commit-message-commands/utils/strip-wrapping-quotes'
import { Provider } from '@/services/providers-manager'
import { t } from '@/i18n'
import { ChangesDescriptionApiConfiguration } from './get-changes-description-config'

export const generate_changes_description_with_api = async (params: {
  base_url: string
  provider: Provider
  api_configuration: ChangesDescriptionApiConfiguration
  message: string
}): Promise<string> => {
  const messages = [
    {
      role: 'user',
      content: params.message
    }
  ]

  const body = {
    messages,
    model: params.api_configuration.model
  }

  apply_reasoning_effort({
    body,
    provider: params.provider,
    reasoning_effort: params.api_configuration.reasoning_effort
  })

  const token_count = Math.ceil(params.message.length / 4)

  const abort_controller = new AbortController()

  return await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: t(
        'views.prompt.handlers.handle-generate-changes-description.progress.title'
      ),
      cancellable: true
    },
    async (progress, token) => {
      token.onCancellationRequested(() => {
        abort_controller.abort('Operation cancelled by user')
      })

      progress.report({
        message: t(
          'command.generate-commit-message-command.progress.sent-tokens',
          {
            tokens: display_token_count(token_count)
          }
        )
      })

      try {
        const response_result = await send_llm_message({
          base_url: params.base_url,
          api_key: params.provider.api_key,
          body,
          abort_signal: abort_controller.signal,
          on_chunk: () => {
            progress.report({ message: t('common.progress.receiving') })
          },
          on_thinking_chunk: () => {
            progress.report({ message: t('common.progress.thinking') })
          }
        })

        if (!response_result) {
          if (token.isCancellationRequested) {
            throw new axios.Cancel('Operation cancelled by user')
          }
          throw new Error('API request failed to return a response')
        }

        let description = response_result.response
        const match = description.match(
          /\*\*Changes description:\*\*\s*([\s\S]*)/i
        )
        if (match) {
          description = match[1].trim()
        }
        description = strip_wrapping_quotes(description)

        if (!description.trim()) {
          throw new Error('API returned an empty response')
        }

        return description
      } catch (error) {
        Logger.error({
          function_name: 'generate_changes_description_with_api',
          message: 'Error during API request',
          data: error
        })
        throw error
      }
    }
  )
}
