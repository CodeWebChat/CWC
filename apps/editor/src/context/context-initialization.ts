import * as vscode from 'vscode'
import { WorkspaceContext } from './workspace-context'
import { SharedContextState } from './shared-context-state'
import { EventEmitter } from 'events'
import {
  CONTEXT_SELECTED_PATHS_STATE_KEY,
  DUPLICATE_WORKSPACE_CONTEXT_STATE_KEY,
  type DuplicateWorkspaceContext
} from '../constants/state-keys'
import {
  WorkspaceViewProvider,
  FileItem
} from '@/views/workspace/workspace-view-provider'
import { SelectedFilesViewProvider } from '@/views/selected-files/selected-files-view-provider'
import { OpenEditorsViewProvider } from '@/views/open-editors/open-editors-view-provider'

export const token_count_emitter = new EventEmitter()

const round_token_count_for_badge = (count: number): number => {
  if (count < 1000) {
    return count
  }
  return Math.floor(count / 1000) * 1000
}

const restore_duplicated_workspace_context = async (
  extension_context: vscode.ExtensionContext
) => {
  const duplicated_context =
    extension_context.globalState.get<DuplicateWorkspaceContext>(
      DUPLICATE_WORKSPACE_CONTEXT_STATE_KEY
    )

  if (duplicated_context?.timestamp) {
    const now = Date.now()
    const age = now - duplicated_context.timestamp

    if (age <= 60000) {
      const current_workspace_folders =
        vscode.workspace.workspaceFolders?.map((folder) => folder.uri.fsPath) ??
        []

      const sorted_current_folders = [...current_workspace_folders].sort()
      const sorted_saved_folders = [
        ...(duplicated_context.workspace_root_folders ?? [])
      ].sort()

      const are_workspaces_the_same =
        sorted_current_folders.length === sorted_saved_folders.length &&
        sorted_current_folders.every(
          (value, index) => value === sorted_saved_folders[index]
        )
      if (are_workspaces_the_same) {
        await extension_context.workspaceState.update(
          CONTEXT_SELECTED_PATHS_STATE_KEY,
          duplicated_context.selected_files
        )

        if (duplicated_context.open_editors) {
          for (const editor_info of duplicated_context.open_editors) {
            try {
              const uri = vscode.Uri.file(editor_info.path)
              const document = await vscode.workspace.openTextDocument(uri)
              await vscode.window.showTextDocument(document, {
                viewColumn: editor_info.view_column,
                preview: false
              })
            } catch (error) {
              console.error(
                `Failed to restore open editor for ${editor_info.path}:`,
                error
              )
            }
          }
        }
      }
    }

    await extension_context.globalState.update(
      DUPLICATE_WORKSPACE_CONTEXT_STATE_KEY,
      undefined
    )
  }
}

