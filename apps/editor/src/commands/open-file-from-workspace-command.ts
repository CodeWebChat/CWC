import * as vscode from 'vscode'

export const open_file_from_workspace_command = () => {
  return vscode.commands.registerCommand(
    'codeWebChat.openFileFromWorkspace',
    async (uri: vscode.Uri) => {
      await vscode.commands.executeCommand('vscode.open', uri)
    }
  )
}
