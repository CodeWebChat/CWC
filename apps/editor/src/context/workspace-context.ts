import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { CONTEXT_SELECTED_PATHS_STATE_KEY } from '@/constants/state-keys'
import { Logger } from '@shared/utils/logger'
import { TokenCalculator } from './token-calculator'
import {
  is_within_root,
  walk_ancestors
} from '@/context/helpers/walk-ancestors'
import { is_directory_path } from '@/context/helpers/fs-path-checks'
import { get_open_editor_uris } from '@/context/helpers/get-open-editor-uris'
import { IgnoreManager, to_ignore_target } from './ignore-manager'
import { RangeManager } from './range-manager'
import { SelectionState, type PathStat } from './selection-state'

const get_path_stat = (file_path: string): PathStat | undefined => {
  try {
    const stat = fs.lstatSync(file_path)
    return {
      is_file: stat.isFile(),
      is_directory: stat.isDirectory(),
      is_symbolic_link: stat.isSymbolicLink()
    }
  } catch {
    return undefined
  }
}

export type FilteredDirectoryEntry = {
  name: string
  full_path: string
  relative_path: string
  is_directory: boolean
  is_file: boolean
}

export type WorkspaceDirectoryEntry = FilteredDirectoryEntry & {
  is_ignored: boolean
}

export interface IWorkspaceContext {
  get_workspace_roots(): string[]
  get_workspace_root_for_file(file_path: string): string | undefined
  get_workspace_name(root_path: string): string
  get_range(filePath: string): string | undefined
  is_excluded(params: {
    relative_path: string
    workspace_root?: string
  }): boolean
  is_ignored_by_patterns(params: {
    file_path: string
    is_directory?: boolean
  }): boolean
  is_path_hidden(params: { file_path: string }): boolean
  is_path_ignored(params: {
    file_path: string
    is_directory?: boolean
  }): boolean
  get_filtered_directory_entries(
    dir_path: string
  ): Promise<FilteredDirectoryEntry[]>
  get_checkbox_state(path: string): vscode.TreeItemCheckboxState
  is_partially_selected(path: string): boolean
  get_selected_files(): string[]
  get_export_state(): {
    selected_files: string[]
  }
  get_all_files_for_uri(uri: vscode.Uri): Promise<vscode.Uri[]>
  pause_file_watcher(): void
  resume_file_watcher(): void
  refresh(): void
}

export class WorkspaceContext implements vscode.Disposable, IWorkspaceContext {
  private _on_did_change = new vscode.EventEmitter<void>()
  readonly onDidChange = this._on_did_change.event

  private _extension_context: vscode.ExtensionContext
  private _workspace_roots: string[] = []
  private _workspace_names: string[] = []

  private _watcher: vscode.FileSystemWatcher
  private _ignore_manager: IgnoreManager
  private _range_manager: RangeManager
  private _selection_state: SelectionState
  private _token_calculator: TokenCalculator
  private _selection_save_handler: vscode.Disposable

  readonly onDidChangeSelectedFiles: vscode.Event<void>
  private _refresh_timeout: NodeJS.Timeout | null = null
  private _file_workspace_map: Map<string, string> = new Map()
  public gitignore_initialization: Promise<void>
  public ranges_initialization: Promise<void>
  public readonly initialization: Promise<void>
  private _is_file_watcher_paused = false
  private _resume_file_watcher_timeout: NodeJS.Timeout | null = null
  private _is_deferring_reconcile = false
  private _needs_deferred_reconcile = false
  private _is_disposed = false
  private _is_target_chosen = false
  private _workspace_folders_update_queue: Promise<void> = Promise.resolve()

  get is_target_chosen(): boolean {
    return this._is_target_chosen
  }

  set_is_target_chosen(is_target_chosen: boolean) {
    if (this._is_target_chosen === is_target_chosen) return
    this._is_target_chosen = is_target_chosen
    this.refresh()
  }

  get selection_state(): SelectionState {
    return this._selection_state
  }

  is_initialized(): boolean {
    return this._selection_state.is_initialized()
  }

