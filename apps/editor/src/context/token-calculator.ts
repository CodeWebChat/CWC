import * as fs from 'fs'
import * as vscode from 'vscode'
import { Logger } from '@shared/utils/logger'
import type { IWorkspaceContext } from './workspace-context'
import { is_binary_file } from '@/utils/is-binary'
import { MAX_TEXT_FILE_SIZE } from '@/constants/values'
import { walk_ancestors } from '@/context/helpers/walk-ancestors'
import { apply_range_to_content } from '@/context/helpers/apply-range-to-content'
import { format_workspace_display_path } from './helpers/format-workspace-display-path'

const format_binary_wrapper = (display_path: string) =>
  `### File: \`${display_path}\`\n\nBinary file\n\n`

const format_text_wrapper = (params: { display_path: string; text?: string }) =>
  `### File: \`${params.display_path}\`\n\n\`\`\`\n${params.text ?? ''}\n\`\`\`\n\n`

export class TokenCalculator {
  private _file_token_counts: Map<string, number> = new Map()
  private _directory_token_counts: Map<string, number> = new Map()
  private _directory_file_counts: Map<string, number> = new Map()
  private _directory_selected_token_counts: Map<string, number> = new Map()

  constructor(private _workspace_context: IWorkspaceContext) {}

  invalidate_token_counts_for_file(changed_file_path: string) {
    this._file_token_counts.delete(changed_file_path)

    const workspace_root =
      this._workspace_context.get_workspace_root_for_file(changed_file_path)
    if (!workspace_root) {
      return
    }

    for (const dir_path of walk_ancestors({
      target_path: changed_file_path,
      workspace_root
    })) {
      this.invalidate_directory_counts(dir_path)
    }
  }

  invalidate_directory_counts(dir_path: string) {
    this._directory_token_counts.delete(dir_path)
    this._directory_file_counts.delete(dir_path)
    this._directory_selected_token_counts.delete(dir_path)
  }

  invalidate_directory_selected_count(dir_path: string) {
    this._directory_selected_token_counts.delete(dir_path)
  }

  clear_caches() {
    this._file_token_counts.clear()
    this._directory_token_counts.clear()
    this._directory_file_counts.clear()
    this._directory_selected_token_counts.clear()
  }

  clear_selected_counts() {
    this._directory_selected_token_counts.clear()
  }

  get_cached_token_count(file_path: string): number | undefined {
    if (this._file_token_counts.has(file_path)) {
      return this._file_token_counts.get(file_path)
    }
    return undefined
  }

  async calculate_file_tokens(file_path: string): Promise<number> {
    if (this._file_token_counts.has(file_path)) {
      return this._file_token_counts.get(file_path)!
    }

    const range = this._workspace_context.get_range(file_path)
    const display_path = format_workspace_display_path({
      file_path,
      workspace_context: this._workspace_context
    })

    if (!range) {
      let estimated_tokens = 0
      if (is_binary_file(file_path)) {
        estimated_tokens = Math.floor(
          format_binary_wrapper(display_path).length / 4
        )
      } else {
        let file_size = 0
        try {
          const stats = await fs.promises.stat(file_path)
          file_size = stats.size
        } catch {
          // Ignore
        }
        if (file_size > MAX_TEXT_FILE_SIZE) {
          estimated_tokens = Math.floor(
            format_binary_wrapper(display_path).length / 4
          )
        } else {
          const wrapper_len = format_text_wrapper({ display_path }).length
          estimated_tokens = Math.floor((file_size + wrapper_len) / 4)
        }
      }

      this._file_token_counts.set(file_path, estimated_tokens)
      return estimated_tokens
    }

    try {
      const buffer = await fs.promises.readFile(file_path)
      const is_binary = is_binary_file(file_path, new Uint8Array(buffer))

      const wrapped = is_binary
        ? format_binary_wrapper(display_path)
        : format_text_wrapper({
            display_path,
            text: apply_range_to_content({
              content: buffer.toString('utf8'),
              range_string: range
            })
          })

      const token_count = Math.floor(wrapped.length / 4)
      this._file_token_counts.set(file_path, token_count)
      return token_count
    } catch (error) {
      Logger.error({
        function_name: 'calculate_file_tokens',
        message: `Error calculating tokens for ${file_path}`,
        data: error
      })
      return 0
    }
  }

