import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { WorkspaceContext } from '@/context/workspace-context'
import { t } from '@/i18n'
import {
  LAST_SELECTED_WORKSPACE_IN_AGENTIC_SEARCH_STATE_KEY,
  LAST_USED_AGENTIC_SEARCH_AGENT_STATE_KEY,
  LAST_AGENTIC_SEARCH_QUERY_STATE_KEY,
  LAST_AGENTIC_SEARCH_ADDITIONAL_INSTRUCTIONS_STATE_KEY
} from '@/constants/state-keys'
import { extract_paths_from_bullet_list } from '@/utils/extract-paths-from-bullet-list'
import { get_all_workspace_files } from '@/context/helpers/get-all-workspace-files'
import { show_search_results_quick_pick } from '@/features/search-files/utils/show-search-results-quick-pick'
import { prompt_for_search_term } from './utils/prompt-for-search-term'
import { prompt_for_additional_instructions } from './utils/prompt-for-additional-instructions'
import { prompt_for_workspace } from './utils/prompt-for-workspace'
import { build_agent_prompt } from './utils/build-agent-prompt'
import { replace_symbols } from '@/views/prompt/backend/utils/symbols/replace-symbols'
import { search_files } from '@/features/search-files'
import { WebSocketManager } from '@/services/websocket-manager'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { Logger } from '@shared/utils/logger'
import {
  invoke_agentic_cli,
  show_agentic_cli_output_channel
} from '@/utils/agentic-cli-invocation'
import {
  create_checkpoint,
  delete_checkpoint,
  restore_checkpoint
} from '@/features/checkpoints/actions'
import {
  get_checkpoint_path,
  load_checkpoints_metadata,
  save_checkpoints_metadata
} from '@/features/checkpoints/utils'
import { Checkpoint } from '@/features/checkpoints/types'
import { has_workspace_snapshot_changed } from '@/utils/workspace-snapshot'

export const agentic_search = async (params: {
  workspace_context: WorkspaceContext
  extension_context: vscode.ExtensionContext
  websocket_manager: WebSocketManager
  prompt_view_provider: PromptViewProvider
  query: string
  current_instructions: string
  completed_tasks?: string[]
  skip_prompt_if_not_empty?: boolean
  skip_additional_instructions_prompt?: boolean
  skip_results_confirmation?: boolean
  folder_path?: string
  abort_signal?: AbortSignal
  show_back_button?: boolean
  on_add_invocation_available?: (
    add_invocation: (() => void) | undefined
  ) => void
}): Promise<
  | {
      selected_paths: string[]
      matched_paths: string[]
      title: string
    }
  | undefined
  | 'back'
