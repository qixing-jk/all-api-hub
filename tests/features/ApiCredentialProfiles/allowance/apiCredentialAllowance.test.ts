import { describe, expect, it } from "vitest"

import { CURRENCIES } from "~/constants/money"
import {
  ALLOWANCE_COUNTDOWN_LABELS,
  API_CREDENTIAL_ALLOWANCE_LEVELS,
  API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS,
  buildAllowanceOverview,
  buildAllowanceSignals,
  formatRunwayDays,
  getAllowanceCountdown,
  getAllowanceCountdownDisplay,
  getBalanceAllowanceLevel,
  getBalanceRunwayDays,
  getPrimaryAllowanceSignal,
  getQuotaAllowanceLevel,
} from "~/features/ApiCredentialProfiles/allowance/apiCredentialAllowance"
import {
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_SUBJECT_KINDS,
  MEASUREMENT_UNIT_KINDS,
  OBSERVATION_STATUSES,
  SCOPE_SELECTION_KINDS,
} from "~/services/amounts/financialConstants"
import { SiteHealthStatus } from "~/types"
import type {
  ApiCredentialProfile,
  ApiCredentialTelemetryBalanceFact,
  ApiCredentialTelemetryFacts,
  ApiCredentialTelemetryQuotaWindowFact,
} from "~/types/apiCredentialProfiles"

const observedAt = 172800000
const scope = {
  subject: { kind: FINANCIAL_SUBJECT_KINDS.Credential, profileId: "test" },
  authority: "https://test.example",
  projects: { kind: SCOPE_SELECTION_KINDS.All },
  keys: { kind: SCOPE_SELECTION_KINDS.All },
  models: { kind: SCOPE_SELECTION_KINDS.All },
  groups: { kind: SCOPE_SELECTION_KINDS.All },
} as const
const costEvidence = {
  scope,
  source: {
    adapter: "test",
    operation: "daily-billing",
    contractVersion: "1",
    kind: EVIDENCE_KINDS.Reported,
  },
  observedAt,
  window: { start: 86400000, end: 172800000, timeZone: "UTC" },
  coverage: FINANCIAL_COVERAGE.Complete,
  status: OBSERVATION_STATUSES.Known,
} as const
const usdMoney = {
  kind: MEASUREMENT_UNIT_KINDS.Money,
  currency: CURRENCIES.USD,
  decimalPlaces: 2,
} as const
const quotaUnit = {
  kind: MEASUREMENT_UNIT_KINDS.Quota,
  code: "provider-quota",
  label: "Provider quota",
} as const
const percentUnit = { kind: MEASUREMENT_UNIT_KINDS.Percent } as const

describe("qualified spending intervals", () => {
  it.each([
    {
      name: "short day",
      window: { ...costEvidence.window, start: observedAt - 3600000 },
    },
    {
      name: "future end",
      window: { ...costEvidence.window, end: observedAt + 1 },
    },
    { name: "missing spending clock", observedAt: undefined },
  ])("leaves $name runway unavailable", (overrides) => {
    const balance: ApiCredentialTelemetryBalanceFact = {
      amount: 30,
      unit: usdMoney,
      semantics: "provider-wallet",
      scope,
      status: "known",
      observedAt,
    }
    expect(
      getBalanceRunwayDays(balance, {
        ...costEvidence,
        value: 3,
        unit: usdMoney,
      }),
    ).toBe(10)
    expect(
      getBalanceRunwayDays(balance, {
        ...costEvidence,
        value: 3,
        unit: usdMoney,
        ...overrides,
      }),
    ).toBeUndefined()
  })
  it.each([undefined, observedAt - 1])(
    "requires balance clock %s to cover the spending interval",
    (balanceClock) => {
      const balance: ApiCredentialTelemetryBalanceFact = {
        amount: 30,
        unit: usdMoney,
        semantics: "provider-wallet",
        scope,
        status: "known",
        observedAt: balanceClock,
      }
      expect(
        getBalanceRunwayDays(balance, {
          ...costEvidence,
          value: 3,
          unit: usdMoney,
        }),
      ).toBeUndefined()
    },
  )
})

