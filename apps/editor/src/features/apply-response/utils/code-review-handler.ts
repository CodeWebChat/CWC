import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { Logger } from '@shared/utils/logger'
import { OriginalFileState } from '../types/original-file-state'
import {
  ApiConfigurationDetails,
  CliConfigurationDetails,
  WebConfigurationDetails
} from '@shared/types/code-review-list-item'
import { undo_files } from './file-operations'
import { code_review } from './code-review'
import { PrecomputedGitBaseline } from './code-review/types'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { update_undo_button_state } from './state-manager'
import { CommitMessageDetails } from '@/utils/commit-message-details'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import { normalize_path } from '@/utils/normalize-path'
import {
  get_workspace_map_and_default,
  resolve_workspace_root
} from './workspace'

export let ongoing_code_review_cleanup_promise: Promise<void> | null = null

export const code_review_handler = async (params: {
  selected_paths_before?: string[]
  original_states: OriginalFileState[]
  chat_response: string
  prompt_view_provider: PromptViewProvider
  workspace_provider: WorkspaceProvider
  extension_context: vscode.ExtensionContext
  original_editor_state?: {
    file_path: string
    position: { line: number; character: number }
  }
  instructions?: string
  code_review_description?: string
  created_at?: number
  api_configuration_details?: ApiConfigurationDetails
  cli_configuration_details?: CliConfigurationDetails
  web_configuration_details?: WebConfigurationDetails
  is_code_at_cursor?: boolean
  is_from_agentic_cli?: boolean
  is_from_code_review_command?: boolean
  precomputed_git_baseline?: PrecomputedGitBaseline
  sandbox_dir?: string
  on_code_review_started?: () => void
  on_kept?: (params: {
    accepted_states: OriginalFileState[]
    code_review_description?: string
  }) => Promise<void>
}): Promise<{
  is_kept: boolean
  is_dropped?: boolean
  code_review_description?: string
  accepted_states?: OriginalFileState[]
}> => {
  let resolve_cleanup_promise: () => void
  ongoing_code_review_cleanup_promise = new Promise((resolve) => {
    resolve_cleanup_promise = resolve
  })

  try {
    await sync_workspace_selection_for_states({
      workspace_provider: params.workspace_provider,
      states: params.original_states
    })

    const code_review_result = await code_review({
      original_states: params.original_states,
      prompt_view_provider: params.prompt_view_provider,
      instructions: params.instructions,
      code_review_description: params.code_review_description,
      chat_response: params.chat_response,
      extension_context: params.extension_context,
      created_at: params.created_at,
      api_configuration_details: params.api_configuration_details,
      cli_configuration_details: params.cli_configuration_details,
      web_configuration_details: params.web_configuration_details,
      workspace_provider: params.workspace_provider,
      is_from_agentic_cli: params.is_from_agentic_cli,
      is_from_code_review_command: params.is_from_code_review_command,
      precomputed_git_baseline: params.precomputed_git_baseline,
      sandbox_dir: params.sandbox_dir,
      on_code_review_started: params.on_code_review_started,
      skip_finish_message: true
    })

    if (
      code_review_result === null ||
      code_review_result.accepted_files.length === 0
    ) {
      const current_item = params.created_at
        ? params.prompt_view_provider.code_review_list.find(
            (item) => item.created_at === params.created_at
          )
        : undefined
      const is_current_item_empty =
        current_item !== undefined &&
        (current_item.files !== undefined
          ? current_item.files.length === 0
          : !current_item.response.trim())
      const created_at_to_remove =
        code_review_result?.created_at ??
        (params.original_states.length === 0 || is_current_item_empty
          ? params.created_at
          : undefined)
      if (created_at_to_remove) {
        const history = params.prompt_view_provider.code_review_list
        const new_history = history.filter(
          (item) => item.created_at !== created_at_to_remove
        )

        params.prompt_view_provider.code_review_list = new_history
        params.prompt_view_provider.update_code_review_list()
      }
      if (params.original_editor_state) {
        try {
          const uri = vscode.Uri.file(params.original_editor_state.file_path)
          const document = await vscode.workspace.openTextDocument(uri)
          const editor = await vscode.window.showTextDocument(document, {
            preview: false
          })
          const position = new vscode.Position(
            params.original_editor_state.position.line,
            params.original_editor_state.position.character
          )
          editor.selection = new vscode.Selection(position, position)
          editor.revealRange(
            new vscode.Range(position, position),
            vscode.TextEditorRevealType.InCenter
          )
        } catch (error) {
          Logger.error({
            function_name: 'code_review_handler',
            message: 'Error restoring original editor state',
            data: error
          })
        }
      }
      params.workspace_provider.pause_file_watcher()
      try {
        await undo_files({
          original_states: params.original_states
        })
        await sync_workspace_selection_for_states({
          workspace_provider: params.workspace_provider,
          states: params.original_states
        })
        await restore_selection_for_states({
          workspace_provider: params.workspace_provider,
          states: params.original_states,
          selected_paths_before: params.selected_paths_before
        })
      } finally {
        params.workspace_provider.resume_file_watcher()
      }
      update_undo_button_state({
        extension_context: params.extension_context,
        prompt_view_provider: params.prompt_view_provider,
        states: null
      })
      return {
        is_kept: false,
        is_dropped: code_review_result?.is_dropped
      }
    }

    if (code_review_result.rejected_states.length > 0) {
      params.workspace_provider.pause_file_watcher()
      try {
        await undo_files({
          original_states: code_review_result.rejected_states
        })
        await sync_workspace_selection_for_states({
          workspace_provider: params.workspace_provider,
          states: code_review_result.rejected_states
        })
        await restore_selection_for_states({
          workspace_provider: params.workspace_provider,
          states: code_review_result.rejected_states,
          selected_paths_before: params.selected_paths_before
        })
      } finally {
        params.workspace_provider.resume_file_watcher()
      }
    }

    const accepted_states = params.original_states.filter((state) =>
      code_review_result.accepted_files.some(
        (accepted) =>
          accepted.file_path === state.file_path &&
          accepted.workspace_name === state.workspace_name
      )
    )

    if (accepted_states.length > 0) {
      if (code_review_result.created_at) {
        params.prompt_view_provider.code_review_list = []
        params.prompt_view_provider.update_code_review_list()
      }

      const { workspace_map, default_workspace } =
        get_workspace_map_and_default()

      if (!params.is_from_code_review_command) {
        const newly_created_files = code_review_result.accepted_files
          .filter((f) => f.file_state === 'new')
          .map((f) => {
            const workspace_root = resolve_workspace_root({
              workspace_name: f.workspace_name,
              workspace_map,
              default_workspace
            })
            if (!workspace_root) return undefined
            return path.isAbsolute(f.file_path)
              ? path.normalize(f.file_path)
              : path.join(workspace_root, f.file_path)
          })
          .filter((p): p is string => p !== undefined)

        if (newly_created_files.length > 0) {
          const current_selected =
            params.workspace_provider.get_all_selected_paths()
          const new_selected = Array.from(
            new Set([...current_selected, ...newly_created_files])
          )
          await params.workspace_provider.set_selected_files(new_selected)
        }
      }

      const files_by_workspace = new Map<string, string[]>()
      for (const state of accepted_states) {
        const workspace_root = resolve_workspace_root({
          workspace_name: state.workspace_name,
          workspace_map,
          default_workspace
        })
        if (workspace_root) {
          const current_files = files_by_workspace.get(workspace_root) || []
          if (!current_files.includes(state.file_path)) {
            current_files.push(state.file_path)
          }
          files_by_workspace.set(workspace_root, current_files)
        }
      }

      const selected_files_by_workspace = new Map<string, string[]>()
      if (!params.is_from_code_review_command) {
        const selected_files = params.workspace_provider.get_selected_files()
        for (const file of selected_files) {
          const workspace_root =
            params.workspace_provider.get_workspace_root_for_file(file)
          if (workspace_root) {
            const relative_path = path.isAbsolute(file)
              ? normalize_path(path.relative(workspace_root, file))
              : normalize_path(file)
            const current_selected =
              selected_files_by_workspace.get(workspace_root) || []
            current_selected.push(relative_path)
            selected_files_by_workspace.set(workspace_root, current_selected)
          }
        }
      }

      const code_review_description =
        code_review_result.code_review_description ?? params.instructions

      if (!params.is_code_at_cursor) {
        for (const [workspace_root, files] of files_by_workspace.entries()) {
          CommitMessageDetails.add({
            extension_context: params.extension_context,
            workspace_root,
            code_review_description,
            files,
            selected_files:
              selected_files_by_workspace.get(workspace_root) || []
          })
        }
      }

      update_undo_button_state({
        extension_context: params.extension_context,
        prompt_view_provider: params.prompt_view_provider,
        states: accepted_states,
        reviewed_content: params.chat_response,
        original_editor_state: params.original_editor_state,
        code_review_description
      })

      if (code_review_result.active_editor_state) {
        try {
          const uri = vscode.Uri.file(
            code_review_result.active_editor_state.file_path
          )
          const file_exists = await vscode.workspace.fs.stat(uri).then(
            () => true,
            () => false
          )

          if (file_exists) {
            const document = await vscode.workspace.openTextDocument(uri)
            const editor = await vscode.window.showTextDocument(document, {
              preview: false
            })
            const position = code_review_result.active_editor_state.position
            editor.selection = new vscode.Selection(position, position)
            editor.revealRange(
              new vscode.Range(position, position),
              vscode.TextEditorRevealType.InCenter
            )
          }
        } catch (error) {
          Logger.error({
            function_name: 'code_review_handler',
            message: 'Failed to restore active editor state',
            data: error
          })
        }
      }

      if (params.on_kept) {
        await params.on_kept({
          accepted_states,
          code_review_description
        })
      }

      return {
        is_kept: true,
        code_review_description: code_review_result.code_review_description,
        accepted_states
      }
    } else {
      update_undo_button_state({
        extension_context: params.extension_context,
        prompt_view_provider: params.prompt_view_provider,
        states: null
      })
      return { is_kept: false }
    }
  } finally {
    params.prompt_view_provider.send_message({
      command: 'CODE_REVIEW_FINISHED'
    })
    resolve_cleanup_promise!()
    ongoing_code_review_cleanup_promise = null
  }
}

