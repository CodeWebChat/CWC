import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { ApplyMessage } from '@/views/prompt/types/messages'
import { apply_from_clipboard } from '@/features/apply-response/apply-response'

export const handle_apply = async (
  prompt_view_provider: PromptViewProvider,
  _: ApplyMessage
): Promise<void> => {
  const target = prompt_view_provider.target

  if (target === 'WEB') {
    await apply_from_clipboard()
  }
}
