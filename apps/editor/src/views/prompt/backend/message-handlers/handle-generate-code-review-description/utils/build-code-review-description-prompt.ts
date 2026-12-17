import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import {
  code_review_description_format,
  cli_edit_ask_requirements
} from '@/constants/instructions'
import { MAX_FILE_TOKENS_FOR_COMMIT_MESSAGE } from '@/constants/values'
import { PromptBuilder } from '@/utils/prompt-builder'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import { PreparedFile } from '@/features/apply-response/utils/code-review/types'
import { diff_lines } from '@/utils/diff-lines'
import { normalize_path } from '@/utils/normalize-path'

const create_unified_diff = (params: {
  old_str: string
  new_str: string
  context_lines?: number
}): string => {
  const context_lines = params.context_lines ?? 3
  const old_norm = params.old_str.replace(/\r\n/g, '\n')
  const new_norm = params.new_str.replace(/\r\n/g, '\n')

  if (old_norm === new_norm) return ''

  const changes = diff_lines({ old_str: old_norm, new_str: new_norm })

  type DiffLine = {
    type: ' ' | '-' | '+'
    text: string
    old_line: number
    new_line: number
  }

  const lines: DiffLine[] = []
  let old_line = 1
  let new_line = 1

  for (const change of changes) {
    const raw_lines = change.value.split('\n')
    if (raw_lines.length > 0 && raw_lines[raw_lines.length - 1] === '') {
      raw_lines.pop()
    }
    for (const text of raw_lines) {
      if (change.added) {
        lines.push({ type: '+', text, old_line, new_line: new_line++ })
      } else if (change.removed) {
        lines.push({ type: '-', text, old_line: old_line++, new_line })
      } else {
        lines.push({
          type: ' ',
          text,
          old_line: old_line++,
          new_line: new_line++
        })
      }
    }
  }

  const changed_indices: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].type !== ' ') {
      changed_indices.push(i)
    }
  }

  if (changed_indices.length === 0) return ''

  const hunk_ranges: { start: number; end: number }[] = []
  for (const idx of changed_indices) {
    const start = Math.max(0, idx - context_lines)
    const end = Math.min(lines.length - 1, idx + context_lines)
    if (
      hunk_ranges.length > 0 &&
      start <= hunk_ranges[hunk_ranges.length - 1].end + 1
    ) {
      hunk_ranges[hunk_ranges.length - 1].end = end
    } else {
      hunk_ranges.push({ start, end })
    }
  }

  const hunks: string[] = []
  for (const range of hunk_ranges) {
    const slice = lines.slice(range.start, range.end + 1)
    let old_count = 0
    let new_count = 0
    let old_start = slice[0].old_line
    let new_start = slice[0].new_line

    for (const l of slice) {
      if (l.type === ' ' || l.type === '-') old_count++
      if (l.type === ' ' || l.type === '+') new_count++
    }

    if (old_count === 0) old_start = Math.max(0, old_start - 1)
    if (new_count === 0) new_start = Math.max(0, new_start - 1)

    const header = `@@ -${old_start},${old_count} +${new_start},${new_count} @@`
    const body = slice.map((l) => `${l.type}${l.text}`).join('\n')
    hunks.push(`${header}\n${body}`)
  }

  return hunks.join('\n')
}

