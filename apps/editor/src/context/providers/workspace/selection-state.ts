import * as path from 'path'
import * as vscode from 'vscode'
import { Logger } from '@shared/utils/logger'
import {
  is_within_root,
  walk_ancestors
} from '@/context/helpers/walk-ancestors'
import { to_ignore_target } from './ignore-manager'
import type { FilteredDirectoryEntry } from './workspace-provider'

export type PathStat = {
  is_file: boolean
  is_directory: boolean
  is_symbolic_link: boolean
}

export interface SelectionStateDeps {
  get_workspace_root_for_file: (file_path: string) => string | undefined
  is_path_ignored: (params: {
    file_path: string
    is_directory?: boolean
  }) => boolean
  is_excluded: (params: {
    relative_path: string
    workspace_root?: string
  }) => boolean
  get_filtered_directory_entries: (
    dir_path: string
  ) => Promise<FilteredDirectoryEntry[]>
  get_directory_file_count: (dir_path: string) => Promise<number>
  get_path_stat: (file_path: string) => PathStat | undefined
  invalidate_directory_selected_count?: (dir_path: string) => void
  clear_selected_counts?: () => void
  on_selection_changed?: () => void
}

const MAX_UNDO_HISTORY = 50

const are_sorted_arrays_equal = (params: {
  a: string[]
  b: string[]
}): boolean => {
  if (params.a.length !== params.b.length) return false
  for (let i = 0; i < params.a.length; i++) {
    if (params.a[i] !== params.b[i]) return false
  }
  return true
}

export class SelectionState implements vscode.Disposable {
  private _checked_items = new Map<string, vscode.TreeItemCheckboxState>()
  private _partially_selected_dirs = new Set<string>()

  private _undo_stack: string[][] = []
  private _redo_stack: string[][] = []
  private _is_initialized = false
  private _is_undoing_redoing = false
  private _is_disposed = false

  private _on_did_change_selected_files = new vscode.EventEmitter<void>()
  readonly onDidChangeSelectedFiles = this._on_did_change_selected_files.event

  constructor(private _deps: SelectionStateDeps) {}

  dispose() {
    this._is_disposed = true
    this._on_did_change_selected_files.dispose()
  }

  mark_initialized() {
    this._is_initialized = true
  }

  is_initialized(): boolean {
    return this._is_initialized
  }

  can_undo(): boolean {
    return this._undo_stack.length > 0
  }

  can_redo(): boolean {
    return this._redo_stack.length > 0
  }

  private _capture_history_snapshot(
    record_history = true
  ): string[] | undefined {
    if (!record_history || !this._is_initialized || this._is_undoing_redoing) {
      return undefined
    }
    return this.get_selected_files().sort()
  }

  private _push_undo_snapshot(prev_files?: string[]) {
    if (!prev_files || !this._is_initialized || this._is_undoing_redoing) return

    const curr_files = this.get_selected_files().sort()
    if (are_sorted_arrays_equal({ a: prev_files, b: curr_files })) return

    this._undo_stack.push(prev_files)
    if (this._undo_stack.length > MAX_UNDO_HISTORY) {
      this._undo_stack.shift()
    }
    this._redo_stack = []
  }

  private _emit_change() {
    if (this._is_disposed) return
    this._on_did_change_selected_files.fire()
    this._deps.on_selection_changed?.()
  }

  get_checkbox_state(target_path: string): vscode.TreeItemCheckboxState {
    return (
      this._checked_items.get(target_path) ??
      vscode.TreeItemCheckboxState.Unchecked
    )
  }

  has_tracked_item(target_path: string): boolean {
    return this._checked_items.has(target_path)
  }

  is_partially_selected(dir_path: string): boolean {
    return this._partially_selected_dirs.has(dir_path)
  }

  get_selected_files(): string[] {
    return Array.from(this._checked_items.entries())
      .filter(
        ([file_path, state]) =>
          state === vscode.TreeItemCheckboxState.Checked &&
          !!this._deps.get_path_stat(file_path)?.is_file &&
          !!this._deps.get_workspace_root_for_file(file_path) &&
          !this._deps.is_path_ignored({ file_path, is_directory: false })
      )
      .map(([file_path]) => file_path)
  }

  get_all_selected_paths(): string[] {
    return Array.from(this._checked_items.entries())
      .filter(([, state]) => state === vscode.TreeItemCheckboxState.Checked)
      .map(([file_path]) => file_path)
  }

  get_export_state(): { selected_files: string[] } {
    return {
      selected_files: this.get_all_selected_paths()
    }
  }

