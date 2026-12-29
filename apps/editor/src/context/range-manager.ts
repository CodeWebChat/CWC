import * as fs from 'fs'
import * as path from 'path'
import * as vscode from 'vscode'
import { RangesStorage } from '@/utils/global-workspace-storage'

export interface RangeManagerDeps {
  extension_context: vscode.ExtensionContext
  get_workspace_roots: () => string[]
  is_file_watcher_paused: () => boolean
  on_ranges_changed: () => void
}

export class RangeManager implements vscode.Disposable {
  private _file_ranges: Map<string, string> = new Map()
  private _ranges_watcher: vscode.FileSystemWatcher
  private _global_ranges_watcher: vscode.FileSystemWatcher
  private _load_version = 0
  private _latest_load: Promise<void> = Promise.resolve()
  private _is_disposed = false

  constructor(private _deps: RangeManagerDeps) {
    const watch = (watcher: vscode.FileSystemWatcher) => {
      watcher.onDidCreate(() => this.load_all_ranges())
      watcher.onDidChange(() => this.load_all_ranges())
      watcher.onDidDelete(() => this.load_all_ranges())
      return watcher
    }

    this._ranges_watcher = watch(
      vscode.workspace.createFileSystemWatcher('**/.vscode/ranges.json')
    )

    const global_ranges_file_path = RangesStorage.get_file_path(
      this._deps.extension_context
    )
    this._global_ranges_watcher = watch(
      vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(
          vscode.Uri.file(path.dirname(global_ranges_file_path)),
          path.basename(global_ranges_file_path)
        )
      )
    )
  }

  dispose() {
    this._is_disposed = true
    this._latest_load = Promise.resolve()
    this._ranges_watcher.dispose()
    this._global_ranges_watcher.dispose()
  }

  load_all_ranges(): Promise<void> {
    if (this._is_disposed) {
      return Promise.resolve()
    }

    if (this._deps.is_file_watcher_paused()) {
      return this._latest_load
    }

    const load_version = ++this._load_version
    this._latest_load = this._run_ranges_load(load_version)
    return this._latest_load
  }

  private async _run_ranges_load(load_version: number): Promise<void> {
    const workspace_roots = this._deps.get_workspace_roots()
    const next_ranges = new Map<string, string>()

    for (const workspace_root of workspace_roots) {
      const ranges_file_path = path.join(
        workspace_root,
        '.vscode',
        'ranges.json'
      )
      try {
        const content = await fs.promises.readFile(ranges_file_path, 'utf-8')
        const ranges = JSON.parse(content) as Record<string, string>
        for (const [relative_path, range] of Object.entries(ranges)) {
          const absolute_path = path.join(workspace_root, relative_path)
          next_ranges.set(absolute_path, range)
        }
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
          console.error(`Error loading ranges from ${ranges_file_path}`, e)
        }
      }
    }

    const all_global_ranges = RangesStorage.load_all(
      this._deps.extension_context
    )
    for (const workspace_root of workspace_roots) {
      const global_ranges_for_workspace =
        all_global_ranges[workspace_root] || {}
      for (const [relative_path, range] of Object.entries(
        global_ranges_for_workspace
      )) {
        const absolute_path = path.join(workspace_root, relative_path)
        if (fs.existsSync(absolute_path)) {
          next_ranges.set(absolute_path, range)
        }
      }
    }

    if (load_version !== this._load_version) {
      await this._latest_load
      return
    }

    if (this._is_disposed) {
      return
    }

    this._file_ranges = next_ranges
    this._deps.on_ranges_changed()
  }

  get_range(file_path: string): string | undefined {
    return this._file_ranges.get(file_path)
  }
}
