import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { natural_sort } from '@/utils/natural-sort'
import { Logger } from '@shared/utils/logger'
import { display_token_count } from '@shared/utils/display-token-count'
import { to_ignore_target } from '@/context/ignore-manager'
import {
  WorkspaceContext,
  type FilteredDirectoryEntry
} from '@/context/workspace-context'

export class FileItem extends vscode.TreeItem {
  public readonly label: string
  public readonly resourceUri: vscode.Uri
  public collapsibleState: vscode.TreeItemCollapsibleState
  public isDirectory: boolean
  public checkboxState: vscode.TreeItemCheckboxState | undefined
  public isSymbolicLink: boolean
  public isOpenFile: boolean
  public tokenCount?: number
  public selectedTokenCount?: number
  public isWorkspaceRoot: boolean
  public range?: string

  constructor(params: {
    label: string
    resourceUri: vscode.Uri
    collapsibleState: vscode.TreeItemCollapsibleState
    isDirectory: boolean
    checkboxState: vscode.TreeItemCheckboxState | undefined
    isSymbolicLink?: boolean
    isOpenFile?: boolean
    tokenCount?: number
    selectedTokenCount?: number
    description?: string
    isWorkspaceRoot?: boolean
    range?: string
  }) {
    super(params.label, params.collapsibleState)
    this.label = params.label
    this.resourceUri = params.resourceUri
    this.collapsibleState = params.collapsibleState
    this.isDirectory = params.isDirectory
    this.checkboxState = params.checkboxState
    this.isSymbolicLink = params.isSymbolicLink ?? false
    this.isOpenFile = params.isOpenFile ?? false
    this.tokenCount = params.tokenCount
    this.selectedTokenCount = params.selectedTokenCount
    this.isWorkspaceRoot = params.isWorkspaceRoot ?? false
    this.range = params.range
    this.tooltip = this.resourceUri.fsPath
    this.description = params.description

    const is_excluded = this.checkboxState === undefined

    if (this.isWorkspaceRoot) {
      this.contextValue = is_excluded
        ? 'excludedWorkspaceRoot'
        : 'workspaceRoot'
      this.command = {
        command: 'list.toggleExpand',
        title: 'Toggle Expand'
      }
    } else if (this.isDirectory) {
      this.contextValue = is_excluded ? 'excludedDirectory' : 'directory'
      this.command = {
        command: 'list.toggleExpand',
        title: 'Toggle Expand'
      }
    } else {
      this.contextValue = is_excluded ? 'excludedFile' : 'file'
      this.command = {
        command: 'codeWebChat.openFileFromWorkspace',
        title: 'Open File',
        arguments: [this.resourceUri]
      }
    }

    if (this.isOpenFile) {
      this.contextValue = is_excluded ? 'excludedOpenEditor' : 'openEditor'
    }
  }
}

export const format_workspace_tree_item = (
  element: FileItem
): vscode.TreeItem => {
  const total_token_count = element.tokenCount
  const selected_token_count = element.selectedTokenCount

  const formatted_total =
    total_token_count !== undefined && total_token_count > 0
      ? display_token_count(total_token_count)
      : undefined

  const formatted_selected =
    selected_token_count !== undefined && selected_token_count > 0
      ? display_token_count(selected_token_count)
      : undefined

  let display_description = ''

  const is_fully_selected =
    element.checkboxState === vscode.TreeItemCheckboxState.Checked ||
    (element.isDirectory &&
      formatted_selected &&
      selected_token_count === total_token_count)

  if (element.isDirectory) {
    if (formatted_total) {
      if (
        !is_fully_selected &&
        formatted_selected &&
        selected_token_count! < total_token_count!
      ) {
        display_description = `${formatted_total} · ${formatted_selected} selected`
      } else {
        display_description = formatted_total
      }
    }
  } else {
    display_description = formatted_total ?? ''
  }

  if (!element.isDirectory && element.range) {
    display_description += `${display_description ? ' · ' : ''}${element.range}`
  }
  const trimmed_description = display_description.trim()
  element.description =
    trimmed_description === '' ? undefined : trimmed_description

  return element
}

export const get_workspace_tree_children = async (params: {
  workspace_context: WorkspaceContext
  collapsible_state: vscode.TreeItemCollapsibleState
  element?: FileItem
  is_selected_files_view?: boolean
}): Promise<FileItem[]> => {
  const { workspace_context, collapsible_state } = params
  await workspace_context.initialization

  const is_selected_files_view = params.is_selected_files_view ?? false

  if (params.element) {
    return get_files_and_directories({
      workspace_context,
      collapsible_state,
      dir_path: params.element.resourceUri.fsPath,
      is_selected_files_view
    })
  }

  const workspace_roots = workspace_context.get_workspace_roots()

  if (workspace_roots.length === 0) {
    return []
  }

  if (workspace_roots.length === 1) {
    const single_root = workspace_roots[0]
    if (!fs.existsSync(single_root)) {
      return []
    }
    return get_files_and_directories({
      workspace_context,
      collapsible_state,
      dir_path: single_root,
      is_selected_files_view
    })
  }

  return get_workspace_folder_items({
    workspace_context,
    collapsible_state,
    is_selected_files_view
  })
}

