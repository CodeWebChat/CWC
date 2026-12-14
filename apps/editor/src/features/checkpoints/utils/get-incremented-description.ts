import type { Checkpoint, CheckpointTrigger } from '../types'

export const get_incremented_description = (params: {
  trigger: CheckpointTrigger
  description: string | undefined
  checkpoints: Checkpoint[]
}): string | undefined => {
  if (params.checkpoints.length === 0) {
    return params.description
  }

  const most_recent = params.checkpoints[0]

  if (most_recent.trigger !== params.trigger) {
    return params.description
  }

  const most_recent_desc = most_recent.description || ''
  const normalized_desc = params.description || ''

  const counter_pattern = /^\((\d+)\)(?:\s+(.*))?$/
  const match = most_recent_desc.match(counter_pattern)

  let base_desc: string
  let counter: number

  if (match) {
    counter = parseInt(match[1], 10)
    base_desc = (match[2] || '').trim()
  } else {
    base_desc = most_recent_desc
    counter = 0
  }

  const current_matches = normalized_desc === base_desc

  if (current_matches) {
    const next_counter = counter + 1
    if (normalized_desc === '') {
      return `(${next_counter})`
    }
    return `(${next_counter}) ${normalized_desc}`
  }

  return params.description
}
