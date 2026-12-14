import { useState } from 'react'
import { Target } from '@shared/types/target'
import { PromptType } from '@shared/types/prompt-type'

type Params = {
  target: Target
  prompt_type: PromptType
}

export const use_invocation_counts = (params: Params) => {
  const [invocation_counts, set_invocation_counts] = useState<
    Record<string, number>
  >({})

  const current_invocation_key = `${params.target}:${params.prompt_type}`

  const current_invocation_count =
    invocation_counts[current_invocation_key] ?? 1

  const handle_invocation_count_change = (count: number) => {
    set_invocation_counts((prev) => ({
      ...prev,
      [current_invocation_key]: count
    }))
  }

  return {
    current_invocation_count,
    handle_invocation_count_change
  }
}
