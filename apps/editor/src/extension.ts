import * as vscode from 'vscode'
import { context_initialization } from './context/context-initialization'
import { PromptViewProvider } from './views/prompt/backend/prompt-view-provider'
import { WebSocketManager } from './services/websocket-manager'
import { ChatsViewProvider } from './views/chats/backend/chats-view-provider'
import { PromptViewApiCallsManager } from './services/prompt-view-api-calls-manager'
import {
  migrate_configurations_to_api_configurations,
  migrate_prompt_templates_suffixes,
  migrate_commit_message_details_filename,
  migrate_prompt_templates_to_templates,
  migrate_model_providers_to_providers,
  migrate_settings_keys_to_chatbots_and_models,
  migrate_ranges_to_global_storage,
  migrate_checkpoints_to_global_storage
} from './migrations'
import {
  agentic_search_command,
  copy_markdown_commands,
  copy_paths_commands,
  save_context_command,
  restore_context_command,
  select_workspace_file_command,
  code_at_cursor_commands,
  close_editor_command,
  create_new_checkpoint_command,
  restore_checkpoint_commands,
  close_all_editors_command,
  save_all_command,
  new_file_command,
  open_file_from_workspace_command,
  new_folder_command,
  duplicate_workspace_command,
  rename_command,
  delete_command,
  reference_in_prompt_command,
  open_url_command,
  generate_commit_message_commands,
  set_ranges_command,
  search_files_commands,
  select_definition_file_command,
  select_modified_files_command,
  select_files_of_commit_command,
  select_clipboard_paths_command,
  select_parent_folder_command,
  select_referencing_files_commands,
  select_imported_files_commands,
  copy_merge_commit_details_command,
  check_for_updates_command,
  install_specific_version_command,
  uninstall_browser_command,
  run_agent_in_terminal_command
} from './commands'
import { setup_git_discard_file_watcher } from './services/git-discard-file-watcher'
import { SettingsViewProvider } from './views/settings/backend/settings-view-provider'
import { get_current_preview_url } from './views/prompt/backend/message-handlers/handle-open-website'
import { reopen_browser } from './views/prompt/backend/message-handlers/handle-run-browser'
import { REOPEN_BROWSER_AFTER_UPDATE_STATE_KEY } from './constants/state-keys'
import { AgenticSearchState } from './features/agentic-search'
import { checkpoints_cleanup } from './features/checkpoints/utils'
import { setup_apply_response } from './features/apply-response/apply-response'
import { PersistentPromptStorage } from './views/prompt/backend/utils/persistent-prompt-storage'
import {
  CheckpointsViewProvider,
  register_checkpoints_view_commands
} from './views/checkpoints/checkpoints-view-provider'
import { setup_auto_code_review } from './features/auto-code-review'

let websocket_server_instance: WebSocketManager | null = null