const restore_selection_for_states = async (params: {
  workspace_provider: WorkspaceProvider
  states: OriginalFileState[]
  selected_paths_before?: string[]
}) => {
  if (!params.selected_paths_before?.length) return

  const { workspace_map, default_workspace } = get_workspace_map_and_default()
  const before = new Set(params.selected_paths_before)
  const to_restore: string[] = []

  const consider = (file_path?: string, workspace_name?: string) => {
    if (!file_path) return
    const abs_path = path.isAbsolute(file_path)
      ? path.normalize(file_path)
      : (() => {
          const root = resolve_workspace_root({
            workspace_name,
            workspace_map,
            default_workspace
          })
          return root ? path.join(root, file_path) : undefined
        })()
    if (abs_path && before.has(abs_path) && fs.existsSync(abs_path)) {
      to_restore.push(abs_path)
    }
  }

  for (const state of params.states) {
    consider(state.file_path, state.workspace_name)
    consider(state.file_path_to_restore, state.restore_workspace_name)
  }

  if (to_restore.length == 0) return

  const current_selected = params.workspace_provider.get_all_selected_paths()
  await params.workspace_provider.set_selected_files(
    Array.from(new Set([...current_selected, ...to_restore]))
  )
}

const sync_workspace_selection_for_states = async (params: {
  workspace_provider: WorkspaceProvider
  states: OriginalFileState[]
}) => {
  if (params.states.length === 0) return

  const { workspace_map, default_workspace } = get_workspace_map_and_default()
  const paths = new Set<string>()

  const add = (file_path?: string, workspace_name?: string) => {
    if (!file_path) return
    if (path.isAbsolute(file_path)) {
      paths.add(path.normalize(file_path))
      return
    }
    const root = resolve_workspace_root({
      workspace_name,
      workspace_map,
      default_workspace
    })
    if (root) paths.add(path.join(root, file_path))
  }

  for (const state of params.states) {
    add(state.file_path, state.workspace_name)
    add(state.new_file_path, state.new_workspace_name ?? state.workspace_name)
    add(state.file_path_to_restore, state.restore_workspace_name)
  }

  if (paths.size === 0) return

  await params.workspace_provider.sync_externally_changed_paths([...paths])
}
