import { CURRENCIES } from "~/constants/money"
import { usageScopeKey } from "~/services/amounts/balance"
import {
  BUDGET_LIMIT_STATES,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  MEASUREMENT_UNIT_KINDS,
  OBSERVATION_STATUSES,
  SCOPE_SELECTION_KINDS,
} from "~/services/amounts/financialConstants"
import { resolveCustomTelemetryTarget } from "~/services/apiCredentialProfiles/telemetry/config"
import {
  LEGACY_TELEMETRY_BALANCE_POSITION_ID,
  quotaWindowKey,
  selectTelemetryBalances,
} from "~/services/apiCredentialProfiles/telemetry/facts"
/**
 * Reduces normalized credential telemetry into a single "how much is left"
 * vocabulary shared by quota windows and monetary balances.
 *
 * Provider telemetry arrives in two very different shapes: coding-plan style
 * windows that already carry a remaining percentage, and wallet style balances
 * that are an absolute amount. Both answer the same user question ("will this
 * key still work tomorrow?"), so the dashboard reduces them to one urgency
 * scale instead of rendering them as unrelated facts.
 */

import {
  API_CREDENTIAL_TELEMETRY_SOURCES,
  type ApiCredentialProfile,
  type ApiCredentialTelemetryAmount,
  type ApiCredentialTelemetryBalanceFact,
  type ApiCredentialTelemetryFacts,
  type ApiCredentialTelemetryQuotaWindowFact,
  type ApiCredentialTelemetryQuotaWindowType,
  type ApiCredentialTelemetryUsageFacts,
} from "~/types/apiCredentialProfiles"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"

export const ALLOWANCE_COUNTDOWN_LABELS = {
  DaysHours: "daysHours",
  HoursMinutes: "hoursMinutes",
  Minutes: "minutes",
  Imminent: "imminent",
  Elapsed: "elapsed",
} as const

export const API_CREDENTIAL_ALLOWANCE_LEVELS = {
  Critical: "critical",
  Low: "low",
  Normal: "normal",
  Unknown: "unknown",
} as const

export type ApiCredentialAllowanceLevel =
  (typeof API_CREDENTIAL_ALLOWANCE_LEVELS)[keyof typeof API_CREDENTIAL_ALLOWANCE_LEVELS]

/**
 * Quota windows and balance runways are not directly comparable, so each gets
 * thresholds that mean the same thing to a user: "act now" and "keep an eye on
 * it". The runway thresholds assume a mostly-daily coding workload.
 */
const API_CREDENTIAL_ALLOWANCE_THRESHOLDS = {
  quotaCriticalRemainingPercent: 20,
  quotaLowRemainingPercent: 50,
  balanceCriticalRunwayDays: 3,
  balanceLowRunwayDays: 7,
  /** Runway that counts as fully comfortable when ranking mixed signals. */
  balanceComfortableRunwayDays: 14,
  /** Days before the token expires that count as "keep an eye on it". */
  expiryLowHorizonDays: 7,
  /** Days past which a distant expiry no longer outranks other signals. */
  expiryComfortableHorizonDays: 30,
} as const

export const API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS = {
  QuotaWindow: "quota-window",
  Balance: "balance",
  Grant: "grant",
  Expiry: "expiry",
  Wallet: "wallet",
} as const

export const ALLOWANCE_SIGNAL_IDS = {
  Expiry: "expiry:token",
  Wallet: "wallet:user",
  Grant: "grant:total",
} as const

export type ApiCredentialQuotaWindowAllowanceSignal = {
  kind: typeof API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.QuotaWindow
  id: string
  level: ApiCredentialAllowanceLevel
  /** Lower score means more urgent; only compares signals of equal level. */
  urgency: number
  windowType: ApiCredentialTelemetryQuotaWindowType
  window?: ApiCredentialTelemetryQuotaWindowFact
  unit: ApiCredentialTelemetryQuotaWindowFact["unit"]
  remainingPercent?: number
  used?: number
  limit?: number
  remaining?: number
  resetTime?: number
}

export type ApiCredentialBalanceAllowanceSignal = {
  kind: typeof API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Balance
  id: string
  level: ApiCredentialAllowanceLevel
  /** Lower score means more urgent; only compares signals of equal level. */
  urgency: number
  amount: number
  unit: ApiCredentialTelemetryBalanceFact["unit"]
  semantics: ApiCredentialTelemetryBalanceFact["semantics"]
  runwayDays?: number
  position?: ApiCredentialTelemetryBalanceFact["position"]
  budget?: ApiCredentialTelemetryBalanceFact["budget"]
}

