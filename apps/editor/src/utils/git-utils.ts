import * as vscode from 'vscode'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFile, spawn } from 'child_process'
import { Logger } from '@shared/utils/logger'
import { Ignore } from '@/context/utils/ignore'

const exec_async = (params: {
  command: string
  args: string[]
  options: any
  input?: string
}): Promise<string> => {
  return new Promise((resolve, reject) => {
    const child = execFile(
      params.command,
      params.args,
      params.options,
      (error, stdout, stderr) => {
        if (error) {
          ;(error as any).stdout = stdout
          ;(error as any).stderr = stderr
          ;(error as any).status = error.code
          reject(error)
        } else {
          resolve(stdout.toString())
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
}

const DIFF_BASE_ARGS = [
  'diff',
  '--binary',
  '--no-renames',
  '--no-ext-diff',
  '--no-textconv',
  '--no-color'
]

const PARALLEL_DIFF_THRESHOLD = 32
const MAX_DIFF_WORKERS = 8
const MAX_FILES_PER_BATCH = 100
const MAX_BATCH_ARG_BYTES = 16 * 1024

interface GitDiffTask {
  args: string[]
  env?: NodeJS.ProcessEnv
  allow_failure?: boolean
  file_for_log?: string
}

const run_git_to_fd = (params: {
  args: string[]
  cwd: string
  fd: number
  accepted_exit_codes: number[]
  env?: NodeJS.ProcessEnv
}): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = spawn('git', params.args, {
      cwd: params.cwd,
      env: params.env,
      stdio: ['ignore', params.fd, 'pipe']
    })

    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 4096) stderr += chunk.toString()
    })

    child.once('error', reject)
    child.once('close', (code) => {
      if (code !== null && params.accepted_exit_codes.includes(code)) {
        resolve()
      } else {
        reject(
          new Error(
            `git ${params.args[0]} failed with exit code ${code}: ${stderr.trim()}`
          )
        )
      }
    })
  })

