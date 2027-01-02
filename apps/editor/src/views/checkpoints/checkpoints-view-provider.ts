import * as vscode from 'vscode'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import { LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY } from '@/constants/state-keys'
import type {
  Checkpoint,
  VisibleCheckpointTrigger
} from '@/features/checkpoints/types'
import {
  ActiveDeleteOperation,
  clear_all_checkpoints,
  delete_checkpoint_with_undo,
  get_checkpoints,
  prompt_for_checkpoint_description,
  restore_checkpoint,
  set_checkpoint_icon,
  update_checkpoint_description
} from '@/features/checkpoints/actions'
import { on_did_change_checkpoints } from '@/features/checkpoints/utils/checkpoints-metadata'
import { find_adjacent_checkpoint } from '@/commands/restore-checkpoint-commands'
import { WorkspaceContext } from '@/context/workspace-context'
import { PromptViewProvider } from '@/views/prompt/backend/prompt-view-provider'
import { has_git_repository } from '@/utils/git-utils'
import { simplify_prompt_symbols } from '@shared/utils/simplify-prompt-symbols'
import { get_code_review_promise_resolve } from '@/features/apply-response/utils/code-review'
import { t } from '@/i18n'

dayjs.extend(relativeTime)

export class CheckpointItem extends vscode.TreeItem {
  constructor(
    public readonly checkpoint: Checkpoint & {
      trigger: VisibleCheckpointTrigger
    },
    is_last_restored: boolean
  ) {
    const trigger_label = t(`feature.checkpoints.trigger.${checkpoint.trigger}`)
    const simplified_description = checkpoint.description
      ? simplify_prompt_symbols({ prompt: checkpoint.description }).trim()
      : undefined
    const relative_time = dayjs(checkpoint.timestamp).fromNow()
    const is_bare_counter =
      !!simplified_description && /^\(\d+\)$/.test(simplified_description)

    let label: string
    let description: string | undefined

    if (simplified_description && !is_bare_counter) {
      label = trigger_label
      description = simplified_description
    } else if (simplified_description && is_bare_counter) {
      label = `${trigger_label} ${simplified_description}`
      description = undefined
    } else {
      label = trigger_label
      description = undefined
    }

    super(label, vscode.TreeItemCollapsibleState.None)

    this.id = checkpoint.timestamp.toString()
    this.description = description

    const icon = checkpoint.icon ?? 'default'

    if (icon === 'star') {
      this.iconPath = new vscode.ThemeIcon(
        is_last_restored ? 'star-full' : 'star-empty'
      )
    } else if (icon === 'heart') {
      this.iconPath = new vscode.ThemeIcon(
        is_last_restored ? 'heart-filled' : 'heart'
      )
    } else {
      this.iconPath = new vscode.ThemeIcon(
        is_last_restored ? 'circle-large-filled' : 'circle-large'
      )
    }

    const tooltip = new vscode.MarkdownString()
    tooltip.appendMarkdown(`**${trigger_label}**`)
    if (icon === 'star') {
      tooltip.appendMarkdown(` $(star-full)`)
    } else if (icon === 'heart') {
      tooltip.appendMarkdown(` $(heart-filled)`)
    }
    if (simplified_description) {
      tooltip.appendMarkdown(`\n\n${simplified_description}`)
    }
    tooltip.appendMarkdown(
      `\n\n${new Date(checkpoint.timestamp).toLocaleString()} (${relative_time})`
    )
    tooltip.supportThemeIcons = true
    this.tooltip = tooltip

    const icon_suffix =
      icon === 'star' ? 'Star' : icon === 'heart' ? 'Heart' : ''
    this.contextValue =
      checkpoint.trigger === 'manual'
        ? `checkpointManual${icon_suffix}`
        : `checkpoint${icon_suffix}`

    this.command = {
      command: 'codeWebChat.checkpointsView.restoreCheckpoint',
      title: trigger_label,
      arguments: [checkpoint]
    }
  }
}

