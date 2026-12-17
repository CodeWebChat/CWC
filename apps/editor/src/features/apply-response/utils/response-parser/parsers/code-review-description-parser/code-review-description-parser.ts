export type CodeReviewDescriptionItem = {
  type: 'code-review-description'
  description: string
}

export const parse_code_review_description = (
  response: string
): CodeReviewDescriptionItem | null => {
  const trimmed = response.trim()
  if (trimmed.startsWith('**Code review description:**')) {
    const description = trimmed
      .substring('**Code review description:**'.length)
      .trim()
    return {
      type: 'code-review-description',
      description
    }
  }
  return null
}
