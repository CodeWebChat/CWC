import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { FileItem } from '../workspace/workspace-provider'
import { WorkspaceProvider } from '../workspace/workspace-provider'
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
  private _tab_change_handler: vscode.Disposable
  private _workspace_change_handler: vscode.Disposable
  private _selection_change_handler: vscode.Disposable
  private _non_preview_files: Set<string> = new Set()
  private _preview_tabs: Map<string, boolean> = new Map()
  private _on_did_change_selected_files = new vscode.EventEmitter<void>()
  readonly onDidChangeSelectedFiles = this._on_did_change_selected_files.event
  private _workspace_provider: WorkspaceProvider

  constructor(params: {
    workspace_folders: readonly vscode.WorkspaceFolder[]
    workspace_provider: WorkspaceProvider
  }) {
    this._workspace_roots = params.workspace_folders
      .map((folder) => folder.uri.fsPath)
      .filter((folder_path) => fs.existsSync(folder_path))

    this._workspace_provider = params.workspace_provider

    this._workspace_change_handler =
      this._workspace_provider.onDidChangeTreeData(() => this.refresh())

    this._selection_change_handler =
      this._workspace_provider.onDidChangeSelectedFiles(() => {
        this._on_did_change_selected_files.fire()
      })

    this._update_preview_tabs_state()

    this._tab_change_handler = vscode.window.tabGroups.onDidChangeTabs((e) => {
      this._handle_tab_changes(e)
      this.refresh()
    })
  }

  update_workspace_folders(
    workspace_folders: readonly vscode.WorkspaceFolder[]
  ) {
    this._workspace_roots = workspace_folders
      .map((folder) => folder.uri.fsPath)
      .filter((folder_path) => fs.existsSync(folder_path))
    this.refresh()
  }

  private _is_selectable_file(file_path: string): boolean {
    return (
      !!this._workspace_provider.get_workspace_root_for_file(file_path) &&
      is_existing_file(file_path) &&
      !this._workspace_provider.is_path_ignored({
        file_path,
        is_directory: false
      })
    )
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
        this._non_preview_files.delete(tab.input.uri.fsPath)
      }
    }
  }

  dispose() {
    this._workspace_change_handler.dispose()
    this._selection_change_handler.dispose()
    this._tab_change_handler.dispose()
    this._on_did_change_selected_files.dispose()
    this._on_did_change_tree_data.dispose()
  }

  refresh() {
    this._clean_up_closed_files()
    this._on_did_change_tree_data.fire()
  }

  private _clean_up_closed_files() {
    const open_file_paths = new Set(
      get_open_editor_uris().map((uri) => uri.fsPath)
    )

    for (const file_path of this._non_preview_files) {
      if (!open_file_paths.has(file_path)) {
        this._non_preview_files.delete(file_path)
      }
    }

    for (const file_path of this._preview_tabs.keys()) {
      if (!open_file_paths.has(file_path)) {
        this._preview_tabs.delete(file_path)
      }
    }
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

    await this._workspace_provider.initialization
    return this.create_open_editor_items()
  }

  async create_open_editor_items(): Promise<FileItem[]> {
    const items: FileItem[] = []
    const open_files = get_open_editor_uris()

    for (const file_uri of open_files) {
      const file_path = file_uri.fsPath
      const workspace_root =
        this._workspace_provider.get_workspace_root_for_file(file_path)

      if (
        !workspace_root ||
        this._workspace_provider.is_path_hidden({ file_path })
      ) {
        continue
      }

      const file_name = path.basename(file_path)
      const is_selectable = this._is_selectable_file(file_path)
      const checkbox_state = is_selectable
        ? this._workspace_provider.get_checkbox_state(file_path)
        : undefined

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
      const tokens = is_selectable
        ? (this._workspace_provider.get_cached_token_count(file_path) ??
          (await this._workspace_provider.calculate_file_tokens(file_path)))
        : undefined

      const item = new FileItem({
        label: file_name,
        resourceUri: file_uri,
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        isDirectory: false,
        checkboxState: checkbox_state,
        isSymbolicLink: false,
        isOpenFile: true,
        tokenCount: tokens,
        description,
        isWorkspaceRoot: false,
        range
      })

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

  async update_checkbox_state(params: {
    item: Pick<FileItem, 'resourceUri'>
    state: vscode.TreeItemCheckboxState
  }): Promise<void> {
    await this._workspace_provider.initialization

    const key = params.item.resourceUri.fsPath

    if (
      params.state === vscode.TreeItemCheckboxState.Checked &&
      this._preview_tabs.get(key) === true &&
      this._is_selectable_file(key)
    ) {
      await this._open_file_in_non_preview_mode(params.item.resourceUri)
    }

    await this._workspace_provider.update_checkbox_state({
      item: { resourceUri: params.item.resourceUri, isDirectory: false },
      state: params.state
    })
  }

  async clear_selected_files(): Promise<void> {
    await this._workspace_provider.initialization

    const open_editor_paths = get_open_editor_uris()
      .map((uri) => uri.fsPath)
      .filter(
        (file_path) =>
          !!this._workspace_provider.get_workspace_root_for_file(file_path)
      )

    await this._workspace_provider.update_files_checkbox_state({
      file_paths: open_editor_paths,
      state: vscode.TreeItemCheckboxState.Unchecked
    })
  }

  async select_all(): Promise<void> {
    await this._workspace_provider.initialization

    const open_files = get_open_editor_uris()
    const files_to_select: string[] = []

    for (const uri of open_files) {
      const file_path = uri.fsPath

      if (!this._is_selectable_file(file_path)) {
        continue
      }

      files_to_select.push(file_path)

      if (this._preview_tabs.get(file_path) === true) {
        await this._open_file_in_non_preview_mode(uri)
      }
    }

    await this._workspace_provider.update_files_checkbox_state({
      file_paths: files_to_select,
      state: vscode.TreeItemCheckboxState.Checked
    })
  }

  get_selected_files(): string[] {
    const selected_set = new Set(this._workspace_provider.get_selected_files())
    return get_open_editor_uris()
      .map((uri) => uri.fsPath)
      .filter((file_path) => selected_set.has(file_path))
  }

  async set_selected_files(file_paths: string[]): Promise<void> {
    await this._workspace_provider.initialization

    const open_editor_paths = new Set(
      get_open_editor_uris().map((uri) => uri.fsPath)
    )
    const valid_open_files: string[] = []

    for (const file_path of file_paths) {
      if (
        !open_editor_paths.has(file_path) ||
        !this._is_selectable_file(file_path)
      ) {
        continue
      }

      valid_open_files.push(file_path)

      if (this._preview_tabs.get(file_path) === true) {
        await this._open_file_in_non_preview_mode(vscode.Uri.file(file_path))
      }
    }

    const non_open_selected_files = this._workspace_provider
      .get_selected_files()
      .filter((file_path) => !open_editor_paths.has(file_path))

    await this._workspace_provider.set_selected_files([
      ...non_open_selected_files,
      ...valid_open_files
    ])
  }

  is_initialized(): boolean {
    return this._workspace_provider.is_initialized()
  }
}