export type ApiCredentialAllowanceSignal =
  | ApiCredentialQuotaWindowAllowanceSignal
  | ApiCredentialBalanceAllowanceSignal
  | ApiCredentialGrantAllowanceSignal
  | ApiCredentialExpiryAllowanceSignal
  | ApiCredentialWalletAllowanceSignal

/**
 * Signal for a token whose provider-side expiry has arrived or is close.
 *
 * new-api refuses an expired token regardless of remaining quota, so expiry is
 * judged on its own instead of being folded into a quota or balance signal.
 */
export type ApiCredentialExpiryAllowanceSignal = {
  kind: typeof API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry
  id: typeof ALLOWANCE_SIGNAL_IDS.Expiry
  level: ApiCredentialAllowanceLevel
  /** Lower score means more urgent; only compares signals of equal level. */
  urgency: number
  expiresAt: number
  /** Days until expiry, floored at 0 for already-elapsed expiries. */
  daysLeft: number
}

/**
 * Signal for the account wallet a token exposes behind its own quota.
 *
 * new-api gates every request on the account wallet; a wallet at zero funds
 * nothing even while the token still shows quota, so it is judged separately.
 */
export type ApiCredentialWalletAllowanceSignal = {
  kind: typeof API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Wallet
  id: typeof ALLOWANCE_SIGNAL_IDS.Wallet
  level: ApiCredentialAllowanceLevel
  /** Lower score means more urgent; only compares signals of equal level. */
  urgency: number
  amount: number
  unit: ApiCredentialTelemetryAmount["unit"]
}

/**
 * Signal derived from a cumulative grant the provider itself judges against:
 * new-api serves a token as `total_granted = remain + used` and
 * `total_available = remain`, and refuses the token once remain hits zero, so
 * the remaining share of the grant is the provider's own allowance scale.
 */
export type ApiCredentialGrantAllowanceSignal = {
  kind: typeof API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Grant
  id: typeof ALLOWANCE_SIGNAL_IDS.Grant
  level: ApiCredentialAllowanceLevel
  /** Lower score means more urgent; only compares signals of equal level. */
  urgency: number
  unit: ApiCredentialTelemetryAmount["unit"]
  remainingPercent: number
  granted?: number
  remaining?: number
  expiresAt?: number
}

export type ApiCredentialAllowanceCountdown = {
  totalMs: number
  days: number
  hours: number
  minutes: number
  isElapsed: boolean
}

const MILLISECONDS_PER_MINUTE = 60_000
const MILLISECONDS_PER_HOUR = 60 * MILLISECONDS_PER_MINUTE
const MILLISECONDS_PER_DAY = 24 * MILLISECONDS_PER_HOUR

/**
 * Maps an allowance level onto the shared status color tokens so meters,
 * badges, and the overview line all read the same way.
 */
export const API_CREDENTIAL_ALLOWANCE_LEVEL_CLASSES: Record<
  ApiCredentialAllowanceLevel,
  { text: string; indicator: string }
> = {
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Critical]: {
    text: "text-destructive-text",
    indicator: "bg-destructive-indicator",
  },
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Low]: {
    text: "text-warning-text",
    indicator: "bg-warning-indicator",
  },
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Normal]: {
    text: "text-success-text",
    indicator: "bg-success-indicator",
  },
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown]: {
    text: "text-muted-foreground",
    indicator: "bg-neutral-indicator",
  },
}

/** Ordering rank for allowance levels; unknown never outranks a known level. */
const ALLOWANCE_LEVEL_RANK: Record<ApiCredentialAllowanceLevel, number> = {
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Critical]: 3,
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Low]: 2,
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Normal]: 1,
  [API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown]: 0,
}

/** Checks whether two telemetry amounts describe the same unit of measure. */
function hasComparableUnits(
  left: ApiCredentialTelemetryAmount["unit"],
  right: ApiCredentialTelemetryAmount["unit"],
): boolean {
  if (
    left.kind === MEASUREMENT_UNIT_KINDS.Money &&
    right.kind === MEASUREMENT_UNIT_KINDS.Money
  ) {
    return left.currency === right.currency
  }
  if (
    left.kind === MEASUREMENT_UNIT_KINDS.Quota &&
    right.kind === MEASUREMENT_UNIT_KINDS.Quota
  ) {
    return left.code === right.code
  }
  if (
    left.kind === MEASUREMENT_UNIT_KINDS.Crypto &&
    right.kind === MEASUREMENT_UNIT_KINDS.Crypto
  )
    return left.id === right.id
  return false
}

