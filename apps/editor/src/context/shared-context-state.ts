import * as vscode from 'vscode'
import { WorkspaceContext } from './workspace-context'

export class SharedContextState implements vscode.Disposable {
  private _on_did_change_selected_files = new vscode.EventEmitter<void>()
  readonly onDidChangeSelectedFiles = this._on_did_change_selected_files.event

  private _workspace_context?: WorkspaceContext
  private _selection_change_handler?: vscode.Disposable
  private _is_disposed = false

  set_workspace_context(workspace_context: WorkspaceContext) {
    this._selection_change_handler?.dispose()

    this._workspace_context = workspace_context

    this._selection_change_handler = workspace_context.onDidChangeSelectedFiles(
      () => {
        this._on_did_change_selected_files.fire()
      }
    )
  }

  async initialize(): Promise<void> {
    if (!this._workspace_context || this._is_disposed) return
    await this._workspace_context.initialization
    if (this._is_disposed) return
    this._workspace_context.refresh()
    this._on_did_change_selected_files.fire()
  }

  async undo(): Promise<void> {
    if (!this._workspace_context || this._is_disposed) return
    await this._workspace_context.selection_state.undo()
  }

  async redo(): Promise<void> {
    if (!this._workspace_context || this._is_disposed) return
    await this._workspace_context.selection_state.redo()
  }

  async apply_state(files: string[]): Promise<void> {
    if (!this._workspace_context || this._is_disposed) return
    await this._workspace_context.set_selected_files(files)
  }

  get_selected_files(): string[] {
    if (!this._workspace_context) return []
    return this._workspace_context.get_selected_files()
  }

  async update_checked_file(params: {
    file_path: string
    is_checked: boolean
  }): Promise<void> {
    if (!this._workspace_context || this._is_disposed) return

    const state = params.is_checked
      ? vscode.TreeItemCheckboxState.Checked
      : vscode.TreeItemCheckboxState.Unchecked

    await this._workspace_context.update_checkbox_state({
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
