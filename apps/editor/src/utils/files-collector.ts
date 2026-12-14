import * as fs from 'fs'
import * as path from 'path'
import { WorkspaceProvider } from '../context/providers/workspace/workspace-provider'
import { natural_sort } from '@/utils/natural-sort'
import { OpenEditorsProvider } from '@/context/providers/open-editors/open-editors-provider'
import { is_binary_file } from './is-binary'
import { MAX_TEXT_FILE_SIZE } from '@/constants/values'
import { normalize_path } from './normalize-path'
import { get_markdown_backticks } from './get-markdown-backticks'
import { apply_range_to_content } from '@/context/helpers/apply-range-to-content'

export namespace FilesCollector {
  export const collect_files = async (params: {
    workspace_provider: WorkspaceProvider
    open_editors_provider?: OpenEditorsProvider
    additional_paths?: string[]
    exclude_paths?: string[]
  }): Promise<{ other_files: string; recent_files: string }> => {
    const workspace_roots = params.workspace_provider.get_workspace_roots()
    const additional_paths = (params.additional_paths ?? []).map((p) => {
      if (workspace_roots.length > 0) {
        return path.join(workspace_roots[0], p)
      }
      return p
    })

    const context_files_list: string[] = []

    const workspace_files = params.workspace_provider.get_selected_files()
    const open_editor_files =
      params.open_editors_provider?.get_selected_files() || []
    context_files_list.push(
      ...workspace_files,
      ...open_editor_files,
      ...additional_paths
    )

    const context_files = [...new Set(context_files_list)].filter(
      (p) => !(params.exclude_paths ?? []).includes(p)
    )

    // Sort context files based on modification time and selection timestamp
    const { other_files: other_paths, recent_files: recent_paths } =
      sort_context_files({
        workspace_provider: params.workspace_provider,
        files: context_files
      })

    const process_paths = (paths: string[]) => {
      let collected_text = ''
      for (const file_path of paths) {
        try {
          if (!fs.existsSync(file_path)) continue
          const stats = fs.statSync(file_path)

          if (stats.isDirectory()) continue

          const range = params.workspace_provider.get_range(file_path)
          let is_binary =
            is_binary_file(file_path) ||
            (!range && stats.size > MAX_TEXT_FILE_SIZE)

          let content = 'Binary file'
          if (!is_binary) {
            const buffer = fs.readFileSync(file_path)
            is_binary = is_binary_file(file_path, new Uint8Array(buffer))
            if (!is_binary) {
              content = buffer.toString('utf8')
              if (range) {
                content = apply_range_to_content({
                  content,
                  range_string: range
                })
              }
            }
          }

          const workspace_root =
            params.workspace_provider.get_workspace_root_for_file(file_path)

          let display_path = normalize_path(file_path)
          if (workspace_root) {
            const relative_path = normalize_path(
              path.relative(workspace_root, file_path)
            )

            display_path = relative_path
            if (workspace_roots.length > 1) {
              const workspace_name =
                params.workspace_provider.get_workspace_name(workspace_root)
              display_path = `${workspace_name}/${relative_path}`
            }
          }

          if (is_binary) {
            collected_text += `### File: \`${display_path}\`\n\nBinary file\n\n`
          } else {
            const backticks = get_markdown_backticks(content)
            collected_text += `### File: \`${display_path}\`\n\n${backticks}\n${content}\n${backticks}\n\n`
          }
        } catch (error) {
          console.error(`Error reading file ${file_path}:`, error)
        }
      }
      return collected_text
    }

    return {
      other_files: process_paths(other_paths),
      recent_files: process_paths(recent_paths)
    }
  }

  export const sort_context_files = (params: {
    workspace_provider: WorkspaceProvider
    files: string[]
  }): {
    other_files: string[]
    recent_files: string[]
  } => {
    const recently_modified: Array<{ path: string; mtime: number }> = []
    const older_files: Array<{ path: string }> = []
    const now = Date.now()
    const ONE_AND_HALF_HOURS = 1.5 * 60 * 60 * 1000

    for (const file_path of params.files) {
      try {
        if (!fs.existsSync(file_path)) continue
        const stats = fs.statSync(file_path)
        if (stats.isDirectory()) continue

        const mtime = stats.mtimeMs

        if (now - mtime < ONE_AND_HALF_HOURS) {
          recently_modified.push({ path: file_path, mtime })
        } else {
          older_files.push({ path: file_path })
        }
      } catch (error) {
        console.error(`Error getting file stats for ${file_path}:`, error)
      }
    }

    // Sort older files naturally by path
    older_files.sort((a, b) => natural_sort(a.path, b.path))

    recently_modified.sort((a, b) => a.mtime - b.mtime)

    return {
      other_files: older_files.map((f) => f.path),
      recent_files: recently_modified.map((f) => f.path)
    }
  }
}
