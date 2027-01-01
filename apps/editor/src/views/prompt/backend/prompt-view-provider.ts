import { ChildProcessWithoutNullStreams } from 'child_process'
import * as crypto from 'crypto'
import * as vscode from 'vscode'
import { WebSocketManager } from '@/services/websocket-manager'
import {
  FrontendMessage,
  BackendMessage,
  InstructionsState
} from '../types/messages'
import { PromptViewApiCallsManager } from '@/services/prompt-view-api-calls-manager'
import { WorkspaceContext } from '@/context/workspace-context'
import { token_count_emitter } from '@/context/context-initialization'
import { EditFormat } from '@shared/types/edit-format'
import { TerminalInteractivity } from '@shared/types/terminal-interactivity'
import * as handlers from './message-handlers'
import { handle_agentic_search } from './message-handlers/handle-agentic-search'
import { handle_preview_saved_context_symbol } from './message-handlers/handle-preview-saved-context-symbol'
import { SelectionState, UpdateInfo } from '../types/messages'
import * as state_keys from '@/constants/state-keys'
import { ConfigWebConfigurationFormat } from '@/utils/web-configuration-format-converters'
import {
  config_cli_configuration_to_ui_format,
  ConfigAgentConfigurationFormat
} from '@/utils/cli-configuration-format-converters'
import { Target } from '@shared/types/target'
import { PromptType } from '@shared/types/prompt-type'
import { Logger } from '@shared/utils/logger'
import { get_error_message } from '@/utils/get-error-message'
import { CodeReviewListItem } from '@shared/types/code-review-list-item'
import { ProvidersManager } from '@/services/providers-manager'
import { SharedContextState } from '@/context/shared-context-state'
import { webview_html } from '@/views/shared/utils/webview-html'
import { format_workspace_display_path } from '@/context/helpers/format-workspace-display-path'
import { open_settings } from '@/views/settings/helpers/open-settings'
import { replace_symbols } from './utils/symbols/replace-symbols'
import { SymbolCacheManager } from './utils/symbols/symbol-cache'
import { AgenticSearchState } from '@/features/agentic-search'
import { t } from '@/i18n'
import {
  SYMBOL_CACHE_INVALIDATION_DEBOUNCE,
  UPDATE_CHECK_INTERVAL
} from '@/constants/values'
import {
  get_valid_web_configurations,
  get_display_path_for_editor,
  insert_text_at_caret,
  estimate_token_count,
  check_for_updates
} from './utils'
import { is_response_applicable } from '@/utils/is-response-applicable'
import { get_all_workspace_files } from '@/context/helpers/get-all-workspace-files'
import { parse_code_review_description } from '@/features/apply-response/utils/response-parser/parsers'
import { get_code_review_promise_resolve } from '@/features/apply-response/utils/code-review'
import { PreparedFile } from '@/features/apply-response/utils/code-review/types'
import * as path from 'path'
import { TasksStorage, NotesStorage } from '@/utils/global-workspace-storage'

export class PromptViewProvider implements vscode.WebviewViewProvider {
  public readonly extension_uri: vscode.Uri
  public readonly workspace_context: WorkspaceContext
  public readonly extension_context: vscode.ExtensionContext
  public readonly websocket_server_instance: WebSocketManager
  public readonly shared_context_state: SharedContextState
  public webview_view: vscode.WebviewView | undefined
  private _config_listener: vscode.Disposable | undefined
  public currently_open_file_path?: string
  public current_selection: SelectionState | null = null
  public caret_position: number = 0
  public ask_about_context_instructions: InstructionsState = {
    instructions: [''],
    active_index: 0
  }
  public edit_files_instructions: InstructionsState = {
    instructions: [''],
    active_index: 0
  }
  public prompt_type: PromptType
  public edit_format: EditFormat
  public terminal_interactivity: TerminalInteractivity
  public target: Target = 'WEB'
  public patch_repair_abort_controllers: {
    controller: AbortController
    file_path: string
    workspace_name?: string
  }[] = []
  public api_call_abort_controller: AbortController | null = null
  public current_selected_files_token_count: number = 0
  public prompt_view_api_calls_manager!: PromptViewApiCallsManager
  public code_review_list: CodeReviewListItem[] = []
  public message_listeners: ((message: BackendMessage) => void)[] = []
  public clipboard_has_applicable_response = false

  private _is_non_empty_code_review_item(item: CodeReviewListItem): boolean {
    return item.files !== undefined
      ? item.files.length > 0
      : item.response.trim().length > 0
  }

  public update_code_review_list(params?: { skip_webview_update?: boolean }) {
    const non_empty_code_review_list = this.code_review_list.filter((item) =>
      this._is_non_empty_code_review_item(item)
    )
    this.extension_context.workspaceState.update(
      state_keys.CHATS_VIEW_CODE_REVIEW_LIST_STATE_KEY,
      non_empty_code_review_list
    )
    if (!params?.skip_webview_update) {
      this.send_message({
        command: 'CODE_REVIEW_LIST',
        history: non_empty_code_review_list
      })
    }
  }
  public symbols_cache = new SymbolCacheManager()
  private _symbol_invalidation_timeout: NodeJS.Timeout | null = null
  private _pending_invalidation_prefixes = new Set<string>()
  public agentic_search_state: AgenticSearchState
  public is_generating_code_review_description = false
  public completed_tasks: string[] = []
  public update_info: UpdateInfo = { is_available: false }
  public is_updating: boolean = false

  // Voice input
  public is_recording = false
  public recording_process: ChildProcessWithoutNullStreams | null = null
  public audio_chunks: Buffer[] = []
  public recording_start_time: number = 0

  get current_ask_about_context_instruction(): string {
    return (
      this.ask_about_context_instructions.instructions[
        this.ask_about_context_instructions.active_index
      ] || ''
    )
  }

  get current_edit_files_instruction(): string {
    return (
      this.edit_files_instructions.instructions[
        this.edit_files_instructions.active_index
      ] || ''
    )
  }

  get active_instructions_state(): InstructionsState {
    const type = this.prompt_type
    if (type === 'ask') return this.ask_about_context_instructions
    if (type === 'edit') return this.edit_files_instructions
    return this.edit_files_instructions
  }