/** Builds a quota window fact with sane defaults for the fields under test. */
function buildWindow(
  overrides: Partial<ApiCredentialTelemetryQuotaWindowFact> = {},
): ApiCredentialTelemetryQuotaWindowFact {
  return {
    type: "fiveHour",
    unit: quotaUnit,
    remainingPercent: 75,
    ...overrides,
  }
}

/** Builds a money balance fact with sane defaults for the fields under test. */
function buildBalance(
  overrides: Partial<ApiCredentialTelemetryBalanceFact> = {},
): ApiCredentialTelemetryBalanceFact {
  return {
    amount: 30,
    scope,
    status: OBSERVATION_STATUSES.Known,
    observedAt,
    unit: usdMoney,
    semantics: "cash",
    ...overrides,
  }
}

/** Builds the normalized facts container for the fields under test. */
function buildFacts(
  overrides: Partial<ApiCredentialTelemetryFacts> = {},
): ApiCredentialTelemetryFacts {
  return { ...overrides }
}

describe("getQuotaAllowanceLevel", () => {
  it("treats a comfortable window as normal", () => {
    expect(getQuotaAllowanceLevel(75)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Normal,
    )
  })

  it("flags a half-drained window as low but not critical", () => {
    expect(getQuotaAllowanceLevel(50)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Normal,
    )
    expect(getQuotaAllowanceLevel(49)).toBe(API_CREDENTIAL_ALLOWANCE_LEVELS.Low)
    expect(getQuotaAllowanceLevel(20)).toBe(API_CREDENTIAL_ALLOWANCE_LEVELS.Low)
  })

  it("flags a nearly drained window as critical", () => {
    expect(getQuotaAllowanceLevel(19)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
    )
    expect(getQuotaAllowanceLevel(0)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
    )
  })

  it("stays unknown without a usable percentage", () => {
    expect(getQuotaAllowanceLevel(Number.NaN)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown,
    )
  })
})

describe("getBalanceRunwayDays", () => {
  it.each([0, -3])(
    "clamps an exhausted balance of %s to zero runway",
    (amount) => {
      expect(
        getBalanceRunwayDays(buildBalance({ amount }), {
          value: 3,
          ...costEvidence,
          unit: usdMoney,
        }),
      ).toBe(0)
    },
  )
  it("divides the remaining balance by today's spend", () => {
    expect(
      getBalanceRunwayDays(buildBalance({ amount: 30 }), {
        value: 3,
        ...costEvidence,
        unit: usdMoney,
      }),
    ).toBe(10)
  })

  it("refuses to divide balances and spend in different units", () => {
    const quotaBalance = buildBalance({ amount: 30, unit: quotaUnit })
    expect(
      getBalanceRunwayDays(quotaBalance, {
        value: 3,
        ...costEvidence,
        unit: usdMoney,
      }),
    ).toBeUndefined()
    expect(
      getBalanceRunwayDays(buildBalance({ amount: 30, unit: usdMoney }), {
        value: 3,
        ...costEvidence,
        unit: quotaUnit,
      }),
    ).toBeUndefined()
  })

  it("compares quota codes without assuming all quota amounts are interchangeable", () => {
    expect(
      getBalanceRunwayDays(buildBalance({ unit: quotaUnit }), {
        value: 3,
        ...costEvidence,
        unit: quotaUnit,
      }),
    ).toBe(10)
    expect(
      getBalanceRunwayDays(buildBalance({ unit: quotaUnit }), {
        value: 3,
        ...costEvidence,
        unit: { ...quotaUnit, code: "other" },
      }),
    ).toBeUndefined()
    expect(
      getBalanceRunwayDays(buildBalance(), {
        value: 3,
        ...costEvidence,
        unit: { ...usdMoney, currency: "CNY" },
      }),
    ).toBeUndefined()
    expect(
      getBalanceRunwayDays(buildBalance({ amount: NaN }), {
        value: 3,
        ...costEvidence,
        unit: usdMoney,
      }),
    ).toBeUndefined()
  })

  it("refuses to estimate a runway without a positive spend", () => {
    expect(
      getBalanceRunwayDays(buildBalance(), {
        value: 0,
        ...costEvidence,
        unit: usdMoney,
      }),
    ).toBeUndefined()
    expect(getBalanceRunwayDays(buildBalance(), undefined)).toBeUndefined()
  })
})

