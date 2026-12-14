import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { PromptType } from '@shared/types/prompt-type'
import { PROMPT_TYPE_STATE_KEY } from '@/constants/state-keys'

export const handle_save_prompt_type = async (
  prompt_view_provider: PromptViewProvider,
  prompt_type: PromptType
): Promise<void> => {
  prompt_view_provider.prompt_type = prompt_type
  await prompt_view_provider.extension_context.workspaceState.update(
    PROMPT_TYPE_STATE_KEY,
    prompt_type
  )
  await prompt_view_provider.extension_context.globalState.update(
    PROMPT_TYPE_STATE_KEY,
    prompt_type
  )
}
