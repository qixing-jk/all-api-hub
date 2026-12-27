import {
  getSiteRequestBudget,
  type SiteRequestBudget,
} from "~/services/accountSiteDefinitions/requestLimits"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import {
  REQUEST_SCHEDULING_PRIORITIES,
  SITE_REQUEST_SOURCES,
  SITE_REQUEST_WAIT_REASONS,
  type RequestScheduling,
  type SiteRequestWait,
} from "~/services/apiTransport/requestScheduling"
import { isTestMode } from "~/utils/core/environment"
import { normalizeUrlForOriginKey } from "~/utils/core/urlParsing"

type SiteRequestLimiterConfig = {
  enabled?: boolean
  resolveBudget?: (siteType?: string, key?: string) => SiteRequestBudget
  maxConcurrentPerSite: number
  requestsPerMinute: number
  burst: number
}

/** No transport was started for this queue item. */
export class SiteRequestDeferred extends Error {
  readonly dispatched = false
  constructor(readonly retryAt?: number) {
    super("Site request deferred before dispatch")
  }
}

type QueueItem = {
  queuedAt: number
  id: number
  wait?: SiteRequestWait
  expiry?: ReturnType<typeof setTimeout>
  unsubscribeBudget?: () => void
  /** A token-only admission runs inside a slot already held by the caller. */
  task?: () => SiteRequestLease<unknown>
  resolve: (value: unknown) => void
  reject: (reason?: unknown) => void
  signal?: AbortSignal
  abortListener?: () => void
  scheduling?: RequestScheduling
}

type SiteRequestLease<T> = {
  /** Caller-facing result, which may settle before the underlying work. */
  result: Promise<T>
  /** Underlying completion that owns the acquired concurrency slot. */
  completion: Promise<unknown>
}

type SiteLimiterState = {
  hasExplicitBudget: boolean
  pausedUntil: number
  backoffAttempts: number
  budget: SiteRequestBudget
  foregroundStreak: number
  activeCount: number
  activeBackgroundCount: number
  tokens: number
  lastRefillAt: number
  queue: QueueItem[]
  timer: ReturnType<typeof setTimeout> | undefined
  cleanupTimer: ReturnType<typeof setTimeout> | undefined
}

// Reserve one dispatch for waiting background work after five foreground requests.
const MAX_FOREGROUND_STREAK = 5

// Keep one token and one concurrency slot out of reach of queued background work
// whenever foreground work is waiting, so user actions never lose a dispatch to
// an automatic scan. Both reserves fall away once no foreground work is queued.
const FOREGROUND_RESERVED_TOKENS = 1

const IDLE_STATE_TTL_MS = 5 * 60 * 1000
const RATE_LIMIT_BACKOFF = {
  initialDelayMs: 1000,
  maxDelayMs: 30_000,
  maxExponent: 5,
  jitterRatio: 0.25,
} as const
const MAX_TIMER_DELAY_MS = 2_147_483_647

/** Resolves the canonical site origin used by process-local request limiting. */
export function resolveSiteRequestLimitKey(baseUrl: string): string {
  return normalizeUrlForOriginKey(baseUrl, {
    lowerCase: true,
    stripTrailingSlashes: true,
  })
}

const getAbortReason = (signal: AbortSignal): unknown =>
  signal.reason ?? new DOMException("The operation was aborted", "AbortError")

// Observers may render or broadcast progress but must never prevent dispatch or cancellation.
const notifyWait = (item: QueueItem, wait: SiteRequestWait | undefined) => {
  try {
    item.scheduling?.onWait?.(wait, item.id)
  } catch {
    /* The queue retains ownership. */
  }
}

const detachAbortListener = (item: QueueItem): void => {
  clearTimeout(item.expiry)
  item.unsubscribeBudget?.()
  if (item.wait) notifyWait(item, undefined)
  if (!item.signal || !item.abortListener) return

  item.signal.removeEventListener("abort", item.abortListener)
  item.abortListener = undefined
}

/**
 * Resolve a numeric limiter config field and reject NaN/Infinity early.
 */
function resolveFiniteNumber(
  config: SiteRequestLimiterConfig,
  field: keyof Pick<
    SiteRequestLimiterConfig,
    "maxConcurrentPerSite" | "requestsPerMinute" | "burst"
  >,
): number {
  const value = Number(config[field])
  if (!Number.isFinite(value)) {
    throw new TypeError(`Site request limiter ${field} must be a finite number`)
  }
  return value
}

/**
 * Resolve a limiter field that must create at least one slot/token.
 */
