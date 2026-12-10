import * as vscode from 'vscode'

export const get_open_editor_uris = (): vscode.Uri[] => {
  const open_files_map = new Map<string, vscode.Uri>()

  vscode.window.tabGroups.all.forEach((tab_group) => {
    tab_group.tabs.forEach((tab) => {
      if (tab.input instanceof vscode.TabInputText) {
        const uri = tab.input.uri
        if (!open_files_map.has(uri.fsPath)) {
          open_files_map.set(uri.fsPath, uri)
        }
      }
    })
  })

  return Array.from(open_files_map.values())
}
