import { PromptType } from '@shared/types/prompt-type'

export const prompt_type_labels: Record<PromptType, string> = {
  edit: 'Edit',
  ask: 'Ask'
}

export const PROMPT_TYPES = Object.keys(prompt_type_labels) as PromptType[]
