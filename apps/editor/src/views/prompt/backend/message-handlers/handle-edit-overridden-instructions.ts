import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { EditOverriddenInstructionsMessage } from '@/views/prompt/types/messages'
import { simplify_prompt_symbols } from '@shared/utils/simplify-prompt-symbols'

export const handle_edit_overridden_instructions = async (
  prompt_view_provider: PromptViewProvider,
  message: EditOverriddenInstructionsMessage
): Promise<void> => {
  const trimmed = message.value.trim()
  const simplified_original = message.original_instructions
    ? simplify_prompt_symbols({ prompt: message.original_instructions })
    : undefined
  const is_identical_to_original =
    message.original_instructions !== undefined &&
    (trimmed === message.original_instructions.trim() ||
      trimmed === simplified_original)
  const overridden_instructions =
    !is_identical_to_original &&
    (trimmed.length > 0 || Boolean(simplified_original))
      ? trimmed
      : undefined

  if (message.created_at !== undefined) {
    prompt_view_provider.stashed_changes =
      prompt_view_provider.stashed_changes.map((item) =>
        item.created_at === message.created_at
          ? { ...item, overridden_instructions }
          : item
      )
    prompt_view_provider.update_stashed_changes()
  }

  prompt_view_provider.send_message({
    command: 'OVERRIDDEN_INSTRUCTIONS_UPDATED',
    overridden_instructions
  })
}
