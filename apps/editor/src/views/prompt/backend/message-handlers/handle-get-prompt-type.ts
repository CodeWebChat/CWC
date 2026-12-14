import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'

export const handle_get_prompt_type = (
  prompt_view_provider: PromptViewProvider
): void => {
  prompt_view_provider.send_message({
    command: 'PROMPT_TYPE',
    prompt_type: prompt_view_provider.prompt_type
  })
}