describe("getBalanceAllowanceLevel", () => {
  it("treats a week or more of runway as normal", () => {
    expect(getBalanceAllowanceLevel(7)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Normal,
    )
    expect(getBalanceAllowanceLevel(30)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Normal,
    )
  })

  it("flags a few days of runway as low", () => {
    expect(getBalanceAllowanceLevel(6.9)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Low,
    )
    expect(getBalanceAllowanceLevel(3)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Low,
    )
  })

  it("flags under three days of runway as critical", () => {
    expect(getBalanceAllowanceLevel(2.9)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
    )
  })

  it("stays unknown without a runway", () => {
    expect(getBalanceAllowanceLevel(undefined)).toBe(
      API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown,
    )
  })
})

describe("buildAllowanceSignals", () => {
  it("returns nothing without normalized facts", () => {
    expect(buildAllowanceSignals(undefined)).toEqual([])
    expect(buildAllowanceSignals(buildFacts())).toEqual([])
  })

  it("orders the most drained quota window first", () => {
    const signals = buildAllowanceSignals(
      buildFacts({
        quota: {
          windows: [
            buildWindow({ type: "fiveHour", remainingPercent: 75 }),
            buildWindow({ type: "weekly", remainingPercent: 15 }),
          ],
        },
      }),
    )

    expect(signals).toMatchObject([
      { windowType: "weekly" },
      { windowType: "fiveHour" },
    ])
    expect(signals[0]).toMatchObject({
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.QuotaWindow,
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
      remainingPercent: 15,
      windowType: "weekly",
    })
  })

  it("keeps a balance without a runway as an unknown-level signal", () => {
    const signals = buildAllowanceSignals(
      buildFacts({ balances: [buildBalance({ amount: 4 })] }),
    )

    expect(signals).toHaveLength(1)
    expect(signals[0]).toMatchObject({
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Balance,
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown,
      amount: 4,
    })
  })

  it("promotes a low balance runway above a healthy quota window", () => {
    const signals = buildAllowanceSignals(
      buildFacts({
        quota: { windows: [buildWindow({ remainingPercent: 90 })] },
        balances: [buildBalance({ amount: 5 })],
        usage: { todayCost: { value: 2, ...costEvidence, unit: usdMoney } },
      }),
    )

    expect(signals[0]).toMatchObject({
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Balance,
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
      runwayDays: 2.5,
    })
  })

  it("keeps a comfortable quota window ahead of a long balance runway", () => {
    const signals = buildAllowanceSignals(
      buildFacts({
        quota: { windows: [buildWindow({ remainingPercent: 40 })] },
        balances: [buildBalance({ amount: 300 })],
        usage: { todayCost: { value: 1, ...costEvidence, unit: usdMoney } },
      }),
    )

    expect(signals[0]).toMatchObject({
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.QuotaWindow,
    })
  })

  it("carries reset time and absolute amounts through to the signal", () => {
    const resetTime = 1_800_000_000_000
    const signals = buildAllowanceSignals(
      buildFacts({
        quota: {
          windows: [
            buildWindow({
              type: "monthly",
              unit: percentUnit,
              remainingPercent: 42,
              remaining: 42,
              resetTime,
            }),
          ],
        },
      }),
    )

    expect(signals[0]).toMatchObject({
      remainingPercent: 42,
      remaining: 42,
      resetTime,
    })
  })

  it("ignores non-finite percentages instead of ranking them", () => {
    const signals = buildAllowanceSignals(
      buildFacts({
        quota: { windows: [buildWindow({ remainingPercent: Number.NaN })] },
      }),
    )

    expect(signals[0]).toMatchObject({
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown,
    })
  })

  it("does not judge retained stale amounts as current grants or wallets", () => {
    const unit = {
      kind: MEASUREMENT_UNIT_KINDS.Money,
      currency: "USD",
      decimalPlaces: 2,
    } as const
    const stale = { unit, value: 0, status: OBSERVATION_STATUSES.Stale }
    expect(
      buildAllowanceSignals({
        usage: {
          totalGranted: { unit, value: 10 },
          totalAvailable: stale,
          userAvailable: stale,
        },
      }),
    ).toEqual([])
  })

  it("judges exact decimal wallet observations after storage readback", () => {
    const unit = {
      kind: MEASUREMENT_UNIT_KINDS.Money,
      currency: "USD",
      decimalPlaces: 2,
    } as const
    expect(
      getPrimaryAllowanceSignal({
        usage: { userAvailable: { unit, value: "0" } },
      }),
    ).toMatchObject({
      id: "wallet:user",
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
    })
  })

  it.each([
    [0, 5],
    [-1, 10],
    [Infinity, 10],
    [10, NaN],
  ])(
    "omits an unusable grant ratio (%s granted, %s available)",
    (granted, remaining) => {
      const unit = {
        kind: MEASUREMENT_UNIT_KINDS.Quota,
        code: "tokens",
        label: "tokens",
      } as const
      const signals = buildAllowanceSignals({
        usage: {
          totalGranted: { unit, value: granted },
          totalAvailable: { unit, value: remaining },
        },
      })
      expect(
        signals.some(
          (signal) =>
            signal.kind === API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Grant,
        ),
      ).toBe(false)
    },
  )

  it("derives a grant-level signal when the token reports no spend today", () => {
    // New API /api/usage/token/ shape after fact normalization: the token's
    // own grant split into totalGranted/totalAvailable with no todayCost, so
    // no runway can be estimated. new-api itself judges RemainQuota against
    // the grant, so the allowance layer must too.
    const usdEquivalentBudget = {
      kind: MEASUREMENT_UNIT_KINDS.Quota,
      code: "usd-equivalent",
      label: "USD-equivalent budget",
    } as const
    const budget = (value: number) => ({ value, unit: usdEquivalentBudget })

    const signals = buildAllowanceSignals(
      buildFacts({
        balances: [
          buildBalance({
            amount: 0.4,
            unit: usdEquivalentBudget,
            semantics: "budget-equivalent",
          }),
        ],
        usage: {
          totalGranted: budget(100),
          totalAvailable: budget(0.4),
        },
      }),
    )

    expect(signals[0]).toMatchObject({
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Grant,
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
      remainingPercent: 0.4,
    })
  })

  it("derives a grant signal alongside the derived balance it explains", () => {
    const usdEquivalentBudget = {
      kind: MEASUREMENT_UNIT_KINDS.Quota,
      code: "usd-equivalent",
      label: "USD-equivalent budget",
    } as const
    const budget = (value: number) => ({ value, unit: usdEquivalentBudget })

    const signals = buildAllowanceSignals(
      buildFacts({
        balances: [
          buildBalance({
            amount: 0.4,
            unit: usdEquivalentBudget,
            semantics: "budget-equivalent",
          }),
        ],
        usage: {
          totalGranted: budget(100),
          totalAvailable: budget(0.4),
        },
      }),
    )

    // The same telemetry also produces an unknown-runway balance signal; the
    // grant signal must outrank it because only the grant is judgeable.
    expect(signals[0]?.id).toBe("grant:total")
    expect(signals.map((signal) => signal.id)).toContain("balance:0")
  })

  it("does not judge a grant an unlimited token advertises", () => {
    const usdEquivalentBudget = {
      kind: MEASUREMENT_UNIT_KINDS.Quota,
      code: "usd-equivalent",
      label: "USD-equivalent budget",
    } as const
    const budget = (value: number) => ({ value, unit: usdEquivalentBudget })

    // new-api never refuses an unlimited token on quota, so there is no
    // allowance question to answer even if grant numbers sneak through.
    const signals = buildAllowanceSignals(
      buildFacts({
        usage: {
          unlimited: true,
          totalGranted: budget(100),
          totalAvailable: budget(0.4),
        },
      }),
    )

    expect(signals.filter((signal) => signal.kind === "grant")).toHaveLength(0)
  })

  it("flags an already-expired token as critical", () => {
    const now = Date.UTC(2026, 5, 1)
    const signals = buildAllowanceSignals(
      buildFacts({ usage: { expiresAt: now - 1 } }),
    )

    expect(signals[0]).toMatchObject({
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry,
      id: "expiry:token",
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
    })
  })

  it("flags a token expiring within the low horizon as low", () => {
    const now = Date.UTC(2026, 5, 1)
    const signals = buildAllowanceSignals(
      buildFacts({ usage: { expiresAt: now + 3 * 24 * 60 * 60 * 1000 } }),
      now,
    )

    expect(signals[0]).toMatchObject({
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry,
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Low,
    })
  })

  it("treats a distant expiry as normal", () => {
    const now = Date.UTC(2026, 5, 1)
    const signals = buildAllowanceSignals(
      buildFacts({ usage: { expiresAt: now + 90 * 24 * 60 * 60 * 1000 } }),
      now,
    )

    expect(signals[0]).toMatchObject({
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Expiry,
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Normal,
    })
  })

  it("omits expiry judgment when the provider reports none", () => {
    // new-api reports expires_at = 0 for never-expiring tokens, which the
    // adapter already drops; an absent value must stay unjudged.
    const signals = buildAllowanceSignals(
      buildFacts({ usage: { expiresAt: 0 } }),
    )

    expect(signals.filter((signal) => signal.kind === "expiry")).toHaveLength(0)
  })

  it("flags an exhausted account wallet as critical", () => {
    const usdEquivalentBudget = {
      kind: MEASUREMENT_UNIT_KINDS.Quota,
      code: "usd-equivalent",
      label: "USD-equivalent budget",
    } as const

    // new-api gates requests on the account wallet behind the token; a wallet
    // at zero funds nothing even while the token still shows quota.
    const signals = buildAllowanceSignals(
      buildFacts({
        usage: {
          userAvailable: { value: 0, unit: usdEquivalentBudget },
        },
      }),
    )

    expect(signals[0]).toMatchObject({
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Wallet,
      id: "wallet:user",
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
    })
  })

  it("treats a funded account wallet as normal so recovery resets alerts", () => {
    const usdEquivalentBudget = {
      kind: MEASUREMENT_UNIT_KINDS.Quota,
      code: "usd-equivalent",
      label: "USD-equivalent budget",
    } as const

    const signals = buildAllowanceSignals(
      buildFacts({
        usage: {
          userAvailable: { value: 12.5, unit: usdEquivalentBudget },
        },
      }),
    )

    expect(signals[0]).toMatchObject({
      kind: API_CREDENTIAL_ALLOWANCE_SIGNAL_KINDS.Wallet,
      level: API_CREDENTIAL_ALLOWANCE_LEVELS.Normal,
    })
  })

  it("omits the wallet signal when the token hides user quota", () => {
    const signals = buildAllowanceSignals(buildFacts({ usage: {} }))

    expect(signals.filter((signal) => signal.kind === "wallet")).toHaveLength(0)
  })
})

