let depth = 0
let on_resume: (() => void) | undefined

export const is_auto_code_review_suspended = () => depth > 0

export const set_on_auto_code_review_resume = (callback: () => void) => {
  on_resume = callback
}

// Wraps operations which write to the workspace on the extension's behalf
export const run_without_auto_code_review = async <T>(
  operation: () => Promise<T>
): Promise<T> => {
  depth++
  try {
    return await operation()
  } finally {
    depth--
    if (depth == 0) on_resume?.()
  }
}