const batch_paths = (params: {
  paths: string[]
  max_files: number
  max_arg_bytes: number
}): string[][] => {
  const batches: string[][] = []
  let current: string[] = []
  let current_bytes = 0

  for (const p of params.paths) {
    const bytes = Buffer.byteLength(p, 'utf8') + 1
    if (
      current.length > 0 &&
      (current.length >= params.max_files ||
        current_bytes + bytes > params.max_arg_bytes)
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

const append_file_to_stream = (params: {
  src_path: string
  dest: fs.WriteStream
}): Promise<void> =>
  new Promise((resolve, reject) => {
    const src = fs.createReadStream(params.src_path)
    const on_error = (err: Error) => {
      src.destroy()
      params.dest.off('error', on_error)
      reject(err)
    }
    src.once('error', on_error)
    params.dest.once('error', on_error)
    src.once('end', () => {
      params.dest.off('error', on_error)
      resolve()
    })
    src.pipe(params.dest, { end: false })
  })

const run_parallel_git_to_file = async (params: {
  tasks: GitDiffTask[]
  cwd: string
  dest_file_path: string
}): Promise<void> => {
  if (params.tasks.length === 0) {
    await fs.promises.writeFile(params.dest_file_path, '')
    return
  }

  if (params.tasks.length === 1) {
    const task = params.tasks[0]
    const handle = await fs.promises.open(params.dest_file_path, 'w')
    try {
      await run_git_to_fd({
        args: task.args,
        cwd: params.cwd,
        fd: handle.fd,
        accepted_exit_codes: [0, 1],
        env: task.env
      })
    } catch (err) {
      if (!task.allow_failure) throw err
      Logger.warn({
        function_name: 'write_git_diff_to_file',
        message: `Could not create diff for file: ${task.file_for_log}`,
        data: err
      })
    } finally {
      await handle.close()
    }
    return
  }

  const concurrency = Math.min(
    Math.max(2, os.cpus().length || 4),
    MAX_DIFF_WORKERS,
    params.tasks.length
  )
  const part_paths = Array.from(
    { length: concurrency },
    (_, i) => `${params.dest_file_path}.part.${i}`
  )
  const handles = await Promise.all(
    part_paths.map((p) => fs.promises.open(p, 'w'))
  )

  let next_task_index = 0
  let first_error: unknown = null
  const run_worker = async (worker_index: number) => {
    const fd = handles[worker_index].fd
    while (!first_error) {
      const task_index = next_task_index++
      if (task_index >= params.tasks.length) break
      const task = params.tasks[task_index]
      try {
        await run_git_to_fd({
          args: task.args,
          cwd: params.cwd,
          fd,
          accepted_exit_codes: [0, 1],
          env: task.env
        })
      } catch (err) {
        if (!task.allow_failure) {
          if (!first_error) first_error = err
          return
        }
        Logger.warn({
          function_name: 'write_git_diff_to_file',
          message: `Could not create diff for file: ${task.file_for_log}`,
          data: err
        })
      }
    }
  }

  try {
    await Promise.allSettled(
      Array.from({ length: concurrency }, (_, i) => run_worker(i))
    )
    if (first_error) {
      throw first_error
    }
    await Promise.all(handles.map((h) => h.close()))

    await fs.promises.rename(part_paths[0], params.dest_file_path)
    part_paths[0] = ''

    if (part_paths.length > 1) {
      const out = fs.createWriteStream(params.dest_file_path, { flags: 'a' })
      try {
        for (let i = 1; i < part_paths.length; i++) {
          await append_file_to_stream({ src_path: part_paths[i], dest: out })
        }
        await new Promise<void>((resolve, reject) => {
          out.once('error', reject)
          out.end(resolve)
        })
      } catch (err) {
        out.destroy()
        throw err
      }
    }
  } finally {
    await Promise.all(handles.map((h) => h.close().catch(() => {})))
    await Promise.all(
      part_paths
        .filter((p) => p.length > 0)
        .map((p) => fs.promises.unlink(p).catch(() => {}))
    )
  }
}

const list_changed_tracked_files = async (cwd: string): Promise<string[]> => {
  try {
    const output = await exec_async({
      command: 'git',
      args: ['diff', '--name-only', '--no-renames', '-z', 'HEAD'],
      options: {
        cwd,
        encoding: 'utf8',
        maxBuffer: 50 * 1024 * 1024
      }
    })
    return output.split('\0').filter((f) => f.length > 0)
  } catch (err) {
    if ((err as any).status === 1 && (err as any).stdout) {
      return (err as any).stdout
        .toString()
        .split('\0')
        .filter((f: string) => f.length > 0)
    }
    throw err
  }
}

const list_untracked_files = async (cwd: string): Promise<string[]> => {
  const output = await exec_async({
    command: 'git',
    args: ['ls-files', '-z', '--others', '--exclude-standard'],
    options: {
      cwd,
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024
    }
  })
  return output.split('\0').filter((f) => f.length > 0)
}

const create_temp_index_with_untracked = async (params: {
  cwd: string
  untracked_files: string[]
}): Promise<string | null> => {
  const temp_index_path = path.join(
    os.tmpdir(),
    `cwc-diff-index-${Date.now()}-${Math.random().toString().slice(2)}`
  )
  try {
    const real_index_path = path.resolve(
      params.cwd,
      (
        await exec_async({
          command: 'git',
          args: ['rev-parse', '--git-path', 'index'],
          options: {
            cwd: params.cwd,
            encoding: 'utf8'
          }
        })
      ).trim()
    )
    await fs.promises.copyFile(real_index_path, temp_index_path)

    await exec_async({
      command: 'git',
      args: [
        '--literal-pathspecs',
        'add',
        '--force',
        '--intent-to-add',
        '--pathspec-from-file=-',
        '--pathspec-file-nul'
      ],
      options: {
        cwd: params.cwd,
        encoding: 'utf8',
        env: { ...process.env, GIT_INDEX_FILE: temp_index_path },
        maxBuffer: 50 * 1024 * 1024
      },
      input: params.untracked_files.join('\0') + '\0'
    })
    return temp_index_path
  } catch (error) {
    Logger.warn({
      function_name: 'create_temp_index_with_untracked',
      message: 'Fast diff path unavailable, falling back to per-file diffs',
      data: error
    })
    try {
      await fs.promises.unlink(temp_index_path)
    } catch {
      // Ignore
    }
    return null
  }
}

const build_batched_diff_tasks = (params: {
  files: string[]
  env?: NodeJS.ProcessEnv
  use_pathspecs?: boolean
}): GitDiffTask[] => {
  if (params.files.length === 0) return []

  if (!params.use_pathspecs && params.files.length <= PARALLEL_DIFF_THRESHOLD) {
    return [{ args: [...DIFF_BASE_ARGS, 'HEAD'], env: params.env }]
  }

  const workers = Math.min(Math.max(2, os.cpus().length || 4), MAX_DIFF_WORKERS)
  const max_files =
    params.files.length <= PARALLEL_DIFF_THRESHOLD
      ? MAX_FILES_PER_BATCH
      : Math.min(
          MAX_FILES_PER_BATCH,
          Math.max(1, Math.ceil(params.files.length / (workers * 2)))
        )
  return batch_paths({
    paths: params.files,
    max_files,
    max_arg_bytes: MAX_BATCH_ARG_BYTES
  }).map((batch) => ({
    args: ['--literal-pathspecs', ...DIFF_BASE_ARGS, 'HEAD', '--', ...batch],
    env: params.env
  }))
}

const resolve_real_path = (p: string): string => {
  const resolved = path.resolve(p)
  try {
    return fs.realpathSync(resolved)
  } catch {
    const parent = path.dirname(resolved)
    if (parent === resolved) {
      return resolved
    }
    return path.join(resolve_real_path(parent), path.basename(resolved))
  }
}

const normalize_path_key = (p: string): string => {
  const resolved = resolve_real_path(p)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

const is_outside_relative = (rel: string): boolean =>
  rel === '..' ||
  rel.startsWith('../') ||
  rel.startsWith('..\\') ||
  path.isAbsolute(rel)

export const list_allowed_ignored_files = async (params: {
  git_root: string
  workspace_root: string
  allow_patterns?: Ignore
}): Promise<string[]> => {
  if (!params.allow_patterns || !params.allow_patterns.has_rules()) {
    return []
  }

  const resolved_git_root = resolve_real_path(params.git_root)
  const resolved_workspace_root = resolve_real_path(params.workspace_root)

  const output = await exec_async({
    command: 'git',
    args: [
      'ls-files',
      '-z',
      '--others',
      '--ignored',
      '--exclude-standard',
      '--directory'
    ],
    options: {
      cwd: resolved_git_root,
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024
    }
  })

  const entries = output.split('\0').filter((f) => f.length > 0)
  if (entries.length === 0) {
    return []
  }

  const should_walk_dir = (rel_to_workspace: string) => {
    if (rel_to_workspace === '') return true
    const dir_target = `${rel_to_workspace}/`
    if (params.allow_patterns!.matches(dir_target)) return true
    const node_modules_index = rel_to_workspace
      .split('/')
      .filter(Boolean)
      .lastIndexOf('node_modules')
    return params.allow_patterns!.could_match_in_dir({
      dir_path: dir_target,
      options:
        node_modules_index !== -1
          ? { anchored_only: true, anchored_until_index: node_modules_index }
          : undefined
    })
  }

  const result = new Set<string>()
  const visited_dirs = new Set<string>()

  const walk_dir = async (dir_path: string) => {
    if (visited_dirs.has(dir_path)) return
    visited_dirs.add(dir_path)

    let dir_entries: fs.Dirent[]
    try {
      dir_entries = await fs.promises.readdir(dir_path, {
        withFileTypes: true
      })
    } catch {
      return
    }

    if (
      dir_path !== resolved_git_root &&
      dir_entries.some((e) => e.name === '.git')
    ) {
      return
    }

    for (const entry of dir_entries) {
      if (entry.isSymbolicLink()) continue
      if (entry.name === '.git') continue

      const full_path = path.join(dir_path, entry.name)
      const rel_to_workspace = path
        .relative(resolved_workspace_root, full_path)
        .replace(/\\/g, '/')

      if (!rel_to_workspace || is_outside_relative(rel_to_workspace)) {
        continue
      }

      if (entry.isDirectory()) {
        if (should_walk_dir(rel_to_workspace)) {
          await walk_dir(full_path)
        }
      } else if (entry.isFile()) {
        if (params.allow_patterns!.matches(rel_to_workspace)) {
          const rel_to_git = path
            .relative(resolved_git_root, full_path)
            .replace(/\\/g, '/')
          result.add(rel_to_git)
        }
      }
    }
  }

  for (const entry of entries) {
    const is_dir = entry.endsWith('/')
    const clean_entry = is_dir ? entry.slice(0, -1) : entry
    const abs_path = path.join(resolved_git_root, clean_entry)
    const rel_to_workspace = path
      .relative(resolved_workspace_root, abs_path)
      .replace(/\\/g, '/')

    const is_inside_workspace =
      rel_to_workspace === '' || !is_outside_relative(rel_to_workspace)

    if (is_inside_workspace) {
      if (is_dir) {
        if (should_walk_dir(rel_to_workspace)) {
          await walk_dir(abs_path)
        }
      } else if (params.allow_patterns!.matches(rel_to_workspace)) {
        try {
          const stat = await fs.promises.lstat(abs_path)
          if (!stat.isSymbolicLink() && stat.isFile()) {
            result.add(clean_entry)
          }
        } catch {
          // Ignore
        }
      }
    } else if (is_dir) {
      const rel_workspace_from_entry = path.relative(
        abs_path,
        resolved_workspace_root
      )
      if (
        rel_workspace_from_entry &&
        !is_outside_relative(rel_workspace_from_entry)
      ) {
        await walk_dir(resolved_workspace_root)
      }
    }
  }

  return Array.from(result)
}

export const remove_allowed_ignored_files = async (params: {
  workspace_folder: vscode.WorkspaceFolder
  allow_patterns?: Ignore
}): Promise<void> => {
  if (!params.allow_patterns || !params.allow_patterns.has_rules()) {
    return
  }

  const git_root = (
    await exec_async({
      command: 'git',
      args: ['rev-parse', '--show-toplevel'],
      options: {
        cwd: params.workspace_folder.uri.fsPath,
        encoding: 'utf8'
      }
    })
  ).trim()

  const resolved_git_root = resolve_real_path(git_root)
  const resolved_workspace_root = resolve_real_path(
    params.workspace_folder.uri.fsPath
  )
  const allowed_ignored_files = await list_allowed_ignored_files({
    git_root: resolved_git_root,
    workspace_root: resolved_workspace_root,
    allow_patterns: params.allow_patterns
  })

  for (const rel_file of allowed_ignored_files) {
    const abs_file = path.join(resolved_git_root, rel_file)
    try {
      await fs.promises.unlink(abs_file)
    } catch {
      continue
    }

    let dir = path.dirname(abs_file)
    while (
      dir !== resolved_git_root &&
      dir !== resolved_workspace_root &&
      dir !== path.dirname(dir)
    ) {
      try {
        await fs.promises.rmdir(dir)
        dir = path.dirname(dir)
      } catch {
        break
      }
    }
  }
}

export const write_git_diff_to_file = async (params: {
  workspace_folder: vscode.WorkspaceFolder
  dest_file_path: string
  exclude_paths?: Set<string>
  override_contents?: Map<string, string | null>
  allow_patterns?: Ignore
}): Promise<boolean> => {
  let cwd = params.workspace_folder.uri.fsPath
  let temp_index_path: string | null = null
  let temp_worktree_dir: string | null = null

  try {
    cwd = (
      await exec_async({
        command: 'git',
        args: ['rev-parse', '--show-toplevel'],
        options: {
          cwd,
          encoding: 'utf8'
        }
      })
    ).trim()

    const [
      initial_tracked_files,
      initial_untracked_files,
      allowed_ignored_files
    ] = await Promise.all([
      list_changed_tracked_files(cwd),
      list_untracked_files(cwd),
      list_allowed_ignored_files({
        git_root: cwd,
        workspace_root: params.workspace_folder.uri.fsPath,
        allow_patterns: params.allow_patterns
      })
    ])

    let tracked_files = initial_tracked_files
    let untracked_files = initial_untracked_files

    if (allowed_ignored_files.length > 0) {
      untracked_files = Array.from(
        new Set([...untracked_files, ...allowed_ignored_files])
      )
    }

    const resolved_cwd = resolve_real_path(cwd)
    const resolved_excludes = new Set<string>()
    if (params.exclude_paths && params.exclude_paths.size > 0) {
      for (const p of params.exclude_paths) {
        resolved_excludes.add(normalize_path_key(p))
      }
    }

    const repo_overrides: Array<{ rel_path: string; content: string | null }> =
      []
    if (params.override_contents && params.override_contents.size > 0) {
      for (const [abs_path, content] of params.override_contents.entries()) {
        const resolved_path = resolve_real_path(abs_path)
        resolved_excludes.add(normalize_path_key(resolved_path))
        const rel_path = path.relative(resolved_cwd, resolved_path)
        if (rel_path && !is_outside_relative(rel_path)) {
          repo_overrides.push({ rel_path, content })
        }
      }
    }

    if (resolved_excludes.size > 0) {
      const is_excluded = (rel_file: string) =>
        resolved_excludes.has(
          normalize_path_key(path.resolve(resolved_cwd, rel_file))
        )
      tracked_files = tracked_files.filter((f) => !is_excluded(f))
      untracked_files = untracked_files.filter((f) => !is_excluded(f))
    }

    if (
      tracked_files.length === 0 &&
      untracked_files.length === 0 &&
      repo_overrides.length === 0
    ) {
      await fs.promises.writeFile(params.dest_file_path, '')
      return true
    }

    if (tracked_files.length > 0 || untracked_files.length > 0) {
      if (untracked_files.length > 0) {
        temp_index_path = await create_temp_index_with_untracked({
          cwd,
          untracked_files
        })
      }

      const use_pathspecs = resolved_excludes.size > 0
      let tasks: GitDiffTask[]
      if (untracked_files.length === 0 || temp_index_path) {
        const env = temp_index_path
          ? { ...process.env, GIT_INDEX_FILE: temp_index_path }
          : undefined
        const all_files = Array.from(
          new Set([...tracked_files, ...untracked_files])
        )
        tasks = build_batched_diff_tasks({
          files: all_files,
          env,
          use_pathspecs
        })
      } else {
        tasks = [
          ...build_batched_diff_tasks({
            files: tracked_files,
            use_pathspecs
          }),
          ...untracked_files.map((file) => ({
            args: [...DIFF_BASE_ARGS, '--no-index', '--', '/dev/null', file],
            allow_failure: true,
            file_for_log: file
          }))
        ]
      }

      await run_parallel_git_to_file({
        tasks,
        cwd,
        dest_file_path: params.dest_file_path
      })
    } else {
      await fs.promises.writeFile(params.dest_file_path, '')
    }

    if (repo_overrides.length > 0) {
      const git_dir = path.resolve(
        cwd,
        (
          await exec_async({
            command: 'git',
            args: ['rev-parse', '--git-dir'],
            options: {
              cwd,
              encoding: 'utf8'
            }
          })
        ).trim()
      )
      temp_worktree_dir = await fs.promises.mkdtemp(
        path.join(os.tmpdir(), 'cwc-diff-override-')
      )

      for (const { rel_path, content } of repo_overrides) {
        const unix_rel_path = rel_path.replace(/\\/g, '/')
        if (content !== null) {
          const temp_file_path = path.join(temp_worktree_dir, rel_path)
          await fs.promises.mkdir(path.dirname(temp_file_path), {
            recursive: true
          })
          await fs.promises.writeFile(temp_file_path, content, 'utf8')
        }

        let exists_in_head = false
        try {
          await exec_async({
            command: 'git',
            args: ['cat-file', '-e', `HEAD:./${unix_rel_path}`],
            options: { cwd, encoding: 'utf8' }
          })
          exists_in_head = true
        } catch {
          exists_in_head = false
        }

        let override_diff = ''
        if (exists_in_head) {
          override_diff = await exec_async({
            command: 'git',
            args: [
              '-c',
              'core.fileMode=false',
              '--git-dir',
              git_dir,
              '--work-tree',
              temp_worktree_dir,
              '--literal-pathspecs',
              ...DIFF_BASE_ARGS,
              'HEAD',
              '--',
              unix_rel_path
            ],
            options: {
              cwd: temp_worktree_dir,
              encoding: 'utf8',
              maxBuffer: 50 * 1024 * 1024
            }
          })
        } else if (content !== null) {
          try {
            override_diff = await exec_async({
              command: 'git',
              args: [
                '--literal-pathspecs',
                ...DIFF_BASE_ARGS,
                '--no-index',
                '--',
                '/dev/null',
                unix_rel_path
              ],
              options: {
                cwd: temp_worktree_dir,
                encoding: 'utf8',
                maxBuffer: 50 * 1024 * 1024
              }
            })
          } catch (err: any) {
            if (err?.status === 1 && err.stdout) {
              override_diff = err.stdout.toString()
            } else {
              throw err
            }
          }
        }

        if (override_diff) {
          await fs.promises.appendFile(
            params.dest_file_path,
            override_diff,
            'utf8'
          )
        }
      }
    }

    return true
  } catch (error) {
    try {
      await fs.promises.unlink(params.dest_file_path)
    } catch {
      // Ignore
    }
    Logger.error({
      function_name: 'write_git_diff_to_file',
      message: 'Error writing git diff to file',
      data: error
    })
    return false
  } finally {
    if (temp_index_path) {
      try {
        await fs.promises.unlink(temp_index_path)
      } catch {
        // Ignore
      }
    }
    if (temp_worktree_dir) {
      try {
        await fs.promises.rm(temp_worktree_dir, {
          recursive: true,
          force: true
        })
      } catch {
        // Ignore
      }
    }
  }
}

export interface GitInfo {
  branch: string
  commit_hash: string
  has_git: boolean
}

export const get_git_info = async (
  workspace_folder: vscode.WorkspaceFolder
): Promise<GitInfo | null> => {
  try {
    const [branch, commit_hash] = await Promise.all([
      exec_async({
        command: 'git',
        args: ['rev-parse', '--abbrev-ref', 'HEAD'],
        options: {
          cwd: workspace_folder.uri.fsPath,
          encoding: 'utf8'
        }
      }).then((s) => s.trim()),
      exec_async({
        command: 'git',
        args: ['rev-parse', 'HEAD'],
        options: {
          cwd: workspace_folder.uri.fsPath,
          encoding: 'utf8'
        }
      }).then((s) => s.trim())
    ])

    return {
      branch,
      commit_hash,
      has_git: true
    }
  } catch {
    return null
  }
}

export const get_git_diff = async (
  workspace_folder: vscode.WorkspaceFolder
): Promise<string | null> => {
  try {
    const cwd = workspace_folder.uri.fsPath

    let total_diff = ''

    try {
      const tracked_diff = await exec_async({
        command: 'git',
        args: ['diff', '--binary', 'HEAD'],
        options: {
          cwd,
          encoding: 'utf8',
          maxBuffer: 50 * 1024 * 1024
        }
      })
      if (tracked_diff) {
        total_diff += tracked_diff
      }
    } catch (err) {
      if ((err as any).status === 1 && (err as any).stdout) {
        total_diff += (err as any).stdout.toString()
      } else {
        throw err
      }
    }

    const untracked_files_output = await exec_async({
      command: 'git',
      args: ['ls-files', '-z', '--others', '--exclude-standard'],
      options: {
        cwd,
        encoding: 'utf8',
        maxBuffer: 50 * 1024 * 1024
      }
    })
    const untracked_files = untracked_files_output
      .split('\0')
      .filter((f) => f.length > 0)

    const process_untracked_file = async (file: string) => {
      try {
        const diff_chunk = await exec_async({
          command: 'git',
          args: ['diff', '--no-index', '--binary', '--', '/dev/null', file],
          options: {
            cwd,
            encoding: 'utf8',
            maxBuffer: 50 * 1024 * 1024
          }
        })
        return diff_chunk
      } catch (err) {
        if ((err as any).status === 1 && (err as any).stdout) {
          return (err as any).stdout.toString()
        } else {
          Logger.warn({
            function_name: 'get_git_diff',
            message: `Could not create diff for file: ${file}`,
            data: err
          })
          return ''
        }
      }
    }

    const concurrency_limit = 20
    const untracked_diffs: string[] = []

    for (let i = 0; i < untracked_files.length; i += concurrency_limit) {
      const chunk = untracked_files.slice(i, i + concurrency_limit)
      const results = await Promise.all(chunk.map(process_untracked_file))
      untracked_diffs.push(...results)
    }

    total_diff += untracked_diffs.join('')

    return total_diff
  } catch (error) {
    Logger.error({
      function_name: 'get_git_diff',
      message: 'Error getting git diff',
      data: error
    })
    return null
  }
}

export const is_git_repository = async (
  workspace_folder: vscode.WorkspaceFolder
): Promise<boolean> => {
  try {
    await exec_async({
      command: 'git',
      args: ['rev-parse', '--git-dir'],
      options: {
        cwd: workspace_folder.uri.fsPath
      }
    })
    return true
  } catch {
    return false
  }
}

export const has_git_repository = async (
  workspace_folders: readonly vscode.WorkspaceFolder[]
): Promise<boolean> => {
  const statuses = await Promise.all(
    workspace_folders.map((folder) => is_git_repository(folder))
  )
  return statuses.some((has_git) => has_git)
}
