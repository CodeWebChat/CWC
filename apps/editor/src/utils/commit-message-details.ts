import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import {
  simplify_prompt_symbols,
  is_prompt_empty_or_only_symbols
} from '@shared/utils/simplify-prompt-symbols'
import { normalize_path } from './normalize-path'

export namespace CommitMessageDetails {
  const COMMIT_MESSAGE_DETAILS_FILENAME = 'commit-message-details.json'

  const is_existing_file = (abs_path: string): boolean => {
    try {
      return fs.statSync(abs_path).isFile()
    } catch {
      return false
    }
  }

  export type ChangesReview = {
    changes_description: string
    files: string[]
    selected_files: string[]
  }

  export const get_file_path = (extension_context: vscode.ExtensionContext) => {
    return path.join(
      extension_context.globalStorageUri.fsPath,
      COMMIT_MESSAGE_DETAILS_FILENAME
    )
  }

  export const load_all = (
    extension_context: vscode.ExtensionContext
  ): Record<string, ChangesReview[]> => {
    const file_path = get_file_path(extension_context)
    try {
      if (fs.existsSync(file_path)) {
        const content = fs.readFileSync(file_path, 'utf8')
        const parsed = JSON.parse(content) as Record<string, any[]>
        const result: Record<string, ChangesReview[]> = {}
        for (const root in parsed) {
          if (Array.isArray(parsed[root])) {
            result[root] = parsed[root].map((item) => ({
              changes_description:
                item.changes_description ?? item.prompt ?? '',
              files: item.files || [],
              selected_files: item.selected_files || []
            }))
          }
        }
        return result
      }
    } catch (error) {
      console.error('Error loading commit message details:', error)
    }
    return {}
  }

  const save_all = (params: {
    extension_context: vscode.ExtensionContext
    changes_reviews: Record<string, ChangesReview[]>
  }) => {
    const filtered_changes_reviews: Record<string, ChangesReview[]> = {}

    for (const root in params.changes_reviews) {
      if (fs.existsSync(root)) {
        filtered_changes_reviews[root] = params.changes_reviews[root]
      }
    }

    const file_path = get_file_path(params.extension_context)
    const dir_path = path.dirname(file_path)

    if (!fs.existsSync(dir_path)) {
      fs.mkdirSync(dir_path, { recursive: true })
    }

    try {
      const temp_path = file_path + '.tmp'
      fs.writeFileSync(
        temp_path,
        JSON.stringify(filtered_changes_reviews, null, 2),
        'utf8'
      )
      fs.renameSync(temp_path, file_path)
    } catch (error) {
      console.error('Failed to save commit message details', error)
    }
  }

  export const add = (params: {
    extension_context: vscode.ExtensionContext
    workspace_root: string
    changes_description?: string
    files: string[]
    selected_files: string[]
  }) => {
    const all_changes_reviews = load_all(params.extension_context)

    if (!all_changes_reviews[params.workspace_root]) {
      all_changes_reviews[params.workspace_root] = []
    }

    const simplified_changes_description = simplify_prompt_symbols({
      prompt: params.changes_description || ''
    }).replace(/\r?\n|\r/g, ' ')

    const normalize = (f: string) =>
      path.isAbsolute(f)
        ? normalize_path(path.relative(params.workspace_root, f))
        : normalize_path(f)

    const files_to_add = params.files.map(normalize)
    const selected_files_to_add = params.selected_files.map(normalize)

    const existing = all_changes_reviews[params.workspace_root].find((cr) => {
      if (
        !is_prompt_empty_or_only_symbols({
          prompt: simplified_changes_description
        })
      ) {
        return cr.changes_description === simplified_changes_description
      }
      return (
        is_prompt_empty_or_only_symbols({ prompt: cr.changes_description }) &&
        cr.files.some((f) => files_to_add.includes(f))
      )
    })

    if (existing) {
      existing.files = Array.from(new Set([...existing.files, ...files_to_add]))
      existing.selected_files = Array.from(
        new Set([...(existing.selected_files || []), ...selected_files_to_add])
      )
    } else {
      const new_changes_review: ChangesReview = {
        files: files_to_add,
        changes_description: simplified_changes_description,
        selected_files: selected_files_to_add
      }
      all_changes_reviews[params.workspace_root].push(new_changes_review)
    }

    save_all({
      extension_context: params.extension_context,
      changes_reviews: all_changes_reviews
    })
  }

  export const remove = (params: {
    extension_context: vscode.ExtensionContext
    changes_description: string
  }) => {
    const all_changes_reviews = load_all(params.extension_context)
    let changed = false
    const simplified_changes_description = simplify_prompt_symbols({
      prompt: params.changes_description
    }).replace(/\r?\n|\r/g, ' ')

    for (const root in all_changes_reviews) {
      const initial_count = all_changes_reviews[root].length
      all_changes_reviews[root] = all_changes_reviews[root].filter(
        (cr) => cr.changes_description !== simplified_changes_description
      )

      if (all_changes_reviews[root].length !== initial_count) {
        changed = true
      }

      if (all_changes_reviews[root].length === 0) {
        delete all_changes_reviews[root]
      }
    }

    if (changed) {
      save_all({
        extension_context: params.extension_context,
        changes_reviews: all_changes_reviews
      })
    }
  }

