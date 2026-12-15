import { describe, it, expect } from 'vitest'
import { parse_changes_description } from '../changes-description-parser'

describe('changes-description-parser', () => {
  it('parses a changes description with standard prefix', () => {
    const result = parse_changes_description(
      '**Changes description:** Updated the auth middleware. Added unit tests.'
    )
    expect(result).toEqual({
      type: 'changes-description',
      description: 'Updated the auth middleware. Added unit tests.'
    })
  })

  it('handles leading/trailing whitespace and multiline descriptions', () => {
    const result = parse_changes_description(
      '  **Changes description:**\nRefactored the parser.\nAdded edge case handling.  '
    )
    expect(result).toEqual({
      type: 'changes-description',
      description: 'Refactored the parser.\nAdded edge case handling.'
    })
  })

  it('returns null when prefix is missing', () => {
    const result = parse_changes_description('**Commit message:** Fix bug')
    expect(result).toBeNull()
  })
})
