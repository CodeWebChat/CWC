import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { IGNORED_LOCK_FILES } from '@/constants/ignored-lock-files'
import { Logger } from '@shared/utils/logger'
import { Ignore, prefix_gitignore_rules } from '@/context/utils/ignore'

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
  private _user_ignore_patterns = new Ignore()
  private _user_allow_patterns = new Ignore()
  private _workspace_ignore_patterns = new Map<string, Ignore>()
  private _workspace_allow_patterns = new Map<string, Ignore>()
  private _gitignore_watcher: vscode.FileSystemWatcher
  private _config_change_handler: vscode.Disposable
  private _gitignore_load_version = 0
  private _pending_gitignore_reconcile = false
  private _latest_gitignore_load: Promise<void> = Promise.resolve()
  private _is_disposed = false

  constructor(private _deps: IgnoreManagerDeps) {
    this.load_ignore_patterns()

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

    this._config_change_handler = vscode.workspace.onDidChangeConfiguration(
      (event) => {
        if (
          event.affectsConfiguration('codeWebChat.ignorePatterns') ||
          event.affectsConfiguration('codeWebChat.allowPatterns')
        ) {
          this.load_ignore_patterns()
          this._deps.on_ignore_rules_changed(true)
        }
      }
    )
  }

  dispose() {
    this._is_disposed = true
    this._latest_gitignore_load = Promise.resolve()
    this._gitignore_watcher.dispose()
    this._config_change_handler.dispose()
  }

  load_ignore_patterns() {
    const build_patterns = (config: vscode.WorkspaceConfiguration) => {
      const patterns =
        config.get<string[]>('ignorePatterns') ??
        config.inspect<string[]>('ignorePatterns')?.defaultValue ??
        []
      const ignore_matcher = new Ignore()
        .add(patterns)
        .add(['node_modules', '.DS_Store', ...IGNORED_LOCK_FILES])

      const allow_patterns =
        config.get<string[]>('allowPatterns') ??
        config.inspect<string[]>('allowPatterns')?.defaultValue ??
        []
      const allow_matcher = new Ignore().add(allow_patterns)

      return { ignore_matcher, allow_matcher }
    }

    const global_patterns = build_patterns(
      vscode.workspace.getConfiguration('codeWebChat')
    )
    this._user_ignore_patterns = global_patterns.ignore_matcher
    this._user_allow_patterns = global_patterns.allow_matcher

    this._workspace_ignore_patterns.clear()
    this._workspace_allow_patterns.clear()
    for (const root of this._deps.get_workspace_roots()) {
      const folder_patterns = build_patterns(
        vscode.workspace.getConfiguration('codeWebChat', vscode.Uri.file(root))
      )
      this._workspace_ignore_patterns.set(root, folder_patterns.ignore_matcher)
      this._workspace_allow_patterns.set(root, folder_patterns.allow_matcher)
    }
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

            if (entry.name === '.git' || entry.name === 'node_modules') continue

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

  get_allow_patterns(workspace_root: string): Ignore {
    return (
      this._workspace_allow_patterns.get(workspace_root) ??
      this._user_allow_patterns
    )
  }

  private _get_ignore_patterns(workspace_root: string): Ignore {
    return (
      this._workspace_ignore_patterns.get(workspace_root) ??
      this._user_ignore_patterns
    )
  }

  private _is_allowed(params: {
    allow_patterns: Ignore
    target: string
    is_directory: boolean
  }): boolean {
    if (params.allow_patterns.matches(params.target)) {
      return true
    }
    if (!params.is_directory) {
      return false
    }
    const node_modules_index = params.target
      .split(/[/\\]/)
      .filter(Boolean)
      .lastIndexOf('node_modules')
    return params.allow_patterns.could_match_in_dir({
      dir_path: params.target,
      options:
        node_modules_index !== -1
          ? { anchored_only: true, anchored_until_index: node_modules_index }
          : undefined
    })
  }

  is_directory_excluded_when_empty(params: {
    relative_path: string
    workspace_root: string
  }): boolean {
    const dir_rel = to_ignore_target({
      target_path: params.relative_path,
      is_directory: true
    })
    if (this.get_allow_patterns(params.workspace_root).matches(dir_rel)) {
      return false
    }
    return (
      (this._workspace_gitignores
        .get(params.workspace_root)
        ?.ignores(dir_rel) ??
        false) ||
      this._get_ignore_patterns(params.workspace_root).ignores(dir_rel)
    )
  }

  is_excluded(params: {
    relative_path: string
    workspace_root?: string
  }): boolean {
    if (!params.relative_path || params.relative_path.trim() === '') {
      return false
    }

    if (params.relative_path.split(/[/\\]/).some((part) => part === '.git')) {
      return true
    }

    const is_directory = params.relative_path.endsWith('/')
    const roots_to_check = params.workspace_root
      ? [params.workspace_root]
      : this._deps.get_workspace_roots()

    for (const root of roots_to_check) {
      if (
        this._is_allowed({
          allow_patterns: this.get_allow_patterns(root),
          target: params.relative_path,
          is_directory
        })
      ) {
        continue
      }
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
      if (
        this._is_allowed({
          allow_patterns: this._user_allow_patterns,
          target,
          is_directory: params.is_directory
        })
      ) {
        return false
      }
      return this._user_ignore_patterns.ignores(target)
    }

    const relative_path = path.relative(workspace_root, params.file_path)
    if (!relative_path || relative_path.trim() === '') return false

    if (
      params.include_gitignore &&
      relative_path.split(/[/\\]/).some((part) => part === '.git')
    ) {
      return true
    }

    const target = to_ignore_target({
      target_path: relative_path,
      is_directory: params.is_directory
    })
    const allow_patterns = this.get_allow_patterns(workspace_root)
    if (
      this._is_allowed({
        allow_patterns,
        target,
        is_directory: params.is_directory
      })
    ) {
      return false
    }

    const gitignore = params.include_gitignore
      ? this._workspace_gitignores.get(workspace_root)
      : undefined
    return (
      (gitignore ? gitignore.ignores(target) : false) ||
      this._get_ignore_patterns(workspace_root).ignores(target)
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
