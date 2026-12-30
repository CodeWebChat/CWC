import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import * as vscode from 'vscode'
import { execFile } from 'child_process'
import {
  write_git_diff_to_file,
  get_git_info,
  is_git_repository
} from './git-utils'
import { Logger } from '@shared/utils/logger'
import { t } from '@/i18n'

const exec_git = (params: {
  args: string[]
  cwd: string
  env?: NodeJS.ProcessEnv
  input?: string
}): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      params.args,
      {
        cwd: params.cwd,
        env: params.env,
        encoding: 'utf8',
        maxBuffer: 50 * 1024 * 1024
      },
      (error, stdout, stderr) => {
        if (error) {
          ;(error as any).stdout = stdout
          ;(error as any).stderr = stderr
          reject(error)
        } else {
          resolve(stdout)
        }
      }
    )
    if (params.input !== undefined) {
      child.stdin?.on('error', () => {
        // Surfaced through the exit code
      })
      child.stdin?.end(params.input)
    }
  })

const is_within_root = (params: {
  target_path: string
  root_dir: string
}): boolean => {
  const rel = path.relative(params.root_dir, params.target_path)
  return (
    rel !== '' &&
    rel !== '..' &&
    !rel.startsWith('..' + path.sep) &&
    !path.isAbsolute(rel)
  )
}

const remove_empty_parent_dirs = async (params: {
  file_path: string
  root_dir: string
}) => {
  let dir = path.dirname(params.file_path)
  while (is_within_root({ target_path: dir, root_dir: params.root_dir })) {
    try {
      await fs.promises.rmdir(dir)
      dir = path.dirname(dir)
    } catch {
      break
    }
  }
}

const checkout_commit_tree_to_worktree = async (params: {
  root_dir: string
  target_commit_hash: string
  paths?: string[]
}) => {
  const temp_index_path = path.join(
    os.tmpdir(),
    `cwc-index-${Date.now()}-${Math.random().toString().slice(2)}.index`
  )
  try {
    const git_env = {
      ...process.env,
      GIT_INDEX_FILE: temp_index_path,
      GIT_WORK_TREE: params.root_dir
    }
    await exec_git({
      args: ['read-tree', params.target_commit_hash],
      cwd: params.root_dir,
      env: git_env
    })
    if (params.paths) {
      await exec_git({
        args: ['checkout-index', '-f', '-z', '--stdin'],
        cwd: params.root_dir,
        env: git_env,
        input: params.paths.join('\0') + '\0'
      })
    } else {
      await exec_git({
        args: ['checkout-index', '-a', '-f'],
        cwd: params.root_dir,
        env: git_env
      })
    }
  } finally {
    try {
      await fs.promises.unlink(temp_index_path)
    } catch {
      // Ignore
    }
  }
}

const apply_commit_delta_to_worktree = async (params: {
  root_dir: string
  target_commit_hash: string
}) => {
  const raw_diff = await exec_git({
    args: [
      'diff-tree',
      '-r',
      '--no-commit-id',
      '--no-renames',
      '-z',
      'HEAD',
      params.target_commit_hash,
      '--'
    ],
    cwd: params.root_dir
  })

  const paths_to_delete: string[] = []
  const paths_to_restore: string[] = []

  const tokens = raw_diff.split('\0')
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const header = tokens[i]
    const rel_path = tokens[i + 1]
    if (!header.startsWith(':') || !rel_path) continue

    const parts = header.slice(1).split(' ')
    const old_mode = parts[0]
    const new_mode = parts[1]
    const status = parts[4]

    if (status === 'D') {
      if (old_mode !== '160000') {
        paths_to_delete.push(rel_path)
      }
    } else if (status === 'T') {
      if (old_mode !== '160000') {
        paths_to_delete.push(rel_path)
        if (new_mode !== '160000') {
          paths_to_restore.push(rel_path)
        }
      }
    } else if (status === 'A' || status === 'M') {
      if (new_mode !== '160000') {
        paths_to_restore.push(rel_path)
      }
    }
  }

  for (const rel_path of paths_to_delete) {
    const target_path = path.resolve(params.root_dir, rel_path)
    if (is_within_root({ target_path, root_dir: params.root_dir })) {
      await fs.promises.rm(target_path, { force: true })
      await remove_empty_parent_dirs({
        file_path: target_path,
        root_dir: params.root_dir
      })
    }
  }

  if (paths_to_restore.length === 0) {
    return
  }

  const nul_input = paths_to_restore.join('\0') + '\0'

  try {
    await exec_git({
      args: [
        '--literal-pathspecs',
        'restore',
        `--source=${params.target_commit_hash}`,
        '--worktree',
        '--pathspec-from-file=-',
        '--pathspec-file-nul'
      ],
      cwd: params.root_dir,
      input: nul_input
    })
    return
  } catch (error) {
    Logger.warn({
      function_name: 'restore_workspace_snapshot',
      message:
        'git restore --pathspec-from-file failed, falling back to checkout-index',
      data: error
    })
  }

  await checkout_commit_tree_to_worktree({
    root_dir: params.root_dir,
    target_commit_hash: params.target_commit_hash,
    paths: paths_to_restore
  })
}