describe("getPrimaryAllowanceSignal", () => {
  it("returns the most urgent signal", () => {
    const primary = getPrimaryAllowanceSignal(
      buildFacts({
        quota: {
          windows: [
            buildWindow({ type: "fiveHour", remainingPercent: 80 }),
            buildWindow({ type: "weekly", remainingPercent: 10 }),
          ],
        },
      }),
    )

    expect(primary).toMatchObject({ windowType: "weekly" })
  })

  it("returns undefined when nothing is monitored", () => {
    expect(getPrimaryAllowanceSignal(undefined)).toBeUndefined()
  })
})

describe("getAllowanceCountdown", () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0)

  it("splits the remaining time into days, hours, and minutes", () => {
    expect(
      getAllowanceCountdown(now + (2 * 60 + 14) * 60_000, now),
    ).toMatchObject({ days: 0, hours: 2, minutes: 14, isElapsed: false })
    expect(
      getAllowanceCountdown(now + (3 * 24 * 60 + 60) * 60_000, now),
    ).toMatchObject({ days: 3, hours: 1, minutes: 0, isElapsed: false })
  })

  it("marks a past reset time as elapsed", () => {
    expect(getAllowanceCountdown(now - 60_000, now)).toMatchObject({
      days: 0,
      hours: 0,
      minutes: 0,
      isElapsed: true,
    })
  })

  it("returns undefined without a usable reset time", () => {
    expect(getAllowanceCountdown(undefined, now)).toBeUndefined()
    expect(getAllowanceCountdown(Number.NaN, now)).toBeUndefined()
    expect(getAllowanceCountdown(0, now)).toBeUndefined()
  })
})