  async calculate_directory_tokens(
    dir_path: string
  ): Promise<{ total: number; file_count: number }> {
    if (
      this._directory_token_counts.has(dir_path) &&
      this._directory_file_counts.has(dir_path)
    ) {
      return {
        total: this._directory_token_counts.get(dir_path)!,
        file_count: this._directory_file_counts.get(dir_path)!
      }
    }

    try {
      const workspace_root =
        this._workspace_context.get_workspace_root_for_file(dir_path)
      if (!workspace_root) {
        return { total: 0, file_count: 0 }
      }

      if (
        this._workspace_context.is_path_ignored({
          file_path: dir_path,
          is_directory: true
        })
      ) {
        this._directory_token_counts.set(dir_path, 0)
        this._directory_file_counts.set(dir_path, 0)
        return { total: 0, file_count: 0 }
      }

      const entries =
        await this._workspace_context.get_filtered_directory_entries(dir_path)
      let total_tokens = 0
      let file_count = 0

      for (const entry of entries) {
        if (entry.is_directory) {
          const counts = await this.calculate_directory_tokens(entry.full_path)
          total_tokens += counts.total
          file_count += counts.file_count
        } else if (entry.is_file) {
          const count = await this.calculate_file_tokens(entry.full_path)
          total_tokens += count
          file_count += 1
        }
      }

      this._directory_token_counts.set(dir_path, total_tokens)
      this._directory_file_counts.set(dir_path, file_count)

      return { total: total_tokens, file_count }
    } catch (error) {
      Logger.error({
        function_name: 'calculate_directory_tokens',
        message: `Error calculating tokens for directory ${dir_path}`,
        data: error
      })
      return { total: 0, file_count: 0 }
    }
  }

  async calculate_directory_selected_tokens(dir_path: string): Promise<number> {
    if (!dir_path) {
      return 0
    }
    if (this._directory_selected_token_counts.has(dir_path)) {
      return this._directory_selected_token_counts.get(dir_path)!
    }

    let selected_tokens = 0

    try {
      const workspace_root =
        this._workspace_context.get_workspace_root_for_file(dir_path)
      if (!workspace_root) {
        Logger.warn({
          function_name: 'calculate_directory_selected_tokens',
          message: `No workspace root found for directory ${dir_path}`
        })
        return 0
      }

      if (
        this._workspace_context.is_path_ignored({
          file_path: dir_path,
          is_directory: true
        })
      ) {
        this._directory_selected_token_counts.set(dir_path, 0)
        return 0
      }

      const entries =
        await this._workspace_context.get_filtered_directory_entries(dir_path)
      for (const entry of entries) {
        const checkbox_state = this._workspace_context.get_checkbox_state(
          entry.full_path
        )

        if (entry.is_directory) {
          if (checkbox_state === vscode.TreeItemCheckboxState.Checked) {
            const counts = await this.calculate_directory_tokens(
              entry.full_path
            )
            selected_tokens += counts.total
          } else if (
            this._workspace_context.is_partially_selected(entry.full_path)
          ) {
            const count = await this.calculate_directory_selected_tokens(
              entry.full_path
            )
            selected_tokens += count
          }
        } else if (entry.is_file) {
          if (checkbox_state === vscode.TreeItemCheckboxState.Checked) {
            const count = await this.calculate_file_tokens(entry.full_path)
            selected_tokens += count
          }
        }
      }
    } catch (error) {
      Logger.error({
        function_name: 'calculate_directory_selected_tokens',
        message: `Error calculating selected tokens for dir ${dir_path}`,
        data: error
      })
      return 0
    }
    this._directory_selected_token_counts.set(dir_path, selected_tokens)
    return selected_tokens
  }

  async get_selected_files_token_count(options?: {
    exclude_file_path?: string
  }): Promise<number> {
    const selected_files = this._workspace_context.get_selected_files()

    let total = 0
    for (const file_path of selected_files) {
      try {
        if (
          options?.exclude_file_path &&
          file_path === options.exclude_file_path
        ) {
          continue
        }

        const stat = fs.lstatSync(file_path)
        if (stat.isSymbolicLink()) continue

        if (stat.isFile()) {
          const count = await this.calculate_file_tokens(file_path)
          total += count
        }
      } catch (error) {
        Logger.error({
          function_name: 'get_selected_files_token_count',
          message: `Error accessing file ${file_path} for token count`,
          data: error
        })
      }
    }
    return total
  }
}