export const build_code_review_description_prompt = async (params: {
  prepared_files: PreparedFile[]
  context_files_part1?: string[]
  context_files_part2?: string[]
  workspace_provider?: WorkspaceProvider
  diffs_only?: boolean
}): Promise<{
  api_prompt: string
  api_prompt_part1: string
  api_prompt_part2: string
  chatbot_prompt: string
  cli_prompt: string
}> => {
  const config = vscode.workspace.getConfiguration('codeWebChat')
  const code_review_description_prompt =
    config.get<string>('codeReviewDescriptionInstructions') ||
    config.inspect<string>('codeReviewDescriptionInstructions')?.defaultValue ||
    ''

  const has_multiple_workspaces =
    (vscode.workspace.workspaceFolders?.length ?? 0) > 1

  let changes_content = ''
  let context_part1 = ''
  let context_part2 = ''

  const read_context_files = async (files: string[]): Promise<string> => {
    let result = ''
    for (const abs_path of files) {
      try {
        const workspace_root =
          params.workspace_provider?.get_workspace_root_for_file(abs_path)
        const relative_path = workspace_root
          ? normalize_path(path.relative(workspace_root, abs_path))
          : normalize_path(abs_path)

        if (params.workspace_provider) {
          if (
            params.workspace_provider.is_ignored_by_patterns({
              file_path: abs_path,
              is_directory: false
            }) ||
            params.workspace_provider.is_excluded({
              relative_path,
              workspace_root
            })
          ) {
            continue
          }
        }

        const content_uint8 = await vscode.workspace.fs.readFile(
          vscode.Uri.file(abs_path)
        )
        if (!content_uint8.includes(0)) {
          const full_content = Buffer.from(content_uint8).toString('utf8')
          const full_content_tokens = Math.ceil(full_content.length / 4)
          if (full_content_tokens <= MAX_FILE_TOKENS_FOR_COMMIT_MESSAGE) {
            const workspace_name = workspace_root
              ? vscode.workspace.workspaceFolders?.find(
                  (f) => f.uri.fsPath === workspace_root
                )?.name
              : undefined
            const display_path =
              has_multiple_workspaces && workspace_name
                ? `${workspace_name}/${relative_path}`
                : relative_path

            result += PromptBuilder.build_file_context({
              filepath: display_path,
              content: full_content,
              is_binary: false
            })
          }
        }
      } catch {
        // Ignore inaccessible files
      }
    }
    return result
  }

  context_part1 = await read_context_files(params.context_files_part1 || [])
  context_part2 = await read_context_files(params.context_files_part2 || [])

  for (const pf of params.prepared_files) {
    const display_path =
      has_multiple_workspaces && pf.reviewable_file.workspace_name
        ? `${pf.reviewable_file.workspace_name}/${pf.reviewable_file.file_path}`
        : pf.reviewable_file.file_path

    let status: 'created' | 'deleted' | 'updated' = 'updated'
    if (pf.reviewable_file.file_state === 'new') {
      status = 'created'
    } else if (pf.reviewable_file.file_state === 'deleted') {
      status = 'deleted'
    }

    let current_content = pf.reviewable_file.content
    if (status !== 'deleted') {
      try {
        if (fs.existsSync(pf.sanitized_path)) {
          const buf = fs.readFileSync(pf.sanitized_path)
          if (!buf.includes(0)) {
            current_content = buf.toString('utf8')
          }
        }
      } catch {
        // Fallback to reviewable_file.content
      }
    }

    const diff_content =
      status === 'deleted'
        ? ''
        : create_unified_diff({
            old_str: status === 'created' ? '' : pf.original_content,
            new_str: current_content
          })

    if (!params.diffs_only && status !== 'deleted' && current_content) {
      const full_content_tokens = Math.ceil(current_content.length / 4)
      if (full_content_tokens <= MAX_FILE_TOKENS_FOR_COMMIT_MESSAGE) {
        context_part2 += PromptBuilder.build_file_context({
          filepath: display_path,
          content: current_content,
          is_binary: false
        })
      }
    }

    changes_content += PromptBuilder.build_diff_file_context({
      status,
      filepath: display_path,
      diff_content
    })
  }

  const context_content = context_part1 + context_part2
  let prompt_sections = ''

  if (context_content.trimEnd()) {
    prompt_sections += `# Files\n\n${context_content.trimEnd()}\n\n`
  }

  if (changes_content.trimEnd()) {
    prompt_sections += `# Changes\n\n${changes_content.trimEnd()}\n\n`
  }

  prompt_sections = prompt_sections.trimEnd()

  let api_prompt_part1 = ''
  let api_prompt_part2 = ''

  if (context_part1) {
    api_prompt_part1 = `# Files\n\n${context_part1}`
    api_prompt_part2 += context_part2
  } else if (context_part2) {
    api_prompt_part2 += `# Files\n\n${context_part2}`
  }

  if (changes_content.trimEnd()) {
    api_prompt_part2 += `# Changes\n\n${changes_content.trimEnd()}\n\n`
  }

  api_prompt_part2 += `# Output formatting\n\n${code_review_description_format}\n\n# Task\n\n${code_review_description_prompt}`

  const api_prompt = api_prompt_part1 + api_prompt_part2
  const chatbot_prompt = `${prompt_sections}\n\n# Output formatting\n\n${code_review_description_format}\n\n# Task\n\n${code_review_description_prompt}`
  const cli_prompt = `${prompt_sections}\n\n# Output formatting\n\n${code_review_description_format}\n\n# Requirements\n\n- ${cli_edit_ask_requirements.preloaded_context}\n- ${cli_edit_ask_requirements.disable_tool_calling}\n\n# Task\n\n${code_review_description_prompt}`

  return {
    api_prompt,
    api_prompt_part1,
    api_prompt_part2,
    chatbot_prompt,
    cli_prompt
  }
}