  constructor(params: {
    workspace_folders: readonly vscode.WorkspaceFolder[]
    extension_context: vscode.ExtensionContext
  }) {
    this._extension_context = params.extension_context
    const valid_folders = params.workspace_folders.filter((folder) =>
      fs.existsSync(folder.uri.fsPath)
    )

    this._workspace_roots = valid_folders.map((folder) => folder.uri.fsPath)
    this._workspace_names = valid_folders.map((folder) => folder.name)

    this._token_calculator = new TokenCalculator(this)

    this._ignore_manager = new IgnoreManager({
      get_workspace_roots: () => this._workspace_roots,
      get_workspace_root_for_file: (file_path) =>
        this.get_workspace_root_for_file(file_path),
      is_file_watcher_paused: () => this._check_file_watcher_paused(),
      on_ignore_rules_changed: (should_reconcile) => {
        if (this._is_disposed) return
        this._token_calculator.clear_caches()
        if (should_reconcile && this._is_deferring_reconcile) {
          this._needs_deferred_reconcile = true
          this.refresh()
        } else if (should_reconcile && this._selection_state.is_initialized()) {
          void this._reconcile_selection_after_pattern_change()
        } else {
          this.refresh()
        }
      }
    })

    this._range_manager = new RangeManager({
      extension_context: this._extension_context,
      get_workspace_roots: () => this._workspace_roots,
      is_file_watcher_paused: () => this._check_file_watcher_paused(),
      on_ranges_changed: () => {
        if (this._is_disposed) return
        this._token_calculator.clear_caches()
        this.refresh()
      }
    })

    this._selection_state = new SelectionState({
      get_workspace_root_for_file: (file_path) =>
        this.get_workspace_root_for_file(file_path),
      is_path_ignored: (p) => this.is_path_ignored(p),
      is_excluded: (p) => this.is_excluded(p),
      get_filtered_directory_entries: (dir_path) =>
        this.get_filtered_directory_entries(dir_path),
      get_directory_file_count: async (dir_path) => {
        const counts =
          await this._token_calculator.calculate_directory_tokens(dir_path)
        return counts.file_count
      },
      get_path_stat,
      invalidate_directory_selected_count: (dir_path) =>
        this._token_calculator.invalidate_directory_selected_count(dir_path),
      clear_selected_counts: () =>
        this._token_calculator.clear_selected_counts(),
      on_selection_changed: () => this.refresh()
    })

    this.onDidChangeSelectedFiles =
      this._selection_state.onDidChangeSelectedFiles
    this._selection_save_handler = this.onDidChangeSelectedFiles(() =>
      this._save_selected_files_state()
    )

    this._watcher = vscode.workspace.createFileSystemWatcher('**/*')
    this._watcher.onDidCreate((uri) => {
      void this._handle_file_create(uri.fsPath)
    })
    this._watcher.onDidChange((uri) => {
      void this._on_file_system_changed(uri.fsPath)
    })
    this._watcher.onDidDelete((uri) => {
      void this._on_file_system_changed(uri.fsPath)
    })

    this.gitignore_initialization =
      this._ignore_manager.load_all_gitignore_files()
    this.ranges_initialization = this._range_manager.load_all_ranges()
    this.initialization = this._initialize()
  }

  private async _run_with_deferred_reconcile(
    fn: () => Promise<void>
  ): Promise<boolean> {
    this._is_deferring_reconcile = true
    let reconciled = false
    try {
      await fn()
      if (this._is_disposed) return false
      while (this._needs_deferred_reconcile) {
        this._needs_deferred_reconcile = false
        if (await this._reconcile_selection_after_pattern_change()) {
          reconciled = true
        }
        if (this._is_disposed) return false
      }
    } finally {
      this._is_deferring_reconcile = false
    }
    return reconciled
  }

  private async _initialize(): Promise<void> {
    try {
      await Promise.all([
        this.gitignore_initialization,
        this.ranges_initialization
      ])
    } catch (error) {
      Logger.error({
        function_name: '_initialize',
        message: 'Failed to load ignore rules or ranges',
        data: error
      })
    }
    if (this._is_disposed) return

    try {
      await this._run_with_deferred_reconcile(() =>
        this.load_selected_files_state()
      )
    } catch (error) {
      Logger.error({
        function_name: '_initialize',
        message: 'Failed to restore selected files state',
        data: error
      })
    }
    if (this._is_disposed) return

    this._selection_state.mark_initialized()
    await this._save_selected_files_state()
  }

