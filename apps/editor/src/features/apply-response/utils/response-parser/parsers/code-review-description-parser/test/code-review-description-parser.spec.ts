import { describe, it, expect } from 'vitest'
import { parse_code_review_description } from '../code-review-description-parser'

describe('code-review-description-parser', () => {
  it('parses a code review description with standard prefix', () => {
    const result = parse_code_review_description(
      '**Code review description:** Updated the auth middleware. Added unit tests.'
    )
    expect(result).toEqual({
      type: 'code-review-description',
      description: 'Updated the auth middleware. Added unit tests.'
    })
  })

  it('handles leading/trailing whitespace and multiline descriptions', () => {
    const result = parse_code_review_description(
      '  **Code review description:**\nRefactored the parser.\nAdded edge case handling.  '
    )
    expect(result).toEqual({
      type: 'code-review-description',
      description: 'Refactored the parser.\nAdded edge case handling.'
    })
  })

  it('returns null when prefix is missing', () => {
    const result = parse_code_review_description('**Commit message:** Fix bug')
    expect(result).toBeNull()
  })
})