  private async _apply_history(params: {
    from_stack: string[][]
    to_stack: string[][]
  }): Promise<boolean> {
    if (
      this._is_disposed ||
      this._is_undoing_redoing ||
      params.from_stack.length === 0
    ) {
      return false
    }

    const current_files = this.get_selected_files().sort()
    const target_files = params.from_stack.pop()!
    params.to_stack.push(current_files)

    this._is_undoing_redoing = true
    try {
      await this.set_selected_files({
        file_paths: target_files,
        options: { record_history: false }
      })
    } finally {
      this._is_undoing_redoing = false
    }
    return true
  }

  async undo(): Promise<boolean> {
    return this._apply_history({
      from_stack: this._undo_stack,
      to_stack: this._redo_stack
    })
  }

  async redo(): Promise<boolean> {
    return this._apply_history({
      from_stack: this._redo_stack,
      to_stack: this._undo_stack
    })
  }

  private _get_selectable_kind(params: {
    target_path: string
    workspace_root: string | undefined
  }): 'file' | 'directory' | undefined {
    if (!params.workspace_root) return undefined

    const stat = this._deps.get_path_stat(params.target_path)
    if (!stat) return undefined

    const is_root_symlink =
      stat.is_symbolic_link && params.target_path === params.workspace_root
    if (stat.is_symbolic_link && !is_root_symlink) return undefined

    const is_directory = stat.is_directory || is_root_symlink
    if (!is_directory && !stat.is_file) return undefined
    if (
      this._deps.is_path_ignored({
        file_path: params.target_path,
        is_directory
      })
    ) {
      return undefined
    }

    return is_directory ? 'directory' : 'file'
  }

  private _add_ancestors(params: {
    target_path: string
    workspace_root: string | undefined
    dirs: Set<string>
  }) {
    if (!params.workspace_root) return
    for (const dir_path of walk_ancestors({
      target_path: params.target_path,
      workspace_root: params.workspace_root
    })) {
      params.dirs.add(dir_path)
    }
  }

  private async _update_directories_bottom_up(
    dirs: Iterable<string>
  ): Promise<boolean> {
    const sorted_dirs = Array.from(dirs).sort((a, b) => b.length - a.length)
    let changed = false

    for (const dir_path of sorted_dirs) {
      const prev_state = this._checked_items.get(dir_path)
      const prev_partial = this._partially_selected_dirs.has(dir_path)
      await this._update_parent_state(dir_path)
      if (
        this._checked_items.get(dir_path) !== prev_state ||
        this._partially_selected_dirs.has(dir_path) !== prev_partial
      ) {
        changed = true
      }
    }

    return changed
  }

  async update_checkbox_state(params: {
    target_path: string
    is_directory: boolean
    state: vscode.TreeItemCheckboxState
    options?: { record_history?: boolean }
  }): Promise<void> {
    const workspace_root = this._deps.get_workspace_root_for_file(
      params.target_path
    )

    if (params.state === vscode.TreeItemCheckboxState.Checked) {
      const expected_kind = params.is_directory ? 'directory' : 'file'
      if (
        this._get_selectable_kind({
          target_path: params.target_path,
          workspace_root
        }) !== expected_kind
      ) {
        this._deps.on_selection_changed?.()
        return
      }
    } else if (
      !workspace_root &&
      !this._checked_items.has(params.target_path)
    ) {
      return
    }

    const prev_files = this._capture_history_snapshot(
      params.options?.record_history
    )

    if (params.is_directory) {
      this._partially_selected_dirs.delete(params.target_path)
    }

    this._checked_items.set(params.target_path, params.state)

    if (params.is_directory) {
      await this._update_directory_checkbox_state({
        dir_path: params.target_path,
        state: params.state
      })
    }

    if (workspace_root) {
      for (const dir_path of walk_ancestors({
        target_path: params.target_path,
        workspace_root
      })) {
        await this._update_parent_state(dir_path)
      }
    }

    this._push_undo_snapshot(prev_files)
    this._emit_change()
  }

  async update_files_checkbox_state(params: {
    file_paths: string[]
    state: vscode.TreeItemCheckboxState
    options?: { record_history?: boolean }
  }): Promise<void> {
    const prev_files = this._capture_history_snapshot(
      params.options?.record_history
    )
    const dirs_to_update = new Set<string>()
    let any_updated = false

    for (const file_path of params.file_paths) {
      const workspace_root = this._deps.get_workspace_root_for_file(file_path)
      if (!workspace_root) continue
      if (
        params.state === vscode.TreeItemCheckboxState.Checked &&
        this._get_selectable_kind({
          target_path: file_path,
          workspace_root
        }) !== 'file'
      ) {
        continue
      }

      if (this.get_checkbox_state(file_path) !== params.state) {
        this._checked_items.set(file_path, params.state)
        any_updated = true
        this._add_ancestors({
          target_path: file_path,
          workspace_root,
          dirs: dirs_to_update
        })
      }
    }

    if (!any_updated) return

    await this._update_directories_bottom_up(dirs_to_update)

    this._push_undo_snapshot(prev_files)
    this._emit_change()
  }