  private async _save_selected_files_state(): Promise<void> {
    if (!this._selection_state.is_initialized()) {
      return
    }
    await this._extension_context.workspaceState.update(
      CONTEXT_SELECTED_PATHS_STATE_KEY,
      this.get_all_selected_paths()
    )
  }

  async load_selected_files_state(): Promise<void> {
    const reg_paths = this._extension_context.workspaceState.get<string[]>(
      CONTEXT_SELECTED_PATHS_STATE_KEY
    )

    await this.gitignore_initialization

    if (reg_paths && reg_paths.length > 0) {
      await this._selection_state.set_selected_files({
        file_paths: reg_paths,
        options: {
          record_history: false
        }
      })
    }
  }

  get_export_state() {
    return this._selection_state.get_export_state()
  }

  get_workspace_root_for_file(file_path: string): string | undefined {
    if (this._file_workspace_map.has(file_path)) {
      return this._file_workspace_map.get(file_path)
    }

    let matching_root: string | undefined

    for (const root of this._workspace_roots) {
      if (is_within_root({ dir_path: file_path, workspace_root: root })) {
        if (!matching_root || root.length > matching_root.length) {
          matching_root = root
        }
      }
    }

    if (matching_root) {
      this._file_workspace_map.set(file_path, matching_root)
    }

    return matching_root
  }

  private async _reconcile_selection_after_pattern_change(): Promise<boolean> {
    if (this._is_disposed) return false
    const selection_changed =
      await this._selection_state.reconcile_after_pattern_change()
    if (!selection_changed && !this._is_disposed) {
      this.refresh()
    }
    return selection_changed
  }

  dispose() {
    this._is_disposed = true
    this._watcher.dispose()
    this._ignore_manager.dispose()
    this._range_manager.dispose()
    this._selection_save_handler.dispose()
    this._selection_state.dispose()
    this._on_did_change.dispose()
    if (this._refresh_timeout) {
      clearTimeout(this._refresh_timeout)
    }
    if (this._resume_file_watcher_timeout) {
      clearTimeout(this._resume_file_watcher_timeout)
    }
  }

  get_workspace_roots(): string[] {
    return this._workspace_roots
  }

  get_workspace_name(root_path: string): string {
    const index = this._workspace_roots.indexOf(root_path)
    if (index !== -1) {
      return this._workspace_names[index]
    }
    return path.basename(root_path)
  }

  pause_file_watcher(): void {
    if (this._resume_file_watcher_timeout) {
      clearTimeout(this._resume_file_watcher_timeout)
      this._resume_file_watcher_timeout = null
    }
    this._is_file_watcher_paused = true
  }

  resume_file_watcher(): void {
    if (this._resume_file_watcher_timeout) {
      clearTimeout(this._resume_file_watcher_timeout)
    }
    this._resume_file_watcher_timeout = setTimeout(() => {
      this._is_file_watcher_paused = false
      this._resume_file_watcher_timeout = null
    }, 500)
    this.refresh()
  }

  private _check_file_watcher_paused(): boolean {
    if (!this._is_file_watcher_paused) return false
    if (this._resume_file_watcher_timeout) {
      clearTimeout(this._resume_file_watcher_timeout)
      this._resume_file_watcher_timeout = setTimeout(() => {
        this._is_file_watcher_paused = false
        this._resume_file_watcher_timeout = null
      }, 500)
    }
    return true
  }

  invalidate_token_counts_for_file(changed_file_path: string) {
    this._token_calculator.invalidate_token_counts_for_file(changed_file_path)
  }