function resolvePositiveInteger(
  config: SiteRequestLimiterConfig,
  field: keyof Pick<SiteRequestLimiterConfig, "maxConcurrentPerSite" | "burst">,
): number {
  const value = resolveFiniteNumber(config, field)
  if (value < 1) {
    throw new TypeError(`Site request limiter ${field} must be >= 1`)
  }
  return Math.floor(value)
}

/**
 * Resolve a limiter rate field where zero disables queued throttling.
 */
function resolveNonNegativeNumber(
  config: SiteRequestLimiterConfig,
  field: keyof Pick<SiteRequestLimiterConfig, "requestsPerMinute">,
): number {
  const value = resolveFiniteNumber(config, field)
  if (value < 0) {
    throw new TypeError(`Site request limiter ${field} must be >= 0`)
  }
  return value
}

/**
 * Creates a per-site priority token-bucket limiter with FIFO within each lane. Each lease retains its
 * concurrency slot until completion, even if its caller result settles first.
 *
 * Queued foreground work keeps one token and one concurrency slot out of reach of background work for
 * as long as it waits, so an automatic scan cannot make a user action wait for a later dispatch.
 *
 * Optional site-type budgets share the same origin state, including when callers
 * supply conflicting types. Conflicts tighten the budget without refilling tokens.
 */