export class CheckpointsViewProvider
  implements vscode.TreeDataProvider<CheckpointItem>, vscode.Disposable
{
  private _on_did_change_tree_data = new vscode.EventEmitter<
    CheckpointItem | undefined | null | void
  >()
  readonly onDidChangeTreeData = this._on_did_change_tree_data.event

  private _tree_view?: vscode.TreeView<CheckpointItem>
  private _disposables: vscode.Disposable[] = []
  private _refresh_interval?: NodeJS.Timeout
  private _has_checkpoints?: boolean
  private _can_restore_older?: boolean
  private _can_restore_newer?: boolean
  private _older_is_latest?: boolean
  private _newer_is_latest?: boolean

  constructor(private readonly _extension_context: vscode.ExtensionContext) {
    this._disposables.push(
      on_did_change_checkpoints(() => {
        this.refresh()
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.refresh()
      })
    )
  }

  public set_tree_view(tree_view: vscode.TreeView<CheckpointItem>) {
    this._tree_view = tree_view
    this._disposables.push(
      tree_view.onDidChangeVisibility((e) => {
        if (e.visible) {
          this.refresh()
          this._start_refresh_interval()
        } else {
          this._stop_refresh_interval()
        }
      })
    )

    if (tree_view.visible) {
      this._start_refresh_interval()
    }
  }

  private _start_refresh_interval() {
    this._stop_refresh_interval()
    this._refresh_interval = setInterval(() => {
      this.refresh()
    }, 60 * 1000)
  }

  private _stop_refresh_interval() {
    if (this._refresh_interval) {
      clearInterval(this._refresh_interval)
      this._refresh_interval = undefined
    }
  }

  private _set_toolbar_context(params: {
    has_checkpoints: boolean
    can_restore_older: boolean
    can_restore_newer: boolean
    older_is_latest?: boolean
    newer_is_latest?: boolean
  }) {
    if (this._has_checkpoints !== params.has_checkpoints) {
      this._has_checkpoints = params.has_checkpoints
      vscode.commands.executeCommand(
        'setContext',
        'codeWebChat.checkpointsView.hasCheckpoints',
        params.has_checkpoints
      )
    }
    if (this._can_restore_older !== params.can_restore_older) {
      this._can_restore_older = params.can_restore_older
      vscode.commands.executeCommand(
        'setContext',
        'codeWebChat.checkpointsView.canRestoreOlder',
        params.can_restore_older
      )
    }
    if (this._can_restore_newer !== params.can_restore_newer) {
      this._can_restore_newer = params.can_restore_newer
      vscode.commands.executeCommand(
        'setContext',
        'codeWebChat.checkpointsView.canRestoreNewer',
        params.can_restore_newer
      )
    }
    const older_is_latest = !!params.older_is_latest
    if (this._older_is_latest !== older_is_latest) {
      this._older_is_latest = older_is_latest
      vscode.commands.executeCommand(
        'setContext',
        'codeWebChat.checkpointsView.olderIsLatest',
        older_is_latest
      )
    }
    const newer_is_latest = !!params.newer_is_latest
    if (this._newer_is_latest !== newer_is_latest) {
      this._newer_is_latest = newer_is_latest
      vscode.commands.executeCommand(
        'setContext',
        'codeWebChat.checkpointsView.newerIsLatest',
        newer_is_latest
      )
    }
  }

  public refresh() {
    this._on_did_change_tree_data.fire()
  }

  getTreeItem(element: CheckpointItem): vscode.TreeItem {
    return element
  }

  async getChildren(element?: CheckpointItem): Promise<CheckpointItem[]> {
    if (element) {
      return []
    }

    const workspace_folders = vscode.workspace.workspaceFolders
    if (!workspace_folders || workspace_folders.length === 0) {
      this._set_toolbar_context({
        has_checkpoints: false,
        can_restore_older: false,
        can_restore_newer: false
      })
      if (this._tree_view) {
        this._tree_view.message = t(
          'feature.checkpoints.error.checkpoints-only-in-workspace'
        )
      }
      return []
    }

    if (!(await has_git_repository(workspace_folders))) {
      this._set_toolbar_context({
        has_checkpoints: false,
        can_restore_older: false,
        can_restore_newer: false
      })
      if (this._tree_view) {
        this._tree_view.message = t(
          'feature.checkpoints.error.checkpoints-require-git'
        )
      }
      return []
    }

    const checkpoints = await get_checkpoints(this._extension_context)

    const visible_checkpoints = checkpoints
      .filter(
        (c): c is Checkpoint & { trigger: VisibleCheckpointTrigger } =>
          c.trigger !== 'before-agentic-search' &&
          c.trigger !== 'before-code-reviewed'
      )
      .sort((a, b) => b.timestamp - a.timestamp)

    if (visible_checkpoints.length === 0) {
      this._set_toolbar_context({
        has_checkpoints: false,
        can_restore_older: false,
        can_restore_newer: false
      })
      if (this._tree_view) {
        this._tree_view.message = t('feature.checkpoints.empty')
      }
      return []
    }

    if (this._tree_view) {
      this._tree_view.message = undefined
    }

    const last_restored_timestamp =
      this._extension_context.workspaceState.get<number>(
        LAST_RESTORED_CHECKPOINT_TIMESTAMP_STATE_KEY
      )

    const older_target = find_adjacent_checkpoint({
      checkpoints: visible_checkpoints,
      last_restored_timestamp,
      direction: 'older'
    })
    const newer_target = find_adjacent_checkpoint({
      checkpoints: visible_checkpoints,
      last_restored_timestamp,
      direction: 'newer'
    })

    this._set_toolbar_context({
      has_checkpoints: true,
      can_restore_older: Boolean(older_target),
      can_restore_newer: Boolean(newer_target),
      older_is_latest: older_target === visible_checkpoints[0],
      newer_is_latest: newer_target === visible_checkpoints[0]
    })

    return visible_checkpoints.map(
      (checkpoint) =>
        new CheckpointItem(
          checkpoint,
          last_restored_timestamp === checkpoint.timestamp
        )
    )
  }

  dispose() {
    this._stop_refresh_interval()
    this._on_did_change_tree_data.dispose()
    for (const d of this._disposables) {
      d.dispose()
    }
  }
}

