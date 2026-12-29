import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { EditCodeReviewDescriptionMessage } from '@/views/prompt/types/messages'
import { simplify_prompt_symbols } from '@shared/utils/simplify-prompt-symbols'

export const handle_edit_code_review_description = async (
  prompt_view_provider: PromptViewProvider,
  message: EditCodeReviewDescriptionMessage,
  options?: { is_generated?: boolean }
): Promise<void> => {
  const trimmed = message.value.trim()
  const simplified_instructions = message.instructions
    ? simplify_prompt_symbols({ prompt: message.instructions })
    : undefined
  const is_identical_to_instructions =
    message.instructions !== undefined &&
    (trimmed === message.instructions.trim() ||
      trimmed === simplified_instructions)
  const code_review_description =
    !is_identical_to_instructions &&
    (trimmed.length > 0 || !!simplified_instructions)
      ? trimmed
      : undefined

  if (message.created_at !== undefined) {
    prompt_view_provider.code_review_list =
      prompt_view_provider.code_review_list.map((item) =>
        item.created_at === message.created_at
          ? { ...item, code_review_description }
          : item
      )
    prompt_view_provider.update_code_review_list()
  }

  prompt_view_provider.send_message({
    command: 'CODE_REVIEW_DESCRIPTION_UPDATED',
    code_review_description,
    is_generated: options?.is_generated
  })
}
