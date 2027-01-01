/** Runs batch preparation or submissions with four workers, draining active work before reporting a failure. */
const BATCH_IMPORT_CONCURRENCY = 4

type BatchImportConcurrencyOptions = { signal?: AbortSignal }

const runBatchImportWorkers = async <TItem, TResult>(
  workerCount: number,
  getNextIndex: () => number | undefined,
  items: TItem[],
  mapper: (item: TItem, index: number) => Promise<TResult>,
  options: BatchImportConcurrencyOptions,
): Promise<TResult[]> => {
  const results = new Array<TResult>(items.length)
  let hasFailure = false
  let firstFailure: unknown

  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      if (hasFailure || options.signal?.aborted) return
      const index = getNextIndex()
      if (index === undefined) return

      try {
        results[index] = await mapper(items[index]!, index)
      } catch (error) {
        if (!hasFailure) {
          hasFailure = true
          firstFailure = error
        }
        return
      }
    }
  })

  await Promise.all(workers)
  options.signal?.throwIfAborted()
  if (hasFailure) throw firstFailure
  return results
}

export const mapBatchImportWithConcurrency = async <TItem, TResult>(
  items: TItem[],
  mapper: (item: TItem, index: number) => Promise<TResult>,
  options: BatchImportConcurrencyOptions = {},
): Promise<TResult[]> => {
  options.signal?.throwIfAborted()
  if (items.length === 0) {
    return []
  }

  let nextIndex = 0
  return runBatchImportWorkers(
    Math.min(BATCH_IMPORT_CONCURRENCY, items.length),
    () => {
      const index = nextIndex
      nextIndex += 1
      return index < items.length ? index : undefined
    },
    items,
    mapper,
    options,
  )
}

/**
 * Maps preview items with bounded workers while rotating between source queues.
 * The result array keeps input order, so selection and duplicate projection stay unchanged.
 */
export const mapBatchImportWithFairSourceConcurrency = async <TItem, TResult>(
  items: TItem[],
  mapper: (item: TItem, index: number) => Promise<TResult>,
  options: BatchImportConcurrencyOptions & {
    sourceKey: (item: TItem, index: number) => string
  },
): Promise<TResult[]> => {
  options.signal?.throwIfAborted()
  if (items.length === 0) return []

  const queues = new Map<string, number[]>()
  for (let index = 0; index < items.length; index += 1) {
    const key = options.sourceKey(items[index]!, index)
    const queue = queues.get(key)
    if (queue) queue.push(index)
    else queues.set(key, [index])
  }

  const sourceQueues = [...queues.values()]
  let cursor = 0
  return runBatchImportWorkers(
    Math.min(BATCH_IMPORT_CONCURRENCY, items.length),
    () => {
      for (let checked = 0; checked < sourceQueues.length; checked += 1) {
        const queue = sourceQueues[cursor]
        cursor = (cursor + 1) % sourceQueues.length
        const index = queue?.shift()
        if (index !== undefined) return index
      }
      return undefined
    },
    items,
    mapper,
    options,
  )
}
