import type {
  BatchExecutionOptions,
  ExecutionItemResult,
  ExecutionResult,
} from "~/types/managedSiteModelSync"

/**
 * Shares model-sync ordering, progress and statistics across providers.
 * A rejected item or progress callback ends its worker and rejects the batch;
 * other workers retain their in-flight work and continue processing.
 */
export async function runModelSyncBatch<T>(
  channels: readonly T[],
  options: Pick<
    BatchExecutionOptions,
    "concurrency" | "onProgress" | "requestScheduling"
  >,
  execute: (channel: T) => Promise<ExecutionItemResult>,
  cancelled?: (channel: T) => ExecutionItemResult,
): Promise<ExecutionResult> {
  const startedAt = Date.now()
  const total = channels.length
  const results = new Array<ExecutionItemResult>(total)
  let completed = 0
  let nextIndex = 0
  let progressTail = Promise.resolve()

  const worker = async () => {
    while (
      nextIndex < total &&
      !options.requestScheduling?.queueSignal?.aborted
    ) {
      const index = nextIndex++
      const channel = channels[index]
      if (channel === undefined) break
      const result = await execute(channel)
      results[index] = result
      completed++
      const progress = { completed, total, lastResult: result }
      const persisted = progressTail.then(() => options.onProgress?.(progress))
      // Preserve completion order without letting one failed callback suppress
      // progress from other workers that are still finishing their items.
      progressTail = persisted.then(
        () => {},
        () => {},
      )
      await persisted
    }
  }

  await Promise.all(
    Array.from(
      { length: Math.max(1, Math.min(options.concurrency, total)) },
      worker,
    ),
  )

  // Unstarted channels remain selectable in history without starting another worker.
  if (cancelled && options.requestScheduling?.queueSignal?.aborted) {
    for (let index = nextIndex; index < total; index++) {
      results[index] = cancelled(channels[index]!)
    }
  }
  const items = results.filter((item): item is ExecutionItemResult => !!item)
  const limitedCount = items.filter((item) => !item.ok && item.retryAt).length
  const endedAt = Date.now()
  const successCount = items.filter((item) => item.ok).length
  return {
    items,
    statistics: {
      total,
      successCount,
      failureCount: total - successCount,
      ...(limitedCount ? { limitedCount } : {}),
      durationMs: endedAt - startedAt,
      startedAt,
      endedAt,
    },
  }
}

/** Stop exponential backoff as soon as the next attempt is cancelled. */
export async function waitForModelSyncRetry(
  attempts: number,
  queueSignal?: AbortSignal,
) {
  const backoffMs = Math.pow(2, attempts - 1) * 1000
  if (queueSignal?.aborted) return
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      queueSignal?.removeEventListener("abort", done)
      resolve()
    }
    const timer = setTimeout(done, backoffMs)
    queueSignal?.addEventListener("abort", done, { once: true })
  })
}
