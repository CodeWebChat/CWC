import { describe, expect, it } from 'vitest'
import { prefix_gitignore_rules } from './prefix-gitignore-rules'

describe('prefix_gitignore_rules', () => {
  it('should skip blank lines and comments', () => {
    expect(
      prefix_gitignore_rules({
        gitignore_content: '# comment\n\n  \n*.log\r\n',
        relative_dir_path: ''
      })
    ).toEqual(['*.log'])
  })

  it('should leave root-level rules unchanged', () => {
    expect(
      prefix_gitignore_rules({
        gitignore_content: 'dist/\n!dist/keep.js\n*.log',
        relative_dir_path: ''
      })
    ).toEqual(['dist/', '!dist/keep.js', '*.log'])
  })

  it('should prefix unanchored nested rules with globstar', () => {
    expect(
      prefix_gitignore_rules({
        gitignore_content: '*.log\nbuild/',
        relative_dir_path: 'packages/app'
      })
    ).toEqual(['packages/app/**/*.log', 'packages/app/**/build/'])
  })

  it('should prefix anchored nested rules without adding globstar', () => {
    expect(
      prefix_gitignore_rules({
        gitignore_content: '/dist\nsrc/generated/',
        relative_dir_path: 'packages/app'
      })
    ).toEqual(['packages/app/dist', 'packages/app/src/generated/'])
  })

  it('should preserve negation and leading globstar in nested rules', () => {
    expect(
      prefix_gitignore_rules({
        gitignore_content: '!keep.js\n!/exact.js\n**/cache',
        relative_dir_path: 'packages/app'
      })
    ).toEqual([
      '!packages/app/**/keep.js',
      '!packages/app/exact.js',
      'packages/app/**/cache'
    ])
  })

  it('should normalize backslash directory paths', () => {
    expect(
      prefix_gitignore_rules({
        gitignore_content: '*.tmp',
        relative_dir_path: 'packages\\app'
      })
    ).toEqual(['packages/app/**/*.tmp'])
  })
})