  private async _on_file_system_changed(
    changed_file_path?: string
  ): Promise<void> {
    if (this._check_file_watcher_paused()) return

    if (!changed_file_path) return

    await this.initialization
    if (this._is_disposed || this._check_file_watcher_paused()) return

    const workspace_root = this.get_workspace_root_for_file(changed_file_path)
    if (!workspace_root) return

    if (path.basename(changed_file_path) === '.gitignore') {
      return
    }

    if (this.is_path_hidden({ file_path: changed_file_path })) {
      return
    }

    const is_directory = is_directory_path(changed_file_path)

    if (
      this.is_path_ignored({ file_path: changed_file_path, is_directory }) ||
      (!is_directory &&
        this.is_path_ignored({
          file_path: changed_file_path,
          is_directory: true
        }))
    ) {
      if (!fs.existsSync(changed_file_path)) {
        this._schedule_refresh()
      }
      return
    }

    this._token_calculator.invalidate_token_counts_for_file(changed_file_path)

    if (!fs.existsSync(changed_file_path)) {
      this._file_workspace_map.delete(changed_file_path)
      await this._selection_state.handle_file_deleted({
        deleted_path: changed_file_path,
        workspace_root
      })
    }

    this._schedule_refresh()
  }

  private async _handle_file_create(created_file_path?: string): Promise<void> {
    if (this._check_file_watcher_paused()) return

    if (!created_file_path) return

    await this.initialization
    if (this._is_disposed || this._check_file_watcher_paused()) return

    const workspace_root = this.get_workspace_root_for_file(created_file_path)
    if (!workspace_root) return

    if (path.basename(created_file_path) === '.gitignore') {
      return
    }

    if (this.is_path_hidden({ file_path: created_file_path })) {
      return
    }

    const is_directory = is_directory_path(created_file_path)

    if (this.is_path_ignored({ file_path: created_file_path, is_directory })) {
      this._schedule_refresh()
      return
    }

    if (
      created_file_path === workspace_root ||
      this._selection_state.has_tracked_item(created_file_path) ||
      !fs.existsSync(created_file_path)
    ) {
      this._schedule_refresh()
      return
    }

    this._file_workspace_map.set(created_file_path, workspace_root)

    if (is_directory) {
      await this._ignore_manager.load_all_gitignore_files()
      if (this._is_disposed) return
    }

    for (const dir_path of walk_ancestors({
      target_path: created_file_path,
      workspace_root
    })) {
      this._token_calculator.invalidate_directory_counts(dir_path)
    }

    await this._selection_state.handle_file_created({
      created_path: created_file_path,
      is_directory,
      workspace_root
    })
  }

  refresh() {
    if (this._is_disposed) return
    if (this._refresh_timeout) {
      clearTimeout(this._refresh_timeout)
      this._refresh_timeout = null
    }
    this._on_did_change.fire()
  }

  private _schedule_refresh() {
    if (this._is_disposed) return
    if (this._refresh_timeout) {
      clearTimeout(this._refresh_timeout)
    }
    this._refresh_timeout = setTimeout(() => {
      this._refresh_timeout = null
      if (!this._is_disposed) {
        this._on_did_change.fire()
      }
    }, 1500)
  }

  async sync_externally_changed_paths(file_paths: string[]): Promise<void> {
    await this.initialization
    if (this._is_disposed) return
    const deleted_paths: string[] = []

    for (const file_path of file_paths) {
      if (!this.get_workspace_root_for_file(file_path)) continue

      if (!fs.existsSync(file_path)) {
        deleted_paths.push(file_path)
      }

      this._token_calculator.invalidate_token_counts_for_file(file_path)
    }

    await this._selection_state.sync_externally_changed_paths(file_paths)

    for (const deleted_path of deleted_paths) {
      this._file_workspace_map.delete(deleted_path)
    }
  }

  async clear_selected_files(): Promise<void> {
    await this.initialization
    if (this._is_disposed) return
    await this._selection_state.clear_selected_files()
  }

  async load_all_ranges(): Promise<void> {
    await this._range_manager.load_all_ranges()
  }

  get_range(filePath: string): string | undefined {
    return this._range_manager.get_range(filePath)
  }

  get_cached_token_count(file_path: string): number | undefined {
    return this._token_calculator.get_cached_token_count(file_path)
  }

  async calculate_file_tokens(file_path: string): Promise<number> {
    return this._token_calculator.calculate_file_tokens(file_path)
  }

  async calculate_directory_tokens(
    dir_path: string
  ): Promise<{ total: number; file_count: number }> {
    return this._token_calculator.calculate_directory_tokens(dir_path)
  }

  async calculate_directory_selected_tokens(dir_path: string): Promise<number> {
    return this._token_calculator.calculate_directory_selected_tokens(dir_path)
  }

