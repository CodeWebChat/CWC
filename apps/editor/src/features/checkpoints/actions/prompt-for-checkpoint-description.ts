import * as vscode from 'vscode'
import { t } from '@/i18n'

export const prompt_for_checkpoint_description = async (params: {
  initial_value: string
}): Promise<string | undefined> => {
  return new Promise<string | undefined>((resolve) => {
    const input_box = vscode.window.createInputBox()
    input_box.title = t('feature.checkpoints.description.title')
    input_box.prompt = t('feature.checkpoints.description.prompt')
    input_box.placeholder = t('feature.checkpoints.description.placeholder')
    input_box.value = params.initial_value

    const accept_button: vscode.QuickInputButton = {
      iconPath: new vscode.ThemeIcon('check'),
      tooltip: t('common.accept')
    }

    const close_button: vscode.QuickInputButton = {
      iconPath: new vscode.ThemeIcon('close'),
      tooltip: t('common.close')
    }

    input_box.buttons = [accept_button, close_button]

    let is_resolved = false
    const disposables: vscode.Disposable[] = []

    disposables.push(
      input_box.onDidTriggerButton((button) => {
        if (button === accept_button) {
          is_resolved = true
          resolve(input_box.value)
          input_box.hide()
        } else if (button === close_button) {
          is_resolved = true
          resolve(undefined)
          input_box.hide()
        }
      }),
      input_box.onDidAccept(() => {
        is_resolved = true
        resolve(input_box.value)
        input_box.hide()
      }),
      input_box.onDidHide(() => {
        if (!is_resolved) {
          resolve(undefined)
        }
        disposables.forEach((d) => d.dispose())
        input_box.dispose()
      })
    )

    input_box.show()
  })
}