const get_workspace_folder_items = async (params: {
  workspace_context: WorkspaceContext
  collapsible_state: vscode.TreeItemCollapsibleState
  is_selected_files_view: boolean
}): Promise<FileItem[]> => {
  const { workspace_context, collapsible_state, is_selected_files_view } =
    params
  const items: FileItem[] = []
  const workspace_roots = workspace_context.get_workspace_roots()

  for (const root of workspace_roots) {
    if (!fs.existsSync(root)) {
      continue
    }

    if (is_selected_files_view) {
      const state = workspace_context.get_checkbox_state(root)
      const is_partially_selected =
        workspace_context.is_partially_selected(root)
      if (
        state !== vscode.TreeItemCheckboxState.Checked &&
        !is_partially_selected
      ) {
        continue
      }
    }

    const uri = vscode.Uri.file(root)
    const name = workspace_context.get_workspace_name(root)

    const total_tokens =
      await workspace_context.calculate_directory_tokens(root)
    const selected_tokens =
      await workspace_context.calculate_directory_selected_tokens(root)

    let checkbox_state: vscode.TreeItemCheckboxState | undefined =
      workspace_context.get_checkbox_state(root)

    if (total_tokens.file_count === 0) {
      checkbox_state = undefined
    }

    items.push(
      new FileItem({
        label: name,
        resourceUri: uri,
        collapsibleState: collapsible_state,
        isDirectory: true,
        checkboxState: checkbox_state,
        isSymbolicLink: false,
        isOpenFile: false,
        tokenCount: total_tokens.total,
        selectedTokenCount: selected_tokens,
        isWorkspaceRoot: true
      })
    )
    if (is_selected_files_view && checkbox_state !== undefined) {
      const last_item = items[items.length - 1]
      last_item.contextValue = 'contextWorkspaceRoot'
    }
  }
  return items
}

const get_files_and_directories = async (params: {
  workspace_context: WorkspaceContext
  collapsible_state: vscode.TreeItemCollapsibleState
  dir_path: string
  is_selected_files_view: boolean
}): Promise<FileItem[]> => {
  const {
    workspace_context,
    collapsible_state,
    dir_path,
    is_selected_files_view
  } = params
  const items: FileItem[] = []
  try {
    const workspace_root =
      workspace_context.get_workspace_root_for_file(dir_path)
    if (!workspace_root) {
      return []
    }

    if (workspace_context.is_path_hidden({ file_path: dir_path })) {
      return []
    }

    const relative_dir_path = path.relative(workspace_root, dir_path)

    if (
      is_selected_files_view &&
      dir_path !== workspace_root &&
      workspace_context.is_excluded({
        relative_path: to_ignore_target({
          target_path: relative_dir_path,
          is_directory: true
        }),
        workspace_root
      })
    ) {
      return []
    }

    const entries: (FilteredDirectoryEntry & { is_ignored?: boolean })[] =
      is_selected_files_view
        ? await workspace_context.get_filtered_directory_entries(dir_path)
        : await workspace_context.get_workspace_directory_entries(dir_path)

    entries.sort((a, b) => {
      if (a.is_directory && !b.is_directory) return -1
      if (!a.is_directory && b.is_directory) return 1
      return natural_sort(a.name, b.name)
    })

    for (const entry of entries) {
      const { full_path, is_directory } = entry
      const is_ignored = entry.is_ignored ?? false

      if (is_selected_files_view) {
        const state = workspace_context.get_checkbox_state(full_path)
        const is_partially_selected =
          workspace_context.is_partially_selected(full_path)

        if (
          state !== vscode.TreeItemCheckboxState.Checked &&
          !(is_directory && is_partially_selected)
        ) {
          continue
        }
      }

      const uri = vscode.Uri.file(full_path)

      let token_count: number | undefined
      let selected_tokens: number | undefined
      let final_checkbox_state: vscode.TreeItemCheckboxState | undefined
      let range: string | undefined

      if (!is_ignored) {
        const checkbox_state = workspace_context.get_checkbox_state(full_path)
        let is_empty_directory = false

        if (is_directory) {
          const dir_tokens =
            await workspace_context.calculate_directory_tokens(full_path)
          token_count = dir_tokens.total
          is_empty_directory = dir_tokens.file_count === 0
          selected_tokens =
            await workspace_context.calculate_directory_selected_tokens(
              full_path
            )
        } else {
          token_count = await workspace_context.calculate_file_tokens(full_path)
        }

        range = workspace_context.get_range(full_path)
        final_checkbox_state = is_empty_directory ? undefined : checkbox_state
      }

      const item = new FileItem({
        label: entry.name,
        resourceUri: uri,
        collapsibleState: is_directory
          ? collapsible_state
          : vscode.TreeItemCollapsibleState.None,
        isDirectory: is_directory,
        checkboxState: final_checkbox_state,
        isSymbolicLink: false,
        isOpenFile: false,
        tokenCount: token_count,
        selectedTokenCount: selected_tokens,
        isWorkspaceRoot: false,
        range
      })

      if (is_selected_files_view && final_checkbox_state !== undefined) {
        item.contextValue = item.isDirectory
          ? 'contextDirectory'
          : 'contextFile'
      }

      items.push(item)
    }
  } catch (error) {
    Logger.error({
      function_name: 'get_files_and_directories',
      message: `Error reading directory ${dir_path}`,
      data: error
    })
  }
  return items
}