/** Last-known percentages remain visible evidence but cannot establish current headroom. */
export function getQuotaWindowRemainingPercent(
  window: ApiCredentialTelemetryQuotaWindowFact,
): number | undefined {
  return window.status === OBSERVATION_STATUSES.Stale
    ? undefined
    : window.remainingPercent
}

/** Classifies a remaining quota percentage into an actionable level. */
export function getQuotaAllowanceLevel(
  remainingPercent: number | undefined,
): ApiCredentialAllowanceLevel {
  if (remainingPercent === undefined || !Number.isFinite(remainingPercent)) {
    return API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown
  }
  if (
    remainingPercent <
    API_CREDENTIAL_ALLOWANCE_THRESHOLDS.quotaCriticalRemainingPercent
  ) {
    return API_CREDENTIAL_ALLOWANCE_LEVELS.Critical
  }
  if (
    remainingPercent <
    API_CREDENTIAL_ALLOWANCE_THRESHOLDS.quotaLowRemainingPercent
  ) {
    return API_CREDENTIAL_ALLOWANCE_LEVELS.Low
  }
  return API_CREDENTIAL_ALLOWANCE_LEVELS.Normal
}

/**
 * Estimates how many days an absolute balance lasts at today's spend rate.
 *
 * Returns `undefined` whenever the two amounts are not the same unit of
 * measure or there is no spend to extrapolate from, so an unanswerable
 * question stays unanswered instead of turning into a made-up number.
 */
export function getBalanceRunwayDays(
  balance: ApiCredentialTelemetryBalanceFact,
  todayCost: ApiCredentialTelemetryAmount | undefined,
): number | undefined {
  if (
    !todayCost ||
    !Number.isFinite(Number(todayCost.value)) ||
    Number(todayCost.value) <= 0
  ) {
    return undefined
  }
  if (
    todayCost.status === OBSERVATION_STATUSES.Stale ||
    !balance.scope ||
    !todayCost.scope ||
    balance.status !== OBSERVATION_STATUSES.Known ||
    !Number.isFinite(balance.amount) ||
    usageScopeKey(balance.scope) !== usageScopeKey(todayCost.scope)
  )
    return undefined
  const matchingUnits = hasComparableUnits(balance.unit, todayCost.unit)
  const balanceSource = balance.position?.amount.source
  const customSource = API_CREDENTIAL_TELEMETRY_SOURCES.CustomReadOnlyEndpoint
  const legacyUsd =
    balance.position?.id === LEGACY_TELEMETRY_BALANCE_POSITION_ID &&
    balanceSource?.kind === EVIDENCE_KINDS.Legacy &&
    todayCost.source?.kind === EVIDENCE_KINDS.Legacy &&
    todayCost.unit.kind === MEASUREMENT_UNIT_KINDS.Money &&
    todayCost.unit.currency === CURRENCIES.USD
  const now = Date.now()
  if (
    !todayCost.window &&
    todayCost.source?.adapter === customSource &&
    balanceSource?.adapter === customSource &&
    balanceSource.operation === todayCost.source.operation &&
    balance.observedAt !== undefined &&
    todayCost.observedAt === balance.observedAt &&
    balance.observedAt <= now &&
    getDayKeyFromUnixSeconds(balance.observedAt / 1000) ===
      getDayKeyFromUnixSeconds(now / 1000) &&
    (legacyUsd ||
      (matchingUnits &&
        balance.scope.keys.kind === SCOPE_SELECTION_KINDS.Restricted))
  )
    return Math.max(0, balance.amount / Number(todayCost.value))

  if (
    !matchingUnits ||
    todayCost.coverage !== FINANCIAL_COVERAGE.Complete ||
    !todayCost.window ||
    !todayCost.source ||
    todayCost.source.kind === EVIDENCE_KINDS.Legacy
  )
    return undefined
  if (
    [
      balance.scope.projects,
      balance.scope.keys,
      balance.scope.models,
      balance.scope.groups,
    ].some((selection) => selection.kind === SCOPE_SELECTION_KINDS.Unknown)
  )
    return undefined
  const duration = todayCost.window.end - todayCost.window.start
  if (
    duration < MILLISECONDS_PER_DAY ||
    !Number.isFinite(duration) ||
    todayCost.observedAt === undefined ||
    todayCost.window.end > todayCost.observedAt ||
    balance.observedAt === undefined ||
    balance.observedAt < todayCost.window.end
  )
    return undefined
  return Math.max(
    0,
    (balance.amount / Number(todayCost.value)) *
      (duration / MILLISECONDS_PER_DAY),
  )
}

