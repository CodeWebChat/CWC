export class AgenticSearchState {
  private _in_progress: boolean = false
  private _abort_controller: AbortController | null = null
  private _completion_promise: Promise<void> | null = null
  private _resolve_completion: (() => void) | null = null
  private _add_invocation: (() => void) | null = null

  get in_progress(): boolean {
    return this._in_progress
  }

  set in_progress(value: boolean) {
    this._in_progress = value
    if (value) {
      if (!this._abort_controller) {
        this._abort_controller = new AbortController()
      }
      if (!this._completion_promise) {
        this._completion_promise = new Promise<void>((resolve) => {
          this._resolve_completion = resolve
        })
      }
    } else {
      this._add_invocation = null
      if (this._abort_controller) {
        this._abort_controller.abort()
        this._abort_controller = null
      }
      if (this._resolve_completion) {
        this._resolve_completion()
        this._resolve_completion = null
        this._completion_promise = null
      }
    }
  }

  get abort_signal(): AbortSignal | undefined {
    return this._abort_controller?.signal
  }

  get add_invocation(): (() => void) | null {
    return this._add_invocation
  }

  set add_invocation(fn: (() => void) | null) {
    this._add_invocation = fn
  }

  async cancel() {
    if (this._abort_controller) {
      this._abort_controller.abort()
    }
    if (this._completion_promise) {
      await this._completion_promise
    }
  }
}
