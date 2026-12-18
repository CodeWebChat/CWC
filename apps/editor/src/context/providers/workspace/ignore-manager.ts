import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { IGNORED_LOCK_FILES } from '@/constants/ignored-lock-files'
import { Logger } from '@shared/utils/logger'
import { Ignore, prefix_gitignore_rules } from '@/context/utils/ignore'

const HIDDEN_ENTRIES_SET = new Set(['.git', '.DS_Store', 'node_modules'])

export const to_ignore_target = (params: {
  target_path: string
  is_directory: boolean
}): string => {
  if (
    !params.is_directory ||
    !params.target_path ||
    params.target_path.endsWith('/')
  ) {
    return params.target_path
  }
  return `${params.target_path}/`
}

export interface IgnoreManagerDeps {
  get_workspace_roots: () => string[]
  get_workspace_root_for_file: (file_path: string) => string | undefined
  is_file_watcher_paused: () => boolean
  on_ignore_rules_changed: (should_reconcile: boolean) => void
}

export class IgnoreManager implements vscode.Disposable {
  private _workspace_gitignores = new Map<string, Ignore>()
  private _default_ignore_patterns = new Ignore().add([...IGNORED_LOCK_FILES])
  private _gitignore_watcher: vscode.FileSystemWatcher
  private _gitignore_load_version = 0
  private _pending_gitignore_reconcile = false
  private _latest_gitignore_load: Promise<void> = Promise.resolve()
  private _is_disposed = false

  constructor(private _deps: IgnoreManagerDeps) {
    this._gitignore_watcher =
      vscode.workspace.createFileSystemWatcher('**/.gitignore')
    this._gitignore_watcher.onDidCreate(() =>
      this.load_all_gitignore_files({ should_reconcile: true })
    )
    this._gitignore_watcher.onDidChange(() =>
      this.load_all_gitignore_files({ should_reconcile: true })
    )
    this._gitignore_watcher.onDidDelete(() =>
      this.load_all_gitignore_files({ should_reconcile: true })
    )
  }

  dispose() {
    this._is_disposed = true
    this._latest_gitignore_load = Promise.resolve()
    this._gitignore_watcher.dispose()
  }

  load_all_gitignore_files(options?: {
    should_reconcile?: boolean
  }): Promise<void> {
    if (this._is_disposed) {
      return Promise.resolve()
    }

    if (this._deps.is_file_watcher_paused()) {
      return this._latest_gitignore_load
    }

    const load_version = ++this._gitignore_load_version
    if (options?.should_reconcile) {
      this._pending_gitignore_reconcile = true
    }

    this._latest_gitignore_load = this._run_gitignore_load(load_version)
    return this._latest_gitignore_load
  }

  private async _run_gitignore_load(load_version: number): Promise<void> {
    const workspace_roots = this._deps.get_workspace_roots()
    const next_gitignores = new Map<string, Ignore>()

    for (const root of workspace_roots) {
      const root_gitignore = new Ignore()
      next_gitignores.set(root, root_gitignore)

      if (!fs.existsSync(root)) continue

      const gitignore_files: string[] = []
      const visited = new Set<string>()

      const walk = async (dir_path: string) => {
        if (visited.has(dir_path)) return
        visited.add(dir_path)

        try {
          const entries = await fs.promises.readdir(dir_path, {
            withFileTypes: true
          })

          const subdirs: string[] = []
          for (const entry of entries) {
            if (entry.isSymbolicLink()) continue

            if (HIDDEN_ENTRIES_SET.has(entry.name)) continue

            const full_path = path.join(dir_path, entry.name)

            if (entry.isDirectory()) {
              subdirs.push(full_path)
            } else if (entry.name === '.gitignore') {
              gitignore_files.push(full_path)
            }
          }

          for (const subdir of subdirs) {
            await walk(subdir)
          }
        } catch {
          // Ignore
        }
      }

      await walk(root)

      for (const gitignore_path of gitignore_files) {
        const relative_gitignore_path = path.relative(
          root,
          path.dirname(gitignore_path)
        )

        try {
          const gitignore_content = await fs.promises.readFile(
            gitignore_path,
            'utf-8'
          )
          const rules_with_prefix = prefix_gitignore_rules({
            gitignore_content,
            relative_dir_path: relative_gitignore_path
          })

          root_gitignore.add(rules_with_prefix)
        } catch (error) {
          Logger.error({
            function_name: 'load_all_gitignore_files',
            message: `Error reading .gitignore at ${gitignore_path}`,
            data: error
          })
        }
      }
    }

    if (load_version !== this._gitignore_load_version) {
      await this._latest_gitignore_load
      return
    }

    if (this._is_disposed) {
      return
    }

    const should_reconcile = this._pending_gitignore_reconcile
    this._pending_gitignore_reconcile = false

    this._workspace_gitignores = next_gitignores
    this._deps.on_ignore_rules_changed(should_reconcile)
  }