/** Classifies a balance runway into an actionable level. */
export function getBalanceAllowanceLevel(
  runwayDays: number | undefined,
): ApiCredentialAllowanceLevel {
  if (runwayDays === undefined || !Number.isFinite(runwayDays)) {
    return API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown
  }
  if (
    runwayDays < API_CREDENTIAL_ALLOWANCE_THRESHOLDS.balanceCriticalRunwayDays
  ) {
    return API_CREDENTIAL_ALLOWANCE_LEVELS.Critical
  }
  if (runwayDays < API_CREDENTIAL_ALLOWANCE_THRESHOLDS.balanceLowRunwayDays) {
    return API_CREDENTIAL_ALLOWANCE_LEVELS.Low
  }
  return API_CREDENTIAL_ALLOWANCE_LEVELS.Normal
}

/** The on-screen notice and scheduler honor the same pause scope. */
export function isExpiryPaused(
  profile: ApiCredentialProfile,
  signal: ApiCredentialExpiryAllowanceSignal,
) {
  return (
    profile.pausedExpiry === signal.expiresAt &&
    (!profile.pausedBeforeExpiry ||
      signal.level === API_CREDENTIAL_ALLOWANCE_LEVELS.Low)
  )
}

/** Builds one signal per quota window, keeping provider order as a tiebreak. */
function buildQuotaAllowanceSignals(
  windows: ApiCredentialTelemetryQuotaWindowFact[],
): ApiCredentialQuotaWindowAllowanceSignal[] {
  return windows.map((window) => {
    const remainingPercent = getQuotaWindowRemainingPercent(window)
    const level = getQuotaAllowanceLevel(remainingPercent)
    return {
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.QuotaWindow,
      id: `quota:${quotaWindowKey(window)}`,
      level,
      urgency:
        remainingPercent !== undefined && Number.isFinite(remainingPercent)
          ? remainingPercent / 100
          : Number.POSITIVE_INFINITY,
      windowType: window.type,
      window,
      unit: window.unit,
      remainingPercent,
      ...(window.used !== undefined ? { used: window.used } : {}),
      ...(window.limit !== undefined ? { limit: window.limit } : {}),
      ...(window.remaining !== undefined
        ? { remaining: window.remaining }
        : {}),
      ...(window.resetTime !== undefined
        ? { resetTime: window.resetTime }
        : {}),
    }
  })
}

/** Only compare a finite grant and remaining amount reported in the same units. */
function buildGrantAllowanceSignal(
  usage: ApiCredentialTelemetryUsageFacts,
): ApiCredentialGrantAllowanceSignal[] {
  const { totalGranted, totalAvailable } = usage
  if (
    usage.unlimited === true ||
    !totalGranted ||
    !totalAvailable ||
    totalGranted.status === OBSERVATION_STATUSES.Stale ||
    totalAvailable.status === OBSERVATION_STATUSES.Stale ||
    !hasComparableUnits(totalGranted.unit, totalAvailable.unit)
  )
    return []

  const granted = Number(totalGranted.value)
  const remaining = Number(totalAvailable.value)
  if (!Number.isFinite(granted) || granted <= 0 || !Number.isFinite(remaining))
    return []
  return [
    grantSignal(
      totalGranted.unit,
      (remaining / granted) * 100,
      granted,
      remaining,
    ),
  ]
}

/** Classify both canonical and legacy grants by the same bounded percentage. */
function grantSignal(
  unit: ApiCredentialTelemetryAmount["unit"],
  percent: number,
  granted: number,
  remaining: number,
): ApiCredentialGrantAllowanceSignal {
  const remainingPercent = Math.max(0, Math.min(100, percent))
  return {
    kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Grant,
    id: ALLOWANCE_SIGNAL_IDS.Grant,
    level: getQuotaAllowanceLevel(remainingPercent),
    urgency: remainingPercent / 100,
    unit,
    remainingPercent,
    granted,
    remaining,
  }
}