describe("getAllowanceCountdownDisplay", () => {
  /** Builds a countdown result through the public splitter. */
  function countdownIn(ms: number) {
    return getAllowanceCountdown(
      Date.UTC(2026, 0, 1, 12, 0, 0) + ms,
      Date.UTC(2026, 0, 1, 12, 0, 0),
    )!
  }

  it("keeps the two most significant units", () => {
    expect(
      getAllowanceCountdownDisplay(countdownIn(3 * 24 * 3_600_000 + 3_600_000)),
    ).toEqual({
      key: ALLOWANCE_COUNTDOWN_LABELS.DaysHours,
      values: { days: 3, hours: 1 },
    })
    expect(
      getAllowanceCountdownDisplay(countdownIn(2 * 3_600_000 + 14 * 60_000)),
    ).toEqual({
      key: ALLOWANCE_COUNTDOWN_LABELS.HoursMinutes,
      values: { hours: 2, minutes: 14 },
    })
  })

  it("drops to minutes and below when that is all that is left", () => {
    expect(getAllowanceCountdownDisplay(countdownIn(25 * 60_000))).toEqual({
      key: ALLOWANCE_COUNTDOWN_LABELS.Minutes,
      values: { minutes: 25 },
    })
    expect(getAllowanceCountdownDisplay(countdownIn(30_000))).toEqual({
      key: ALLOWANCE_COUNTDOWN_LABELS.Imminent,
      values: {},
    })
  })

  it("reports an elapsed reset instead of a countdown", () => {
    expect(getAllowanceCountdownDisplay(countdownIn(-60_000))).toEqual({
      key: ALLOWANCE_COUNTDOWN_LABELS.Elapsed,
      values: {},
    })
  })
})

