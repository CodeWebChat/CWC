import * as vscode from 'vscode'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { execFile, spawn } from 'child_process'
import { Logger } from '@shared/utils/logger'

const exec_async = (
  command: string,
  args: string[],
  options: any,
  input?: string
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, options, (error, stdout, stderr) => {
      if (error) {
        ;(error as any).stdout = stdout
        ;(error as any).stderr = stderr
        ;(error as any).status = error.code
        reject(error)
      } else {
        resolve(stdout.toString())
      }
    })
    if (input !== undefined) {
      child.stdin?.on('error', () => {
        // Surfaced through the exit code
      })
      child.stdin?.end(input)
    }
  })
}

const run_git_to_stream = (params: {
  args: string[]
  cwd: string
  output: fs.WriteStream
  accepted_exit_codes: number[]
  env?: NodeJS.ProcessEnv
}): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = spawn('git', params.args, {
      cwd: params.cwd,
      env: params.env,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 4096) stderr += chunk.toString()
    })

    const on_output_error = (error: Error) => {
      child.kill()
      reject(error)
    }
    params.output.once('error', on_output_error)

    // Pipe handles backpressure, so output is never accumulated in memory
    child.stdout.pipe(params.output, { end: false })

    child.once('error', (error) => {
      params.output.off('error', on_output_error)
      reject(error)
    })
    child.once('close', (code) => {
      params.output.off('error', on_output_error)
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

const list_untracked_files = async (cwd: string): Promise<string[]> => {
  const output = await exec_async(
    'git',
    ['ls-files', '-z', '--others', '--exclude-standard'],
    {
      cwd,
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024
    }
  )
  return output.split('\0').filter((f) => f.length > 0)
}

const create_temp_index_with_untracked = async (
  cwd: string
): Promise<string | null> => {
  const temp_index_path = path.join(
    os.tmpdir(),
    `cwc-diff-index-${Date.now()}-${Math.random().toString().slice(2)}`
  )
  try {
    const real_index_path = path.resolve(
      cwd,
      (
        await exec_async('git', ['rev-parse', '--git-path', 'index'], {
          cwd,
          encoding: 'utf8'
        })
      ).trim()
    )
    await fs.promises.copyFile(real_index_path, temp_index_path)

    const untracked_files = await list_untracked_files(cwd)
    if (untracked_files.length > 0) {
      await exec_async(
        'git',
        [
          '--literal-pathspecs',
          'add',
          '--intent-to-add',
          '--pathspec-from-file=-',
          '--pathspec-file-nul'
        ],
        {
          cwd,
          encoding: 'utf8',
          env: { ...process.env, GIT_INDEX_FILE: temp_index_path },
          maxBuffer: 50 * 1024 * 1024
        },
        untracked_files.join('\0') + '\0'
      )
    }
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

export const write_git_diff_to_file = async (
  workspace_folder: vscode.WorkspaceFolder,
  dest_file_path: string
): Promise<boolean> => {
  const cwd = workspace_folder.uri.fsPath
  const output = fs.createWriteStream(dest_file_path)

  try {
    const temp_index_path = await create_temp_index_with_untracked(cwd)

    if (temp_index_path) {
      try {
        await run_git_to_stream({
          args: ['diff', '--binary', 'HEAD'],
          cwd,
          output,
          accepted_exit_codes: [0, 1],
          env: { ...process.env, GIT_INDEX_FILE: temp_index_path }
        })
      } finally {
        try {
          await fs.promises.unlink(temp_index_path)
        } catch {
          // Ignore
        }
      }
    } else {
      // `git diff` exits with 1 when differences exist in some configurations
      await run_git_to_stream({
        args: ['diff', '--binary', 'HEAD'],
        cwd,
        output,
        accepted_exit_codes: [0, 1]
      })

      const untracked_files = await list_untracked_files(cwd)

      // Sequential, because all output goes into a single ordered file
      for (const file of untracked_files) {
        try {
          await run_git_to_stream({
            args: ['diff', '--no-index', '--binary', '--', '/dev/null', file],
            cwd,
            output,
            accepted_exit_codes: [0, 1]
          })
        } catch (err) {
          if (output.destroyed) throw err
          Logger.warn({
            function_name: 'write_git_diff_to_file',
            message: `Could not create diff for file: ${file}`,
            data: err
          })
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      output.once('error', reject)
      output.end(resolve)
    })
    return true
  } catch (error) {
    output.destroy()
    try {
      await fs.promises.unlink(dest_file_path)
    } catch {
      // Ignore
    }
    Logger.error({
      function_name: 'write_git_diff_to_file',
      message: 'Error writing git diff to file',
      data: error
    })
    return false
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
    const branch = (
      await exec_async('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        cwd: workspace_folder.uri.fsPath,
        encoding: 'utf8'
      })
    ).trim()

    const commit_hash = (
      await exec_async('git', ['rev-parse', 'HEAD'], {
        cwd: workspace_folder.uri.fsPath,
        encoding: 'utf8'
      })
    ).trim()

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
      const tracked_diff = await exec_async(
        'git',
        ['diff', '--binary', 'HEAD'],
        {
          cwd,
          encoding: 'utf8',
          maxBuffer: 50 * 1024 * 1024
        }
      )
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

    const untracked_files_output = await exec_async(
      'git',
      ['ls-files', '-z', '--others', '--exclude-standard'],
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: 50 * 1024 * 1024
      }
    )
    const untracked_files = untracked_files_output
      .split('\0')
      .filter((f) => f.length > 0)

    const process_untracked_file = async (file: string) => {
      try {
        const diff_chunk = await exec_async(
          'git',
          ['diff', '--no-index', '--binary', '--', '/dev/null', file],
          {
            cwd,
            encoding: 'utf8',
            maxBuffer: 50 * 1024 * 1024
          }
        )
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
    await exec_async('git', ['rev-parse', '--git-dir'], {
      cwd: workspace_folder.uri.fsPath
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
