import * as path from 'path'
import * as vscode from 'vscode'
import { execFile } from 'child_process'
import { Logger } from '@shared/utils/logger'
import { t } from '@/i18n'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'
import { create_safe_path } from '@/utils/path-sanitizer'
import { uri_exists } from './uri-exists'
import { remove_directory_if_empty } from './remove-directory-if-empty'
import { relocate_file } from './relocate-file'
import { close_file_tabs } from './close-file-tabs'
import { ensure_directory_exists } from './ensure-directory'
import { get_error_message } from '@/utils/get-error-message'
import {
  get_workspace_map_and_default,
  resolve_workspace_root
} from '../workspace'

const MAX_FILES_PER_BATCH = 100
const MAX_BATCH_ARG_BYTES = 16 * 1024

const exec_git = (args: string[], cwd: string): Promise<void> => {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd }, (error) => {
      if (error) {
        reject(error)
      } else {
        resolve()
      }
    })
  })
}

const batch_paths = (paths: string[]): string[][] => {
  const batches: string[][] = []
  let current: string[] = []
  let current_bytes = 0

  for (const p of paths) {
    const bytes = Buffer.byteLength(p, 'utf8') + 1
    if (
      current.length > 0 &&
      (current.length >= MAX_FILES_PER_BATCH ||
        current_bytes + bytes > MAX_BATCH_ARG_BYTES)
    ) {
      batches.push(current)
      current = []
      current_bytes = 0
    }
    current.push(p)
    current_bytes += bytes
  }

  if (current.length > 0) {
    batches.push(current)
  }

  return batches
}

const has_head_commit = async (cwd: string): Promise<boolean> => {
  try {
    await exec_git(['rev-parse', '--verify', 'HEAD'], cwd)
    return true
  } catch {
    return false
  }
}

const unstage_paths_by_workspace = async (
  paths_by_workspace: Map<string, Set<string>>
): Promise<void> => {
  for (const [workspace_root, rel_paths_set] of paths_by_workspace.entries()) {
    const has_head = await has_head_commit(workspace_root)
    const batches = batch_paths(Array.from(rel_paths_set))
    for (const batch of batches) {
      if (has_head) {
        await exec_git(
          ['--literal-pathspecs', 'reset', '-q', 'HEAD', '--', ...batch],
          workspace_root
        ).catch((err) => {
          Logger.warn({
            function_name: 'unstage_paths_by_workspace',
            message: 'Failed to unstage files',
            data: { error: err, workspace_root }
          })
        })
      } else {
        await exec_git(
          [
            '--literal-pathspecs',
            'rm',
            '--cached',
            '--force',
            '--ignore-unmatch',
            '--',
            ...batch
          ],
          workspace_root
        ).catch(() => {})
      }
    }
  }
}