  async clear_selected_files(options?: {
    record_history?: boolean
  }): Promise<void> {
    const prev_files = this._capture_history_snapshot(options?.record_history)

    this._checked_items.clear()
    this._partially_selected_dirs.clear()
    this._deps.clear_selected_counts?.()

    this._push_undo_snapshot(prev_files)
    this._emit_change()
  }

  async set_selected_files(params: {
    file_paths: string[]
    options?: { record_history?: boolean }
  }): Promise<void> {
    const prev_files = this._capture_history_snapshot(
      params.options?.record_history
    )

    this._checked_items.clear()
    this._partially_selected_dirs.clear()
    this._deps.clear_selected_counts?.()

    const dirs_to_update = new Set<string>()

    for (const file_path of params.file_paths) {
      const workspace_root = this._deps.get_workspace_root_for_file(file_path)
      const kind = this._get_selectable_kind({
        target_path: file_path,
        workspace_root
      })
      if (!kind) continue

      this._checked_items.set(file_path, vscode.TreeItemCheckboxState.Checked)
      if (kind === 'directory') {
        await this._update_directory_checkbox_state({
          dir_path: file_path,
          state: vscode.TreeItemCheckboxState.Checked
        })
      }

      this._add_ancestors({
        target_path: file_path,
        workspace_root,
        dirs: dirs_to_update
      })
    }

    await this._update_directories_bottom_up(dirs_to_update)

    this._push_undo_snapshot(prev_files)
    this._emit_change()
  }

  async handle_file_created(params: {
    created_path: string
    is_directory: boolean
    workspace_root: string
  }): Promise<void> {
    this._checked_items.set(
      params.created_path,
      vscode.TreeItemCheckboxState.Unchecked
    )

    if (params.is_directory) {
      await this._update_directory_checkbox_state({
        dir_path: params.created_path,
        state: vscode.TreeItemCheckboxState.Unchecked
      })
    }

    for (const dir_path of walk_ancestors({
      target_path: params.created_path,
      workspace_root: params.workspace_root
    })) {
      await this._update_parent_state(dir_path)
    }

    this._emit_change()
  }

  private _delete_path_and_descendants(target_path: string) {
    for (const tracked_path of this._checked_items.keys()) {
      if (
        is_within_root({ dir_path: tracked_path, workspace_root: target_path })
      ) {
        this._checked_items.delete(tracked_path)
      }
    }

    for (const dir_path of this._partially_selected_dirs) {
      if (is_within_root({ dir_path, workspace_root: target_path })) {
        this._partially_selected_dirs.delete(dir_path)
      }
    }
  }

  async handle_file_deleted(params: {
    deleted_path: string
    workspace_root: string
  }): Promise<void> {
    this._delete_path_and_descendants(params.deleted_path)

    for (const parent_dir of walk_ancestors({
      target_path: params.deleted_path,
      workspace_root: params.workspace_root
    })) {
      await this._update_parent_state(parent_dir)
    }

    if (this._is_disposed) return
    this._on_did_change_selected_files.fire()
  }

  async sync_externally_changed_paths(file_paths: string[]): Promise<boolean> {
    const dirs_to_update = new Set<string>()
    let changed = false

    for (const file_path of file_paths) {
      const workspace_root = this._deps.get_workspace_root_for_file(file_path)
      if (!workspace_root) continue

      const stat = this._deps.get_path_stat(file_path)
      if (stat) {
        if (
          stat.is_symbolic_link ||
          this._deps.is_path_ignored({
            file_path,
            is_directory: stat.is_directory
          })
        ) {
          continue
        }

        if (!this._checked_items.has(file_path)) {
          this._checked_items.set(
            file_path,
            vscode.TreeItemCheckboxState.Unchecked
          )
        }
      } else {
        this._delete_path_and_descendants(file_path)
      }

      this._add_ancestors({
        target_path: file_path,
        workspace_root,
        dirs: dirs_to_update
      })
      changed = true
    }

    if (changed) {
      await this._update_directories_bottom_up(dirs_to_update)
      this._emit_change()
    }

    return changed
  }