/**
 * Judges the token's provider-side expiry the way new-api does: once the
 * timestamp has passed the token is refused outright, and close to it the user
 * needs notice before requests start failing.
 */
export function buildExpiryAllowanceSignal(
  expiresAt: number | undefined,
  now: number,
): ApiCredentialExpiryAllowanceSignal[] {
  // new-api reports expires_at = 0 for never-expiring tokens, and the adapter
  // already drops it; anything non-positive here must stay unjudged.
  if (
    expiresAt === undefined ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= 0 ||
    !Number.isFinite(now)
  ) {
    return []
  }

  const daysLeft = Math.max(0, (expiresAt - now) / MILLISECONDS_PER_DAY)
  const level =
    daysLeft <= 0
      ? API_CREDENTIAL_ALLOWANCE_LEVELS.Critical
      : daysLeft < API_CREDENTIAL_ALLOWANCE_THRESHOLDS.expiryLowHorizonDays
        ? API_CREDENTIAL_ALLOWANCE_LEVELS.Low
        : API_CREDENTIAL_ALLOWANCE_LEVELS.Normal

  return [
    {
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry,
      id: ALLOWANCE_SIGNAL_IDS.Expiry,
      level,
      urgency:
        daysLeft /
        API_CREDENTIAL_ALLOWANCE_THRESHOLDS.expiryComfortableHorizonDays,
      expiresAt,
      daysLeft,
    },
  ]
}

/**
 * Judges the account wallet a token exposes. new-api refuses every request
 * when the wallet behind the token is empty, so a zero wallet is critical
 * regardless of how much token quota is left.
 */
function buildWalletAllowanceSignal(
  available: ApiCredentialTelemetryAmount | undefined,
): ApiCredentialWalletAllowanceSignal[] {
  if (
    !available ||
    available.status === OBSERVATION_STATUSES.Stale ||
    !Number.isFinite(Number(available.value)) ||
    (available.unit.kind !== MEASUREMENT_UNIT_KINDS.Money &&
      available.unit.kind !== MEASUREMENT_UNIT_KINDS.Quota)
  ) {
    return []
  }

  const amount = Number(available.value)
  return [
    {
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Wallet,
      id: ALLOWANCE_SIGNAL_IDS.Wallet,
      level:
        amount <= 0
          ? API_CREDENTIAL_ALLOWANCE_LEVELS.Critical
          : API_CREDENTIAL_ALLOWANCE_LEVELS.Normal,
      urgency: amount <= 0 ? 0 : Number.POSITIVE_INFINITY,
      amount,
      unit: available.unit,
    },
  ]
}

/** Builds one signal per balance, using today's spend to estimate a runway. */
function buildBalanceAllowanceSignals(
  balances: ApiCredentialTelemetryBalanceFact[],
  todayCost: ApiCredentialTelemetryAmount | undefined,
): (ApiCredentialBalanceAllowanceSignal | ApiCredentialGrantAllowanceSignal)[] {
  return balances.map((balance, index) => {
    const runwayDays = getBalanceRunwayDays(balance, todayCost)
    const budget = balance.budget
    const budgetPercent =
      budget?.limitState === BUDGET_LIMIT_STATES.Finite &&
      budget.stateObservation?.status !== OBSERVATION_STATUSES.Stale &&
      budget.limit.status === OBSERVATION_STATUSES.Known &&
      budget.remaining.status === OBSERVATION_STATUSES.Known &&
      Number(budget.limit.value) > 0
        ? (Number(budget.remaining.value) / Number(budget.limit.value)) * 100
        : undefined
    if (
      budget?.limit.source.adapter ===
        API_CREDENTIAL_TELEMETRY_SOURCES.NewApiTokenUsage &&
      budget.limit.status === OBSERVATION_STATUSES.Known &&
      budgetPercent !== undefined &&
      Number.isFinite(budgetPercent)
    ) {
      return grantSignal(
        balance.unit,
        budgetPercent,
        Number(budget.limit.value),
        balance.amount,
      )
    }
    return {
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Balance,
      id: `balance:${index}`,
      level: budget
        ? getQuotaAllowanceLevel(budgetPercent)
        : getBalanceAllowanceLevel(runwayDays),
      urgency:
        budgetPercent !== undefined
          ? budgetPercent / 100
          : runwayDays === undefined
            ? Number.POSITIVE_INFINITY
            : runwayDays /
              API_CREDENTIAL_ALLOWANCE_THRESHOLDS.balanceComfortableRunwayDays,
      amount: balance.amount,
      unit: balance.unit,
      semantics: balance.semantics,
      ...(balance.position ? { position: balance.position } : {}),
      ...(balance.budget ? { budget: balance.budget } : {}),
      ...(runwayDays !== undefined ? { runwayDays } : {}),
    }
  })
}