  is_hidden_name(name: string): boolean {
    return HIDDEN_ENTRIES_SET.has(name)
  }

  is_path_hidden(params: { file_path: string }): boolean {
    const workspace_root = this._deps.get_workspace_root_for_file(
      params.file_path
    )
    if (!workspace_root) {
      const basename = path.basename(params.file_path)
      return !!basename && HIDDEN_ENTRIES_SET.has(basename)
    }

    const relative_path = path.relative(workspace_root, params.file_path)
    if (!relative_path || relative_path.trim() === '') {
      return false
    }

    return relative_path
      .split(/[/\\]/)
      .some((part) => HIDDEN_ENTRIES_SET.has(part))
  }

  is_excluded(params: {
    relative_path: string
    workspace_root?: string
  }): boolean {
    if (!params.relative_path || params.relative_path.trim() === '') {
      return false
    }

    if (
      params.relative_path
        .split(/[/\\]/)
        .some((part) => HIDDEN_ENTRIES_SET.has(part))
    ) {
      return true
    }

    const roots_to_check = params.workspace_root
      ? [params.workspace_root]
      : this._deps.get_workspace_roots()

    for (const root of roots_to_check) {
      if (this._workspace_gitignores.get(root)?.ignores(params.relative_path)) {
        return true
      }
    }

    return false
  }

  private _check_path_ignored(params: {
    file_path: string
    is_directory: boolean
    include_gitignore: boolean
  }): boolean {
    if (this.is_path_hidden({ file_path: params.file_path })) {
      return true
    }

    const workspace_root = this._deps.get_workspace_root_for_file(
      params.file_path
    )
    if (!workspace_root) {
      const basename = path.basename(params.file_path)
      if (!basename || basename.trim() === '') return false
      const target = to_ignore_target({
        target_path: basename,
        is_directory: params.is_directory
      })
      return this._default_ignore_patterns.ignores(target)
    }

    const relative_path = path.relative(workspace_root, params.file_path)
    if (!relative_path || relative_path.trim() === '') return false

    const target = to_ignore_target({
      target_path: relative_path,
      is_directory: params.is_directory
    })

    const gitignore = params.include_gitignore
      ? this._workspace_gitignores.get(workspace_root)
      : undefined
    return (
      (gitignore ? gitignore.ignores(target) : false) ||
      this._default_ignore_patterns.ignores(target)
    )
  }

  is_path_ignored(params: {
    file_path: string
    is_directory?: boolean
  }): boolean {
    return this._check_path_ignored({
      file_path: params.file_path,
      is_directory: params.is_directory ?? false,
      include_gitignore: true
    })
  }

  is_ignored_by_patterns(params: {
    file_path: string
    is_directory?: boolean
  }): boolean {
    return this._check_path_ignored({
      file_path: params.file_path,
      is_directory: params.is_directory ?? false,
      include_gitignore: false
    })
  }
}
