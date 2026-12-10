import { describe, expect, it } from 'vitest'
import { prefix_gitignore_rules } from './prefix-gitignore-rules'

describe('prefix_gitignore_rules', () => {
  it('should skip blank lines and comments', () => {
    expect(prefix_gitignore_rules('# comment\n\n  \n*.log\r\n', '')).toEqual([
      '*.log'
    ])
  })

  it('should leave root-level rules unchanged', () => {
    expect(prefix_gitignore_rules('dist/\n!dist/keep.js\n*.log', '')).toEqual([
      'dist/',
      '!dist/keep.js',
      '*.log'
    ])
  })

  it('should prefix unanchored nested rules with globstar', () => {
    expect(prefix_gitignore_rules('*.log\nbuild/', 'packages/app')).toEqual([
      'packages/app/**/*.log',
      'packages/app/**/build/'
    ])
  })

  it('should prefix anchored nested rules without adding globstar', () => {
    expect(
      prefix_gitignore_rules('/dist\nsrc/generated/', 'packages/app')
    ).toEqual(['packages/app/dist', 'packages/app/src/generated/'])
  })

  it('should preserve negation and leading globstar in nested rules', () => {
    expect(
      prefix_gitignore_rules('!keep.js\n!/exact.js\n**/cache', 'packages/app')
    ).toEqual([
      '!packages/app/**/keep.js',
      '!packages/app/exact.js',
      'packages/app/**/cache'
    ])
  })

  it('should normalize backslash directory paths', () => {
    expect(prefix_gitignore_rules('*.tmp', 'packages\\app')).toEqual([
      'packages/app/**/*.tmp'
    ])
  })
})