  async get_filtered_directory_entries(
    dir_path: string
  ): Promise<FilteredDirectoryEntry[]> {
    const workspace_root = this.get_workspace_root_for_file(dir_path)
    if (!workspace_root) {
      return []
    }

    const dir_entries = await fs.promises.readdir(dir_path, {
      withFileTypes: true
    })

    const filtered: FilteredDirectoryEntry[] = []

    for (const entry of dir_entries) {
      if (entry.isSymbolicLink()) {
        continue
      }

      const full_path = path.join(dir_path, entry.name)

      const file_workspace_root = this.get_workspace_root_for_file(full_path)
      if (file_workspace_root && file_workspace_root !== workspace_root) {
        continue
      }

      const is_directory = entry.isDirectory()
      if (this.is_path_ignored({ file_path: full_path, is_directory })) {
        continue
      }

      filtered.push({
        name: entry.name,
        full_path,
        relative_path: path.relative(workspace_root, full_path),
        is_directory,
        is_file: entry.isFile()
      })
    }

    return filtered
  }

  async get_workspace_directory_entries(
    dir_path: string
  ): Promise<WorkspaceDirectoryEntry[]> {
    const workspace_root = this.get_workspace_root_for_file(dir_path)
    if (!workspace_root) {
      return []
    }

    const dir_entries = await fs.promises.readdir(dir_path, {
      withFileTypes: true
    })

    const result: WorkspaceDirectoryEntry[] = []

    for (const entry of dir_entries) {
      if (
        entry.isSymbolicLink() ||
        this._ignore_manager.is_hidden_name(entry.name)
      ) {
        continue
      }

      const full_path = path.join(dir_path, entry.name)

      const file_workspace_root = this.get_workspace_root_for_file(full_path)
      if (file_workspace_root && file_workspace_root !== workspace_root) {
        continue
      }

      const is_directory = entry.isDirectory()
      const is_ignored = this.is_path_ignored({
        file_path: full_path,
        is_directory
      })

      result.push({
        name: entry.name,
        full_path,
        relative_path: path.relative(workspace_root, full_path),
        is_directory,
        is_file: entry.isFile(),
        is_ignored
      })
    }

    return result
  }

  async update_checkbox_state(params: {
    item: { resourceUri: vscode.Uri; isDirectory: boolean }
    state: vscode.TreeItemCheckboxState
  }): Promise<void> {
    await this.initialization
    if (this._is_disposed) return
    await this._selection_state.update_checkbox_state({
      target_path: params.item.resourceUri.fsPath,
      is_directory: params.item.isDirectory,
      state: params.state
    })
  }

  async update_files_checkbox_state(params: {
    file_paths: string[]
    state: vscode.TreeItemCheckboxState
  }): Promise<void> {
    await this.initialization
    if (this._is_disposed) return
    await this._selection_state.update_files_checkbox_state({
      file_paths: params.file_paths,
      state: params.state
    })
  }

  get_checkbox_state(target_path: string): vscode.TreeItemCheckboxState {
    return this._selection_state.get_checkbox_state(target_path)
  }

  get_selected_files(): string[] {
    return this._selection_state.get_selected_files()
  }

  get_selected_open_editor_files(): string[] {
    const selected_set = new Set(this.get_selected_files())
    return get_open_editor_uris()
      .map((uri) => uri.fsPath)
      .filter((file_path) => selected_set.has(file_path))
  }

  get_all_selected_paths(): string[] {
    return this._selection_state.get_all_selected_paths()
  }

  async set_selected_files(file_paths: string[]): Promise<void> {
    await this.initialization
    if (this._is_disposed) return
    await this._selection_state.set_selected_files({ file_paths })
  }

  is_excluded(params: {
    relative_path: string
    workspace_root?: string
  }): boolean {
    return this._ignore_manager.is_excluded(params)
  }

  is_path_hidden(params: { file_path: string }): boolean {
    return this._ignore_manager.is_path_hidden(params)
  }

  is_path_ignored(params: {
    file_path: string
    is_directory?: boolean
  }): boolean {
    return this._ignore_manager.is_path_ignored(params)
  }