export const activate = async (extension_context: vscode.ExtensionContext) => {
  const { workspace_context, shared_context_state } =
    await context_initialization(extension_context)

  websocket_server_instance = new WebSocketManager(extension_context)

  const migrations = async () => {
    // 26 June 2026
    await migrate_configurations_to_api_configurations(extension_context)
    // 2 July 2026
    await migrate_prompt_templates_suffixes(extension_context)
    // 5 August 2026
    await migrate_commit_message_details_filename(extension_context)
    // 16 August 2026
    await migrate_prompt_templates_to_templates(extension_context)
    // 20 September 2026
    await migrate_model_providers_to_providers(extension_context)
    // 26 October 2026
    await migrate_settings_keys_to_chatbots_and_models(extension_context)
    // 8 November 2026
    await migrate_ranges_to_global_storage(extension_context)
    // 9 November 2026
    await migrate_checkpoints_to_global_storage(extension_context)
  }

  await migrations()

  const should_reopen_browser = extension_context.workspaceState.get<boolean>(
    REOPEN_BROWSER_AFTER_UPDATE_STATE_KEY
  )
  if (should_reopen_browser) {
    await extension_context.workspaceState.update(
      REOPEN_BROWSER_AFTER_UPDATE_STATE_KEY,
      undefined
    )
    reopen_browser(extension_context)
  }

  checkpoints_cleanup(extension_context).catch(() => {})
  PersistentPromptStorage.cleanup(extension_context).catch(() => {})

  const agentic_search_state = new AgenticSearchState()

  const prompt_view_provider = new PromptViewProvider({
    extension_uri: extension_context.extensionUri,
    workspace_context,
    extension_context,
    websocket_server_instance,
    shared_context_state,
    agentic_search_state
  })

  const chats_view_provider = new ChatsViewProvider(
    extension_context.extensionUri,
    extension_context
  )

  const prompt_view_api_calls_manager = new PromptViewApiCallsManager(
    prompt_view_provider,
    chats_view_provider
  )

  chats_view_provider.set_prompt_view_api_calls_manager(
    prompt_view_api_calls_manager
  )

  setup_apply_response({
    extension_context,
    prompt_view_provider,
    workspace_context,
    prompt_view_api_calls_manager,
    websocket_manager: websocket_server_instance,
    agentic_search_state
  })

  extension_context.subscriptions.push(
    setup_auto_code_review({ workspace_context, agentic_search_state })
  )

  const checkpoints_view_provider = new CheckpointsViewProvider(
    extension_context
  )
  const checkpoints_view = vscode.window.createTreeView(
    'codeWebChatViewCheckpoints',
    {
      treeDataProvider: checkpoints_view_provider,
      showCollapseAll: false
    }
  )
  checkpoints_view_provider.set_tree_view(checkpoints_view)

  extension_context.subscriptions.push(
    checkpoints_view_provider,
    checkpoints_view,
    ...register_checkpoints_view_commands({
      extension_context,
      workspace_context,
      prompt_view_provider
    }),
    vscode.window.registerWebviewViewProvider(
      'promptView',
      prompt_view_provider,
      {
        webviewOptions: {
          retainContextWhenHidden: true
        }
      }
    ),
    vscode.window.registerWebviewViewProvider(
      'chatsView',
      chats_view_provider,
      {
        webviewOptions: {
          retainContextWhenHidden: true
        }
      }
    ),
    reference_in_prompt_command({ prompt_view_provider, workspace_context }),
    ...code_at_cursor_commands({
      workspace_context,
      extension_context,
      websocket_manager: websocket_server_instance
    }),
    create_new_checkpoint_command({
      extension_context,
      workspace_context,
      prompt_view_provider
    }),
    ...restore_checkpoint_commands({
      extension_context,
      workspace_context,
      prompt_view_provider
    }),
    check_for_updates_command(prompt_view_provider),
    install_specific_version_command(extension_context),
    uninstall_browser_command()
  )

  prompt_view_provider.set_prompt_view_api_calls_manager(
    prompt_view_api_calls_manager
  )

  const settings_view_provider = new SettingsViewProvider(
    extension_context.extensionUri,
    extension_context
  )

  extension_context.subscriptions.push(
    ...copy_markdown_commands(workspace_context),
    ...copy_paths_commands(workspace_context, extension_context),
    open_file_from_workspace_command(),
    close_editor_command(),
    close_all_editors_command(),
    save_all_command(),
    new_file_command(),
    new_folder_command(),
    save_context_command({
      workspace_context,
      extension_context
    }),
    restore_context_command({
      workspace_context,
      extension_context,
      websocket_manager: websocket_server_instance,
      on_context_selected: () => {}
    }),
    select_modified_files_command(
      workspace_context,
      extension_context,
      websocket_server_instance
    ),
    select_files_of_commit_command(
      workspace_context,
      extension_context,
      websocket_server_instance
    ),
    select_clipboard_paths_command(
      workspace_context,
      extension_context,
      websocket_server_instance
    ),
    select_parent_folder_command(workspace_context),
    rename_command(),
    delete_command(),
    select_workspace_file_command(workspace_context),
    set_ranges_command(workspace_context, extension_context),
    ...select_imported_files_commands(
      workspace_context,
      extension_context,
      websocket_server_instance
    ),
    duplicate_workspace_command(workspace_context, extension_context),
    copy_merge_commit_details_command(),
    ...select_referencing_files_commands(
      workspace_context,
      extension_context,
      websocket_server_instance
    ),
    ...search_files_commands(
      workspace_context,
      extension_context,
      websocket_server_instance,
      agentic_search_state,
      prompt_view_provider
    ),
    agentic_search_command({
      workspace_context,
      extension_context,
      websocket_manager: websocket_server_instance,
      agentic_search_state,
      prompt_view_provider
    }),
    run_agent_in_terminal_command({
      workspace_context,
      extension_context
    }),
    select_definition_file_command(workspace_context),
    open_url_command({
      command: 'codeWebChat.visitWebsite',
      url: 'https://codeweb.chat/'
    }),
    open_url_command({
      command: 'codeWebChat.openChangelog',
      url: 'https://github.com/CodeWebChat/CWC/releases'
    }),
    open_url_command({
      command: 'codeWebChat.openRepository',
      url: 'https://github.com/CodeWebChat/CWC'
    }),
    open_url_command({
      command: 'codeWebChat.followOnX',
      url: 'https://x.com/CodeWebChat'
    }),
    vscode.commands.registerCommand(
      'codeWebChat.settings',
      (section?: string) => {
        settings_view_provider.createOrShow(section)
      }
    ),
    generate_commit_message_commands(
      extension_context,
      prompt_view_provider,
      workspace_context,
      websocket_server_instance
    ),
    vscode.commands.registerCommand(
      'codeWebChat.openWebsitePreviewUrl',
      async () => {
        const url = get_current_preview_url()
        if (url) {
          await vscode.env.openExternal(vscode.Uri.parse(url))
        }
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.revealInExplorer',
      async (item: any) => {
        if (item && item.resourceUri) {
          await vscode.commands.executeCommand(
            'revealInExplorer',
            item.resourceUri
          )
        }
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.findInFolder',
      async (item: any) => {
        if (item && item.resourceUri) {
          await vscode.commands.executeCommand('workbench.action.findInFiles', {
            query: '',
            filesToInclude: item.resourceUri.fsPath,
            triggerSearch: false
          })
        }
      }
    ),
    vscode.commands.registerCommand('codeWebChat.undoSelection', async () =>
      shared_context_state.undo()
    ),
    vscode.commands.registerCommand('codeWebChat.redoSelection', async () =>
      shared_context_state.redo()
    ),
    vscode.commands.registerCommand(
      'codeWebChat.openInIntegratedTerminal',
      async (item: any) => {
        if (item && item.resourceUri) {
          const terminal = vscode.window.createTerminal({
            cwd: item.resourceUri.fsPath
          })
          terminal.show()
        }
      }
    )
  )

  extension_context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('codeWebChat.forwardedPorts')) {
        const config = vscode.workspace.getConfiguration('codeWebChat')
        const default_forwarded_ports =
          config.inspect<number[]>('forwardedPorts')!.defaultValue!
        const forwarded_ports =
          config.get<number[]>('forwardedPorts') ?? default_forwarded_ports
        websocket_server_instance?.send_forwarded_ports(forwarded_ports)
      }
    })
  )

  setup_git_discard_file_watcher(extension_context)
}
