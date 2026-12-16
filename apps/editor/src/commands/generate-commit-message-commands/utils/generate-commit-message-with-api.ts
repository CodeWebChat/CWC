import * as vscode from 'vscode'
import axios from 'axios'
import { apply_reasoning_effort } from '@/utils/apply-reasoning-effort'
import { build_user_content } from '@/utils/build-user-content'
import { is_openai_base_url } from '@/utils/provider-base-url'
import { send_llm_message } from '@/utils/send-llm-message'
import { display_token_count } from '@shared/utils/display-token-count'
import { Logger } from '@shared/utils/logger'
import { strip_wrapping_quotes } from './strip-wrapping-quotes'
import { Provider } from '@/services/providers-manager'
import { t } from '@/i18n'
import { CommitMessageApiConfiguration } from './get-commit-message-config'

export const generate_commit_message_with_api = async (params: {
  base_url: string
  provider: Provider
  api_configuration: CommitMessageApiConfiguration
  part1: string
  part2: string
}): Promise<string> => {
  const user_content = build_user_content({
    provider: params.provider,
    part1: params.part1,
    part2: params.part2
  })

  const messages = [
    {
      role: 'user',
      content: user_content
    }
  ]

  const body: { [key: string]: any } = {
    messages,
    model: params.api_configuration.model
  }

  const is_openai = is_openai_base_url(params.provider.base_url)
  if (is_openai && params.part1.trim()) {
    body.prompt_cache_options = { mode: 'explicit' }
    if (params.provider.extended_cache) {
      body.prompt_cache_options.ttl = '12h'
    }
  }

  apply_reasoning_effort({
    body,
    provider: params.provider,
    reasoning_effort: params.api_configuration.reasoning_effort
  })

  const token_count = Math.ceil((params.part1.length + params.part2.length) / 4)

  const abort_controller = new AbortController()

  return await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: t('command.generate-commit-message-command.progress.title'),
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

        let commit_message = response_result.response
        const match = commit_message.match(
          /\*\*Commit message:\*\*\s*([\s\S]*)/i
        )
        if (match) {
          commit_message = match[1].trim()
        }
        commit_message = strip_wrapping_quotes(commit_message)
        // Sanitize to prevent shell syntax errors
        commit_message = commit_message.replace(/[<>`$()]/g, '')

        if (!commit_message.trim()) {
          throw new Error('API returned an empty response')
        }

        return commit_message
      } catch (error) {
        Logger.error({
          function_name: 'generate_commit_message_with_api',
          message: 'Error during API request',
          data: error
        })
        throw error
      }
    }
  )
}
