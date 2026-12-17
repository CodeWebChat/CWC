import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { EditChangesDescriptionMessage } from '@/views/prompt/types/messages'
import { simplify_prompt_symbols } from '@shared/utils/simplify-prompt-symbols'

export const handle_edit_changes_description = async (
  prompt_view_provider: PromptViewProvider,
  message: EditChangesDescriptionMessage
): Promise<void> => {
  const trimmed = message.value.trim()
  const simplified_instructions = message.instructions
    ? simplify_prompt_symbols({ prompt: message.instructions })
    : undefined
  const is_identical_to_instructions =
    message.instructions !== undefined &&
    (trimmed === message.instructions.trim() ||
      trimmed === simplified_instructions)
  const changes_description =
    !is_identical_to_instructions &&
    (trimmed.length > 0 || Boolean(simplified_instructions))
      ? trimmed
      : undefined

  if (message.created_at !== undefined) {
    prompt_view_provider.changes_review_list =
      prompt_view_provider.changes_review_list.map((item) =>
        item.created_at === message.created_at
          ? { ...item, changes_description }
          : item
      )
    prompt_view_provider.update_changes_review_list()
  }

  prompt_view_provider.send_message({
    command: 'CHANGES_DESCRIPTION_UPDATED',
    changes_description
  })
}
