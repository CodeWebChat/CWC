export const DIRECTORY_CONCURRENCY = 16

export const run_with_concurrency = async <T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> => {
  let next_index = 0
  const worker_count = Math.min(limit, items.length)

  await Promise.all(
    Array.from({ length: worker_count }, async () => {
      while (next_index < items.length) {
        const current_index = next_index++
        await worker(items[current_index])
      }
    })
  )
}

export type PathEventQueue = {
  enqueue_paths_event: (
    file_paths: string[],
    task: () => Promise<void>
  ) => Promise<void>
  enqueue_path_event: (
    file_path: string,
    task: () => Promise<void>
  ) => Promise<void>
}

export const create_path_event_queue = (
  is_disposed: () => boolean
): PathEventQueue => {
  const pending_path_ops = new Map<string, Promise<void>>()

  const enqueue_paths_event = (
    file_paths: string[],
    task: () => Promise<void>
  ): Promise<void> => {
    const unique_paths = Array.from(new Set(file_paths))
    const prev = Promise.all(
      unique_paths.map((p) => pending_path_ops.get(p) ?? Promise.resolve())
    )
    const next = prev
      .then(() => {
        if (!is_disposed()) {
          return task()
        }
      })
      .catch(() => {
        // Ignore
      })
    for (const p of unique_paths) {
      pending_path_ops.set(p, next)
      next.finally(() => {
        if (pending_path_ops.get(p) === next) {
          pending_path_ops.delete(p)
        }
      })
    }
    return next
  }

  const enqueue_path_event = (
    file_path: string,
    task: () => Promise<void>
  ): Promise<void> => {
    return enqueue_paths_event([file_path], task)
  }

  return {
    enqueue_paths_event,
    enqueue_path_event
  }
}
