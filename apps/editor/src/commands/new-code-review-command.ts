import * as vscode from 'vscode'
import * as path from 'path'
import { execFile } from 'child_process'
import { apply_response } from '@/features/apply-response/apply-response'
import { get_code_review_promise_resolve } from '@/features/apply-response/utils/code-review'
import { Logger } from '@shared/utils/logger'
import { t } from '@/i18n'

const MAX_BUFFER_BYTES = 50 * 1024 * 1024

const exec_git = (args: string[], cwd: string): Promise<string> => {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: MAX_BUFFER_BYTES
      },
      (error, stdout) => {
        if (error) {
          reject(error)
        } else {
          resolve(stdout.toString())
        }
      }
    )
  })
}

const get_folder_git_baseline = async (
  folder: vscode.WorkspaceFolder
): Promise<{ repo_root: string; is_clean: boolean } | null> => {
  const cwd = folder.uri.fsPath

  let toplevel: string
  try {
    toplevel = (await exec_git(['rev-parse', '--show-toplevel'], cwd)).trim()
  } catch {
    return null
  }

  if (!toplevel) {
    return null
  }

  const status_output = await exec_git(
    ['status', '--porcelain', '--untracked-files=normal', '--', '.'],
    cwd
  )

  return {
    repo_root: path.resolve(toplevel),
    is_clean: status_output.length === 0
  }
}

let is_preparing_code_review = false

export const new_code_review_command = (): vscode.Disposable => {
  return vscode.commands.registerCommand(
    'codeWebChat.newCodeReview',
    async () => {
      if (is_preparing_code_review || get_code_review_promise_resolve()) {
        vscode.window.showInformationMessage(
          t('command.code-review-command.disabled-during-code-review')
        )
        return
      }

      is_preparing_code_review = true
      try {
        const workspace_folders = vscode.workspace.workspaceFolders
        if (!workspace_folders || workspace_folders.length === 0) {
          vscode.window.showErrorMessage(
            t('command.apply-response-command.error.no-workspace-folder')
          )
          return
        }

        try {
          if (vscode.workspace.textDocuments.some((doc) => doc.isDirty)) {
            await vscode.workspace.saveAll()
          }

          const folder_baselines = await Promise.all(
            workspace_folders.map(get_folder_git_baseline)
          )

          const git_repo_roots = new Map<string, string>()
          let is_git_clean = true

          for (let i = 0; i < workspace_folders.length; i++) {
            const baseline = folder_baselines[i]
            if (!baseline) continue

            git_repo_roots.set(
              workspace_folders[i].uri.fsPath,
              baseline.repo_root
            )
            if (!baseline.is_clean) {
              is_git_clean = false
            }
          }

          if (git_repo_roots.size === 0) {
            vscode.window.showWarningMessage(
              t('common.warning.no-git-repository-found')
            )
            return
          }

          await apply_response({
            response: '',
            original_states: [],
            is_from_code_review_command: true,
            precomputed_git_baseline: {
              repo_roots: git_repo_roots,
              is_clean: is_git_clean
            }
          })
        } catch (error) {
          Logger.error({
            function_name: 'new_code_review_command',
            message: 'Failed to start code review',
            data: error
          })
          vscode.window.showErrorMessage(
            t('command.code-review-command.error.failed', {
              error: error instanceof Error ? error.message : String(error)
            })
          )
        }
      } finally {
        is_preparing_code_review = false
      }
    }
  )
}
