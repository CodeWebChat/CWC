import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { FileItem } from '../workspace/workspace-provider'
import { WorkspaceProvider } from '../workspace/workspace-provider'
import { SharedContextState } from '@/context/shared-context-state'
import { get_open_editor_uris } from '@/context/helpers/get-open-editor-uris'
import { is_existing_file } from '@/context/helpers/fs-path-checks'
import { display_token_count } from '@shared/utils/display-token-count'

export class OpenEditorsProvider
  implements vscode.TreeDataProvider<FileItem>, vscode.Disposable
{
  private _on_did_change_tree_data: vscode.EventEmitter<
    FileItem | undefined | null | void
  > = new vscode.EventEmitter<FileItem | undefined | null | void>()
  readonly onDidChangeTreeData: vscode.Event<
    FileItem | undefined | null | void
  > = this._on_did_change_tree_data.event

  private _workspace_roots: string[] = []
  private _checked_items = new Map<string, vscode.TreeItemCheckboxState>()
  private _tab_change_handler: vscode.Disposable
  private _workspace_change_handler: vscode.Disposable
  private _initialized: boolean = false
  private _non_preview_files: Set<string> = new Set()
  private _preview_tabs: Map<string, boolean> = new Map()
  private _on_did_change_selected_files = new vscode.EventEmitter<void>()
  readonly onDidChangeSelectedFiles = this._on_did_change_selected_files.event
  private _shared_context_state: SharedContextState
  private _workspace_provider: WorkspaceProvider

  constructor(params: {
    workspace_folders: readonly vscode.WorkspaceFolder[]
    workspace_provider: WorkspaceProvider
    shared_context_state: SharedContextState
  }) {
    this._workspace_roots = params.workspace_folders
      .map((folder) => folder.uri.fsPath)
      .filter((folder_path) => fs.existsSync(folder_path))

    this._shared_context_state = params.shared_context_state
    this._workspace_provider = params.workspace_provider

    this._workspace_change_handler =
      this._workspace_provider.onDidChangeTreeData(() => this.refresh())

    this._update_preview_tabs_state()

    this._tab_change_handler = vscode.window.tabGroups.onDidChangeTabs((e) => {
      this._handle_tab_changes(e)
      this.refresh()
    })

    setTimeout(() => {
      this._initialized = true
      this._on_did_change_tree_data.fire()
    }, 500)
  }

  update_workspace_folders(
    workspace_folders: readonly vscode.WorkspaceFolder[]
  ) {
    this._workspace_roots = workspace_folders
      .map((folder) => folder.uri.fsPath)
      .filter((folder_path) => fs.existsSync(folder_path))
    this.refresh()
  }

  private _dispatch_change_events() {
    this._on_did_change_selected_files.fire()
    this.refresh()
  }

  private _is_file_ignored(file_path: string): boolean {
    return this._workspace_provider.is_path_ignored(file_path, false)
  }

  private _update_preview_tabs_state() {
    this._preview_tabs.clear()

    vscode.window.tabGroups.all.forEach((tab_group) => {
      tab_group.tabs.forEach((tab) => {
        if (tab.input instanceof vscode.TabInputText) {
          const uri = tab.input.uri
          this._preview_tabs.set(uri.fsPath, !!tab.isPreview)
        }
      })
    })
  }

  private _handle_tab_changes(e: vscode.TabChangeEvent) {
    for (const tab of e.changed) {
      if (tab.input instanceof vscode.TabInputText) {
        const file_path = tab.input.uri.fsPath
        const is_now_preview = !!tab.isPreview

        this._preview_tabs.set(file_path, is_now_preview)
      }
    }

    for (const tab of e.opened) {
      if (tab.input instanceof vscode.TabInputText) {
        this._preview_tabs.set(tab.input.uri.fsPath, !!tab.isPreview)
      }
    }

    for (const tab of e.closed) {
      if (tab.input instanceof vscode.TabInputText) {
        this._preview_tabs.delete(tab.input.uri.fsPath)
      }
    }
  }

  dispose() {
    this._workspace_change_handler.dispose()
    this._tab_change_handler.dispose()
    this._on_did_change_selected_files.dispose()
  }

  refresh() {
    this._clean_up_closed_files()
    this._on_did_change_tree_data.fire()
  }

  private _is_file_selected_in_workspace(file_path: string): boolean {
    const workspace_selected_files =
      this._shared_context_state.get_selected_files()
    return workspace_selected_files.includes(file_path)
  }

  private _clean_up_closed_files() {
    const open_file_paths = new Set(
      get_open_editor_uris().map((uri) => uri.fsPath)
    )

    const keys_to_delete: string[] = []
    this._checked_items.forEach((_, file_path) => {
      if (!open_file_paths.has(file_path)) {
        keys_to_delete.push(file_path)
      }
    })

    keys_to_delete.forEach((key) => {
      this._checked_items.delete(key)
      this._non_preview_files.delete(key)
      this._preview_tabs.delete(key)
    })
  }

  getTreeItem(element: FileItem): vscode.TreeItem {
    const token_count = element.tokenCount

    let final_description = element.description || ''

    const prefix_parts: string[] = []
    if (token_count !== undefined) {
      prefix_parts.push(display_token_count(token_count))
    }
    if (element.range) {
      prefix_parts.push(element.range)
    }

    const prefix = prefix_parts.join(' · ')

    if (prefix) {
      if (final_description) {
        final_description = `${prefix} · ${final_description}`
      } else {
        final_description = prefix
      }
    }

    element.description = final_description

    return element
  }

  async getChildren(): Promise<FileItem[]> {
    if (!this._workspace_roots.length) {
      return []
    }

    return this.create_open_editor_items()
  }

  async create_open_editor_items(): Promise<FileItem[]> {
    const items: FileItem[] = []
    const open_files = get_open_editor_uris()

    for (const file_uri of open_files) {
      const file_path = file_uri.fsPath
      const workspace_root =
        this._workspace_provider.get_workspace_root_for_file(file_path)

      if (!workspace_root) {
        continue
      }

      const file_name = path.basename(file_path)
      const is_ignored = this._is_file_ignored(file_path)

      let checkbox_state = this._checked_items.get(file_path)

      if (checkbox_state === undefined) {
        const is_selected_in_workspace =
          this._is_file_selected_in_workspace(file_path)

        if (is_selected_in_workspace && !is_ignored) {
          checkbox_state = vscode.TreeItemCheckboxState.Checked
        } else {
          checkbox_state = vscode.TreeItemCheckboxState.Unchecked
        }

        this._checked_items.set(file_path, checkbox_state)
      }

      const relative_path = path.relative(
        workspace_root,
        path.dirname(file_path)
      )

      let description = relative_path ? `${relative_path}` : ''

      if (this._workspace_roots.length > 1 && workspace_root && relative_path) {
        const workspace_folder_name = path.basename(workspace_root)
        description = `${workspace_folder_name} · ${relative_path}`
      } else if (this._workspace_roots.length > 1 && workspace_root) {
        description = path.basename(workspace_root)
      }

      const range = this._workspace_provider.get_range(file_path)
      const tokens = is_ignored
        ? undefined
        : (this._workspace_provider.get_cached_token_count(file_path) ??
          (await this._workspace_provider.calculate_file_tokens(file_path)))

      const item = new FileItem(
        file_name,
        file_uri,
        vscode.TreeItemCollapsibleState.None,
        false,
        is_ignored ? undefined : checkbox_state,
        false,
        true,
        tokens,
        undefined,
        description,
        false,
        range
      )

      items.push(item)
    }

    return items
  }

  private async _open_file_in_non_preview_mode(uri: vscode.Uri): Promise<void> {
    const file_path = uri.fsPath

    if (this._non_preview_files.has(file_path)) {
      return
    }

    this._non_preview_files.add(file_path)

    try {
      await vscode.window.showTextDocument(uri, { preview: false })
    } catch (error) {
      console.error(
        `Error opening file in non-preview mode for ${file_path}:`,
        error
      )
    }
  }

  async update_checkbox_state(
    item: Pick<FileItem, 'resourceUri'>,
    state: vscode.TreeItemCheckboxState
  ): Promise<void> {
    const key = item.resourceUri.fsPath
    this._checked_items.set(key, state)

    if (
      state === vscode.TreeItemCheckboxState.Checked &&
      this._preview_tabs.get(key) === true
    ) {
      await this._open_file_in_non_preview_mode(item.resourceUri)
    }

    this._dispatch_change_events()
  }

  clear_selected_files() {
    const open_files = get_open_editor_uris()

    for (const uri of open_files) {
      const file_path = uri.fsPath

      if (!this._workspace_provider.get_workspace_root_for_file(file_path)) {
        continue
      }

      this._checked_items.set(file_path, vscode.TreeItemCheckboxState.Unchecked)
    }

    this._dispatch_change_events()
  }

  async select_all(): Promise<void> {
    const open_files = get_open_editor_uris()

    for (const uri of open_files) {
      const file_path = uri.fsPath

      if (!this._workspace_provider.get_workspace_root_for_file(file_path)) {
        continue
      }
      if (this._is_file_ignored(file_path)) continue

      this._checked_items.set(file_path, vscode.TreeItemCheckboxState.Checked)

      if (this._preview_tabs.get(file_path) === true) {
        await this._open_file_in_non_preview_mode(uri)
      }
    }

    this._dispatch_change_events()
  }

  get_selected_files(): string[] {
    return Array.from(this._checked_items.entries())
      .filter(
        ([file_path, state]) =>
          state === vscode.TreeItemCheckboxState.Checked &&
          is_existing_file(file_path) &&
          !this._is_file_ignored(file_path)
      )
      .map(([path, _]) => path)
  }

  async set_selected_files(file_paths: string[]): Promise<void> {
    this._checked_items.clear()

    for (const file_path of file_paths) {
      if (!fs.existsSync(file_path)) continue
      if (this._is_file_ignored(file_path)) continue

      this._checked_items.set(file_path, vscode.TreeItemCheckboxState.Checked)

      if (this._preview_tabs.get(file_path) === true) {
        await this._open_file_in_non_preview_mode(vscode.Uri.file(file_path))
      }
    }

    this._dispatch_change_events()
  }

  is_initialized(): boolean {
    return this._initialized
  }
}