export const context_initialization = async (
  extension_context: vscode.ExtensionContext
): Promise<{
  workspace_context: WorkspaceContext
  shared_context_state: SharedContextState
}> => {
  await restore_duplicated_workspace_context(extension_context)

  const workspace_folders = vscode.workspace.workspaceFolders ?? []

  let workspace_view: vscode.TreeView<FileItem>

  const shared_context_state = new SharedContextState()

  const workspace_context = new WorkspaceContext({
    workspace_folders,
    extension_context
  })

  const workspace_view_provider = new WorkspaceViewProvider(workspace_context)
  const selected_files_view_provider = new SelectedFilesViewProvider(
    workspace_context
  )
  const open_editors_view_provider = new OpenEditorsViewProvider(
    workspace_context
  )

  const update_view_badges = async () => {
    let context_token_count = 0
    if (selected_files_view_provider && selected_files_view) {
      context_token_count =
        await workspace_context.get_selected_files_token_count()

      workspace_view.badge = workspace_context.is_target_chosen
        ? {
            value: round_token_count_for_badge(context_token_count),
            tooltip: context_token_count
              ? `About ${context_token_count} tokens in context`
              : ''
          }
        : undefined
      selected_files_view.badge = undefined
    }
    token_count_emitter.emit('token-count-updated', context_token_count)
  }

  let badge_update_timeout: NodeJS.Timeout | null = null
  const schedule_update_view_badges = (delay = 100) => {
    if (badge_update_timeout) {
      clearTimeout(badge_update_timeout)
    }
    badge_update_timeout = setTimeout(() => {
      badge_update_timeout = null
      update_view_badges()
    }, delay)
  }

  extension_context.subscriptions.push({
    dispose: () => {
      if (badge_update_timeout) {
        clearTimeout(badge_update_timeout)
      }
    }
  })

  shared_context_state.set_workspace_context(workspace_context)

  extension_context.subscriptions.push({
    dispose: () => shared_context_state.dispose()
  })

  const register_workspace_view_handlers = (
    view: vscode.TreeView<FileItem>
  ) => {
    view.onDidChangeCheckboxState(async (e) => {
      for (const [item, state] of e.items) {
        await workspace_context.update_checkbox_state({ item, state })
      }
    })

    view.onDidCollapseElement(() => {
      workspace_context.refresh()
    })
  }

  workspace_view = vscode.window.createTreeView('codeWebChatViewWorkspace', {
    treeDataProvider: workspace_view_provider,
    manageCheckboxStateManually: true
  })

  let selected_files_view = vscode.window.createTreeView(
    'codeWebChatViewSelectedFiles',
    {
      treeDataProvider: selected_files_view_provider,
      manageCheckboxStateManually: true
    }
  )

  register_workspace_view_handlers(workspace_view)
  register_workspace_view_handlers(selected_files_view)

  const open_editors_view = vscode.window.createTreeView(
    'codeWebChatViewOpenEditors',
    {
      treeDataProvider: open_editors_view_provider,
      manageCheckboxStateManually: true
    }
  )

  extension_context.subscriptions.push(
    workspace_context,
    workspace_view_provider,
    selected_files_view_provider,
    open_editors_view_provider,
    workspace_view,
    selected_files_view,
    open_editors_view
  )

  const recreate_tree_view = async (params: {
    view_id: string
    provider: vscode.TreeDataProvider<FileItem>
    current_view: vscode.TreeView<FileItem>
  }): Promise<vscode.TreeView<FileItem>> => {
    params.current_view.dispose()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const new_view = vscode.window.createTreeView(params.view_id, {
      treeDataProvider: params.provider,
      manageCheckboxStateManually: true
    })

    register_workspace_view_handlers(new_view)
    extension_context.subscriptions.push(new_view)
    return new_view
  }

  extension_context.subscriptions.push(
    vscode.commands.registerCommand(
      'codeWebChat.expandContextFolders',
      async () => {
        selected_files_view_provider.set_collapsible_state(
          vscode.TreeItemCollapsibleState.Expanded
        )
        selected_files_view = await recreate_tree_view({
          view_id: 'codeWebChatViewSelectedFiles',
          provider: selected_files_view_provider,
          current_view: selected_files_view
        })
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.collapseContextFolders',
      async () => {
        selected_files_view_provider.set_collapsible_state(
          vscode.TreeItemCollapsibleState.Collapsed
        )
        selected_files_view = await recreate_tree_view({
          view_id: 'codeWebChatViewSelectedFiles',
          provider: selected_files_view_provider,
          current_view: selected_files_view
        })
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.collapseWorkspaceFolders',
      async () => {
        workspace_view_provider.set_collapsible_state(
          vscode.TreeItemCollapsibleState.Collapsed
        )
        workspace_view = await recreate_tree_view({
          view_id: 'codeWebChatViewWorkspace',
          provider: workspace_view_provider,
          current_view: workspace_view
        })
      }
    ),
    vscode.commands.registerCommand('codeWebChat.clearContext', async () => {
      await workspace_context.clear_selected_files()
    }),
    vscode.commands.registerCommand('codeWebChat.selectAllFiles', async () => {
      const all_files = await workspace_context.find_all_workspace_files()
      await workspace_context.set_selected_files(all_files)
    }),
    vscode.commands.registerCommand(
      'codeWebChat.checkAllOpenEditors',
      async () => {
        await open_editors_view_provider.select_all()
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.removeFolderFromWorkspace',
      async (item: FileItem) => {
        if (!item?.resourceUri) return

        const folder = vscode.workspace.getWorkspaceFolder(item.resourceUri)
        if (folder) {
          vscode.workspace.updateWorkspaceFolders(folder.index, 1)
        }
      }
    )
  )

  open_editors_view.onDidChangeCheckboxState(async (e) => {
    for (const [item, state] of e.items) {
      await open_editors_view_provider.update_checkbox_state({ item, state })
    }
  })

  extension_context.subscriptions.push(
    workspace_context.onDidChangeSelectedFiles(() => {
      schedule_update_view_badges()
    }),
    workspace_context.onDidChange(() => {
      schedule_update_view_badges()
    }),
    vscode.window.tabGroups.onDidChangeTabs(() => {
      schedule_update_view_badges()
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(async () => {
      if (vscode.workspace.workspaceFolders) {
        await workspace_context.update_workspace_folders(
          vscode.workspace.workspaceFolders
        )
        open_editors_view_provider.refresh()
        schedule_update_view_badges()
      }
    })
  )

  void shared_context_state
    .initialize()
    .then(() => {
      schedule_update_view_badges(0)
    })
    .catch((error) => {
      console.error('Failed to initialize shared context state:', error)
    })

  return {
    workspace_context,
    shared_context_state
  }
}
