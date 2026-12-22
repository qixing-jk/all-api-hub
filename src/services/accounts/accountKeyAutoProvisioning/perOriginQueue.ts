import { createKeyedTaskQueue } from "~/services/core/keyedTaskQueue"

/**
 * Process items sequentially per key while allowing different keys to run concurrently.
 *
 * This is used to apply per-site-origin rate limiting for bulk operations:
 * - Items with the same key are processed one at a time (no overlap).
 * - Items with different keys are not globally serialized.
 */
export async function runPerKeySequential<T>(params: {
  items: T[]
  concurrency: number
  getKey: (item: T) => string
  shouldContinue?: () => boolean
  worker: (item: T) => Promise<void>
}): Promise<void> {
  const { items, getKey, shouldContinue, worker } = params

  // Queue accounts individually so a busy origin rejoins behind waiting sites.
  const queue = createKeyedTaskQueue({ concurrency: params.concurrency })
  let failure: { error: unknown } | undefined
  await Promise.all(
    items.map((item) =>
      queue.run(getKey(item), async () => {
        if (failure || (shouldContinue && !shouldContinue())) return
        try {
          await worker(item)
        } catch (error) {
          // Stop dispatching and let active accounts drain before reporting failure.
          failure ??= { error }
        }
      }),
    ),
  )
  if (failure) throw failure.error
}
