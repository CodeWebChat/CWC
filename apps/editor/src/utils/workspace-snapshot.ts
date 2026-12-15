import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import * as vscode from 'vscode'
import { execFileSync } from 'child_process'
import { WorkspaceProvider } from '@/context/providers/workspace/workspace-provider'
import {
  write_git_diff_to_file,
  get_git_info,
  is_git_repository,
  remove_allowed_ignored_files
} from './git-utils'
import { sync_directory } from './sync-directory'
import { Logger } from '@shared/utils/logger'
import { t } from '@/i18n'

export interface WorkspaceSnapshotData {
  uses_git: boolean
  git_data?: Record<string, any>
  skipped_folders?: string[]
}

export const create_workspace_snapshot = async (params: {
  dest_dir_path: string
  workspace_provider: WorkspaceProvider
  exclude_paths?: Set<string>
  override_contents?: Map<string, string | null>
}): Promise<WorkspaceSnapshotData> => {
  await vscode.workspace.saveAll()

  const workspace_folders = vscode.workspace.workspaceFolders!

  const folder_git_statuses = await Promise.all(
    workspace_folders.map((folder) => is_git_repository(folder))
  )

  const git_data: Record<string, any> = {}
  const skipped_folders: string[] = []

  await Promise.all(
    workspace_folders.map(async (folder, index) => {
      const has_git = folder_git_statuses[index]
      if (!has_git) {
        skipped_folders.push(folder.name)
        return
      }

      const folder_key = `${index}-${folder.name}`
      const git_info = await get_git_info(folder)
      const diff_file_path = path.join(
        params.dest_dir_path,
        `${folder_key}.diff`
      )
      const allow_patterns = params.workspace_provider.get_allow_patterns(
        folder.uri.fsPath
      )
      const diff_written = git_info
        ? await write_git_diff_to_file({
            workspace_folder: folder,
            dest_file_path: diff_file_path,
            exclude_paths: params.exclude_paths,
            override_contents: params.override_contents,
            allow_patterns
          })
        : false

      if (git_info && diff_written) {
        git_data[folder_key] = {
          branch: git_info.branch,
          commit_hash: git_info.commit_hash
        }
      } else {
        Logger.warn({
          function_name: 'create_workspace_snapshot',
          message: `Failed to get git information for repository in ${folder.name}. Skipping folder.`
        })
      }
    })
  )

  const has_git_data = Object.keys(git_data).length > 0

  return {
    uses_git: has_git_data,
    git_data: has_git_data ? git_data : undefined,
    skipped_folders: skipped_folders.length > 0 ? skipped_folders : undefined
  }
}

export const has_workspace_snapshot_changed = async (params: {
  source_dir_path: string
  snapshot_data: WorkspaceSnapshotData
  workspace_provider: WorkspaceProvider
}): Promise<boolean> => {
  if (!params.snapshot_data.uses_git || !params.snapshot_data.git_data) {
    return false
  }

  const workspace_folders = vscode.workspace.workspaceFolders
  if (!workspace_folders) {
    return false
  }

  for (let index = 0; index < workspace_folders.length; index++) {
    const folder = workspace_folders[index]
    const folder_key = `${index}-${folder.name}`
    const git_info = params.snapshot_data.git_data[folder_key]

    if (!git_info || !(await is_git_repository(folder))) {
      continue
    }

    const current_git_info = await get_git_info(folder)
    if (
      !current_git_info ||
      current_git_info.commit_hash !== git_info.commit_hash
    ) {
      return true
    }

    const snapshot_diff_path = path.join(
      params.source_dir_path,
      `${folder_key}.diff`
    )
    const temp_diff_path = path.join(
      os.tmpdir(),
      `cwc-diff-check-${Date.now()}-${Math.random().toString().slice(2)}.diff`
    )

    try {
      const allow_patterns = params.workspace_provider.get_allow_patterns(
        folder.uri.fsPath
      )
      const diff_written = await write_git_diff_to_file({
        workspace_folder: folder,
        dest_file_path: temp_diff_path,
        allow_patterns
      })

      if (!diff_written) {
        return true
      }

      const [snapshot_buf, current_buf] = await Promise.all([
        fs.promises.readFile(snapshot_diff_path),
        fs.promises.readFile(temp_diff_path)
      ])

      if (snapshot_buf.equals(current_buf)) {
        continue
      }

      if (snapshot_buf.length !== current_buf.length) {
        return true
      }

      const snapshot_chunks = snapshot_buf
        .toString('latin1')
        .split(/(?=^diff --git )/m)
        .sort()
      const current_chunks = current_buf
        .toString('latin1')
        .split(/(?=^diff --git )/m)
        .sort()

      if (
        snapshot_chunks.length !== current_chunks.length ||
        snapshot_chunks.some((chunk, i) => chunk !== current_chunks[i])
      ) {
        return true
      }
    } catch {
      return true
    } finally {
      try {
        await fs.promises.unlink(temp_diff_path)
      } catch {
        // Ignore
      }
    }
  }

  return false
}

