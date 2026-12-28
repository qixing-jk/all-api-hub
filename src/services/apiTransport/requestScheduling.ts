/** Process-local scheduling intent, read again when a queued request dispatches. */
export const REQUEST_SCHEDULING_PRIORITIES = {
  Foreground: "foreground",
  Background: "background",
} as const

export type RequestSchedulingPriority =
  (typeof REQUEST_SCHEDULING_PRIORITIES)[keyof typeof REQUEST_SCHEDULING_PRIORITIES]

export const SITE_REQUEST_WAIT_REASONS = {
  Cooldown: "cooldown",
  Capacity: "capacity",
  Budget: "budget",
} as const

export const SITE_REQUEST_SOURCES = {
  Request: "request",
  Detection: "detection",
  ModelSync: "model-sync",
  VerifiedCheckin: "verified-checkin",
} as const

/** A queue snapshot contains no URL, credentials or request payload. */
export interface SiteRequestWait {
  id: number
  source: string
  queuedAt: number
  reason: (typeof SITE_REQUEST_WAIT_REASONS)[keyof typeof SITE_REQUEST_WAIT_REASONS]
  earliestAt?: number
}

/** Local token accounting. A full replacement can protect its follow-up write. */
export interface RequestBudget {
  delayMs(): number
  tryAcquire(): boolean
  beginReadWrite?(): ReadWriteBudget
  onRelease?(wake: () => void): () => void
}

export interface ReadWriteBudget {
  read: RequestBudget
  write: RequestBudget
  release(): void
}

export interface RequestScheduling {
  /** Synchronous local budget, consumed only when the origin can dispatch. */
  readonly budget?: RequestBudget
  readonly source?: string
  readonly queueSignal?: AbortSignal
  /** Absolute admission deadline. Does not time out work already sent. */
  readonly deadlineAt?: number
  readonly deferOnCooldown?: boolean
  readonly onWait?: (wait: SiteRequestWait | undefined, id: number) => void

  readonly priority: RequestSchedulingPriority
}

export interface ScheduledReadOptions {
  signal?: AbortSignal
  requestScheduling?: RequestScheduling
}

/**
 * Only priority is shared. Cancellation belongs to each consumer's signal.
 * Use independent requests for private budgets, admission deadlines or wait UI.
 */
export interface SharedReadOptions {
  signal?: AbortSignal
  requestScheduling?: Pick<RequestScheduling, "priority">
}

/**
 * Shares only pending reads for identical serializable connection configs. Each wrapper
 * owns its request identity; credentials and URL paths must not be collapsed.
 * Nested values retain their serialized identity. Completed or orphaned reads
 * never prevent a later read from seeing edits.
 */
export function sharePendingConfigRead<TConfig extends object, TResult>(
  execute: (
    config: TConfig,
    options: Required<ScheduledReadOptions>,
  ) => Promise<TResult>,
) {
  const pending = new Map<string, SharedRead<TResult>>()
  return (
    config: TConfig,
    options: SharedReadOptions = {},
  ): Promise<TResult> => {
    if (options.signal?.aborted) return Promise.reject(options.signal.reason)
    const key = JSON.stringify(
      Object.entries(config).sort(([left], [right]) =>
        left.localeCompare(right),
      ),
    )
    let read = pending.get(key)
    if (!read || read.signal.aborted) {
      const created = new SharedRead<TResult>(async (sharedOptions) => {
        try {
          return await execute(config, sharedOptions)
        } finally {
          if (pending.get(key) === created) pending.delete(key)
        }
      })
      pending.set(key, created)
      read = created
    }
    return read.read(options)
  }
}

/** A shared read retains work while any consumer still needs it. */
export class SharedRead<T> {
  private readonly controller = new AbortController()
  private readonly consumers = new Map<symbol, RequestScheduling | undefined>()
  private result?: Promise<T>

  constructor(
    private readonly execute: (
      options: Required<ScheduledReadOptions>,
    ) => Promise<T>,
  ) {}

  /** Exposes cancellation of the underlying read for cache eviction. */
  get signal() {
    return this.controller.signal
  }

  /** Joins once, promotes queued work for active consumers, and detaches on cancellation. */
  read(options: SharedReadOptions = {}): Promise<T> {
    if (options.signal?.aborted) return Promise.reject(options.signal.reason)
    if (this.signal.aborted) return Promise.reject(this.signal.reason)
    const id = Symbol()
    this.consumers.set(id, options.requestScheduling)
    const consumers = this.consumers
    const requestScheduling: RequestScheduling = {
      get priority() {
        return [...consumers.values()].some(
          (intent) =>
            intent?.priority !== REQUEST_SCHEDULING_PRIORITIES.Background,
        )
          ? REQUEST_SCHEDULING_PRIORITIES.Foreground
          : REQUEST_SCHEDULING_PRIORITIES.Background
      },
    }
    return new Promise<T>((resolve, reject) => {
      const cleanup = () => {
        options.signal?.removeEventListener("abort", cancel)
        this.consumers.delete(id)
      }
      const cancel = () => {
        cleanup()
        if (!this.consumers.size) this.controller.abort()
        reject(
          options.signal?.reason ?? new DOMException("Aborted", "AbortError"),
        )
      }
      options.signal?.addEventListener("abort", cancel, { once: true })
      if (!this.result) {
        try {
          this.result = this.execute({ signal: this.signal, requestScheduling })
        } catch (error) {
          this.result = Promise.reject(error)
        }
      }
      void this.result.then(
        (value) => {
          cleanup()
          resolve(value)
        },
        (error) => {
          cleanup()
          reject(error)
        },
      )
    })
  }
}

/** Summarize overlapping queue entries without clearing a sibling's wait. */
export function observeSiteRequestWait(
  publish: (wait?: SiteRequestWait) => void,
) {
  const waits = new Map<number, SiteRequestWait>()
  return (wait: SiteRequestWait | undefined, id: number) => {
    if (wait) waits.set(id, wait)
    else waits.delete(id)
    const pending = [...waits.values()]
    publish(
      pending.find(
        (item) => item.reason === SITE_REQUEST_WAIT_REASONS.Cooldown,
      ) ?? pending[0],
    )
  }
}