/**
 * An independently authenticated or anonymous usage source can report a date
 * without checking this key. Keep that date in the snapshot for inspection.
 */
export function getCredentialAllowanceFacts(
  profile: ApiCredentialProfile,
  snapshot = profile.telemetrySnapshot,
): ApiCredentialTelemetryFacts | undefined {
  const facts = snapshot?.facts
  if (
    snapshot?.source !==
      API_CREDENTIAL_TELEMETRY_SOURCES.CustomReadOnlyEndpoint ||
    !facts?.usage?.expiresAt
  )
    return facts

  const custom = profile.telemetryConfig?.customEndpoint
  try {
    if (
      custom &&
      resolveCustomTelemetryTarget(profile.baseUrl, custom).usesProfileKey
    )
      return facts
  } catch {
    // A legacy or invalid endpoint cannot establish which key was used.
  }
  return { ...facts, usage: { ...facts.usage, expiresAt: undefined } }
}

/**
 * Reduces normalized facts into allowance signals ordered from most to least
 * urgent, so callers can show the single worst number without inventing a
 * separate ranking for coding-plan and wallet style keys.
 */
export function buildAllowanceSignals(
  facts: ApiCredentialTelemetryFacts | undefined,
  now: number = Date.now(),
): ApiCredentialAllowanceSignal[] {
  if (!facts) return []

  const signals: ApiCredentialAllowanceSignal[] = [
    ...buildQuotaAllowanceSignals(facts.quota?.windows ?? []),
    ...buildBalanceAllowanceSignals(
      selectTelemetryBalances(facts),
      facts.usage?.todayCost,
    ),
    ...(facts.usage ? buildGrantAllowanceSignal(facts.usage) : []),
    ...buildExpiryAllowanceSignal(facts.usage?.expiresAt, now),
    ...buildWalletAllowanceSignal(facts.usage?.userAvailable),
  ]

  return signals.sort((left, right) => {
    const rankDelta =
      ALLOWANCE_LEVEL_RANK[right.level] - ALLOWANCE_LEVEL_RANK[left.level]
    if (rankDelta !== 0) return rankDelta
    return left.urgency - right.urgency
  })
}

/** Returns the most urgent allowance signal, or nothing when none exists. */
export function getPrimaryAllowanceSignal(
  facts: ApiCredentialTelemetryFacts | undefined,
  now: number = Date.now(),
): ApiCredentialAllowanceSignal | undefined {
  return buildAllowanceSignals(facts, now)[0]
}

/**
 * Splits the time until a quota window resets into display units.
 *
 * Returns `undefined` for a missing or unusable reset time so callers can omit
 * the countdown instead of claiming a window resets at the epoch.
 */
export function getAllowanceCountdown(
  resetTime: number | undefined,
  now: number,
): ApiCredentialAllowanceCountdown | undefined {
  if (
    resetTime === undefined ||
    !Number.isFinite(resetTime) ||
    resetTime <= 0 ||
    !Number.isFinite(now)
  ) {
    return undefined
  }

  const totalMs = resetTime - now
  if (totalMs <= 0) {
    return { totalMs, days: 0, hours: 0, minutes: 0, isElapsed: true }
  }

  return {
    totalMs,
    isElapsed: false,
    ...splitDuration(totalMs),
  }
}

/** Keep elapsed expiry and remaining reset times on the same rolling units. */
function splitDuration(totalMs: number) {
  return {
    days: Math.floor(totalMs / MILLISECONDS_PER_DAY),
    hours: Math.floor((totalMs % MILLISECONDS_PER_DAY) / MILLISECONDS_PER_HOUR),
    minutes: Math.floor(
      (totalMs % MILLISECONDS_PER_HOUR) / MILLISECONDS_PER_MINUTE,
    ),
  }
}

