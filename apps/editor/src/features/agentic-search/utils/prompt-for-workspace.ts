import * as vscode from 'vscode'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import { t } from '@/i18n'

export const prompt_for_workspace = async (params: {
  workspace_provider: WorkspaceProvider
  roots: string[]
  last_selected_root?: string
  show_back_button?: boolean
  abort_signal?: AbortSignal
}): Promise<string | undefined | 'back'> => {
  if (params.abort_signal?.aborted) {
    return undefined
  }

  const picks = params.roots.map((root) => ({
    label: params.workspace_provider.get_workspace_name(root),
    description: root,
    root
  }))

  const active_item =
    picks.find((p) => p.root === params.last_selected_root) || picks[0]

  const close_button: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('close'),
    tooltip: t('common.close')
  }

  const quick_pick = vscode.window.createQuickPick<
    vscode.QuickPickItem & { root: string }
  >()
  quick_pick.items = picks
  if (active_item) {
    quick_pick.activeItems = [active_item]
  }
  quick_pick.title = t('utils.agentic-cli-invocation.agent.select-workspace')
  quick_pick.placeholder = t(
    'utils.agentic-cli-invocation.agent.select-workspace-placeholder'
  )
  quick_pick.buttons = params.show_back_button
    ? [vscode.QuickInputButtons.Back, close_button]
    : [close_button]
  quick_pick.ignoreFocusOut = true

  return new Promise<string | undefined | 'back'>((resolve) => {
    let is_resolved = false

    const abort_handler = () => {
      if (!is_resolved) {
        is_resolved = true
        resolve(undefined)
        quick_pick.hide()
      }
    }

    if (params.abort_signal) {
      params.abort_signal.addEventListener('abort', abort_handler)
    }

    const disposables: vscode.Disposable[] = []

    disposables.push(
      quick_pick.onDidTriggerButton((button) => {
        if (button === vscode.QuickInputButtons.Back) {
          is_resolved = true
          resolve('back')
          quick_pick.hide()
        } else if (button === close_button) {
          is_resolved = true
          resolve(undefined)
          quick_pick.hide()
        }
      }),
      quick_pick.onDidAccept(() => {
        const selected = quick_pick.selectedItems[0]
        if (selected) {
          is_resolved = true
          resolve(selected.root)
          quick_pick.hide()
        }
      }),
      quick_pick.onDidHide(() => {
        if (!is_resolved) {
          resolve(undefined)
        }
        if (params.abort_signal) {
          params.abort_signal.removeEventListener('abort', abort_handler)
        }
        disposables.forEach((d) => d.dispose())
        quick_pick.dispose()
      })
    )

    quick_pick.show()
  })
}