  is_ignored_by_patterns(params: {
    file_path: string
    is_directory?: boolean
  }): boolean {
    return this._ignore_manager.is_ignored_by_patterns(params)
  }

  is_partially_selected(target_path: string): boolean {
    return this._selection_state.is_partially_selected(target_path)
  }

  async get_selected_files_token_count(options?: {
    exclude_file_path?: string
  }): Promise<number> {
    return this._token_calculator.get_selected_files_token_count(options)
  }

  async find_all_workspace_files(): Promise<string[]> {
    await this.initialization
    const all_files: string[] = []
    for (const root of this._workspace_roots) {
      const files = await this.find_all_files(root)
      all_files.push(...files)
    }
    return all_files
  }

  async find_all_files(root_path: string): Promise<string[]> {
    const files: string[] = []
    const visited = new Set<string>()

    const walk = async (dir_path: string) => {
      if (visited.has(dir_path)) {
        return
      }
      visited.add(dir_path)

      const workspace_root = this.get_workspace_root_for_file(dir_path)
      if (!workspace_root) {
        return
      }

      const relative_dir_path = path.relative(workspace_root, dir_path)
      if (
        dir_path !== workspace_root &&
        this.is_excluded({
          relative_path: to_ignore_target({
            target_path: relative_dir_path,
            is_directory: true
          }),
          workspace_root
        })
      ) {
        return
      }

      try {
        const entries = await this.get_filtered_directory_entries(dir_path)

        for (const entry of entries) {
          if (entry.is_directory) {
            await walk(entry.full_path)
          } else {
            files.push(entry.full_path)
          }
        }
      } catch (error) {
        Logger.error({
          function_name: 'find_all_files.walk',
          message: `Error reading directory ${dir_path}`,
          data: error
        })
      }
    }

    await walk(root_path)
    return files
  }

  async get_all_files_for_uri(uri: vscode.Uri): Promise<vscode.Uri[]> {
    try {
      const stat = await vscode.workspace.fs.stat(uri)
      if (stat.type & vscode.FileType.File) {
        return [uri]
      } else if (stat.type & vscode.FileType.Directory) {
        const results: vscode.Uri[] = []
        const entries = await vscode.workspace.fs.readDirectory(uri)
        for (const [name, type] of entries) {
          const child_uri = vscode.Uri.joinPath(uri, name)
          const file_path = child_uri.fsPath
          const workspace_root = this.get_workspace_root_for_file(file_path)

          if (workspace_root) {
            const is_directory = !!(type & vscode.FileType.Directory)
            if (this.is_path_ignored({ file_path, is_directory })) {
              continue
            }
          }

          if (type & vscode.FileType.File) {
            results.push(child_uri)
          } else if (type & vscode.FileType.Directory) {
            const child_files = await this.get_all_files_for_uri(child_uri)
            results.push(...child_files)
          }
        }
        return results
      }
    } catch {
      // Ignore
    }
    return []
  }

  async update_workspace_folders(
    workspace_folders: readonly vscode.WorkspaceFolder[]
  ): Promise<void> {
    const run = this._workspace_folders_update_queue.then(() =>
      this._update_workspace_folders(workspace_folders)
    )
    this._workspace_folders_update_queue = run.catch(() => {})
    return run
  }

  private async _update_workspace_folders(
    workspace_folders: readonly vscode.WorkspaceFolder[]
  ): Promise<void> {
    await this.initialization
    if (this._is_disposed) return
    const selected_paths = this.get_all_selected_paths()

    const valid_folders = workspace_folders.filter((folder) =>
      fs.existsSync(folder.uri.fsPath)
    )

    this._workspace_roots = valid_folders.map((folder) => folder.uri.fsPath)
    this._workspace_names = valid_folders.map((folder) => folder.name)

    this._file_workspace_map.clear()
    this._token_calculator.clear_caches()

    await this._run_with_deferred_reconcile(async () => {
      await Promise.all([
        this._ignore_manager.load_all_gitignore_files(),
        this._range_manager.load_all_ranges()
      ])
      if (this._is_disposed) return

      this._needs_deferred_reconcile = false
      await this._selection_state.set_selected_files({
        file_paths: selected_paths,
        options: {
          record_history: false
        }
      })
    })
  }
}