  export const remove_file_path = (params: {
    extension_context: vscode.ExtensionContext
    file_path: string
    workspace_root?: string
  }) => {
    const all_changes_reviews = load_all(params.extension_context)
    let changed = false

    const roots = params.workspace_root
      ? [params.workspace_root]
      : Object.keys(all_changes_reviews)

    for (const root of roots) {
      if (!all_changes_reviews[root]) continue

      const normalized_path = path.isAbsolute(params.file_path)
        ? normalize_path(path.relative(root, params.file_path))
        : normalize_path(params.file_path)

      const initial_count = all_changes_reviews[root].length
      all_changes_reviews[root] = all_changes_reviews[root]
        .map((cr) => {
          const filter_fn = (f: string) => {
            const rel_path = path.isAbsolute(f)
              ? normalize_path(path.relative(root, f))
              : normalize_path(f)
            return rel_path !== normalized_path
          }

          const filtered_files = cr.files.filter(filter_fn)
          const filtered_selected_files = (cr.selected_files || []).filter(
            (f) => {
              const abs_path = path.isAbsolute(f) ? f : path.join(root, f)
              return is_existing_file(abs_path)
            }
          )

          if (
            filtered_files.length !== cr.files.length ||
            filtered_selected_files.length !== (cr.selected_files || []).length
          ) {
            changed = true
            return {
              ...cr,
              files: filtered_files,
              selected_files: filtered_selected_files
            }
          }
          return cr
        })
        .filter((cr) => cr.files.length > 0)

      if (all_changes_reviews[root].length !== initial_count) {
        changed = true
      }

      if (all_changes_reviews[root].length === 0) {
        delete all_changes_reviews[root]
      }
    }

    if (changed) {
      save_all({
        extension_context: params.extension_context,
        changes_reviews: all_changes_reviews
      })
    }
  }

  export const clean_up_stale_data = (params: {
    extension_context: vscode.ExtensionContext
    repository: {
      rootUri: vscode.Uri
      state: {
        indexChanges: any[]
        workingTreeChanges: any[]
        mergeChanges: any[]
      }
    }
  }) => {
    const workspace_root = params.repository.rootUri.fsPath
    const all_changes_reviews = load_all(params.extension_context)
    if (!all_changes_reviews[workspace_root]) return

    const current_changes = new Set<string>()
    const all_git_changes = [
      ...(params.repository.state.indexChanges || []),
      ...(params.repository.state.workingTreeChanges || []),
      ...(params.repository.state.mergeChanges || [])
    ]

    for (const change of all_git_changes) {
      if (change.uri) {
        const relative_path = normalize_path(
          path.relative(workspace_root, change.uri.fsPath)
        )
        current_changes.add(relative_path)
      }
      if (change.originalUri) {
        const original_relative_path = normalize_path(
          path.relative(workspace_root, change.originalUri.fsPath)
        )
        current_changes.add(original_relative_path)
      }
    }

    let changed = false
    const original_length = all_changes_reviews[workspace_root].length

    all_changes_reviews[workspace_root] = all_changes_reviews[workspace_root]
      .map((cr) => {
        const filtered_files = cr.files.filter((f) => {
          const rel_path = path.isAbsolute(f)
            ? normalize_path(path.relative(workspace_root, f))
            : normalize_path(f)
          return current_changes.has(rel_path)
        })

        const filtered_selected_files = (cr.selected_files || []).filter(
          (f) => {
            const abs_path = path.isAbsolute(f)
              ? f
              : path.join(workspace_root, f)
            return is_existing_file(abs_path)
          }
        )

        if (
          filtered_files.length !== cr.files.length ||
          filtered_selected_files.length !== (cr.selected_files || []).length
        ) {
          changed = true
          return {
            ...cr,
            files: filtered_files,
            selected_files: filtered_selected_files
          }
        }
        return cr
      })
      .filter((cr) => cr.files.length > 0)

    if (all_changes_reviews[workspace_root].length !== original_length) {
      changed = true
    }

    if (all_changes_reviews[workspace_root].length === 0) {
      delete all_changes_reviews[workspace_root]
      changed = true
    }

    if (changed) {
      save_all({
        extension_context: params.extension_context,
        changes_reviews: all_changes_reviews
      })
    }
  }

  export const remove_committed_files = (params: {
    extension_context: vscode.ExtensionContext
    workspace_root: string
    changes_descriptions: string[]
    committed_files: string[]
  }) => {
    const all_changes_reviews = load_all(params.extension_context)
    if (!all_changes_reviews[params.workspace_root]) return

    let changed = false
    const committed_set = new Set(
      params.committed_files.map((f) =>
        path.isAbsolute(f)
          ? normalize_path(path.relative(params.workspace_root, f))
          : normalize_path(f)
      )
    )
    const changes_description_set = new Set(params.changes_descriptions)

    all_changes_reviews[params.workspace_root] = all_changes_reviews[
      params.workspace_root
    ]
      .map((cr) => {
        const filtered_files = changes_description_set.has(
          cr.changes_description
        )
          ? cr.files.filter((f) => {
              const rel_path = path.isAbsolute(f)
                ? normalize_path(path.relative(params.workspace_root, f))
                : normalize_path(f)
              return !committed_set.has(rel_path)
            })
          : cr.files

        const filtered_selected_files = (cr.selected_files || []).filter(
          (f) => {
            const abs_path = path.isAbsolute(f)
              ? f
              : path.join(params.workspace_root, f)
            return is_existing_file(abs_path)
          }
        )

        if (
          filtered_files.length !== cr.files.length ||
          filtered_selected_files.length !== (cr.selected_files || []).length
        ) {
          changed = true
          return {
            ...cr,
            files: filtered_files,
            selected_files: filtered_selected_files
          }
        }
        return cr
      })
      .filter((cr) => cr.files.length > 0)

    if (all_changes_reviews[params.workspace_root].length === 0) {
      delete all_changes_reviews[params.workspace_root]
    }

    if (changed) {
      save_all({
        extension_context: params.extension_context,
        changes_reviews: all_changes_reviews
      })
    }
  }
}