describe("formatRunwayDays", () => {
  it("rounds down so a runway is never overstated", () => {
    expect(formatRunwayDays(2.9)).toBe(2)
    expect(formatRunwayDays(10)).toBe(10)
  })

  it("never reports a usable balance as zero days", () => {
    expect(formatRunwayDays(0.4)).toBe(1)
    expect(formatRunwayDays(0)).toBe(1)
  })
})

describe("buildAllowanceOverview", () => {
  /** Builds a minimal stored profile wrapping the supplied telemetry facts. */
  function buildProfile(
    id: string,
    name: string,
    facts?: ApiCredentialTelemetryFacts,
  ): ApiCredentialProfile {
    return {
      id,
      name,
      apiType: "openai-compatible",
      baseUrl: "https://example.com",
      apiKey: "sk-test",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 1,
      ...(facts
        ? {
            telemetrySnapshot: {
              attempts: [],
              health: { status: SiteHealthStatus.Healthy },
              lastSyncTime: 1,
              facts,
            },
          }
        : {}),
    }
  }

  it("counts monitored profiles and surfaces the most urgent one", () => {
    const overview = buildAllowanceOverview([
      buildProfile("a", "Alpha", {
        quota: { windows: [buildWindow({ remainingPercent: 15 })] },
      }),
      buildProfile("b", "Beta", {
        balances: [buildBalance({ amount: 300 })],
        usage: { todayCost: { value: 1, ...costEvidence, unit: usdMoney } },
      }),
      buildProfile("c", "Gamma"),
    ])

    expect(overview).toMatchObject({
      totalCount: 3,
      monitoredCount: 2,
      criticalCount: 1,
      lowCount: 0,
    })
    expect(overview.mostUrgent).toMatchObject({
      profileId: "a",
      profileName: "Alpha",
    })
    expect(overview.mostUrgent?.signal).toMatchObject({
      windowType: "fiveHour",
    })
  })

  it("reports no most-urgent entry when nothing is monitored", () => {
    const overview = buildAllowanceOverview([buildProfile("c", "Gamma")])

    expect(overview).toMatchObject({ totalCount: 1, monitoredCount: 0 })
    expect(overview.mostUrgent).toBeUndefined()
  })

  it("counts a balance with an unknown runway as low-priority monitoring", () => {
    const overview = buildAllowanceOverview([
      buildProfile("a", "Alpha", { balances: [buildBalance()] }),
    ])

    expect(overview).toMatchObject({ monitoredCount: 1, criticalCount: 0 })
  })

  it("counts low profiles and selects the more constrained signal at equal severity", () => {
    const overview = buildAllowanceOverview([
      buildProfile("a", "Alpha", {
        quota: { windows: [buildWindow({ remainingPercent: 45 })] },
      }),
      buildProfile("b", "Beta", {
        quota: { windows: [buildWindow({ remainingPercent: 30 })] },
      }),
    ])
    expect(overview.lowCount).toBe(2)
    expect(overview.mostUrgent?.profileId).toBe("b")
  })

  it("counts a New API grant crossing as a monitored critical profile", () => {
    const usdEquivalentBudget = {
      kind: MEASUREMENT_UNIT_KINDS.Quota,
      code: "usd-equivalent",
      label: "USD-equivalent budget",
    } as const

    const overview = buildAllowanceOverview([
      buildProfile("a", "Alpha", {
        usage: {
          totalGranted: { value: 100, unit: usdEquivalentBudget },
          totalAvailable: { value: 0.4, unit: usdEquivalentBudget },
        },
      }),
    ])

    expect(overview).toMatchObject({
      monitoredCount: 1,
      criticalCount: 1,
      lowCount: 0,
    })
    expect(overview.mostUrgent?.signal.id).toBe("grant:total")
  })

  it("counts an empty account wallet as critical alongside a healthy key", () => {
    const usdEquivalentBudget = {
      kind: MEASUREMENT_UNIT_KINDS.Quota,
      code: "usd-equivalent",
      label: "USD-equivalent budget",
    } as const

    const overview = buildAllowanceOverview([
      buildProfile("a", "Alpha", {
        balances: [buildBalance({ amount: 300 })],
        usage: {
          todayCost: { value: 1, unit: usdMoney },
          userAvailable: { value: 0, unit: usdEquivalentBudget },
        },
      }),
    ])

    expect(overview.criticalCount).toBe(1)
    expect(overview.mostUrgent?.signal.id).toBe("wallet:user")
  })
})