  get current_instructions(): string {
    const state = this.active_instructions_state
    return state.instructions[state.active_index] || ''
  }

  private _save_instructions_timeout: NodeJS.Timeout | null = null

  public code_review_switch_choice_resolver:
    | ((choice: 'Switch' | undefined) => void)
    | undefined = undefined

  public active_code_review_context:
    | {
        created_at?: number
        instructions?: string
        prepared_files: PreparedFile[]
        is_from_code_review_command?: boolean
      }
    | undefined = undefined

  private _last_handled_clipboard_code_review_description: string | undefined =
    undefined
  private _hidden_clipboard_content_hash: string | undefined = undefined

  set_prompt_view_api_calls_manager(
    prompt_view_api_calls_manager: PromptViewApiCallsManager
  ) {
    this.prompt_view_api_calls_manager = prompt_view_api_calls_manager
  }

  private _send_send_with_shift_enter() {
    const config = vscode.workspace.getConfiguration('codeWebChat')
    const default_enabled =
      config.inspect<boolean>('sendWithShiftEnter')!.defaultValue!
    const enabled = config.get<boolean>('sendWithShiftEnter') ?? default_enabled
    this.send_message({
      command: 'SEND_WITH_SHIFT_ENTER',
      enabled
    })
  }

  private _send_voice_input_push_to_talk() {
    const config = vscode.workspace.getConfiguration('codeWebChat')
    const default_enabled = config.inspect<boolean>(
      'voiceInputPushToTalk'
    )!.defaultValue!
    const enabled =
      config.get<boolean>('voiceInputPushToTalk') ?? default_enabled
    this.send_message({
      command: 'VOICE_INPUT_PUSH_TO_TALK',
      enabled
    })
  }

  private _send_is_modern_ui() {
    const config = vscode.workspace.getConfiguration('workbench')
    const is_modern_ui = config.get<boolean>('experimental.modernUI', false)
    this.send_message({
      command: 'IS_MODERN_UI',
      is_modern_ui
    })
  }

  async send_setup_progress() {
    const providers_manager = new ProvidersManager(this.extension_context)
    const [providers, configs] = await Promise.all([
      providers_manager.get_providers(),
      providers_manager.get_api_configurations()
    ])

    this.send_message({
      command: 'SETUP_PROGRESS',
      setup_progress: {
        has_provider: providers.length > 0,
        has_api_configuration: configs.length > 0
      }
    })
  }

  send_currently_open_file_text() {
    const active_editor = vscode.window.activeTextEditor
    this.send_message({
      command: 'CURRENTLY_OPEN_FILE_TEXT',
      text: active_editor ? active_editor.document.getText() : undefined
    })
  }

  send_targets_order() {
    const config = vscode.workspace.getConfiguration('codeWebChat')
    const default_targets_order =
      config.inspect<Target[]>('targetsOrder')!.defaultValue!
    this.send_message({
      command: 'TARGETS_ORDER',
      targets_order:
        config.get<Target[]>('targetsOrder') ?? default_targets_order
    })
  }

  constructor(params: {
    extension_uri: vscode.Uri
    workspace_context: WorkspaceContext
    extension_context: vscode.ExtensionContext
    websocket_server_instance: WebSocketManager
    shared_context_state: SharedContextState
    agentic_search_state: AgenticSearchState
  }) {
    this.extension_uri = params.extension_uri
    this.workspace_context = params.workspace_context
    this.extension_context = params.extension_context
    this.websocket_server_instance = params.websocket_server_instance
    this.shared_context_state = params.shared_context_state
    this.agentic_search_state = params.agentic_search_state

    this.check_for_updates()
    setInterval(() => {
      this.check_for_updates()
    }, UPDATE_CHECK_INTERVAL)

    this.extension_context.subscriptions.push(
      vscode.window.onDidChangeWindowState(async (state) => {
        if (state.focused) {
          await this.check_clipboard_for_applicable_response({
            on_window_focus: true
          })
        }
      })
    )

    this.websocket_server_instance.on_connection_status_change((connected) => {
      if (this.webview_view) {
        this.send_message({
          command: 'CONNECTION_STATUS',
          connected
        })
      }
    })

    this.edit_files_instructions = this._load_instructions(
      state_keys.INSTRUCTIONS_EDIT_FILES_STATE_KEY
    )
    this.ask_about_context_instructions = this._load_instructions(
      state_keys.INSTRUCTIONS_ASK_STATE_KEY
    )

    this.completed_tasks = this.extension_context.workspaceState.get<string[]>(
      state_keys.COMPLETED_TASKS_STATE_KEY,
      []
    )

    this.code_review_list = this.extension_context.workspaceState
      .get<CodeReviewListItem[]>(
        state_keys.CHATS_VIEW_CODE_REVIEW_LIST_STATE_KEY,
        []
      )
      .map((item: any) => ({
        ...item,
        instructions: item.instructions ?? item.raw_instructions,
        code_review_description:
          item.code_review_description ??
          item.overridden_instructions ??
          item.review_summary
      }))
      .filter((item) => this._is_non_empty_code_review_item(item))

    this.edit_format =
      this.extension_context.workspaceState.get<EditFormat>(
        state_keys.EDIT_FORMAT_STATE_KEY
      ) ??
      this.extension_context.globalState.get<EditFormat>(
        state_keys.EDIT_FORMAT_STATE_KEY
      ) ??
      'whole'

    this.terminal_interactivity =
      this.extension_context.workspaceState.get<TerminalInteractivity>(
        state_keys.TERMINAL_INTERACTIVITY_STATE_KEY
      ) ??
      this.extension_context.globalState.get<TerminalInteractivity>(
        state_keys.TERMINAL_INTERACTIVITY_STATE_KEY
      ) ??
      'non-interactive'

    this.target =
      this.extension_context.workspaceState.get<Target>(
        state_keys.PROMPT_VIEW_TARGET_STATE_KEY
      ) ??
      this.extension_context.globalState.get<Target>(
        state_keys.PROMPT_VIEW_TARGET_STATE_KEY
      ) ??
      'WEB'

    this.prompt_type =
      this.extension_context.workspaceState.get<PromptType>(
        state_keys.PROMPT_TYPE_STATE_KEY
      ) ??
      this.extension_context.globalState.get<PromptType>(
        state_keys.PROMPT_TYPE_STATE_KEY
      ) ??
      'edit'

    const tasks_file_path = TasksStorage.get_file_path(this.extension_context)
    const tasks_watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(
        vscode.Uri.file(path.dirname(tasks_file_path)),
        path.basename(tasks_file_path)
      )
    )
    tasks_watcher.onDidCreate(() => handlers.handle_get_tasks(this))
    tasks_watcher.onDidChange(() => handlers.handle_get_tasks(this))
    tasks_watcher.onDidDelete(() => handlers.handle_get_tasks(this))
    this.extension_context.subscriptions.push(tasks_watcher)