export const register_checkpoints_view_commands = (params: {
  extension_context: vscode.ExtensionContext
  workspace_context: WorkspaceContext
  prompt_view_provider: PromptViewProvider
}): vscode.Disposable[] => {
  let active_delete_operation: ActiveDeleteOperation | null = null

  const extract_checkpoint = (
    arg: CheckpointItem | Checkpoint | undefined
  ): Checkpoint | undefined => {
    if (!arg) return undefined
    if (arg instanceof CheckpointItem) return arg.checkpoint
    if ('timestamp' in arg && 'trigger' in arg) return arg
    return undefined
  }

  const ensure_workspace_has_git = async (): Promise<boolean> => {
    if (
      !vscode.workspace.workspaceFolders ||
      vscode.workspace.workspaceFolders.length === 0
    ) {
      vscode.window.showErrorMessage(
        t('feature.checkpoints.error.checkpoints-only-in-workspace')
      )
      return false
    }

    if (!(await has_git_repository(vscode.workspace.workspaceFolders))) {
      vscode.window.showErrorMessage(
        t('feature.checkpoints.error.checkpoints-require-git')
      )
      return false
    }

    return true
  }

  return [
    vscode.commands.registerCommand(
      'codeWebChat.checkpointsView.restoreCheckpoint',
      async (arg?: CheckpointItem | Checkpoint) => {
        if (!(await ensure_workspace_has_git())) return

        const checkpoint = extract_checkpoint(arg)
        if (!checkpoint) return

        await restore_checkpoint({
          checkpoint,
          workspace_context: params.workspace_context,
          extension_context: params.extension_context,
          prompt_view_provider: params.prompt_view_provider
        })
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.checkpointsView.setDefaultIcon',
      async (arg?: CheckpointItem | Checkpoint) => {
        const checkpoint = extract_checkpoint(arg)
        if (!checkpoint) return

        await set_checkpoint_icon({
          extension_context: params.extension_context,
          timestamp: checkpoint.timestamp,
          icon: 'default'
        })
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.checkpointsView.setStarIcon',
      async (arg?: CheckpointItem | Checkpoint) => {
        const checkpoint = extract_checkpoint(arg)
        if (!checkpoint) return

        await set_checkpoint_icon({
          extension_context: params.extension_context,
          timestamp: checkpoint.timestamp,
          icon: 'star'
        })
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.checkpointsView.setHeartIcon',
      async (arg?: CheckpointItem | Checkpoint) => {
        const checkpoint = extract_checkpoint(arg)
        if (!checkpoint) return

        await set_checkpoint_icon({
          extension_context: params.extension_context,
          timestamp: checkpoint.timestamp,
          icon: 'heart'
        })
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.checkpointsView.editDescription',
      async (arg?: CheckpointItem | Checkpoint) => {
        const checkpoint = extract_checkpoint(arg)
        if (!checkpoint) return

        const new_description = await prompt_for_checkpoint_description({
          initial_value: checkpoint.description || ''
        })

        if (new_description !== undefined) {
          await update_checkpoint_description({
            extension_context: params.extension_context,
            timestamp: checkpoint.timestamp,
            description: new_description
          })
        }
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.checkpointsView.deleteCheckpoint',
      async (arg?: CheckpointItem | Checkpoint) => {
        const checkpoint = extract_checkpoint(arg)
        if (!checkpoint) return

        await delete_checkpoint_with_undo({
          extension_context: params.extension_context,
          checkpoint,
          get_active_operation: () => active_delete_operation,
          set_active_operation: (op) => (active_delete_operation = op)
        })
      }
    ),
    vscode.commands.registerCommand(
      'codeWebChat.checkpointsView.clearAll',
      async () => {
        if (get_code_review_promise_resolve()) {
          vscode.window.showInformationMessage(
            t('feature.checkpoints.disabled-during-code-review')
          )
          return
        }

        if (!(await ensure_workspace_has_git())) return

        const checkpoints = await get_checkpoints(params.extension_context)

        if (checkpoints.length === 0) {
          vscode.window.showInformationMessage(
            t('feature.checkpoints.info.nothing-to-delete')
          )
          return
        }

        const confirmation = await vscode.window.showWarningMessage(
          t('feature.checkpoints.warning.confirm-clear-all'),
          { modal: true },
          t('feature.checkpoints.clear-all-button')
        )

        if (confirmation === t('feature.checkpoints.clear-all-button')) {
          active_delete_operation = null
          await clear_all_checkpoints(params.extension_context)
          vscode.window.showInformationMessage(
            t('feature.checkpoints.info.all-cleared')
          )
        }
      }
    )
  ]
}