export const undo_files = async (params: {
  original_states: OriginalFileState[]
}): Promise<boolean> => {
  Logger.info({
    function_name: 'undo_files',
    message: 'start',
    data: { original_states_count: params.original_states.length }
  })
  try {
    if (
      !vscode.workspace.workspaceFolders ||
      vscode.workspace.workspaceFolders.length === 0
    ) {
      vscode.window.showErrorMessage(
        t('command.apply-response-command.error.no-workspace-folder')
      )
      Logger.warn({
        function_name: 'undo_files',
        message: 'No workspace folder open.'
      })
      return false
    }

    const { workspace_map, default_workspace } = get_workspace_map_and_default()
    const paths_to_unstage_by_workspace = new Map<string, Set<string>>()

    for (const state of params.original_states) {
      const workspace_root = resolve_workspace_root({
        workspace_name: state.workspace_name,
        workspace_map,
        default_workspace,
        file_path: state.file_path,
        function_name: 'undo_files'
      })

      let safe_path = create_safe_path(workspace_root, state.file_path)

      if (!safe_path) {
        Logger.error({
          function_name: 'undo_files',
          message: 'Cannot undo file with unsafe path',
          data: state.file_path
        })
        console.error(`Cannot undo file with unsafe path: ${state.file_path}`)
        continue
      }

      if (state.unstage_on_undo) {
        if (workspace_root) {
          let paths_set = paths_to_unstage_by_workspace.get(workspace_root)
          if (!paths_set) {
            paths_set = new Set<string>()
            paths_to_unstage_by_workspace.set(workspace_root, paths_set)
          }
          paths_set.add(state.file_path)
        }
        if (state.file_path_to_restore) {
          const restore_workspace_root = resolve_workspace_root({
            workspace_name:
              state.restore_workspace_name ?? state.workspace_name,
            workspace_map,
            default_workspace
          })
          if (restore_workspace_root) {
            let paths_set = paths_to_unstage_by_workspace.get(
              restore_workspace_root
            )
            if (!paths_set) {
              paths_set = new Set<string>()
              paths_to_unstage_by_workspace.set(
                restore_workspace_root,
                paths_set
              )
            }
            paths_set.add(state.file_path_to_restore)
          }
        }
      }
      let file_uri = vscode.Uri.file(safe_path)

      if (state.file_state === 'new' && !state.file_path_to_restore) {
        if (await uri_exists(file_uri)) {
          await close_file_tabs(safe_path)

          try {
            await vscode.workspace.fs.delete(file_uri)
            Logger.info({
              function_name: 'undo_files',
              message: 'New file deleted',
              data: safe_path
            })
            await remove_directory_if_empty({
              dir_path: path.dirname(safe_path),
              workspace_root
            })
          } catch (err) {
            Logger.error({
              function_name: 'undo_files',
              message: 'Error deleting new file',
              data: { error: err, file_path: state.file_path }
            })
            vscode.window.showWarningMessage(
              t(
                'command.apply-response-command.warning.could-not-delete-file',
                {
                  path: state.file_path
                }
              )
            )
          }
        }
      } else {
        let file_was_relocated = false
        if (state.file_path_to_restore) {
          const restore_workspace_root = resolve_workspace_root({
            workspace_name: state.restore_workspace_name,
            workspace_map,
            default_workspace
          })

          if (safe_path && (await uri_exists(vscode.Uri.file(safe_path)))) {
            await relocate_file({
              old_path: state.file_path,
              new_path: state.file_path_to_restore,
              old_workspace_root: workspace_root,
              new_workspace_root: restore_workspace_root
            })
            file_was_relocated = true
          }
          safe_path = create_safe_path(
            restore_workspace_root,
            state.file_path_to_restore
          )
        }
        if (!safe_path) continue
        file_uri = vscode.Uri.file(safe_path)

        if (state.is_pure_rename) {
          continue
        }

        if (!(await uri_exists(file_uri))) {
          try {
            await ensure_directory_exists(safe_path)
            await vscode.workspace.fs.writeFile(
              file_uri,
              new Uint8Array(Buffer.from(state.content, 'utf8'))
            )

            Logger.info({
              function_name: 'undo_files',
              message: 'Recreated deleted file.',
              data: { file_path: state.file_path }
            })
          } catch (err) {
            Logger.warn({
              function_name: 'undo_files',
              message: 'Error recreating deleted file',
              data: { error: err, file_path: state.file_path }
            })
            vscode.window.showWarningMessage(
              t(
                'command.apply-response-command.warning.could-not-recreate-file',
                {
                  path: state.file_path
                }
              )
            )
          }
        } else {
          try {
            const editor = !file_was_relocated
              ? vscode.window.visibleTextEditors.find(
                  (e) => e.document.uri.fsPath === safe_path
                )
              : undefined
            if (editor) {
              const document = editor.document
              await editor.edit((edit) => {
                edit.replace(
                  new vscode.Range(
                    document.positionAt(0),
                    document.positionAt(document.getText().length)
                  ),
                  state.content
                )
              })

              if (state.cursor_offset !== undefined) {
                const position = document.positionAt(state.cursor_offset)
                editor.selection = new vscode.Selection(position, position)
              }

              await document.save()
            } else {
              await vscode.workspace.fs.writeFile(
                file_uri,
                new Uint8Array(Buffer.from(state.content, 'utf8'))
              )
            }
            Logger.info({
              function_name: 'undo_files',
              message: 'Existing file content undone to original content',
              data: safe_path
            })
          } catch (err) {
            Logger.warn({
              function_name: 'undo_files',
              message: 'Error undoing file',
              data: { error: err, file_path: state.file_path }
            })
            console.error(`Error undoing file ${state.file_path}:`, err)
            vscode.window.showWarningMessage(
              t('command.apply-response-command.warning.could-not-undo-file', {
                path: state.file_path
              })
            )
          }
        }
      }
    }

    if (paths_to_unstage_by_workspace.size > 0) {
      await unstage_paths_by_workspace(paths_to_unstage_by_workspace)
    }

    Logger.info({
      function_name: 'undo_files',
      message: 'Changes successfully undone.'
    })
    return true
  } catch (error) {
    Logger.error({
      function_name: 'undo_files',
      message: 'Error during undo',
      data: error
    })
    console.error('Error during undo:', error)
    vscode.window.showErrorMessage(
      t('command.apply-response-command.error.failed-to-undo', {
        msg: get_error_message(error)
      })
    )
    return false
  }
}
