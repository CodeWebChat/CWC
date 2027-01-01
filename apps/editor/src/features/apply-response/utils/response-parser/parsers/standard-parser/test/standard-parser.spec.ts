import { describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { parse_response } from '../../../response-parser'

describe('standard-parser', () => {
  const load_test_case_file = (test_case: string, filename: string): string => {
    return fs.readFileSync(
      path.join(__dirname, 'cases', test_case, filename),
      'utf-8'
    )
  }

  describe('parse_response', () => {
    it('parses conflict with inline file where the first code block contains a merge conflict and the second is an inline file', () => {
      const test_case = 'conflict-with-inline-file'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(2)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'src/hello-world.ts',
        content: load_test_case_file(test_case, '1-file.txt')
      })
      expect(result[1]).toMatchObject({
        type: 'inline-file',
        content: load_test_case_file(
          test_case,
          '2-conflict-with-inline-file.txt'
        )
      })
    })

    it('merges content when merge conflicts are split across separate code blocks', () => {
      const test_case = 'merge-conflicts-in-separate-code-blocks'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(1)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'src/index.ts',
        content: load_test_case_file(test_case, '1-file.txt')
      })
    })

    it('merges content and text when multiple merge conflicts for the same file are provided in separate code blocks with text between them', () => {
      const test_case = 'merge-conflicts-merge-the-same-file'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(2)
      expect(result[0]).toMatchObject({
        type: 'text',
        content: load_test_case_file(test_case, '1-text.txt')
      })
      expect(result[1]).toMatchObject({
        type: 'file',
        file_path: 'src/index.ts',
        content: load_test_case_file(test_case, '2-file.txt')
      })
    })

    it('merges content when merge conflicts use three dots notation', () => {
      const test_case = 'merge-conflicts-three-dots'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(1)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'src/index.ts',
        content: load_test_case_file(test_case, '1-file.txt')
      })
    })

    it('parses file path from markdown heading preceding a code block', () => {
      const test_case = 'path-above-code-block'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(2)
      expect(result[0]).toMatchObject({
        type: 'text',
        content: load_test_case_file(test_case, '1-text.txt')
      })
      expect(result[1]).toMatchObject({
        type: 'file',
        file_path: 'src/hello-world.ts',
        content: load_test_case_file(test_case, '2-file.txt')
      })
    })

    it('parses file path for a renamed file from markdown heading preceding a code block', () => {
      const test_case = 'path-above-code-block-renaming'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(1)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'src/hello-world.ts',
        renamed_from: 'src/welcome.ts',
        content: load_test_case_file(test_case, '1-file.txt')
      })
    })

    it('parses multiple markdowns with headings', () => {
      const test_case = 'multiple-markdowns-with-headings'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(2)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'src/hello.md',
        content: load_test_case_file(test_case, '1-file.txt')
      })
      expect(result[1]).toMatchObject({
        type: 'file',
        file_path: 'src/world.md',
        content: load_test_case_file(test_case, '2-file.txt')
      })
    })

    it('parses Created file heading', () => {
      const text =
        '### Created file: `src/calculator.py`\n\n```python\ndef add(a, b):\n  return a + b\n```'
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(1)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'src/calculator.py',
        content: 'def add(a, b):\n  return a + b'
      })
    })

    it('does not treat non-standard file path formats as file headings', () => {
      const cases = [
        '### File: `src/hello-world.ts`\n\n```ts\nconsole.log(1)\n```',
        '### `src/hello-world.ts`\n\n```ts\nconsole.log(1)\n```',
        '**src/hello-world.ts**\n\n```ts\nconsole.log(1)\n```',
        'src/hello-world.ts:\n```ts\nconsole.log(1)\n```',
        '`src/main.py`\n```python\nprint("hello")\n```',
        '// `src/main.py`\n```python\nprint("hello")\n```'
      ]

      for (const text of cases) {
        const result = parse_response({
          response: text,
          is_single_root_folder_workspace: true
        })

        expect(result).toHaveLength(2)
        expect(result[0].type).toBe('text')
        expect(result[1].type).toBe('inline-file')
      }
    })

    it('parses text that appears immediately after a closing code block', () => {
      const test_case = 'text-below-code-block'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(2)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'src/hello-world.ts',
        content: load_test_case_file(test_case, '1-file.txt')
      })
      expect(result[1]).toMatchObject({
        type: 'text',
        content: 'Lorem ipsum.'
      })
    })

    it('parses code blocks without newlines after opening backticks or before closing backticks', () => {
      const test_case = 'code-block-without-newlines'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(1)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'test_file.txt',
        content: load_test_case_file(test_case, '1-file.txt')
      })
    })

    it('parses deleted file header', () => {
      const test_case = 'delete-file-header'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(3)
      expect(result[0]).toMatchObject({
        type: 'text',
        content: load_test_case_file(test_case, '1-text.txt')
      })
      expect(result[1]).toMatchObject({
        type: 'file',
        file_path: 'src/index.ts',
        content: load_test_case_file(test_case, '2-file.txt')
      })
      expect(result[2]).toMatchObject({
        type: 'text',
        content: load_test_case_file(test_case, '3-text.txt')
      })
    })

    it('re-creates a file that is deleted and then created in the same response', () => {
      const test_case = 'delete-and-create-same-file'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(1)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'src/index.ts',
        content: load_test_case_file(test_case, '1-file.txt')
      })
      expect(result[0]).not.toHaveProperty('is_deleted', true)
    })

    it('returns text item when response is just regular text', () => {
      const text = 'This is just regular text without a file path'
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(1)
      expect(result[0]).toMatchObject({
        type: 'text',
        content: text
      })
    })

    it('parses four-backtick fenced code blocks containing nested triple-backtick search/replace edits', () => {
      const test_case = 'four-backtick-fence-nested-search-replace'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(2)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'README.md',
        content: load_test_case_file(test_case, '1-file.txt')
      })
      expect(result[1]).toMatchObject({
        type: 'text',
        content: load_test_case_file(test_case, '2-text.txt')
      })
    })

    it('parses four-backtick fenced code blocks with unbalanced inner triple-backticks', () => {
      const test_case = 'four-backtick-fence-unbalanced-inner-backticks'
      const text = load_test_case_file(test_case, `${test_case}.txt`)
      const result = parse_response({
        response: text,
        is_single_root_folder_workspace: true
      })

      expect(result).toHaveLength(1)
      expect(result[0]).toMatchObject({
        type: 'file',
        file_path: 'docs/guide.mdx',
        content: load_test_case_file(test_case, '1-file.txt')
      })
    })
  })
})