  async reconcile_after_pattern_change(): Promise<boolean> {
    const selected_paths = this.get_all_selected_paths()
    const dirs_to_update = new Set<string>()
    let selection_changed = false

    for (const dir_path of this._partially_selected_dirs) {
      dirs_to_update.add(dir_path)
      this._add_ancestors({
        target_path: dir_path,
        workspace_root: this._deps.get_workspace_root_for_file(dir_path),
        dirs: dirs_to_update
      })
    }

    for (const selected_path of selected_paths) {
      const workspace_root =
        this._deps.get_workspace_root_for_file(selected_path)
      const is_directory =
        selected_path === workspace_root ||
        !!this._deps.get_path_stat(selected_path)?.is_directory

      const is_now_hidden = this._deps.is_path_ignored({
        file_path: selected_path,
        is_directory
      })

      if (is_now_hidden) {
        this._checked_items.set(
          selected_path,
          vscode.TreeItemCheckboxState.Unchecked
        )
        this._partially_selected_dirs.delete(selected_path)
        selection_changed = true
        this._add_ancestors({
          target_path: selected_path,
          workspace_root,
          dirs: dirs_to_update
        })
      } else if (is_directory) {
        dirs_to_update.add(selected_path)
        this._add_ancestors({
          target_path: selected_path,
          workspace_root,
          dirs: dirs_to_update
        })
      }
    }

    if (await this._update_directories_bottom_up(dirs_to_update)) {
      selection_changed = true
    }

    if (selection_changed) {
      this._emit_change()
    }

    return selection_changed
  }

  private async _update_parent_state(dir_path: string): Promise<void> {
    this._deps.invalidate_directory_selected_count?.(dir_path)
    try {
      const workspace_root = this._deps.get_workspace_root_for_file(dir_path)
      if (!workspace_root) return

      const relative_dir_path = path.relative(workspace_root, dir_path)
      if (
        this._deps.is_excluded({
          relative_path: to_ignore_target({
            target_path: relative_dir_path,
            is_directory: true
          }),
          workspace_root
        })
      ) {
        this._checked_items.set(
          dir_path,
          vscode.TreeItemCheckboxState.Unchecked
        )
        this._partially_selected_dirs.delete(dir_path)
        return
      }

      const entries = await this._deps.get_filtered_directory_entries(dir_path)

      let all_checked = true
      let any_checked = false
      let has_non_ignored_child = false

      for (const entry of entries) {
        const { full_path: sibling_path, is_directory } = entry

        if (is_directory) {
          const file_count =
            await this._deps.get_directory_file_count(sibling_path)
          if (file_count === 0) {
            continue
          }
        }

        has_non_ignored_child = true
        const state =
          this._checked_items.get(sibling_path) ??
          vscode.TreeItemCheckboxState.Unchecked

        const is_dir_partially_selected =
          is_directory && this._partially_selected_dirs.has(sibling_path)

        if (state !== vscode.TreeItemCheckboxState.Checked) {
          all_checked = false
        }

        if (
          state === vscode.TreeItemCheckboxState.Checked ||
          is_dir_partially_selected
        ) {
          any_checked = true
        }
      }

      if (has_non_ignored_child && all_checked) {
        this._checked_items.set(dir_path, vscode.TreeItemCheckboxState.Checked)
        this._partially_selected_dirs.delete(dir_path)
      } else {
        this._checked_items.set(
          dir_path,
          vscode.TreeItemCheckboxState.Unchecked
        )
        if (has_non_ignored_child && any_checked) {
          this._partially_selected_dirs.add(dir_path)
        } else {
          this._partially_selected_dirs.delete(dir_path)
        }
      }
    } catch (error) {
      Logger.error({
        function_name: '_update_parent_state',
        message: `Error updating parent state for ${dir_path}`,
        data: error
      })
    }
  }

  private async _update_directory_checkbox_state(params: {
    dir_path: string
    state: vscode.TreeItemCheckboxState
  }): Promise<void> {
    try {
      const workspace_root = this._deps.get_workspace_root_for_file(
        params.dir_path
      )
      if (!workspace_root) return

      this._deps.invalidate_directory_selected_count?.(params.dir_path)

      const relative_dir_path = path.relative(workspace_root, params.dir_path)
      if (
        this._deps.is_excluded({
          relative_path: to_ignore_target({
            target_path: relative_dir_path,
            is_directory: true
          }),
          workspace_root
        })
      ) {
        return
      }

      this._partially_selected_dirs.delete(params.dir_path)

      const entries = await this._deps.get_filtered_directory_entries(
        params.dir_path
      )

      for (const entry of entries) {
        this._checked_items.set(entry.full_path, params.state)

        if (entry.is_directory) {
          await this._update_directory_checkbox_state({
            dir_path: entry.full_path,
            state: params.state
          })
        }
      }
    } catch (error) {
      Logger.error({
        function_name: '_update_directory_checkbox_state',
        message: `Error updating directory check state for ${params.dir_path}`,
        data: error
      })
    }
  }
}
