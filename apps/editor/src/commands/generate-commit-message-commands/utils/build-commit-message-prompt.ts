import * as path from 'path'
import * as vscode from 'vscode'
import {
  commit_message_format,
  cli_edit_ask_requirements
} from '@/constants/instructions'
import type { GitRepository } from '@/utils/git-repository-utils'
import {
  MAX_FILE_TOKENS_FOR_COMMIT_MESSAGE,
  DIFF_PLACEHOLDERS
} from '@/constants/values'
import { PromptBuilder } from '@/utils/prompt-builder'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'

export const build_commit_message_prompt = async (params: {
  diff: string
  repository: GitRepository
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
  const commit_message_prompt =
    config.get<string>('commitMessageInstructions') ||
    config.inspect<string>('commitMessageInstructions')?.defaultValue ||
    ''

  const file_diffs = params.diff
    .split(/^diff --git /m)
    .filter((d) => d.trim() !== '')

  let changes_content = ''
  let context_part1 = ''
  let context_part2 = ''

  const diff_results = await Promise.all(
    file_diffs.map(async (file_diff_content) => {
      let changes_content_part = ''
      let context_content_part = ''

      const full_file_diff = 'diff --git ' + file_diff_content
      const lines = full_file_diff.split('\n')
      const old_path_line = lines.find((l) => l.startsWith('--- a/'))
      const new_path_line = lines.find((l) => l.startsWith('+++ b/'))
      const rename_from_line = lines.find((l) => l.startsWith('rename from '))

      const old_path = old_path_line
        ? old_path_line.substring('--- a/'.length)
        : undefined
      const new_path = new_path_line
        ? new_path_line.substring('+++ b/'.length)
        : undefined

      let final_diff_content = full_file_diff
      let file_path: string | undefined
      let is_deleted = false
      const is_binary = lines.some((l) => l.startsWith('Binary files '))

      if (new_path && new_path !== '/dev/null') {
        file_path = new_path
      } else if (old_path && old_path !== '/dev/null') {
        file_path = old_path
        is_deleted = true
        const split_diff = full_file_diff.split('+++ /dev/null')
        final_diff_content = split_diff[0] + '+++ /dev/null'
      } else {
        const diff_header = lines[0]
        const match = diff_header.match(/^diff --git a\/(.*) b\/(.*)$/)
        if (match) {
          file_path = match[2]
        }
      }

      if (file_path) {
        let status: 'created' | 'deleted' | 'renamed' | 'updated' = 'updated'

        if (is_deleted) {
          status = 'deleted'
        } else if (!old_path && new_path) {
          status = 'created'
        } else if (rename_from_line) {
          status = 'renamed'
        } else if (lines.some((l) => l.startsWith('new file mode'))) {
          status = 'created'
        } else if (lines.some((l) => l.startsWith('deleted file mode'))) {
          status = 'deleted'
          is_deleted = true
        }

        let old_path_attr: string | undefined
        if (status === 'renamed') {
          if (rename_from_line) {
            old_path_attr = rename_from_line
              .substring('rename from '.length)
              .trim()
          }
        }

        let is_ignored = false

        if (file_path && params.workspace_provider) {
          const absolute_path = vscode.Uri.joinPath(
            params.repository.rootUri,
            file_path
          ).fsPath
          const workspace_root =
            params.workspace_provider.get_workspace_root_for_file(absolute_path)
          const relative_path = workspace_root
            ? path.relative(workspace_root, absolute_path)
            : file_path
          if (
            params.workspace_provider.is_ignored_by_patterns({
              file_path: absolute_path,
              is_directory: false
            }) ||
            params.workspace_provider.is_excluded({
              relative_path,
              workspace_root
            })
          ) {
            is_ignored = true
          }
        }

        if (is_binary) {
          if (status === 'created')
            final_diff_content = DIFF_PLACEHOLDERS.BINARY_FILE_CREATED
          else if (status === 'deleted')
            final_diff_content = DIFF_PLACEHOLDERS.BINARY_FILE_DELETED
          else final_diff_content = DIFF_PLACEHOLDERS.BINARY_FILE_MODIFIED
        } else if (is_ignored) {
          if (status === 'created')
            final_diff_content = DIFF_PLACEHOLDERS.FILE_CREATED
          else if (status === 'deleted')
            final_diff_content = DIFF_PLACEHOLDERS.FILE_DELETED
          else if (status === 'renamed')
            final_diff_content = DIFF_PLACEHOLDERS.FILE_RENAMED
          else final_diff_content = DIFF_PLACEHOLDERS.FILE_MODIFIED
        } else {
          const hunk_start_index = final_diff_content.indexOf('\n@@ ')
          if (hunk_start_index !== -1) {
            final_diff_content = final_diff_content.substring(
              hunk_start_index + 1
            )
          } else if (!final_diff_content.startsWith('@@ ')) {
            final_diff_content = ''
          }
        }

        const should_include_full_content = !is_ignored

        if (
          !params.diffs_only &&
          !is_deleted &&
          file_path &&
          !is_binary &&
          should_include_full_content
        ) {
          try {
            let full_content = ''
            try {
              full_content = await params.repository.show('', file_path)
            } catch {
              const uri = vscode.Uri.joinPath(
                params.repository.rootUri,
                file_path
              )
              const content = await vscode.workspace.fs.readFile(uri)
              if (!content.includes(0)) {
                full_content = Buffer.from(content).toString('utf8')
              }
            }
            if (full_content && !full_content.includes('\0')) {
              const full_content_tokens = Math.ceil(full_content.length / 4)
              if (full_content_tokens <= MAX_FILE_TOKENS_FOR_COMMIT_MESSAGE) {
                context_content_part = PromptBuilder.build_file_context({
                  filepath: file_path,
                  content: full_content,
                  is_binary: false
                })
              }
            }
          } catch {
            // Ignore
          }
        }

        changes_content_part = PromptBuilder.build_diff_file_context({
          status,
          filepath: file_path,
          old_filepath: old_path_attr,
          diff_content: final_diff_content
        })
      }

      return { changes_content_part, context_content_part }
    })
  )

  const read_context_files = async (files: string[]): Promise<string> => {
    const results = await Promise.all(
      files.map(async (file_path) => {
        if (params.workspace_provider) {
          const absolute_path = vscode.Uri.joinPath(
            params.repository.rootUri,
            file_path
          ).fsPath
          const workspace_root =
            params.workspace_provider.get_workspace_root_for_file(absolute_path)
          const relative_path = workspace_root
            ? path.relative(workspace_root, absolute_path)
            : file_path
          if (
            params.workspace_provider.is_ignored_by_patterns({
              file_path: absolute_path,
              is_directory: false
            }) ||
            params.workspace_provider.is_excluded({
              relative_path,
              workspace_root
            })
          ) {
            return ''
          }
        }

        try {
          const uri = vscode.Uri.joinPath(params.repository.rootUri, file_path)
          const content_uint8 = await vscode.workspace.fs.readFile(uri)
          if (!content_uint8.includes(0)) {
            const full_content = Buffer.from(content_uint8).toString('utf8')
            const full_content_tokens = Math.ceil(full_content.length / 4)
            if (full_content_tokens <= MAX_FILE_TOKENS_FOR_COMMIT_MESSAGE) {
              return PromptBuilder.build_file_context({
                filepath: file_path,
                content: full_content,
                is_binary: false
              })
            }
          }
        } catch {
          // Ignore
        }

        return ''
      })
    )

    return results.join('')
  }

  context_part1 = await read_context_files(params.context_files_part1 || [])
  context_part2 = await read_context_files(params.context_files_part2 || [])

  for (const res of diff_results) {
    if (res.context_content_part) context_part2 += res.context_content_part
    if (res.changes_content_part) changes_content += res.changes_content_part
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

  api_prompt_part2 += `# Output formatting\n\n${commit_message_format}\n\n# Task\n\n${commit_message_prompt}`

  const api_prompt = api_prompt_part1 + api_prompt_part2
  const chatbot_prompt = `${prompt_sections}\n\n# Output formatting\n\n${commit_message_format}\n\n# Task\n\n${commit_message_prompt}`
  const cli_prompt = `${prompt_sections}\n\n# Output formatting\n\n${commit_message_format}\n\n# Requirements\n\n- ${cli_edit_ask_requirements.preloaded_context}\n- ${cli_edit_ask_requirements.disable_tool_calling}\n\n# Task\n\n${commit_message_prompt}`

  return {
    api_prompt,
    api_prompt_part1,
    api_prompt_part2,
    chatbot_prompt,
    cli_prompt
  }
}