export function createSiteRequestLeaseLimiter(
  config: SiteRequestLimiterConfig,
) {
  const enabled = config.enabled !== false
  const maxConcurrentPerSite = resolvePositiveInteger(
    config,
    "maxConcurrentPerSite",
  )
  const capacity = resolvePositiveInteger(config, "burst")
  const requestsPerMinute = resolveNonNegativeNumber(
    config,
    "requestsPerMinute",
  )
  const states = new Map<string, SiteLimiterState>()

  let sequence = 0
  const listeners = new Set<() => void>()
  const observations = {
    cooldown(key: string) {
      const until = states.get(key)?.pausedUntil
      return until && until > Date.now() ? until : undefined
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }

  const runWithoutLimit = async <T>(
    task: () => SiteRequestLease<T>,
  ): Promise<T> => {
    const lease = task()
    void Promise.resolve(lease.completion).catch(() => undefined)
    return await lease.result
  }

  if (!enabled || requestsPerMinute <= 0) {
    const unlimited = async <T>(
      _key: string,
      task: () => SiteRequestLease<T>,
      signal?: AbortSignal,
      _scheduling?: RequestScheduling,
    ): Promise<T> => {
      if (signal?.aborted) throw getAbortReason(signal)
      return await runWithoutLimit(task)
    }
    return Object.assign(unlimited, {
      ...observations,
      pause: (_key: string, _retryAfter?: string) => {},
      reserveInLease: async (_key: string, signal?: AbortSignal) => {
        signal?.throwIfAborted()
        return () => true
      },
    })
  }

  const refillTokens = (state: SiteLimiterState) => {
    const now = Date.now()
    const elapsedMs = Math.max(0, now - state.lastRefillAt)
    if (elapsedMs <= 0) return

    state.tokens = Math.min(
      state.budget.burst,
      state.tokens + elapsedMs * (state.budget.requestsPerMinute / 60_000),
    )
    state.lastRefillAt = now
  }

  const getState = (key: string, siteType?: string) => {
    const budget = config.resolveBudget?.(siteType, key) ?? {
      maxConcurrentPerSite,
      requestsPerMinute,
      burst: capacity,
    }
    let state = states.get(key)
    if (!state) {
      state = {
        hasExplicitBudget: siteType !== undefined,
        pausedUntil: 0,
        backoffAttempts: 0,
        budget,
        foregroundStreak: 0,
        activeCount: 0,
        activeBackgroundCount: 0,
        tokens: budget.burst,
        lastRefillAt: Date.now(),
        queue: [],
        timer: undefined,
        cleanupTimer: undefined,
      }
      states.set(key, state)
      return state
    }

    if (siteType !== undefined && config.resolveBudget) {
      refillTokens(state)
      const previousCapacity = state.budget.burst
      state.budget = state.hasExplicitBudget
        ? {
            maxConcurrentPerSite: Math.min(
              state.budget.maxConcurrentPerSite,
              budget.maxConcurrentPerSite,
            ),
            requestsPerMinute: Math.min(
              state.budget.requestsPerMinute,
              budget.requestsPerMinute,
            ),
            burst: Math.min(state.budget.burst, budget.burst),
          }
        : budget
      state.hasExplicitBudget = true
      state.tokens = Math.min(
        state.tokens,
        state.tokens + state.budget.burst - previousCapacity,
      )
    }

    if (state.cleanupTimer) {
      clearTimeout(state.cleanupTimer)
      state.cleanupTimer = undefined
    }

    return state
  }

  const scheduleCleanup = (key: string, state: SiteLimiterState) => {
    if (state.activeCount > 0 || state.queue.length > 0 || state.timer) return
    if (state.cleanupTimer) return

    const cleanup = () => {
      state.cleanupTimer = undefined
      if (
        state.activeCount > 0 ||
        state.queue.length > 0 ||
        state.timer ||
        states.get(key) !== state
      ) {
        return
      }
      const remainingPause = state.pausedUntil - Date.now()
      if (remainingPause > 0) {
        state.cleanupTimer = setTimeout(
          cleanup,
          Math.min(remainingPause, MAX_TIMER_DELAY_MS),
        )
        return
      }
      states.delete(key)
    }
    state.cleanupTimer = setTimeout(
      cleanup,
      Math.min(
        MAX_TIMER_DELAY_MS,
        Math.max(IDLE_STATE_TTL_MS, state.pausedUntil - Date.now()),
      ),
    )
  }

  const observeQueue = (
    state: SiteLimiterState,
    reason: SiteRequestWait["reason"],
    earliestAt?: number,
  ) => {
    for (const item of state.queue) {
      if (
        !item.scheduling?.onWait ||
        (item.wait?.reason === reason && item.wait.earliestAt === earliestAt)
      )
        continue
      item.wait = {
        id: item.id,
        source: item.scheduling.source ?? SITE_REQUEST_SOURCES.Request,
        queuedAt: item.queuedAt,
        reason,
        earliestAt,
      }
      notifyWait(item, item.wait)
    }
  }

  const schedule = (key: string, state: SiteLimiterState): void => {
    if (state.timer) {
      clearTimeout(state.timer)
      state.timer = undefined
    }

    const now = Date.now()
    const pauseMs = state.pausedUntil - now
    for (let index = state.queue.length - 1; index >= 0; index--) {
      const item = state.queue[index]!
      const deadline = item.scheduling?.deadlineAt ?? Infinity
      if (
        deadline > now &&
        (pauseMs <= 0 ||
          (!item.scheduling?.deferOnCooldown && deadline > state.pausedUntil))
      )
        continue
      state.queue.splice(index, 1)
      detachAbortListener(item)
      item.reject(
        new SiteRequestDeferred(pauseMs > 0 ? state.pausedUntil : undefined),
      )
    }
    if (pauseMs > 0 && state.queue.length > 0) {
      observeQueue(state, SITE_REQUEST_WAIT_REASONS.Cooldown, state.pausedUntil)
      state.timer = setTimeout(
        () => {
          state.timer = undefined
          schedule(key, state)
        },
        Math.min(pauseMs, MAX_TIMER_DELAY_MS),
      )
      return
    }

    const maxConcurrentPerSite = state.budget.maxConcurrentPerSite
    const refillRatePerMs = state.budget.requestsPerMinute / 60_000
    const foregroundTokenReserve =
      state.budget.burst > 1 ? FOREGROUND_RESERVED_TOKENS : 0

    while (state.queue.length > 0) {
      // All slots can be held by requests waiting for their own preflight
      // tokens. Only work needing another slot has to wait for a completion.
      const hasSlot = state.activeCount < maxConcurrentPerSite
      refillTokens(state)

      // Waiting foreground work jumps the declared queue order, and keeps one
      // token and one concurrency slot out of reach of a background turn, so an
      // automatic scan can never turn a user action into a delayed request.
      let budgetDelay = Infinity
      const ready = (item: QueueItem) => {
        if (!hasSlot && item.task) return false
        const delay = item.scheduling?.budget?.delayMs() ?? 0
        if (delay === 0) return true
        budgetDelay = Math.min(budgetDelay, delay)
        return false
      }
      const foregroundIndex = state.queue.findIndex(
        (item) =>
          ready(item) &&
          item.scheduling?.priority !==
            REQUEST_SCHEDULING_PRIORITIES.Background,
      )
      const hasForegroundWork = foregroundIndex >= 0
      const backgroundIndex = state.queue.findIndex(
        (item) =>
          ready(item) &&
          item.scheduling?.priority ===
            REQUEST_SCHEDULING_PRIORITIES.Background,
      )
      if (!hasForegroundWork && backgroundIndex < 0) {
        if (Number.isFinite(budgetDelay)) {
          observeQueue(
            state,
            SITE_REQUEST_WAIT_REASONS.Budget,
            Date.now() + budgetDelay,
          )
          state.timer = setTimeout(
            () => schedule(key, state),
            Math.min(budgetDelay, MAX_TIMER_DELAY_MS),
          )
          return
        }
        observeQueue(state, SITE_REQUEST_WAIT_REASONS.Capacity)
        break
      }
      const backgroundTakesTurn =
        hasForegroundWork &&
        backgroundIndex >= 0 &&
        state.foregroundStreak >= MAX_FOREGROUND_STREAK &&
        state.activeBackgroundCount < Math.max(1, maxConcurrentPerSite - 1)
      // A background turn spends reserve capacity, so waiting foreground work
      // takes the turn instead whenever that reserve is not actually available.
      const requiredTokens = backgroundTakesTurn
        ? foregroundTokenReserve + 1
        : 1
      const index =
        !hasForegroundWork ||
        (backgroundTakesTurn && state.tokens >= requiredTokens)
          ? backgroundIndex
          : foregroundIndex

      if (state.tokens < 1) {
        const waitMs = Math.max(
          1,
          Math.ceil((1 - state.tokens) / refillRatePerMs),
        )
        observeQueue(
          state,
          SITE_REQUEST_WAIT_REASONS.Budget,
          Date.now() + waitMs,
        )
        state.timer = setTimeout(() => {
          state.timer = undefined
          schedule(key, state)
        }, waitMs)
        return
      }

      const budget = state.queue[index]?.scheduling?.budget
      if (budget && !budget.tryAcquire()) continue

      // Abort dispatch is synchronous: queued handlers remove their item before
      // this turn, and this turn detaches the handler before starting the task.
      const [item] = state.queue.splice(index, 1)
      if (!item) {
        // Unreachable: the loop guard keeps `state.queue` non-empty, so the
        // spliced slot always yields an item.
        break
      }
      const isBackground =
        item.scheduling?.priority === REQUEST_SCHEDULING_PRIORITIES.Background
      state.foregroundStreak =
        isBackground || backgroundIndex < 0 ? 0 : state.foregroundStreak + 1
      detachAbortListener(item)

      state.tokens -= 1
      if (!item.task) {
        const generation = state.backoffAttempts
        item.resolve(() => generation === state.backoffAttempts)
        continue
      }
      state.activeCount += 1
      if (isBackground) state.activeBackgroundCount += 1
      void Promise.resolve()
        .then(item.task)
        .then((lease) => {
          void lease.result.then(item.resolve, item.reject)
          return Promise.resolve(lease.completion).then(
            () => undefined,
            () => undefined,
          )
        }, item.reject)
        .finally(() => {
          state.activeCount -= 1
          if (isBackground) state.activeBackgroundCount -= 1
          schedule(key, state)
          scheduleCleanup(key, state)
        })
    }

    scheduleCleanup(key, state)
  }

  const enqueue = async <T>(
    key: string,
    task: (() => SiteRequestLease<T>) | undefined,
    signal?: AbortSignal,
    scheduling?: RequestScheduling,
    siteType?: string,
  ): Promise<T> => {
    if (signal?.aborted) throw getAbortReason(signal)
    if (!key && task) return await runWithoutLimit(task)

    const state = getState(key, siteType)

    return await new Promise<T>((resolve, reject) => {
      const item: QueueItem = {
        id: ++sequence,
        queuedAt: Date.now(),
        task,
        resolve: (value) => resolve(value as T),
        reject,
        signal,
        scheduling,
      }

      if (signal) {
        item.abortListener = () => {
          const queueIndex = state.queue.indexOf(item)
          if (queueIndex < 0) return

          state.queue.splice(queueIndex, 1)
          detachAbortListener(item)
          reject(getAbortReason(signal))
          schedule(key, state)
        }
        signal.addEventListener("abort", item.abortListener, { once: true })
      }

      if (scheduling?.deadlineAt !== undefined) {
        item.expiry = setTimeout(
          () => schedule(key, state),
          Math.max(0, scheduling.deadlineAt - Date.now()),
        )
      }
      item.unsubscribeBudget = scheduling?.budget?.onRelease?.(() =>
        schedule(key, state),
      )
      state.queue.push(item)
      schedule(key, state)
    })
  }
  const admit = <T>(
    key: string,
    task: () => SiteRequestLease<T>,
    signal?: AbortSignal,
    scheduling?: RequestScheduling,
    siteType?: string,
  ) => enqueue(key, task, signal, scheduling, siteType)

  return Object.assign(admit, {
    ...observations,
    reserveInLease: (
      key: string,
      signal?: AbortSignal,
      scheduling?: RequestScheduling,
    ) => enqueue<() => boolean>(key, undefined, signal, scheduling),
    /** Pauses future dispatches; the failed request is never replayed here. */
    pause(key: string, retryAfter?: string) {
      if (!key) return
      const state = getState(key)
      const seconds =
        retryAfter?.trim() && /^\d+(?:\.\d+)?$/.test(retryAfter.trim())
          ? Number(retryAfter)
          : NaN
      const date =
        retryAfter &&
        /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i.test(retryAfter.trim())
          ? Date.parse(retryAfter)
          : NaN
      const serverDelay = Number.isFinite(seconds)
        ? seconds * 1000
        : date - Date.now()
      const backoff = Math.min(
        RATE_LIMIT_BACKOFF.maxDelayMs,
        RATE_LIMIT_BACKOFF.initialDelayMs *
          2 ** Math.min(state.backoffAttempts, RATE_LIMIT_BACKOFF.maxExponent),
      )
      const delay =
        Number.isFinite(serverDelay) && serverDelay >= 0
          ? serverDelay
          : backoff * (1 + Math.random() * RATE_LIMIT_BACKOFF.jitterRatio)
      state.backoffAttempts += 1
      const until = Math.max(state.pausedUntil, Date.now() + Math.ceil(delay))
      const changed = until !== state.pausedUntil
      state.pausedUntil = until
      if (changed)
        for (const listener of listeners) {
          try {
            listener()
          } catch {
            /* A detached UI cannot interrupt scheduling. */
          }
        }
      schedule(key, state)
    },
  })
}

const productionSiteRequestLeaseLimiter = createSiteRequestLeaseLimiter({
  ...getSiteRequestBudget(),
  enabled: !isTestMode(),
  resolveBudget: getSiteRequestBudget,
})

/**
 * Runs a request through the limiter while retaining its slot until the
 * supplied underlying completion settles.
 */
export async function withSiteApiRequestLease<T>(
  key: string,
  task: () => SiteRequestLease<T>,
  signal?: AbortSignal,
  scheduling?: RequestScheduling,
  siteType?: string,
): Promise<T> {
  return await productionSiteRequestLeaseLimiter(
    key,
    task,
    signal,
    scheduling,
    siteType,
  )
}

/**
 * Charge a sequential preflight inside an active same-origin lease. The caller
 * retains its slot and original token. A new cooldown invalidates the preflight.
 */
export function reserveSiteRequestTokenInLease(
  url: string,
  signal?: AbortSignal,
  scheduling?: RequestScheduling,
): Promise<() => boolean> {
  return productionSiteRequestLeaseLimiter.reserveInLease(
    resolveSiteRequestLimitKey(url),
    signal,
    scheduling,
  )
}

/** Read the currently enforced deadline in this execution context. */
export function getSiteCooldown(url: string) {
  return productionSiteRequestLeaseLimiter.cooldown(
    resolveSiteRequestLimitKey(url),
  )
}

/** Re-read the relevant origin when the server extends its pause. */
export const subscribeSiteCooldown = productionSiteRequestLeaseLimiter.subscribe

/** Shares server throttling feedback across callers of the actual API origin. */
export function reportSiteRateLimit(key: string, retryAfter?: string): void {
  productionSiteRequestLeaseLimiter.pause(key, retryAfter)
}

/** Reports native HTTP throttling without reading or transforming the body. */
export function reportSiteRateLimitResponse(
  url: string,
  response: Pick<Response, "status" | "headers">,
): void {
  if (response.status === 429)
    reportSiteRateLimit(
      resolveSiteRequestLimitKey(url),
      response.headers.get("retry-after") ?? undefined,
    )
}

/** Runs a native provider's complete HTTP operation through the shared origin queue. */
export async function withSiteApiRequestTask<T>(
  url: string,
  task: () => Promise<T>,
  signal?: AbortSignal,
  scheduling?: RequestScheduling,
  siteType?: string,
): Promise<T> {
  const admission = composeAbortSignals([signal, scheduling?.queueSignal])
  try {
    return await withSiteApiRequestLease(
      resolveSiteRequestLimitKey(url),
      () => {
        signal?.throwIfAborted()
        const result = Promise.resolve(task())
        return {
          result,
          completion: result.then(
            () => undefined,
            () => undefined,
          ),
        }
      },
      admission.signal,
      scheduling,
      siteType,
    )
  } finally {
    admission.dispose()
  }
}