export const restore_workspace_snapshot = async (params: {
  source_dir_path: string
  snapshot_data: WorkspaceSnapshotData
  workspace_provider: WorkspaceProvider
  progress?: vscode.Progress<{ message?: string; increment?: number }>
}) => {
  if (!params.snapshot_data.uses_git || !params.snapshot_data.git_data) {
    return
  }

  const workspace_folders = vscode.workspace.workspaceFolders!

  for (let index = 0; index < workspace_folders.length; index++) {
    const folder = workspace_folders[index]
    const folder_key = `${index}-${folder.name}`
    const git_info = params.snapshot_data.git_data[folder_key]

    if (!git_info || !(await is_git_repository(folder))) {
      continue
    }

    {
      const current_git_info = await get_git_info(folder)
      if (
        current_git_info &&
        current_git_info.commit_hash === git_info.commit_hash
      ) {
        try {
          execFileSync(
            'git',
            ['restore', '--source=HEAD', '--staged', '--worktree', '.'],
            {
              cwd: folder.uri.fsPath,
              stdio: 'pipe'
            }
          )
          execFileSync('git', ['clean', '-fd'], {
            cwd: folder.uri.fsPath,
            stdio: 'pipe'
          })
        } catch (error) {
          Logger.warn({
            function_name: 'restore_workspace_snapshot',
            message: `git restore/clean failed for ${folder.name}, falling back to checkout`,
            data: error
          })
          try {
            execFileSync('git', ['reset', 'HEAD', '--', '.'], {
              cwd: folder.uri.fsPath,
              stdio: 'pipe'
            })
            execFileSync('git', ['checkout', 'HEAD', '--', '.'], {
              cwd: folder.uri.fsPath,
              stdio: 'pipe'
            })
            execFileSync('git', ['clean', '-fd'], {
              cwd: folder.uri.fsPath,
              stdio: 'pipe'
            })
          } catch (e) {
            Logger.error({
              function_name: 'restore_workspace_snapshot',
              message: `Failed to reject changes for ${folder.name}`,
              data: e
            })
            throw new Error(
              t('command.history-command.error.reject-changes-failed', {
                folder: folder.name
              })
            )
          }
        }

        await remove_allowed_ignored_files({
          workspace_folder: folder,
          allow_patterns: params.workspace_provider.get_allow_patterns(
            folder.uri.fsPath
          )
        })

        const diff_file_path = path.join(
          params.source_dir_path,
          `${folder_key}.diff`
        )

        let diff = ''
        try {
          const diff_content = await vscode.workspace.fs.readFile(
            vscode.Uri.file(diff_file_path)
          )
          diff = Buffer.from(diff_content).toString('utf8')
        } catch {
          // Ignore
        }

        if (diff.trim().length > 0) {
          const temp_diff_path = path.join(
            os.tmpdir(),
            `cwc-diff-${Date.now()}-${Math.random().toString().slice(2)}.diff`
          )

          await vscode.workspace.fs.writeFile(
            vscode.Uri.file(temp_diff_path),
            new Uint8Array(Buffer.from(diff, 'utf8'))
          )
          try {
            try {
              const summary = execFileSync(
                'git',
                [
                  '-c',
                  'core.quotePath=false',
                  'apply',
                  '--summary',
                  temp_diff_path
                ],
                {
                  cwd: folder.uri.fsPath,
                  encoding: 'utf8',
                  stdio: 'pipe'
                }
              )
              let root_dir = path.resolve(folder.uri.fsPath)
              try {
                root_dir = path.resolve(
                  execFileSync('git', ['rev-parse', '--show-toplevel'], {
                    cwd: folder.uri.fsPath,
                    encoding: 'utf8',
                    stdio: 'pipe'
                  }).trim()
                )
              } catch {
                // Fall back to workspace folder path
              }
              for (const line of summary.split(/\r?\n/)) {
                const match = line.match(/^\s+create mode \d+ (.+)$/)
                if (!match) continue
                let rel_path = match[1]
                if (rel_path.startsWith('"') && rel_path.endsWith('"')) {
                  try {
                    rel_path = JSON.parse(rel_path)
                  } catch {
                    continue
                  }
                }
                const target_path = path.resolve(root_dir, rel_path)
                if (
                  target_path !== root_dir &&
                  target_path.startsWith(root_dir + path.sep)
                ) {
                  try {
                    await vscode.workspace.fs.delete(
                      vscode.Uri.file(target_path),
                      { recursive: true }
                    )
                  } catch {
                    // Ignore if file does not exist
                  }
                }
              }
            } catch {
              // Ignore summary errors and let git apply handle the diff
            }

            execFileSync(
              'git',
              ['apply', '--whitespace=nowarn', temp_diff_path],
              {
                cwd: folder.uri.fsPath,
                stdio: 'pipe'
              }
            )
          } catch {
            try {
              execFileSync(
                'git',
                ['apply', '--reject', '--whitespace=nowarn', temp_diff_path],
                {
                  cwd: folder.uri.fsPath,
                  stdio: 'pipe'
                }
              )
              vscode.window.showWarningMessage(
                t('command.history-command.warning.diff-apply-issues', {
                  folder: folder.name
                })
              )
            } catch (reject_error) {
              Logger.error({
                function_name: 'restore_workspace_snapshot',
                message: `Failed to apply git diff even with --reject for ${folder.name}`,
                data: reject_error
              })
              throw new Error(
                t('command.history-command.error.diff-apply-failed', {
                  folder: folder.name
                })
              )
            }
          } finally {
            try {
              await vscode.workspace.fs.delete(vscode.Uri.file(temp_diff_path))
            } catch {
              // Ignore
            }
          }
        }
        continue
      }

      const temp_git_clone_path = path.join(
        os.tmpdir(),
        `cwc-git-clone-${Date.now()}-${Math.random().toString().slice(2)}`
      )
      const temp_git_dir_uri = vscode.Uri.file(temp_git_clone_path)
      const temp_index_path = path.join(
        os.tmpdir(),
        `cwc-index-${Date.now()}-${Math.random().toString().slice(2)}.index`
      )

      try {
        await vscode.workspace.fs.createDirectory(temp_git_dir_uri)

        const git_env = {
          ...process.env,
          GIT_INDEX_FILE: temp_index_path,
          GIT_WORK_TREE: temp_git_clone_path
        }

        execFileSync('git', ['read-tree', git_info.commit_hash], {
          cwd: folder.uri.fsPath,
          env: git_env,
          stdio: 'pipe'
        })

        execFileSync('git', ['checkout-index', '-a', '-f'], {
          cwd: folder.uri.fsPath,
          env: git_env,
          stdio: 'pipe'
        })

        const diff_file_path = path.join(
          params.source_dir_path,
          `${folder_key}.diff`
        )

        let diff = ''
        try {
          const diff_content = await vscode.workspace.fs.readFile(
            vscode.Uri.file(diff_file_path)
          )
          diff = Buffer.from(diff_content).toString('utf8')
        } catch {
          // Ignore
        }

        if (diff.trim().length > 0) {
          const temp_diff_path = path.join(temp_git_clone_path, 'cwc.diff')
          await vscode.workspace.fs.writeFile(
            vscode.Uri.file(temp_diff_path),
            new Uint8Array(Buffer.from(diff, 'utf8'))
          )
          try {
            execFileSync(
              'git',
              ['apply', '--whitespace=nowarn', temp_diff_path],
              {
                cwd: temp_git_clone_path,
                stdio: 'pipe'
              }
            )
          } catch {
            try {
              execFileSync(
                'git',
                ['apply', '--reject', '--whitespace=nowarn', temp_diff_path],
                {
                  cwd: temp_git_clone_path,
                  stdio: 'pipe'
                }
              )
              vscode.window.showWarningMessage(
                t('command.history-command.warning.diff-apply-issues', {
                  folder: folder.name
                })
              )
            } catch (reject_error) {
              Logger.error({
                function_name: 'restore_workspace_snapshot',
                message: `Failed to apply git diff even with --reject for ${folder.name}`,
                data: reject_error
              })
              throw new Error(
                t('command.history-command.error.diff-apply-failed', {
                  folder: folder.name
                })
              )
            }
          } finally {
            try {
              await vscode.workspace.fs.delete(vscode.Uri.file(temp_diff_path))
            } catch {
              // Ignore
            }
          }
        }

        await sync_directory({
          source_dir: temp_git_dir_uri,
          dest_dir: folder.uri,
          root_path: folder.uri.fsPath,
          workspace_provider: params.workspace_provider,
          progress: params.progress
        })
      } catch (err) {
        Logger.error({
          function_name: 'restore_workspace_snapshot',
          message: `Error restoring git checkpoint for ${folder.name}`,
          data: err
        })
        throw err
      } finally {
        if (temp_git_dir_uri) {
          try {
            await vscode.workspace.fs.delete(temp_git_dir_uri, {
              recursive: true
            })
          } catch {
            // Ignore
          }
        }
        if (temp_index_path) {
          try {
            await vscode.workspace.fs.delete(vscode.Uri.file(temp_index_path))
          } catch {
            // Ignore
          }
        }
      }
    }
  }
}