> => {
  if (!vscode.workspace.isTrusted) {
    vscode.window.showWarningMessage(t('common.error.workspace-not-trusted'))
    return undefined
  }

  const roots = params.workspace_context.get_workspace_roots()

  if (roots.length === 0) {
    return undefined
  }

  let query = params.query
  let first_run = true

  if (!query) {
    const last_state = params.extension_context.workspaceState.get<{
      instructions: string
      query: string
    }>(LAST_AGENTIC_SEARCH_QUERY_STATE_KEY)
    if (last_state?.query) {
      query = last_state.query
    }
  }

  const has_workspace_step = !params.folder_path && roots.length > 1
  let selected_root: string | undefined =
    params.folder_path ?? (roots.length === 1 ? roots[0] : undefined)

  while (true) {
    if (params.abort_signal?.aborted) {
      return undefined
    }

    if (!selected_root) {
      const last_selected_root =
        params.extension_context.workspaceState.get<string>(
          LAST_SELECTED_WORKSPACE_IN_AGENTIC_SEARCH_STATE_KEY
        )

      const workspace_result = await prompt_for_workspace({
        workspace_context: params.workspace_context,
        roots,
        last_selected_root,
        show_back_button: params.show_back_button,
        abort_signal: params.abort_signal
      })

      if (workspace_result === 'back') {
        return 'back'
      }

      if (!workspace_result) {
        return undefined
      }

      selected_root = workspace_result
      await params.extension_context.workspaceState.update(
        LAST_SELECTED_WORKSPACE_IN_AGENTIC_SEARCH_STATE_KEY,
        selected_root
      )
    }

    let current_query = query
    let additional_instructions = ''
    let go_back_to_workspace = false
    let skipped_prompt = false

    while (true) {
      if (params.abort_signal?.aborted) {
        return undefined
      }

      if (first_run && params.skip_prompt_if_not_empty && query.trim() !== '') {
        if (params.skip_additional_instructions_prompt) {
          current_query = query.trim()
          skipped_prompt = true
          break
        }

        const last_additional =
          params.extension_context.workspaceState.get<string>(
            LAST_AGENTIC_SEARCH_ADDITIONAL_INSTRUCTIONS_STATE_KEY
          ) || ''
        const additional_instructions_result =
          await prompt_for_additional_instructions({
            show_back_button: has_workspace_step || params.show_back_button,
            initial_value: last_additional,
            abort_signal: params.abort_signal,
            on_change: (value) => {
              params.extension_context.workspaceState.update(
                LAST_AGENTIC_SEARCH_ADDITIONAL_INSTRUCTIONS_STATE_KEY,
                value
              )
            }
          })

        if (additional_instructions_result.back) {
          if (has_workspace_step) {
            go_back_to_workspace = true
            break
          }
          return 'back'
        }

        if (additional_instructions_result.value === undefined) {
          return undefined
        }

        current_query = query.trim()
        additional_instructions = additional_instructions_result.value.trim()
      } else {
        const query_result = await prompt_for_search_term(query, {
          show_back_button: has_workspace_step || params.show_back_button,
          abort_signal: params.abort_signal,
          on_change: (value) => {
            query = value
            if (!params.skip_prompt_if_not_empty) {
              params.extension_context.workspaceState.update(
                LAST_AGENTIC_SEARCH_QUERY_STATE_KEY,
                {
                  instructions: params.current_instructions,
                  query: value
                }
              )
            }
          }
        })

        if (query_result.back) {
          if (has_workspace_step) {
            go_back_to_workspace = true
            break
          }
          return 'back'
        }

        if (query_result.value === undefined) {
          return undefined
        }

        query = query_result.value
        current_query = query
      }

      if (current_query.trim() === '') {
        continue
      }

      break
    }

    if (go_back_to_workspace) {
      selected_root = undefined
      continue
    }

    if (!params.skip_prompt_if_not_empty) {
      await params.extension_context.workspaceState.update(
        LAST_AGENTIC_SEARCH_QUERY_STATE_KEY,
        {
          instructions: params.current_instructions,
          query
        }
      )
    }

    const config = vscode.workspace.getConfiguration('codeWebChat')
    const default_invocation_count = config.inspect<number>(
      'agenticSearchInvocationCount'
    )!.defaultValue!
    const invocation_count =
      config.get<number>('agenticSearchInvocationCount') ??
      default_invocation_count

    let snapshot_checkpoint: Checkpoint | undefined

    let result: any
    try {
      result = await invoke_agentic_cli({
        workspace_context: params.workspace_context,
        extension_context: params.extension_context,
        notification_title: t('feature.agentic-search.title.agentic-search'),
        execution_mode: 'headless',
        agent_state_key: LAST_USED_AGENTIC_SEARCH_AGENT_STATE_KEY,
        last_selected_workspace_state_key:
          LAST_SELECTED_WORKSPACE_IN_AGENTIC_SEARCH_STATE_KEY,
        default_agent_key: 'isDefaultForAgenticSearch',
        show_back_button:
          !skipped_prompt || has_workspace_step || params.show_back_button,
        invocation_count,
        allow_adding_invocations: true,
        on_add_invocation_available: params.on_add_invocation_available,
        target_folder: selected_root,
        abort_signal: params.abort_signal,
        build_prompt: async () => {
          if (params.abort_signal?.aborted) {
            return undefined
          }

          const instructions_to_process = [
            current_query,
            additional_instructions
          ]
          if (params.completed_tasks) {
            instructions_to_process.push(...params.completed_tasks)
          }

          const { instructions: processed_queries, skill_definitions } =
            await replace_symbols({
              instructions: instructions_to_process,
              extension_context: params.extension_context,
              workspace_context: params.workspace_context,
              image_as_paths: true
            })

          const processed_query = processed_queries[0]
          const processed_additional_instructions = processed_queries[1]
          const processed_completed_tasks = processed_queries.slice(2)

          const final_query = skill_definitions
            ? `${processed_query}\n\n${skill_definitions}`
            : processed_query

          let resolve_progress: (() => void) | undefined
          let is_checkpoint_done = false
          const progress_timer = setTimeout(() => {
            if (is_checkpoint_done) return
            vscode.window.withProgress(
              {
                location: vscode.ProgressLocation.Notification,
                title: t('feature.agentic-search.title.agentic-search'),
                cancellable: false
              },
              (progress) => {
                progress.report({
                  message: t('feature.agentic-search.progress.preparing')
                })
                if (is_checkpoint_done) {
                  return Promise.resolve()
                }
                return new Promise<void>((resolve) => {
                  resolve_progress = resolve
                })
              }
            )
          }, 2000)

          try {
            snapshot_checkpoint = await create_checkpoint({
              workspace_context: params.workspace_context,
              extension_context: params.extension_context,
              prompt_view_provider: params.prompt_view_provider,
              trigger: 'before-agentic-search',
              hide_notification: true
            })
          } finally {
            is_checkpoint_done = true
            clearTimeout(progress_timer)
            resolve_progress?.()
          }

          return build_agent_prompt(
            final_query,
            processed_completed_tasks,
            processed_additional_instructions
          )
        }
      })
    } finally {
      if (snapshot_checkpoint) {
        let can_delete_snapshot = false
        try {
          const checkpoint_dir_path = get_checkpoint_path({
            timestamp: snapshot_checkpoint.timestamp,
            extension_context: params.extension_context
          })
          const has_changed = await has_workspace_snapshot_changed({
            source_dir_path: checkpoint_dir_path,
            snapshot_data: {
              uses_git: snapshot_checkpoint.uses_git ?? false,
              git_data: snapshot_checkpoint.git_data
            }
          })

          can_delete_snapshot =
            !has_changed ||
            (await restore_checkpoint({
              checkpoint: snapshot_checkpoint,
              workspace_context: params.workspace_context,
              extension_context: params.extension_context,
              prompt_view_provider: params.prompt_view_provider,
              options: { skip_confirmation: true, hide_notification: true }
            }))
        } catch (err) {
          Logger.error({
            function_name: 'agentic_search',
            message: 'Failed to restore snapshot',
            data: err
          })
        } finally {
          if (can_delete_snapshot) {
            try {
              await delete_checkpoint({
                extension_context: params.extension_context,
                checkpoint_to_delete: snapshot_checkpoint,
                prompt_view_provider: params.prompt_view_provider
              })
            } catch {
              // Ignore
            }
          } else {
            try {
              const checkpoints = await load_checkpoints_metadata(
                params.extension_context
              )
              const updated_checkpoints = checkpoints.map((c) =>
                c.timestamp === snapshot_checkpoint!.timestamp
                  ? { ...c, trigger: 'manual' as const }
                  : c
              )
              await save_checkpoints_metadata({
                extension_context: params.extension_context,
                checkpoints: updated_checkpoints
              })
            } catch (err) {
              Logger.error({
                function_name: 'agentic_search',
                message: 'Failed to preserve snapshot checkpoint',
                data: err
              })
            }
          }
        }
      }
    }

    if (result === 'back') {
      if (skipped_prompt) {
        if (has_workspace_step) {
          selected_root = undefined
          continue
        }
        return 'back'
      }
      continue
    }

    if (!result) {
      return undefined
    }

    first_run = false

    const { agent_output } = result

    if (agent_output.trim() === '') {
      vscode.window.showInformationMessage(
        t('common.info.no-items-found', { items: 'files' })
      )
      show_agentic_cli_output_channel()
      continue
    }

    let workspace_files: string[] = []

    if (params.folder_path) {
      const files_in_root = await params.workspace_context.find_all_files(
        selected_root!
      )

      workspace_files = files_in_root.map((f) =>
        path.relative(selected_root!, f).replace(/\\/g, '/')
      )
    } else {
      const all_workspace_files = await get_all_workspace_files({
        workspace_context: params.workspace_context
      })

      workspace_files = all_workspace_files

      if (roots.length > 1 && selected_root) {
        const workspace_name =
          params.workspace_context.get_workspace_name(selected_root)
        const prefix = `${workspace_name}/`
        const root_files = workspace_files.filter((f) => f.startsWith(prefix))
        workspace_files = root_files.map((f) => f.substring(prefix.length))
      }
    }

    const valid_paths = extract_paths_from_bullet_list({
      text: agent_output,
      workspace_files
    })

    const absolute_paths = Array.from(
      new Set(valid_paths.map((p) => path.join(selected_root!, p)))
    ).filter((p) => fs.existsSync(p))

    if (absolute_paths.length === 0) {
      vscode.window.showInformationMessage(
        t('common.info.no-items-found', { items: 'files' })
      )
      show_agentic_cli_output_channel()
      continue
    }

    if (params.abort_signal?.aborted) {
      return undefined
    }

    if (params.skip_results_confirmation) {
      return {
        selected_paths: absolute_paths,
        matched_paths: absolute_paths,
        title: t('views.prompt.handlers.handle-agentic-search.results')
      }
    }

    let final_decision:
      | {
          selected_paths: string[]
          matched_paths: string[]
          title: string
        }
      | undefined

    let restored_selected_paths: string[] | undefined = undefined
    let go_back_to_query = false

    while (true) {
      if (params.abort_signal?.aborted) {
        return undefined
      }

      const selected_items = await show_search_results_quick_pick({
        matched_items: absolute_paths.map((path) => ({ path })),
        unmatched_selected_paths: [],
        workspace_context: params.workspace_context,
        title: t('views.prompt.handlers.handle-agentic-search.results'),
        show_back_button: true,
        restored_selected_paths,
        abort_signal: params.abort_signal
      })

      if (selected_items === 'back') {
        go_back_to_query = true
        break
      }

      if (!selected_items || selected_items === 'cancel') {
        return undefined
      }

      if ('action' in selected_items) {
        const sub_search_result = await search_files({
          get_files: async () => selected_items.matched_paths,
          workspace_context: params.workspace_context,
          extension_context: params.extension_context,
          websocket_manager: params.websocket_manager,
          show_back_button: true,
          is_sub_search: true,
          abort_signal: params.abort_signal
        })

        if (sub_search_result === 'back') {
          restored_selected_paths = selected_items.selected_paths
          continue
        }

        if (!sub_search_result) {
          return undefined
        }

        final_decision = sub_search_result
        break
      }

      final_decision = selected_items
      break
    }

    if (go_back_to_query) {
      continue
    }

    if (final_decision) {
      return final_decision
    }
  }
}
