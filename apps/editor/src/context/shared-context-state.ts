import * as vscode from 'vscode'
import { WorkspaceProvider } from './providers/workspace/workspace-provider'
import { OpenEditorsProvider } from './providers/open-editors/open-editors-provider'

export class SharedContextState implements vscode.Disposable {
  private _on_did_change_selected_files = new vscode.EventEmitter<void>()
  readonly onDidChangeSelectedFiles = this._on_did_change_selected_files.event

  private _workspace_provider?: WorkspaceProvider
  private _open_editors_provider?: OpenEditorsProvider
  private _selection_change_handler?: vscode.Disposable
  private _is_disposed = false

  set_providers(params: {
    workspace_provider: WorkspaceProvider
    open_editors_provider: OpenEditorsProvider
  }) {
    this._selection_change_handler?.dispose()

    this._workspace_provider = params.workspace_provider
    this._open_editors_provider = params.open_editors_provider

    this._selection_change_handler =
      params.workspace_provider.onDidChangeSelectedFiles(() => {
        this._on_did_change_selected_files.fire()
      })
  }

  async initialize(): Promise<void> {
    if (!this._workspace_provider || this._is_disposed) return
    await this._workspace_provider.initialization
    if (this._is_disposed) return
    this._open_editors_provider?.refresh()
    this._on_did_change_selected_files.fire()
  }

  async undo(): Promise<void> {
    if (!this._workspace_provider || this._is_disposed) return
    await this._workspace_provider.selection_state.undo()
  }

  async redo(): Promise<void> {
    if (!this._workspace_provider || this._is_disposed) return
    await this._workspace_provider.selection_state.redo()
  }

  async apply_state(files: string[]): Promise<void> {
    if (!this._workspace_provider || this._is_disposed) return
    await this._workspace_provider.set_selected_files(files)
  }

  get_selected_files(): string[] {
    if (!this._workspace_provider) return []
    return this._workspace_provider.get_selected_files()
  }

  async update_checked_file(params: {
    file_path: string
    is_checked: boolean
  }): Promise<void> {
    if (!this._workspace_provider || this._is_disposed) return

    const state = params.is_checked
      ? vscode.TreeItemCheckboxState.Checked
      : vscode.TreeItemCheckboxState.Unchecked

    await this._workspace_provider.update_checkbox_state({
      item: {
        resourceUri: vscode.Uri.file(params.file_path),
        isDirectory: false
      },
      state
    })
  }

  dispose() {
    this._is_disposed = true
    this._selection_change_handler?.dispose()
    this._selection_change_handler = undefined
    this._on_did_change_selected_files.dispose()
  }
}