export interface WorkspaceSnapshotData {
  uses_git: boolean
  git_data?: Record<string, any>
  skipped_folders?: string[]
}

export const create_workspace_snapshot = async (params: {
  dest_dir_path: string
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
      const diff_written = git_info
        ? await write_git_diff_to_file({
            workspace_folder: folder,
            dest_file_path: diff_file_path,
            exclude_paths: params.exclude_paths,
            override_contents: params.override_contents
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
      const diff_written = await write_git_diff_to_file({
        workspace_folder: folder,
        dest_file_path: temp_diff_path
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

interface RestoreTarget {
  folder: vscode.WorkspaceFolder
  folder_key: string
  git_info: { branch: string; commit_hash: string }
  root_dir: string
  has_head: boolean
  needs_commit_delta: boolean
}

const prepare_restore_targets = async (params: {
  source_dir_path: string
  snapshot_data: WorkspaceSnapshotData
  warn_on_skipped_folder?: boolean
}): Promise<{ targets: RestoreTarget[]; is_complete: boolean }> => {
  if (!params.snapshot_data.uses_git || !params.snapshot_data.git_data) {
    return { targets: [], is_complete: true }
  }

  let is_complete = true
  const workspace_folders = vscode.workspace.workspaceFolders!
  const seen_roots = new Set<string>()
  const targets: RestoreTarget[] = []

  for (let index = 0; index < workspace_folders.length; index++) {
    const folder = workspace_folders[index]
    const folder_key = `${index}-${folder.name}`
    const git_info = params.snapshot_data.git_data[folder_key]

    if (!git_info) {
      continue
    }

    let root_dir: string
    try {
      root_dir = path.resolve(
        (
          await exec_git({
            args: ['rev-parse', '--show-toplevel'],
            cwd: folder.uri.fsPath
          })
        ).trim()
      )
    } catch (error) {
      Logger.warn({
        function_name: 'restore_workspace_snapshot',
        message: `Could not resolve repository root for ${folder.name}. Skipping folder.`,
        data: error
      })
      if (params.warn_on_skipped_folder) {
        vscode.window.showWarningMessage(
          t('feature.checkpoints.warning.folder-skipped', {
            folder: folder.name
          })
        )
      }
      is_complete = false
      continue
    }

    const root_key =
      process.platform === 'win32' ? root_dir.toLowerCase() : root_dir
    if (seen_roots.has(root_key)) {
      continue
    }
    seen_roots.add(root_key)

    let current_commit_hash: string | null = null
    try {
      current_commit_hash =
        (
          await exec_git({
            args: ['rev-parse', '--verify', '-q', 'HEAD'],
            cwd: root_dir
          })
        ).trim() || null
    } catch {
      current_commit_hash = null
    }

    const has_head = Boolean(current_commit_hash)
    const needs_commit_delta = current_commit_hash !== git_info.commit_hash

    if (needs_commit_delta) {
      try {
        await exec_git({
          args: ['cat-file', '-e', `${git_info.commit_hash}^{tree}`],
          cwd: root_dir
        })
      } catch (err) {
        Logger.error({
          function_name: 'restore_workspace_snapshot',
          message: `Checkpoint commit ${git_info.commit_hash} not found for ${folder.name}`,
          data: err
        })
        throw new Error(
          t('feature.checkpoints.error.commit-not-found', {
            folder: folder.name
          })
        )
      }
    }

    await fs.promises.access(
      path.join(params.source_dir_path, `${folder_key}.diff`)
    )

    targets.push({
      folder,
      folder_key,
      git_info,
      root_dir,
      has_head,
      needs_commit_delta
    })
  }

  return { targets, is_complete }
}

export const validate_workspace_snapshot_restore = async (params: {
  source_dir_path: string
  snapshot_data: WorkspaceSnapshotData
}): Promise<string[]> => {
  const { targets } = await prepare_restore_targets(params)
  return targets.map((target) => target.folder_key)
}

export const restore_workspace_snapshot = async (params: {
  source_dir_path: string
  snapshot_data: WorkspaceSnapshotData
}): Promise<boolean> => {
  if (!params.snapshot_data.uses_git || !params.snapshot_data.git_data) {
    return true
  }

  const prepared = await prepare_restore_targets({
    ...params,
    warn_on_skipped_folder: true
  })
  const { targets } = prepared
  let { is_complete } = prepared

  for (const {
    folder,
    folder_key,
    git_info,
    root_dir,
    has_head,
    needs_commit_delta
  } of targets) {
    try {
      if (has_head) {
        await exec_git({
          args: ['-c', 'submodule.recurse=false', 'reset', '--hard', 'HEAD'],
          cwd: root_dir
        })
      } else {
        await exec_git({
          args: ['read-tree', '--empty'],
          cwd: root_dir
        })
      }
      await exec_git({
        args: ['clean', '-fd'],
        cwd: root_dir
      })
    } catch (e) {
      Logger.error({
        function_name: 'restore_workspace_snapshot',
        message: `Failed to reject changes for ${folder.name}`,
        data: e
      })
      throw new Error(
        t('feature.checkpoints.error.reject-changes-failed', {
          folder: folder.name
        })
      )
    }

    if (needs_commit_delta) {
      try {
        if (has_head) {
          await apply_commit_delta_to_worktree({
            root_dir,
            target_commit_hash: git_info.commit_hash
          })
        } else {
          await checkout_commit_tree_to_worktree({
            root_dir,
            target_commit_hash: git_info.commit_hash
          })
        }
      } catch (err) {
        Logger.error({
          function_name: 'restore_workspace_snapshot',
          message: `Error restoring git checkpoint for ${folder.name}`,
          data: err
        })
        throw err
      }
    }

    const diff_file_path = path.join(
      params.source_dir_path,
      `${folder_key}.diff`
    )

    let has_diff = false
    const stat = await fs.promises.stat(diff_file_path)
    if (stat.size > 4096) {
      has_diff = true
    } else if (stat.size > 0) {
      const diff_content = await fs.promises.readFile(diff_file_path, 'utf8')
      has_diff = diff_content.trim().length > 0
    }

    if (has_diff) {
      try {
        try {
          const summary = await exec_git({
            args: [
              '-c',
              'core.quotePath=false',
              'apply',
              '--summary',
              diff_file_path
            ],
            cwd: root_dir
          })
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
            if (is_within_root({ target_path, root_dir })) {
              try {
                await vscode.workspace.fs.delete(vscode.Uri.file(target_path), {
                  recursive: true
                })
              } catch {
                // Ignore if file does not exist
              }
            }
          }
        } catch {
          // Ignore summary errors and let git apply handle the diff
        }

        await exec_git({
          args: ['apply', '--whitespace=nowarn', diff_file_path],
          cwd: root_dir
        })
      } catch {
        try {
          await exec_git({
            args: ['apply', '--reject', '--whitespace=nowarn', diff_file_path],
            cwd: root_dir,
            env: { ...process.env, LC_ALL: 'C' }
          })
          is_complete = false
          vscode.window.showWarningMessage(
            t('feature.checkpoints.warning.diff-apply-issues', {
              folder: folder.name
            })
          )
        } catch (reject_error: any) {
          if (/Rejected hunk/.test(reject_error?.stderr ?? '')) {
            is_complete = false
            vscode.window.showWarningMessage(
              t('feature.checkpoints.warning.diff-apply-issues', {
                folder: folder.name
              })
            )
            continue
          }
          Logger.error({
            function_name: 'restore_workspace_snapshot',
            message: `Failed to apply git diff even with --reject for ${folder.name}`,
            data: reject_error
          })
          throw new Error(
            t('feature.checkpoints.error.diff-apply-failed', {
              folder: folder.name
            })
          )
        }
      }
    }
  }

  return is_complete
}
