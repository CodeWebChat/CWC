import * as fs from 'fs'
import * as path from 'path'
import { execFile } from 'child_process'
import * as vscode from 'vscode'
import { normalize_path } from '@/utils/normalize-path'
import { is_git_repository } from '@/utils/git-utils'
import { is_binary_file } from '@/utils/is-binary'
import { PrecomputedGitBaseline, PreparedFile } from '../../types'
import { MAX_EXTERNAL_FILE_BYTES } from './fs-utils'

const REGULAR_FILE_MODES = new Set(['100644', '100755'])

export type BaselineFileState = {
  exists: boolean
  content: string
  is_binary?: boolean
}

export type GitBaselineTracker = {
  has_git_repo: (workspace_root: string) => boolean
  is_baseline_deleted: (abs_path: string) => boolean
  has_baseline_uncommitted_content: (abs_path: string) => boolean
  get_baseline_uncommitted_content: (abs_path: string) => string | undefined
  get_uncommitted_children: (dir_prefix: string) => string[]
  get_file_state: (
    abs_path: string,
    workspace_folder: vscode.WorkspaceFolder,
    relative_path: string
  ) => Promise<BaselineFileState | undefined>
  is_ignored: (
    relative_path: string,
    workspace_root: string
  ) => Promise<boolean>
  list_head_directory_files: (
    relative_dir_path: string,
    workspace_root: string
  ) => Promise<string[]>
}

export const exec_git_buffer = (
  args: string[],
  cwd: string
): Promise<Buffer> => {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'buffer',
        maxBuffer: 20 * 1024 * 1024
      },
      (error, stdout) => {
        if (error) {
          reject(error)
        } else {
          resolve(stdout)
        }
      }
    )
  })
}

export const is_git_ignored = (
  relative_path: string,
  cwd: string
): Promise<boolean> => {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['--literal-pathspecs', 'check-ignore', '-q', '--', relative_path],
      { cwd },
      (error) => {
        resolve(!error)
      }
    )
  })
}

export const list_git_head_directory_files = async (
  relative_dir_path: string,
  cwd: string
): Promise<string[]> => {
  const normalized_dir = relative_dir_path.replace(/^\/+|\/+$/g, '')
  const pathspec = normalized_dir ? `${normalized_dir}/` : '.'
  try {
    const stdout = await exec_git_buffer(
      [
        '-c',
        'core.quotepath=false',
        '--literal-pathspecs',
        'ls-tree',
        '-r',
        '-z',
        'HEAD',
        '--',
        pathspec
      ],
      cwd
    )
    const entries = stdout.toString('utf8').split('\0')
    const files: string[] = []
    for (const entry of entries) {
      if (!entry) continue
      const tab_index = entry.indexOf('\t')
      if (tab_index === -1) continue
      const meta = entry.slice(0, tab_index).split(' ')
      const rel_path = entry.slice(tab_index + 1)
      if (
        meta.length >= 2 &&
        meta[1] === 'blob' &&
        REGULAR_FILE_MODES.has(meta[0]) &&
        rel_path
      ) {
        files.push(normalize_path(rel_path))
      }
    }
    return files
  } catch {
    return []
  }
}