    const notes_file_path = NotesStorage.get_file_path(this.extension_context)
    const notes_watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(
        vscode.Uri.file(path.dirname(notes_file_path)),
        path.basename(notes_file_path)
      )
    )
    notes_watcher.onDidCreate(() => handlers.handle_get_notes(this))
    notes_watcher.onDidChange(() => handlers.handle_get_notes(this))
    notes_watcher.onDidDelete(() => handlers.handle_get_notes(this))
    this.extension_context.subscriptions.push(notes_watcher)

    this.extension_context.subscriptions.push(
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        handlers.handle_get_tasks(this)
        handlers.handle_get_notes(this)
        handlers.handle_get_workspace_state(this)
        this.symbols_cache.delete_by_prefixes([
          '#Changes(',
          '#SavedContext(',
          '#Skill('
        ])
        this.send_token_count()
      }),
      vscode.workspace.onDidSaveTextDocument(() => {
        this._schedule_symbol_cache_invalidation([
          '#Changes(',
          '#SavedContext(',
          '#Skill('
        ])
      }),
      this.workspace_context.onDidChange(() => {
        this.symbols_cache.delete_by_prefixes([
          '#Changes(',
          '#SavedContext(',
          '#Skill('
        ])
      }),
      {
        dispose: () => {
          if (this._symbol_invalidation_timeout) {
            clearTimeout(this._symbol_invalidation_timeout)
            this._symbol_invalidation_timeout = null
          }
        }
      }
    )

    const git_extension = vscode.extensions.getExtension('vscode.git')
    if (git_extension) {
      const setup_git_listeners = () => {
        try {
          const git_api = git_extension.exports.getAPI(1)

          const watch_repo = (repo: any) => {
            this.extension_context.subscriptions.push(
              repo.state.onDidChange(() => {
                handlers.handle_get_workspace_state(this)
                this._schedule_symbol_cache_invalidation(['#Changes('])
              })
            )
          }

          if (git_api.repositories) {
            git_api.repositories.forEach(watch_repo)
          }

          this.extension_context.subscriptions.push(
            git_api.onDidOpenRepository((repo: any) => {
              handlers.handle_get_workspace_state(this)
              watch_repo(repo)
            })
          )

          this.extension_context.subscriptions.push(
            git_api.onDidCloseRepository(() => {
              handlers.handle_get_workspace_state(this)
            })
          )
        } catch {
          // Ignore
        }
      }

      if (git_extension.isActive) {
        setup_git_listeners()
      } else {
        git_extension.activate().then(() => {
          setup_git_listeners()
          handlers.handle_get_workspace_state(this)
        })
      }
    }

    this._config_listener = vscode.workspace.onDidChangeConfiguration(
      (event) => {
        if (!this.webview_view) return
        if (event.affectsConfiguration('codeWebChat.chatbots')) {
          this.send_web_configurations_to_webview(this.webview_view.webview)
        }

        if (
          event.affectsConfiguration('codeWebChat.providers') ||
          event.affectsConfiguration('codeWebChat.models')
        ) {
          handlers.handle_get_api_configurations(this)
        }

        const setup_progress_keys = [
          'codeWebChat.providers',
          'codeWebChat.models'
        ]

        if (
          setup_progress_keys.some((key) => event.affectsConfiguration(key))
        ) {
          this.send_setup_progress()
        }

        if (event.affectsConfiguration('codeWebChat.sendWithShiftEnter')) {
          this._send_send_with_shift_enter()
        }

        if (event.affectsConfiguration('codeWebChat.voiceInputPushToTalk')) {
          this._send_voice_input_push_to_talk()
        }

        if (event.affectsConfiguration('workbench.experimental.modernUI')) {
          this._send_is_modern_ui()
        }

        if (event.affectsConfiguration('codeWebChat.targetsOrder')) {
          this.send_targets_order()
        }

        if (event.affectsConfiguration('codeWebChat.agents')) {
          if (this.webview_view) {
            this.send_cli_configurations_to_webview(this.webview_view.webview)
          }
        }
      }
    )

    token_count_emitter.on('token-count-updated', (token_count: number) => {
      this.current_selected_files_token_count = token_count
      if (this.webview_view) {
        this.send_token_count()
      }
    })

    this.extension_context.subscriptions.push(this._config_listener)

    const update_editor_state = () => {
      const active_editor = vscode.window.activeTextEditor
      const current_file_path = active_editor?.document.uri.fsPath
      let display_path: string | undefined

      if (current_file_path) {
        display_path = get_display_path_for_editor(
          current_file_path,
          this.workspace_context
        )
      }

      if (display_path !== this.currently_open_file_path) {
        this.currently_open_file_path = display_path
        if (this.webview_view) {
          this.send_message({
            command: 'EDITOR_STATE_CHANGED',
            currently_open_file_path: display_path
          })
        }
      }
      this.send_currently_open_file_text()
    }

    this.extension_context.subscriptions.push(
      vscode.window.onDidChangeActiveTextEditor(() =>
        setTimeout(update_editor_state, 100)
      )
    )
    update_editor_state()

    this.extension_context.subscriptions.push(
      vscode.window.onDidChangeTextEditorSelection((event) => {
        const selection = event.textEditor.selection
        let new_selection: SelectionState | null = null

        if (!selection.isEmpty) {
          new_selection = {
            text: event.textEditor.document.getText(selection),
            start_line: selection.start.line + 1,
            start_col: selection.start.character + 1,
            end_line: selection.end.line + 1,
            end_col: selection.end.character + 1
          }
        }

        const has_changed =
          (this.current_selection?.text ?? null) !==
          (new_selection?.text ?? null)

        if (has_changed) {
          this.current_selection = new_selection
          if (this.webview_view) {
            this.send_message({
              command: 'EDITOR_SELECTION_CHANGED',
              current_selection: new_selection
            })
          }
        }
      })
    )

    const update_selection_state = () => {
      const active_text_editor = vscode.window.activeTextEditor
      const selection = active_text_editor?.selection
      let new_selection: SelectionState | null = null

      if (active_text_editor && selection && !selection.isEmpty) {
        new_selection = {
          text: active_text_editor.document.getText(selection),
          start_line: selection.start.line + 1,
          start_col: selection.start.character + 1,
          end_line: selection.end.line + 1,
          end_col: selection.end.character + 1
        }
      }

      this.current_selection = new_selection
      if (this.webview_view) {
        this.send_message({
          command: 'EDITOR_SELECTION_CHANGED',
          current_selection: new_selection
        })
      }
    }

    this.extension_context.subscriptions.push(
      vscode.window.onDidChangeActiveTextEditor(() =>
        setTimeout(update_selection_state, 100)
      )
    )
    update_selection_state()

    this.extension_context.subscriptions.push(
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (
          vscode.window.activeTextEditor &&
          event.document === vscode.window.activeTextEditor.document
        ) {
          this.send_currently_open_file_text()
        }
      })
    )
  }

  private _hash_clipboard_content(content: string): string {
    return crypto.createHash('sha256').update(content).digest('hex')
  }

  async hide_clipboard_applicable_response() {
    try {
      const clipboard_text = await vscode.env.clipboard.readText()
      if (clipboard_text) {
        this._hidden_clipboard_content_hash =
          this._hash_clipboard_content(clipboard_text)
      }
    } catch {
      // Ignore
    }
    if (this.clipboard_has_applicable_response) {
      this.clipboard_has_applicable_response = false
      this.send_message({
        command: 'CLIPBOARD_HAS_APPLICABLE_RESPONSE',
        value: false
      })
    }
  }

  async check_clipboard_for_applicable_response(options?: {
    on_window_focus?: boolean
  }) {
    try {
      const clipboard_text = await vscode.env.clipboard.readText()
      if (!clipboard_text) {
        this._last_handled_clipboard_code_review_description = undefined
        this._hidden_clipboard_content_hash = undefined
        if (this.clipboard_has_applicable_response) {
          this.clipboard_has_applicable_response = false
          this.send_message({
            command: 'CLIPBOARD_HAS_APPLICABLE_RESPONSE',
            value: false
          })
        }
        return
      }

      if (options?.on_window_focus) {
        const parsed_code_review_description =
          parse_code_review_description(clipboard_text)
        if (parsed_code_review_description) {
          if (
            clipboard_text !==
            this._last_handled_clipboard_code_review_description
          ) {
            this._last_handled_clipboard_code_review_description =
              clipboard_text
            const applied = await this.handle_clipboard_code_review_description(
              {
                description: parsed_code_review_description.description,
                should_clear_clipboard: true
              }
            )
            if (applied) {
              this._last_handled_clipboard_code_review_description = undefined
              return
            }
          }
        } else {
          this._last_handled_clipboard_code_review_description = undefined
        }
      }

      const clipboard_hash = this._hash_clipboard_content(clipboard_text)
      if (this._hidden_clipboard_content_hash === clipboard_hash) {
        if (this.clipboard_has_applicable_response) {
          this.clipboard_has_applicable_response = false
          this.send_message({
            command: 'CLIPBOARD_HAS_APPLICABLE_RESPONSE',
            value: false
          })
        }
        return
      }
      this._hidden_clipboard_content_hash = undefined

      const is_single_root_folder_workspace =
        (vscode.workspace.workspaceFolders?.length ?? 0) <= 1
      const workspace_files = await get_all_workspace_files({
        workspace_context: this.workspace_context
      })

      const is_applicable = is_response_applicable({
        response: clipboard_text,
        is_single_root_folder_workspace,
        workspace_files
      })

      if (this.clipboard_has_applicable_response !== is_applicable) {
        this.clipboard_has_applicable_response = is_applicable
        this.send_message({
          command: 'CLIPBOARD_HAS_APPLICABLE_RESPONSE',
          value: is_applicable
        })
      }
    } catch {
      // Ignore
    }
  }

  async check_for_updates(params?: { force?: boolean }) {
    await check_for_updates(this, params)
  }

  cancel_all_patch_repairs() {
    const controllers = [...this.patch_repair_abort_controllers]
    this.patch_repair_abort_controllers = []
    controllers.forEach((item) =>
      item.controller.abort('Code review finished.')
    )
  }

  private _schedule_symbol_cache_invalidation(prefixes: string[]) {
    for (const prefix of prefixes) {
      this._pending_invalidation_prefixes.add(prefix)
    }
    if (this._symbol_invalidation_timeout) {
      clearTimeout(this._symbol_invalidation_timeout)
    }
    this._symbol_invalidation_timeout = setTimeout(() => {
      this._symbol_invalidation_timeout = null
      const pending = Array.from(this._pending_invalidation_prefixes)
      this._pending_invalidation_prefixes.clear()
      if (this.symbols_cache.delete_by_prefixes(pending) && this.webview_view) {
        this.send_token_count()
      }
    }, SYMBOL_CACHE_INVALIDATION_DEBOUNCE)
  }

  async send_token_count() {
    const edit_instructions_result = await replace_symbols({
      instructions: [
        this.current_edit_files_instruction.trim(),
        ...this.completed_tasks
      ],
      extension_context: this.extension_context,
      workspace_context: this.workspace_context,
      remove_images: true,
      symbols_cache: this.symbols_cache
    })
    const ask_instructions_result = await replace_symbols({
      instructions: [this.current_ask_about_context_instruction.trim()],
      extension_context: this.extension_context,
      workspace_context: this.workspace_context,
      remove_images: true,
      symbols_cache: this.symbols_cache
    })

    const selected_files = this.shared_context_state
      .get_selected_files()
      .map((file_path) =>
        format_workspace_display_path({
          file_path,
          workspace_context: this.workspace_context
        })
      )

    this.send_message({
      command: 'TOKEN_COUNT_UPDATED',
      selected_files_token_count: this.current_selected_files_token_count,
      edit_instructions_token_count: estimate_token_count(
        edit_instructions_result.instructions,
        edit_instructions_result.skill_definitions.length
      ),
      ask_instructions_token_count: estimate_token_count(
        ask_instructions_result.instructions,
        ask_instructions_result.skill_definitions.length
      ),
      selected_files
    })
  }

  private _load_instructions(key: string): InstructionsState {
    return (
      this.extension_context.workspaceState.get<any>(key) || {
        instructions: [''],
        active_index: 0
      }
    )
  }

  send_message(message: BackendMessage) {
    if (this.webview_view) {
      this.webview_view.webview.postMessage(message)
    }
    for (const listener of this.message_listeners) {
      listener(message)
    }
  }

  show_code_review_ongoing_modal() {
    const items_without_files_count = this.code_review_list.filter(
      (item) => item.files === undefined
    ).length

    if (items_without_files_count > 1) {
      if (this.code_review_switch_choice_resolver) {
        this.code_review_switch_choice_resolver(undefined)
      }
    } else {
      this.send_message({
        command: 'SHOW_CODE_REVIEW_ONGOING_MODAL'
      })
    }
  }

  async apply_code_review_description(description: string): Promise<void> {
    await handlers.handle_edit_code_review_description(
      this,
      {
        command: 'EDIT_CODE_REVIEW_DESCRIPTION',
        value: description,
        instructions: this.active_code_review_context?.instructions,
        created_at: this.active_code_review_context?.created_at
      },
      { is_generated: true }
    )
  }

  async handle_clipboard_code_review_description(params: {
    description: string
    should_clear_clipboard?: boolean
  }): Promise<boolean> {
    if (!get_code_review_promise_resolve()) {
      vscode.window.showWarningMessage(
        t('command.apply-response-command.warning.no-ongoing-code-review')
      )
      return false
    }

    await this.apply_code_review_description(params.description)
    if (params.should_clear_clipboard) {
      await vscode.env.clipboard.writeText('')
      await this.check_clipboard_for_applicable_response()
    }
    return true
  }

  private _set_is_target_chosen(is_target_chosen: boolean) {
    vscode.commands.executeCommand(
      'setContext',
      'codeWebChat.promptView.isTargetChosen',
      is_target_chosen
    )
    this.workspace_context.set_is_target_chosen(is_target_chosen)
  }

  async resolveWebviewView(
    webview_view: vscode.WebviewView,
    _: vscode.WebviewViewResolveContext,
    __: vscode.CancellationToken
  ) {
    this.webview_view = webview_view

    webview_view.onDidDispose(() => {
      this._set_is_target_chosen(false)
    })

    webview_view.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extension_uri]
    }

    webview_view.webview.html = this._get_html_for_webview(webview_view.webview)

    webview_view.webview.onDidReceiveMessage(
      async (message: FrontendMessage) => {
        try {
          if (message.command === 'GET_HISTORY') {
            handlers.handle_get_history(this)
          } else if (message.command === 'GET_CODE_REVIEW_LIST') {
            this.send_message({
              command: 'CODE_REVIEW_LIST',
              history: this.code_review_list.filter((item) =>
                this._is_non_empty_code_review_item(item)
              )
            })
          } else if (message.command === 'SAVE_HISTORY') {
            await handlers.handle_save_history(this, message)
          } else if (message.command === 'GET_INSTRUCTIONS') {
            handlers.handle_get_instructions(this)
          } else if (message.command === 'SAVE_INSTRUCTIONS') {
            await handlers.handle_save_instructions(this, message)
            if (this._save_instructions_timeout) {
              clearTimeout(this._save_instructions_timeout)
            }

            const current_instruction =
              message.instruction.instructions[message.instruction.active_index]

            if (!current_instruction) {
              this.send_token_count()
            } else {
              this._save_instructions_timeout = setTimeout(() => {
                this.send_token_count()
              }, 500)
            }
          } else if (message.command === 'GET_CONNECTION_STATUS') {
            handlers.handle_get_connection_status(this)
          } else if (message.command === 'GET_WEB_CONFIGURATIONS') {
            this.send_web_configurations_to_webview(webview_view.webview)
          } else if (message.command === 'AUTOFILL') {
            await handlers.handle_autofill({
              prompt_view_provider: this,
              web_configuration_name: message.web_configuration_name,
              show_quick_pick: message.show_quick_pick
            })
          } else if (message.command === 'PREVIEW_WEB_CONFIGURATION') {
            await handlers.handle_preview_web_configuration(this, message)
          } else if (message.command === 'PREVIEW_API_CONFIGURATION') {
            await handlers.handle_make_api_call(this, {
              command: 'MAKE_API_CALL',
              use_quick_pick: false,
              api_configuration: message.api_configuration
            })
          } else if (message.command === 'PREVIEW_CLI_CONFIGURATION') {
            await handlers.handle_invoke_agentic_cli(this, {
              command: 'INVOKE_AGENTIC_CLI',
              use_quick_pick: false,
              cli_configuration: message.cli_configuration
            })
          } else if (message.command === 'COPY_PROMPT') {
            await handlers.handle_copy_prompt({
              prompt_view_provider: this
            })
          } else if (message.command === 'REQUEST_EDITOR_STATE') {
            handlers.handle_request_editor_state(this)
          } else if (message.command === 'REQUEST_EDITOR_SELECTION_STATE') {
            handlers.handle_request_editor_selection_state(this)
          } else if (message.command === 'REQUEST_CURRENTLY_OPEN_FILE_TEXT') {
            this.send_currently_open_file_text()
          } else if (message.command === 'REORDER_WEB_CONFIGURATIONS') {
            await handlers.handle_reorder_web_configurations(message)
          } else if (message.command === 'TOGGLE_PINNED_WEB_CONFIGURATION') {
            await handlers.handle_toggle_pinned_web_configuration(message)
          } else if (message.command === 'GET_SEND_WITH_SHIFT_ENTER') {
            this._send_send_with_shift_enter()
          } else if (message.command === 'CREATE_WEB_CONFIGURATION') {
            await handlers.handle_create_web_configuration(this, message)
          } else if (message.command === 'UPDATE_WEB_CONFIGURATION') {
            await handlers.handle_update_web_configuration(this, message)
          } else if (message.command === 'DELETE_WEB_CONFIGURATION') {
            await handlers.handle_delete_web_configuration(message)
          } else if (message.command === 'UNDO') {
            await handlers.handle_undo(this)
            this.send_token_count()
          } else if (message.command === 'APPLY_RESPONSE_FROM_HISTORY') {
            await handlers.handle_apply_response_from_history(message)
            this.send_token_count()
          } else if (message.command === 'EXECUTE_COMMAND') {
            await vscode.commands.executeCommand(message.command_id)
          } else if (message.command === 'APPLY') {
            await handlers.handle_apply(this, message)
          } else if (message.command === 'MAKE_API_CALL') {
            await handlers.handle_make_api_call(this, message)
          } else if (message.command === 'SHOW_TEMPLATE_QUICK_PICK') {
            await handlers.handle_template_quick_pick(this)
          } else if (message.command === 'GET_PROMPT_TYPE') {
            handlers.handle_get_prompt_type(this)
          } else if (message.command === 'CANCEL_API_REQUEST') {
            if (this.api_call_abort_controller) {
              this.api_call_abort_controller.abort('Cancelled by user.')
              this.api_call_abort_controller = null
            }
          } else if (message.command === 'GET_API_CONFIGURATIONS') {
            await handlers.handle_get_api_configurations(this)
          } else if (message.command === 'REORDER_API_CONFIGURATIONS') {
            await handlers.handle_reorder_api_configurations(this, message)
          } else if (message.command === 'TOGGLE_PINNED_API_CONFIGURATION') {
            await handlers.handle_toggle_pinned_api_configuration(this, message)
          } else if (message.command === 'SAVE_PROMPT_TYPE') {
            await handlers.handle_save_prompt_type(this, message.prompt_type)
          } else if (message.command === 'INVOKE_AGENTIC_CLI') {
            await handlers.handle_invoke_agentic_cli(this, message as any)
          } else if (message.command === 'GET_EDIT_FORMAT_INSTRUCTIONS') {
            handlers.handle_get_edit_format_instructions(this)
          } else if (message.command === 'GET_EDIT_FORMAT') {
            handlers.handle_get_edit_format(this)
          } else if (message.command === 'SAVE_EDIT_FORMAT') {
            handlers.handle_save_edit_format(this, message)
          } else if (message.command === 'GET_TERMINAL_INTERACTIVITY') {
            handlers.handle_get_terminal_interactivity(this)
          } else if (message.command === 'SAVE_TERMINAL_INTERACTIVITY') {
            handlers.handle_save_terminal_interactivity(this, message)
          } else if (message.command === 'SELECT_TERMINAL_INTERACTIVITY') {
            await handlers.handle_select_terminal_interactivity(this, message)
          } else if (message.command === 'SELECT_EDIT_FORMAT_INSTRUCTIONS') {
            await handlers.handle_select_edit_format_instructions(this, message)
          } else if (message.command === 'CARET_POSITION_CHANGED') {
            this.caret_position = message.caret_position
          } else if (message.command === 'TARGET_CHANGED') {
            handlers.handle_target_changed(this, message)
          } else if (message.command === 'GET_TARGET') {
            handlers.handle_get_target(this)
          } else if (message.command === 'GET_VERSION') {
            handlers.handle_get_version(this)
          } else if (message.command === 'SHOW_AT_SIGN_QUICK_PICK') {
            await handlers.handle_at_sign_quick_pick(this)
          } else if (message.command === 'SHOW_HASH_SIGN_QUICK_PICK') {
            await handlers.handle_hash_sign_quick_pick(
              this,
              this.extension_context
            )
          } else if (message.command === 'GO_TO_FILE') {
            handlers.handle_go_to_file(message)
          } else if (message.command === 'OPEN_FILE_AND_SELECT') {
            handlers.handle_open_file_and_select(message)
          } else if (message.command === 'SHOW_DIFF') {
            await handlers.handle_show_diff(message)
          } else if (message.command === 'FOCUS_ON_FILE_IN_CODE_REVIEW') {
            handlers.handle_focus_on_file_in_code_review(message)
          } else if (message.command === 'TOGGLE_FILE_IN_CODE_REVIEW') {
            await handlers.handle_toggle_file_in_code_review(message)
          } else if (
            message.command === 'DISCARD_USER_CHANGES_IN_CODE_REVIEW'
          ) {
            await handlers.handle_discard_user_changes_in_code_review(message)
          } else if (message.command === 'PATCH_REPAIR_FILE_IN_CODE_REVIEW') {
            await handlers.handle_patch_repair({
              prompt_view_provider: this,
              files_to_fix: [
                {
                  file_path: message.file_path,
                  workspace_name: message.workspace_name
                }
              ],
              show_quick_pick: message.force_model_selection
            })
          } else if (
            message.command === 'CANCEL_PATCH_REPAIR_FILE_IN_CODE_REVIEW'
          ) {
            handlers.handle_cancel_patch_repair_file_in_code_review(
              this,
              message
            )
          } else if (message.command === 'CODE_REVIEW') {
            await handlers.handle_code_review(message)
          } else if (message.command === 'EDIT_CODE_REVIEW_DESCRIPTION') {
            await handlers.handle_edit_code_review_description(this, message)
          } else if (message.command === 'GENERATE_CODE_REVIEW_DESCRIPTION') {
            await handlers.handle_generate_code_review_description(
              this,
              message
            )
          } else if (message.command === 'REMOVE_CODE_REVIEW_LIST_ITEM') {
            this.code_review_list = this.code_review_list.filter(
              (item) => item.created_at !== message.created_at
            )
            this.update_code_review_list()
          } else if (message.command === 'GET_WORKSPACE_STATE') {
            handlers.handle_get_workspace_state(this)
          } else if (message.command === 'PICK_MODEL') {
            await handlers.handle_pick_model(this, message)
          } else if (message.command === 'PICK_CHATBOT') {
            await handlers.handle_pick_chatbot(this, message)
          } else if (message.command === 'PICK_REASONING_EFFORT') {
            await handlers.handle_pick_reasoning_effort(this, message)
          } else if (message.command === 'MANAGE_CHATBOTS') {
            open_settings.web.chatbots()
          } else if (message.command === 'MANAGE_PROVIDERS') {
            open_settings.api.providers()
          } else if (message.command === 'MANAGE_MODELS') {
            open_settings.api.models()
          } else if (message.command === 'MANAGE_AGENTS') {
            open_settings.cli.agents()
          } else if (message.command === 'CODE_REVIEW_SWITCH_CHOICE') {
            if (this.code_review_switch_choice_resolver) {
              this.code_review_switch_choice_resolver(message.choice)
            }
          } else if (message.command === 'GET_TASKS') {
            await handlers.handle_get_tasks(this)
          } else if (message.command === 'SAVE_TASKS') {
            await handlers.handle_save_tasks(this, message)
          } else if (message.command === 'DELETE_TASK') {
            await handlers.handle_delete_task(this, message)
          } else if (message.command === 'GET_NOTES') {
            await handlers.handle_get_notes(this)
          } else if (message.command === 'SAVE_NOTES') {
            await handlers.handle_save_notes(this, message)
          } else if (message.command === 'PREVIEW_GENERATED_CODE') {
            await handlers.handle_preview_generated_code(message)
          } else if (message.command === 'CREATE_API_CONFIGURATION') {
            await handlers.handle_create_api_configuration(this, message)
          } else if (message.command === 'UPDATE_API_CONFIGURATION') {
            await handlers.handle_update_api_configuration(this, message)
          } else if (message.command === 'PICK_PROVIDER') {
            await handlers.handle_pick_provider(this, message)
          } else if (message.command === 'PICK_API_MODEL') {
            await handlers.handle_pick_api_model(this, message)
          } else if (message.command === 'PICK_API_REASONING_EFFORT') {
            await handlers.handle_pick_api_reasoning_effort(this, message)
          } else if (message.command === 'DELETE_API_CONFIGURATION') {
            await handlers.handle_delete_api_configuration(this, message)
          } else if (message.command === 'REQUEST_CAN_UNDO') {
            handlers.handle_request_can_undo(this)
          } else if (message.command === 'FIX_ALL_FAILED_FILES') {
            await handlers.handle_patch_repair({
              prompt_view_provider: this,
              files_to_fix: message.files,
              is_auto_run: message.is_auto_run
            })
          } else if (message.command === 'SAVE_PROMPT_IMAGE') {
            await handlers.handle_save_prompt_image(this, message)
          } else if (message.command === 'OPEN_PROMPT_IMAGE') {
            await handlers.handle_open_prompt_image(this, message)
          } else if (message.command === 'SAVE_PROMPT_PASTED_TEXT') {
            await handlers.handle_save_prompt_pasted_text(this, message)
          } else if (message.command === 'OPEN_PROMPT_PASTED_TEXT') {
            await handlers.handle_open_prompt_pasted_text(this, message)
          } else if (message.command === 'PASTE_URL') {
            await handlers.handle_paste_url(this, message)
          } else if (message.command === 'OPEN_WEBSITE') {
            await handlers.handle_open_website(this, message)
          } else if (message.command === 'SET_RECORDING_STATE') {
            await handlers.handle_voice_input(this, message)
          } else if (message.command === 'GET_SETUP_PROGRESS') {
            await this.send_setup_progress()
          } else if (message.command === 'TARGET_CHOSEN_CHANGED') {
            this._set_is_target_chosen(message.is_target_chosen)
          } else if (message.command === 'REQUEST_RETURN_HOME') {
            await handlers.handle_request_return_home(this)
          } else if (message.command === 'GET_VOICE_INPUT_PUSH_TO_TALK') {
            this._send_voice_input_push_to_talk()
          } else if (message.command === 'GET_IS_MODERN_UI') {
            this._send_is_modern_ui()
          } else if (message.command === 'PICK_TASKS_WORKSPACE') {
            await handlers.handle_pick_tasks_workspace(this, message)
          } else if (message.command === 'GET_TOKEN_COUNT') {
            this.send_token_count()
          } else if (message.command === 'PREVIEW_PROMPT') {
            await handlers.handle_preview_prompt({
              prompt_view_provider: this
            })
          } else if (message.command === 'PREVIEW_CHANGES_SYMBOL') {
            await handlers.handle_preview_changes_symbol(message)
          } else if (message.command === 'PREVIEW_COMMIT_SYMBOL') {
            await handlers.handle_preview_commit_symbol(message)
          } else if (message.command === 'PREVIEW_SKILL_SYMBOL') {
            await handlers.handle_preview_skill_symbol(message)
          } else if (message.command === 'PREVIEW_SAVED_CONTEXT_SYMBOL') {
            await handle_preview_saved_context_symbol({
              prompt_view_provider: this,
              message
            })
          } else if (message.command === 'AGENTIC_SEARCH') {
            await handle_agentic_search(this)
          } else if (message.command === 'RUN_BROWSER') {
            await handlers.handle_run_browser(this)
          } else if (message.command === 'SHOW_ACCURACY_BOOST_INFO') {
            await handlers.handle_show_accuracy_boost_info()
          } else if (message.command === 'GET_CLI_CONFIGURATIONS') {
            this.send_cli_configurations_to_webview(webview_view.webview)
          } else if (message.command === 'CREATE_CLI_CONFIGURATION') {
            await handlers.handle_create_cli_configuration(this, message)
          } else if (message.command === 'UPDATE_CLI_CONFIGURATION') {
            await handlers.handle_update_cli_configuration(this, message)
          } else if (message.command === 'DELETE_CLI_CONFIGURATION') {
            await handlers.handle_delete_cli_configuration(message)
          } else if (message.command === 'REORDER_CLI_CONFIGURATIONS') {
            await handlers.handle_reorder_cli_configurations(message)
          } else if (message.command === 'TOGGLE_PINNED_CLI_CONFIGURATION') {
            await handlers.handle_toggle_pinned_cli_configuration(message)
          } else if (message.command === 'PICK_AGENT') {
            await handlers.handle_pick_agent(this, message)
          } else if (message.command === 'PICK_EXAMPLE_FLAGS') {
            await handlers.handle_pick_example_flags(this, message)
          } else if (message.command === 'GET_COMPLETED_TASKS') {
            handlers.handle_get_completed_tasks(this)
          } else if (message.command === 'SAVE_COMPLETED_TASKS') {
            await handlers.handle_save_completed_tasks(this, message)
          } else if (message.command === 'CLEAR_COMPLETED_TASKS') {
            await handlers.handle_clear_completed_tasks(this)
          } else if (message.command === 'UPDATE_EXTENSION') {
            await handlers.handle_update_extension(this)
          } else if (message.command === 'GET_TARGETS_ORDER') {
            this.send_targets_order()
          } else if (message.command === 'SAVE_TARGETS_ORDER') {
            await handlers.handle_save_targets_order(message)
          } else if (message.command === 'GET_UPDATE_INFO') {
            this.send_message({
              command: 'UPDATE_INFO',
              update_info: {
                ...this.update_info,
                is_updating: this.is_updating
              }
            })
          } else if (
            message.command === 'GET_CLIPBOARD_HAS_APPLICABLE_RESPONSE'
          ) {
            this.check_clipboard_for_applicable_response()
          } else if (message.command === 'HIDE_CLIPBOARD_APPLICABLE_RESPONSE') {
            await this.hide_clipboard_applicable_response()
          }
        } catch (error) {
          Logger.error({
            function_name: 'resolveWebviewView',
            message: 'Error handling message',
            data: { message, error }
          })
          vscode.window.showErrorMessage(
            t(
              'views.prompt.prompt-view-provider.error.error-handling-message',
              {
                message: get_error_message(error)
              }
            )
          )
        }
      }
    )
  }

  send_cli_configurations_to_webview(_: vscode.Webview) {
    const config = vscode.workspace.getConfiguration('codeWebChat')

    const default_cli_configurations =
      config.inspect<ConfigAgentConfigurationFormat[]>('agents')!.defaultValue!
    const cli_configurations_config =
      config.get<ConfigAgentConfigurationFormat[]>('agents') ??
      default_cli_configurations
    const cli_configurations_ui = cli_configurations_config.map(
      config_cli_configuration_to_ui_format
    )

    const prompt_types: PromptType[] = ['ask', 'edit']

    this.send_message({
      command: 'CLI_CONFIGURATIONS',
      cli_configurations: cli_configurations_ui,
      selected_cli_configuration_name_by_mode: Object.fromEntries(
        prompt_types.map((prompt_type) => {
          let selected_name: string | undefined = undefined
          const key =
            state_keys.get_last_used_cli_configuration_key(prompt_type)
          const last_selected =
            this.extension_context.workspaceState.get<string>(key) ??
            this.extension_context.globalState.get<string>(key)
          if (last_selected) {
            if (cli_configurations_ui.some((p) => p.name === last_selected)) {
              selected_name = last_selected
            }
          }
          return [prompt_type, selected_name]
        })
      )
    })
  }

  send_web_configurations_to_webview(_: vscode.Webview) {
    const config = vscode.workspace.getConfiguration('codeWebChat')

    const default_web_configurations =
      config.inspect<ConfigWebConfigurationFormat[]>('chatbots')!.defaultValue!
    const web_configurations_config =
      config.get<ConfigWebConfigurationFormat[]>('chatbots') ??
      default_web_configurations
    const web_configurations_ui = get_valid_web_configurations(
      web_configurations_config
    )

    const prompt_types: PromptType[] = ['ask', 'edit']

    this.send_message({
      command: 'WEB_CONFIGURATIONS',
      web_configurations: web_configurations_ui,
      selected_web_configuration_name_by_mode: Object.fromEntries(
        prompt_types.map((prompt_type) => {
          let selected_name: string | undefined = undefined
          const key =
            state_keys.get_last_used_web_configuration_key(prompt_type)
          const last_selected =
            this.extension_context.workspaceState.get<string>(key) ??
            this.extension_context.globalState.get<string>(key)
          if (last_selected) {
            if (web_configurations_ui.some((p) => p.name === last_selected)) {
              selected_name = last_selected
            }
          }
          return [prompt_type, selected_name]
        })
      ),
      selected_api_configuration_id_by_prompt_type: {
        edit: this.extension_context.workspaceState.get<string>(
          state_keys.LAST_USED_EDIT_FILES_CONFIG_ID_STATE_KEY
        )
      }
    })
  }

  set_undo_button_state = (can_undo: boolean) => {
    this.send_message({
      command: 'CAN_UNDO_CHANGED',
      can_undo
    })
  }

  private _get_html_for_webview(webview: vscode.Webview) {
    return webview_html({
      webview,
      extension_uri: this.extension_uri,
      name: 'prompt',
      overflow_hidden: true
    })
  }

  add_text_at_cursor_position(text: string, chars_to_remove_before = 0) {
    const target_state = this.active_instructions_state
    const current_instructions = this.current_instructions

    const { new_text, new_caret_position } = insert_text_at_caret(
      current_instructions,
      text,
      this.caret_position,
      chars_to_remove_before
    )

    target_state.instructions[target_state.active_index] = new_text
    this.caret_position = new_caret_position

    this.send_message({
      command: 'INSTRUCTIONS',
      ask_about_context: this.ask_about_context_instructions,
      edit_files: this.edit_files_instructions,
      caret_position: this.caret_position
    })
    this.send_token_count()
  }
}