/** A recent expiry stays relative through the last millisecond of the horizon. */
export function getExpiryDistance(expiresAt: number, now: number) {
  const elapsed = now - expiresAt
  if (
    elapsed >
    API_CREDENTIAL_ALLOWANCE_THRESHOLDS.expiryLowHorizonDays *
      MILLISECONDS_PER_DAY
  )
    return undefined
  return splitDuration(Math.abs(elapsed))
}

/**
 * Rounds a runway down to whole days, never below one.
 *
 * Flooring keeps the badge from overstating how long a balance lasts, and the
 * one-day floor avoids reporting a usable balance as "0 days".
 */
export function formatRunwayDays(runwayDays: number): number {
  if (!Number.isFinite(runwayDays)) return 1
  return Math.max(1, Math.floor(runwayDays))
}

export type ApiCredentialAllowanceCountdownDisplayKey =
  (typeof ALLOWANCE_COUNTDOWN_LABELS)[keyof typeof ALLOWANCE_COUNTDOWN_LABELS]

export type ApiCredentialAllowanceCountdownDisplay = {
  key: ApiCredentialAllowanceCountdownDisplayKey
  values: { days?: number; hours?: number; minutes?: number }
}

/**
 * Picks the two most significant countdown units so a reset never reads as a
 * wall of numbers. Callers map the key onto a localized sentence.
 */
export function getAllowanceCountdownDisplay(
  countdown: ApiCredentialAllowanceCountdown,
): ApiCredentialAllowanceCountdownDisplay {
  if (countdown.isElapsed)
    return { key: ALLOWANCE_COUNTDOWN_LABELS.Elapsed, values: {} }
  if (countdown.days >= 1) {
    return {
      key: ALLOWANCE_COUNTDOWN_LABELS.DaysHours,
      values: { days: countdown.days, hours: countdown.hours },
    }
  }
  if (countdown.hours >= 1) {
    return {
      key: ALLOWANCE_COUNTDOWN_LABELS.HoursMinutes,
      values: { hours: countdown.hours, minutes: countdown.minutes },
    }
  }
  if (countdown.minutes >= 1) {
    return {
      key: ALLOWANCE_COUNTDOWN_LABELS.Minutes,
      values: { minutes: countdown.minutes },
    }
  }
  return { key: ALLOWANCE_COUNTDOWN_LABELS.Imminent, values: {} }
}

export type ApiCredentialAllowanceOverview = {
  totalCount: number
  /** Profiles whose telemetry produced at least one allowance signal. */
  monitoredCount: number
  /** Profiles whose most urgent signal is already critical. */
  criticalCount: number
  /** Profiles whose most urgent signal is low but not yet critical. */
  lowCount: number
  mostUrgent?: {
    profileId: string
    profileName: string
    signal: ApiCredentialAllowanceSignal
  }
}

/**
 * Summarizes a whole library into a single "is anything about to run out"
 * headline, which is the part a user actually scans for.
 */
export function buildAllowanceOverview(
  profiles: ApiCredentialProfile[],
): ApiCredentialAllowanceOverview {
  let monitoredCount = 0
  let criticalCount = 0
  let lowCount = 0
  let mostUrgent: ApiCredentialAllowanceOverview["mostUrgent"]

  for (const profile of profiles) {
    const signal = getPrimaryAllowanceSignal(
      getCredentialAllowanceFacts(profile),
    )
    if (!signal) continue

    monitoredCount += 1
    if (signal.level === API_CREDENTIAL_ALLOWANCE_LEVELS.Critical) {
      criticalCount += 1
    } else if (signal.level === API_CREDENTIAL_ALLOWANCE_LEVELS.Low) {
      lowCount += 1
    }

    if (signal.level === API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown) continue

    if (
      !mostUrgent ||
      ALLOWANCE_LEVEL_RANK[signal.level] >
        ALLOWANCE_LEVEL_RANK[mostUrgent.signal.level] ||
      (ALLOWANCE_LEVEL_RANK[signal.level] ===
        ALLOWANCE_LEVEL_RANK[mostUrgent.signal.level] &&
        signal.urgency < mostUrgent.signal.urgency)
    ) {
      mostUrgent = {
        profileId: profile.id,
        profileName: profile.name,
        signal,
      }
    }
  }

  return {
    totalCount: profiles.length,
    monitoredCount,
    criticalCount,
    lowCount,
    ...(mostUrgent ? { mostUrgent } : {}),
  }
}
