import * as vscode from 'vscode'
import { WorkspaceContext } from '@/context/workspace-context'
import {
  FileItem,
  format_workspace_tree_item,
  get_workspace_tree_children
} from './file-item'

export { FileItem }

export class WorkspaceViewProvider
  implements vscode.TreeDataProvider<FileItem>, vscode.Disposable
{
  private _on_did_change_tree_data = new vscode.EventEmitter<
    FileItem | undefined | null | void
  >()
  readonly onDidChangeTreeData = this._on_did_change_tree_data.event

  private _collapsible_state: vscode.TreeItemCollapsibleState =
    vscode.TreeItemCollapsibleState.Collapsed
  private _change_handler: vscode.Disposable

  constructor(private _workspace_context: WorkspaceContext) {
    this._change_handler = this._workspace_context.onDidChange(() =>
      this.refresh()
    )
  }

  set_collapsible_state(state: vscode.TreeItemCollapsibleState) {
    this._collapsible_state = state
  }

  refresh() {
    this._on_did_change_tree_data.fire()
  }

  getTreeItem(element: FileItem): vscode.TreeItem {
    const item = format_workspace_tree_item(element)

    if (!this._workspace_context.is_target_chosen) {
      item.checkboxState = undefined
      item.description = element.range
    }

    return item
  }

  async getChildren(element?: FileItem): Promise<FileItem[]> {
    return get_workspace_tree_children({
      workspace_context: this._workspace_context,
      collapsible_state: this._collapsible_state,
      element,
      is_selected_files_view: false
    })
  }

  dispose() {
    this._change_handler.dispose()
    this._on_did_change_tree_data.dispose()
  }
}