export const create_git_baseline_tracker = async (params: {
  precomputed_git_baseline?: PrecomputedGitBaseline
  prepared_files: PreparedFile[]
  is_path_excluded: (
    abs_path: string,
    relative_path: string,
    workspace_root: string,
    is_directory?: boolean
  ) => boolean
}): Promise<GitBaselineTracker> => {
  const git_repo_roots = new Map<string, string>()
  const baseline_uncommitted_contents = new Map<string, string>()
  const baseline_deleted_files = new Set<string>()

  if (params.precomputed_git_baseline?.is_clean) {
    for (const [cwd, repo_root] of params.precomputed_git_baseline.repo_roots) {
      git_repo_roots.set(cwd, repo_root)
    }
  } else {
    const workspace_folders = vscode.workspace.workspaceFolders ?? []
    await Promise.all(
      workspace_folders.map(async (folder) => {
        const cwd = folder.uri.fsPath
        let repo_root: string
        if (params.precomputed_git_baseline) {
          const known_root = params.precomputed_git_baseline.repo_roots.get(cwd)
          if (!known_root) return
          repo_root = known_root
        } else {
          if (!(await is_git_repository(folder))) return
          repo_root = cwd
          try {
            const toplevel_buf = await exec_git_buffer(
              ['rev-parse', '--show-toplevel'],
              cwd
            )
            const toplevel = toplevel_buf.toString('utf8').trim()
            if (toplevel) {
              repo_root = path.resolve(toplevel)
            }
          } catch {
            // Fallback to workspace folder
          }
        }
        git_repo_roots.set(cwd, repo_root)
        try {
          const status_buf = await exec_git_buffer(
            [
              '-c',
              'core.quotepath=false',
              'status',
              '--porcelain',
              '-z',
              '-uall',
              '--',
              '.'
            ],
            cwd
          )
          const tokens = status_buf.toString('utf8').split('\0')
          let i = 0
          while (i < tokens.length) {
            const token = tokens[i]
            if (!token || token.length < 4) {
              i++
              continue
            }
            const xy = token.slice(0, 2)
            const rel_path = token.slice(3)
            const is_rename_or_copy =
              xy[0] === 'R' || xy[0] === 'C' || xy[1] === 'R' || xy[1] === 'C'
            const orig_rel_path = is_rename_or_copy ? tokens[i + 1] : undefined
            i += is_rename_or_copy ? 2 : 1

            if (
              orig_rel_path &&
              (xy[0] === 'R' || xy[1] === 'R') &&
              !is_binary_file(orig_rel_path)
            ) {
              const orig_abs_path = vscode.Uri.file(
                path.join(repo_root, orig_rel_path)
              ).fsPath
              if (
                !params.prepared_files.some(
                  (pf) => pf.sanitized_path === orig_abs_path
                ) &&
                !fs.existsSync(orig_abs_path)
              ) {
                baseline_deleted_files.add(orig_abs_path)
              }
            }

            const abs_path = vscode.Uri.file(
              path.join(repo_root, rel_path)
            ).fsPath
            if (
              params.prepared_files.some((pf) => pf.sanitized_path === abs_path)
            ) {
              continue
            }
            const rel_from_cwd = normalize_path(path.relative(cwd, abs_path))
            if (params.is_path_excluded(abs_path, rel_from_cwd, cwd)) {
              continue
            }
            if (is_binary_file(rel_path)) {
              continue
            }

            if (xy[1] === 'D' || (xy[0] === 'D' && !fs.existsSync(abs_path))) {
              baseline_deleted_files.add(abs_path)
              continue
            }

            try {
              const stat = await fs.promises.lstat(abs_path)
              if (!stat.isFile() || stat.size > MAX_EXTERNAL_FILE_BYTES) {
                continue
              }
              const buffer = await fs.promises.readFile(abs_path)
              if (is_binary_file(abs_path, buffer)) {
                continue
              }
              baseline_uncommitted_contents.set(
                abs_path,
                buffer.toString('utf8')
              )
            } catch {
              // Ignore unreadable files
            }
          }
        } catch {
          // Ignore git status failures
        }
      })
    )
  }

  const get_file_state = async (
    abs_path: string,
    workspace_folder: vscode.WorkspaceFolder,
    relative_path: string
  ): Promise<BaselineFileState | undefined> => {
    if (baseline_deleted_files.has(abs_path)) {
      return { exists: false, content: '' }
    }
    if (baseline_uncommitted_contents.has(abs_path)) {
      return {
        exists: true,
        content: baseline_uncommitted_contents.get(abs_path)!
      }
    }
    if (git_repo_roots.has(workspace_folder.uri.fsPath)) {
      try {
        const buffer = await exec_git_buffer(
          ['cat-file', 'blob', `HEAD:./${relative_path}`],
          workspace_folder.uri.fsPath
        )
        if (is_binary_file(abs_path, buffer)) {
          return { exists: true, content: '', is_binary: true }
        }
        return { exists: true, content: buffer.toString('utf8') }
      } catch {
        if (await is_git_ignored(relative_path, workspace_folder.uri.fsPath)) {
          return undefined
        }
        return { exists: false, content: '' }
      }
    }
    return undefined
  }

  return {
    has_git_repo: (workspace_root) => git_repo_roots.has(workspace_root),
    is_baseline_deleted: (abs_path) => baseline_deleted_files.has(abs_path),
    has_baseline_uncommitted_content: (abs_path) =>
      baseline_uncommitted_contents.has(abs_path),
    get_baseline_uncommitted_content: (abs_path) =>
      baseline_uncommitted_contents.get(abs_path),
    get_uncommitted_children: (dir_prefix) => {
      const children: string[] = []
      for (const cached_path of baseline_uncommitted_contents.keys()) {
        if (cached_path.startsWith(dir_prefix)) {
          children.push(cached_path)
        }
      }
      return children
    },
    get_file_state,
    is_ignored: is_git_ignored,
    list_head_directory_files: list_git_head_directory_files
  }
}
