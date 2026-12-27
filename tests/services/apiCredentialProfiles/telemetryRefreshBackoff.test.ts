import { beforeEach, describe, expect, it, vi } from "vitest"

import { parseRetryAfterHeader } from "~/services/apiCredentialProfiles/telemetry/retryAfter"
import {
  apiCredentialTelemetryBackoff,
  getEffectiveRefreshIntervalMinutes,
  getRetryAfterDelayMs,
  scheduledContext,
  shouldAttemptRefresh,
  TELEMETRY_BACKOFF_MAX_INTERVAL_MINUTES,
  TELEMETRY_REFRESH_INTERVAL_MINUTES,
} from "~/services/apiCredentialProfiles/telemetryRefreshBackoff"
import {
  API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES as ATTEMPTS,
  type ApiCredentialProfile,
} from "~/types/apiCredentialProfiles"

const storageMock = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
}))

vi.mock("@plasmohq/storage", () => ({
  Storage: class {
    get = storageMock.get
    set = storageMock.set
    remove = storageMock.remove
  },
}))

vi.mock("~/services/core/storageWriteLock", () => ({
  withExtensionStorageWriteLock: vi.fn(
    async (_lock: string, work: () => Promise<unknown>) => await work(),
  ),
}))

const { readProfiles } = vi.hoisted(() => ({ readProfiles: vi.fn() }))
vi.mock("~/services/apiCredentialProfiles/storage/configReader", () => ({
  readApiCredentialProfilesConfig: readProfiles,
}))

const credential = (apiKey: string): ApiCredentialProfile => ({
  id: "one",
  name: "test",
  apiType: "openai-compatible",
  baseUrl: "https://example.invalid",
  apiKey,
  notes: "",
  tagIds: [],
  createdAt: 1,
  updatedAt: 1,
})

const STATE_KEY = "api_credential_telemetry_backoff_v1"
const MINUTE = 60_000

describe("getEffectiveRefreshIntervalMinutes", () => {
  it("uses the base interval for a healthy profile", () => {
    expect(getEffectiveRefreshIntervalMinutes(0)).toBe(
      TELEMETRY_REFRESH_INTERVAL_MINUTES,
    )
  })

  it("doubles the interval for each consecutive failure", () => {
    const base = TELEMETRY_REFRESH_INTERVAL_MINUTES
    expect(getEffectiveRefreshIntervalMinutes(1)).toBe(base * 2)
    expect(getEffectiveRefreshIntervalMinutes(2)).toBe(base * 4)
    expect(getEffectiveRefreshIntervalMinutes(3)).toBe(base * 8)
  })

  it("caps the interval at the maximum", () => {
    expect(getEffectiveRefreshIntervalMinutes(20)).toBe(
      TELEMETRY_BACKOFF_MAX_INTERVAL_MINUTES,
    )
    expect(getEffectiveRefreshIntervalMinutes(50)).toBe(
      TELEMETRY_BACKOFF_MAX_INTERVAL_MINUTES,
    )
  })

  it("treats a nonsense failure count as no failures", () => {
    expect(getEffectiveRefreshIntervalMinutes(-5)).toBe(
      TELEMETRY_REFRESH_INTERVAL_MINUTES,
    )
    expect(getEffectiveRefreshIntervalMinutes(Number.NaN)).toBe(
      TELEMETRY_REFRESH_INTERVAL_MINUTES,
    )
  })
})

describe("parseRetryAfterHeader", () => {
  const now = 1_700_000_000_000

  it("parses a delay in seconds", () => {
    expect(parseRetryAfterHeader("120", now)).toBe(120_000)
  })

  it("parses an HTTP-date and measures from now", () => {
    const nowSeconds = Math.floor(now / 1000)
    const date = new Date((nowSeconds + 90) * 1000).toUTCString()
    expect(parseRetryAfterHeader(date, now)).toBe(90_000)
  })

  it("returns undefined for junk, negatives, and past dates", () => {
    expect(parseRetryAfterHeader(undefined, now)).toBe(undefined)
    expect(parseRetryAfterHeader("", now)).toBe(undefined)
    expect(parseRetryAfterHeader("abc", now)).toBe(undefined)
    expect(parseRetryAfterHeader("-3600", now)).toBeUndefined()
    expect(parseRetryAfterHeader(" +3600 ", now)).toBeUndefined()
    expect(parseRetryAfterHeader("0", now)).toBeUndefined()
    expect(parseRetryAfterHeader("9".repeat(400), now)).toBeUndefined()
    expect(parseRetryAfterHeader("-5", now)).toBe(undefined)
    const past = new Date(now - 60_000).toUTCString()
    expect(parseRetryAfterHeader(past, now)).toBe(undefined)
  })
})

describe("getRetryAfterDelayMs", () => {
  it("prefers the largest retry-after among failed attempts", () => {
    expect(
      getRetryAfterDelayMs([{ status: ATTEMPTS.Error, retryAfterMs: 60_000 }]),
    ).toBe(60_000)
    expect(
      getRetryAfterDelayMs([
        { status: ATTEMPTS.Error, retryAfterMs: 60_000 },
        { status: ATTEMPTS.Error, retryAfterMs: 300_000 },
      ]),
    ).toBe(300_000)
  })

  it("ignores non-error attempts and junk cooldowns", () => {
    expect(
      getRetryAfterDelayMs([
        { status: ATTEMPTS.Error },
        { status: ATTEMPTS.Unsupported },
      ]),
    ).toBe(undefined)
    // A cooldown on a non-error attempt is not a cooldown.
    expect(
      getRetryAfterDelayMs([
        { status: ATTEMPTS.Success, retryAfterMs: 60_000 },
      ]),
    ).toBe(undefined)
    expect(
      getRetryAfterDelayMs([{ status: ATTEMPTS.Error, retryAfterMs: 0 }]),
    ).toBe(undefined)
    expect(getRetryAfterDelayMs([])).toBe(undefined)
  })
})

describe("shouldAttemptRefresh", () => {
  const now = 1_000_000_000_000

  it("attempts when the profile has never been tried", () => {
    expect(
      shouldAttemptRefresh({
        consecutiveFailures: 0,
        lastAttemptAt: undefined,
        now,
      }),
    ).toBe(true)
  })

  it("waits out the base interval for a healthy profile", () => {
    expect(
      shouldAttemptRefresh({
        consecutiveFailures: 0,
        lastAttemptAt: now - 10 * MINUTE,
        now,
      }),
    ).toBe(false)
    expect(
      shouldAttemptRefresh({
        consecutiveFailures: 0,
        lastAttemptAt: now - 31 * MINUTE,
        now,
      }),
    ).toBe(true)
  })

  it("waits out the doubled interval for a backed-off profile", () => {
    // 2 failures -> 2h window
    expect(
      shouldAttemptRefresh({
        consecutiveFailures: 2,
        lastAttemptAt: now - 31 * MINUTE,
        now,
      }),
    ).toBe(false)
    expect(
      shouldAttemptRefresh({
        consecutiveFailures: 2,
        lastAttemptAt: now - 2 * 60 * MINUTE - MINUTE,
        now,
      }),
    ).toBe(true)
  })

  it("honours a server-provided retry-after over the computed backoff", () => {
    // 5 minutes after a 429 that asked for an hour: still waiting.
    expect(
      shouldAttemptRefresh({
        consecutiveFailures: 1,
        lastAttemptAt: now - 5 * MINUTE,
        retryAfterMs: 60 * MINUTE,
        now,
      }),
    ).toBe(false)
    // Once the server window elapses, the attempt is due again.
    expect(
      shouldAttemptRefresh({
        consecutiveFailures: 1,
        lastAttemptAt: now - 61 * MINUTE,
        retryAfterMs: 60 * MINUTE,
        now,
      }),
    ).toBe(true)
  })

  it("ignores a retry-after shorter than the computed backoff", () => {
    expect(
      shouldAttemptRefresh({
        consecutiveFailures: 2,
        lastAttemptAt: now - 40 * MINUTE,
        retryAfterMs: MINUTE,
        now,
      }),
    ).toBe(false)
  })

  it("treats a clock that moved backwards as due", () => {
    expect(
      shouldAttemptRefresh({
        consecutiveFailures: 0,
        lastAttemptAt: now + 60 * MINUTE,
        now,
      }),
    ).toBe(true)
  })
})

describe("apiCredentialTelemetryBackoff", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    storageMock.get.mockResolvedValue(null)
  })

  it("reports no failures for an unknown profile", async () => {
    expect(
      await apiCredentialTelemetryBackoff.getConsecutiveFailures("p1"),
    ).toBe(0)
  })

  it("increments failures across outcomes and resets on success", async () => {
    await apiCredentialTelemetryBackoff.recordOutcome({
      profileId: "p1",
      usageSucceeded: false,
      now: 100,
    })
    expect(storageMock.set).toHaveBeenLastCalledWith(STATE_KEY, {
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 1, lastAttemptAt: 100 },
      },
    })

    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 4, lastAttemptAt: 100 },
      },
    })
    await apiCredentialTelemetryBackoff.recordOutcome({
      profileId: "p1",
      usageSucceeded: false,
      now: 200,
    })
    expect(storageMock.set).toHaveBeenLastCalledWith(STATE_KEY, {
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 5, lastAttemptAt: 200 },
      },
    })

    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 5, lastAttemptAt: 200 },
      },
    })
    await apiCredentialTelemetryBackoff.recordOutcome({
      profileId: "p1",
      usageSucceeded: true,
      now: 300,
    })
    expect(storageMock.set).toHaveBeenLastCalledWith(STATE_KEY, {
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 0, lastAttemptAt: 300 },
      },
    })
  })

  it.each([
    [undefined, 80_000],
    [10_000, 80_000],
    [100_000, 100_000],
  ] as const)(
    "keeps the later provider deadline after an overlapping failure with delay %s",
    async (delay, remaining) => {
      const state = apiCredentialTelemetryBackoff
      await state.recordOutcome({
        profileId: "one",
        usageSucceeded: false,
        now: 1000,
        retryAfterMs: 90_000,
      })
      storageMock.get.mockResolvedValue(storageMock.set.mock.lastCall![1])
      await state.recordOutcome({
        profileId: "one",
        usageSucceeded: false,
        now: 11000,
        retryAfterMs: delay,
      })
      storageMock.get.mockResolvedValue(storageMock.set.mock.lastCall![1])
      expect(await state.getEntry("one")).toMatchObject({
        lastAttemptAt: 11000,
        retryAfterMs: remaining,
        consecutiveFailures: 2,
      })
      await state.recordOutcome({
        profileId: "one",
        usageSucceeded: false,
        now: 120000,
      })
      storageMock.get.mockResolvedValue(storageMock.set.mock.lastCall![1])
      expect(await state.getEntry("one")).not.toHaveProperty("retryAfterMs")
    },
  )

  it.each([1000, 2000, 2500, 2800])(
    "only clears manual deadlines older than the successful sweep at %i",
    async (sweepStartedAt) => {
      const state = apiCredentialTelemetryBackoff
      const profile = credential("same")
      const context = await scheduledContext(profile)
      readProfiles.mockResolvedValue({ profiles: [profile] })
      const clock = vi.spyOn(Date, "now").mockReturnValue(2600)
      try {
        await state.recordManualCooldown(profile, 90000, 2000)
      } finally {
        clock.mockRestore()
      }
      storageMock.get.mockResolvedValue(storageMock.set.mock.lastCall![1])
      await state.recordOutcome({
        profileId: profile.id,
        context,
        usageSucceeded: true,
        sweepStartedAt,
        now: 3000,
      })
      storageMock.get.mockResolvedValue(storageMock.set.mock.lastCall![1])
      expect((await state.getEntry(profile.id, context))?.retryAfterMs).toBe(
        sweepStartedAt <= 2600 ? 89000 : undefined,
      )
    },
  )

  it("stores the server retry-after window so the next attempt waits it out", async () => {
    await apiCredentialTelemetryBackoff.recordOutcome({
      profileId: "p1",
      usageSucceeded: false,
      retryAfterMs: 90_000,
      now: 500,
    })
    expect(storageMock.set).toHaveBeenLastCalledWith(STATE_KEY, {
      version: 1,
      entries: {
        p1: {
          profileId: "p1",
          consecutiveFailures: 1,
          lastAttemptAt: 500,
          retryAfterMs: 90_000,
        },
      },
    })

    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        p1: {
          profileId: "p1",
          consecutiveFailures: 1,
          lastAttemptAt: 500,
          retryAfterMs: 90_000,
        },
      },
    })
    // A later success clears the server window too.
    await apiCredentialTelemetryBackoff.recordOutcome({
      profileId: "p1",
      usageSucceeded: true,
      now: 600,
    })
    expect(storageMock.set).toHaveBeenLastCalledWith(STATE_KEY, {
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 0, lastAttemptAt: 600 },
      },
    })
  })

  it("keeps other profiles untouched when one outcome is recorded", async () => {
    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 2, lastAttemptAt: 100 },
      },
    })
    await apiCredentialTelemetryBackoff.recordOutcome({
      profileId: "p2",
      usageSucceeded: false,
      now: 400,
    })
    expect(storageMock.set).toHaveBeenLastCalledWith(STATE_KEY, {
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 2, lastAttemptAt: 100 },
        p2: { profileId: "p2", consecutiveFailures: 1, lastAttemptAt: 400 },
      },
    })
  })

  it("drops malformed stored entries", async () => {
    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        empty: null,
        p1: { profileId: "p1", consecutiveFailures: "nope" },
        p2: { consecutiveFailures: 1, lastAttemptAt: 1 },
        p3: { profileId: "p3", consecutiveFailures: -3, lastAttemptAt: 5 },
      },
    })
    expect(
      await apiCredentialTelemetryBackoff.getConsecutiveFailures("p1"),
    ).toBe(0)
    expect(
      await apiCredentialTelemetryBackoff.getConsecutiveFailures("p2"),
    ).toBe(0)
    expect(
      await apiCredentialTelemetryBackoff.getConsecutiveFailures("p3"),
    ).toBe(0)
  })

  it("restores the successful sweep start without retaining it after failure", async () => {
    const state = apiCredentialTelemetryBackoff
    await state.recordOutcome({
      profileId: "p1",
      sweepStartedAt: 10,
      now: 20,
      usageSucceeded: true,
    })
    storageMock.get.mockResolvedValue(storageMock.set.mock.lastCall![1])
    expect(await state.getEntry("p1")).toMatchObject({
      sweepStartedAt: 10,
      lastAttemptAt: 20,
    })
    await state.recordOutcome({
      profileId: "p1",
      sweepStartedAt: 30,
      now: 40,
      usageSucceeded: false,
    })
    storageMock.get.mockResolvedValue(storageMock.set.mock.lastCall![1])
    expect(await state.getEntry("p1")).not.toHaveProperty("sweepStartedAt")
  })

  it("avoids rewriting empty or already pruned state", async () => {
    const removed = {
      profileId: "removed",
      consecutiveFailures: 1,
      lastAttemptAt: 1,
    }
    storageMock.get
      .mockResolvedValueOnce({ entries: null })
      .mockResolvedValueOnce({ entries: { removed } })
      .mockResolvedValueOnce({ entries: {} })
    const prune = () =>
      apiCredentialTelemetryBackoff.pruneDeletedProfiles(async () => [])
    expect(await prune()).toEqual({ removed: 0 })
    expect(await prune()).toEqual({ removed: 0 })
    expect(storageMock.set).not.toHaveBeenCalled()
  })

  it("prunes from the latest entries and preserves concurrent updates", async () => {
    const previous = {
      profileId: "live",
      consecutiveFailures: 1,
      lastAttemptAt: 1,
    }
    const latest = { ...previous, consecutiveFailures: 0, lastAttemptAt: 2 }
    const removed = { ...previous, profileId: "removed" }
    storageMock.get
      .mockResolvedValueOnce({
        version: 1,
        entries: { live: previous, removed },
      })
      .mockResolvedValueOnce({ version: 1, entries: { live: latest, removed } })

    await apiCredentialTelemetryBackoff.pruneDeletedProfiles(async () => [
      "live",
    ])

    expect(storageMock.set).toHaveBeenCalledWith(STATE_KEY, {
      version: 1,
      entries: { live: latest },
    })
  })

  it("preserves unknown state when the locked read fails", async () => {
    const removed = {
      profileId: "removed",
      consecutiveFailures: 1,
      lastAttemptAt: 1,
    }
    storageMock.get
      .mockResolvedValueOnce({ version: 1, entries: { removed } })
      .mockRejectedValueOnce(new Error("read failed"))

    await expect(
      apiCredentialTelemetryBackoff.pruneDeletedProfiles(async () => []),
    ).rejects.toThrow("read failed")
    expect(storageMock.set).not.toHaveBeenCalled()
  })

  it("prunes entries for deleted profiles", async () => {
    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 1, lastAttemptAt: 1 },
        p2: { profileId: "p2", consecutiveFailures: 3, lastAttemptAt: 2 },
      },
    })
    const result = await apiCredentialTelemetryBackoff.pruneDeletedProfiles(
      async () => ["p1"],
    )
    expect(result.removed).toBe(1)
    expect(storageMock.set).toHaveBeenLastCalledWith(STATE_KEY, {
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 1, lastAttemptAt: 1 },
      },
    })
  })

  it("keeps everything when the profile store is unreadable", async () => {
    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        p1: { profileId: "p1", consecutiveFailures: 1, lastAttemptAt: 1 },
      },
    })
    const result = await apiCredentialTelemetryBackoff.pruneDeletedProfiles(
      async () => {
        throw new Error("unreadable")
      },
    )
    expect(result.removed).toBe(0)
    expect(storageMock.set).not.toHaveBeenCalled()
  })
  it("resets failures without discarding a partial response cooldown", async () => {
    storageMock.get.mockResolvedValue(undefined)
    await apiCredentialTelemetryBackoff.recordOutcome({
      profileId: "one",
      usageSucceeded: true,
      retryAfterMs: 7200000,
      now: 200,
    })
    expect(storageMock.set).toHaveBeenCalledWith(
      STATE_KEY,
      expect.objectContaining({
        entries: {
          one: {
            profileId: "one",
            consecutiveFailures: 0,
            lastAttemptAt: 200,
            retryAfterMs: 7200000,
          },
        },
      }),
    )
  })
  it("does not recreate retry history after the profile is deleted", async () => {
    readProfiles.mockResolvedValue({ profiles: [] })
    await apiCredentialTelemetryBackoff.recordOutcome({
      profileId: "one",
      context: await scheduledContext(credential("old")),
      usageSucceeded: false,
    })
    expect(storageMock.set).not.toHaveBeenCalled()
  })

  it("preserves the replacement cooldown when an earlier outcome arrives late", async () => {
    const state = apiCredentialTelemetryBackoff
    const replacement = credential("replacement")
    readProfiles.mockResolvedValue({ profiles: [replacement] })
    const context = await scheduledContext(replacement)
    const entry = {
      profileId: "one",
      context,
      consecutiveFailures: 2,
      lastAttemptAt: 200,
      retryAfterMs: 7200000,
    }
    storageMock.get.mockResolvedValue({ version: 1, entries: { one: entry } })
    await state.recordOutcome({
      profileId: "one",
      context: await scheduledContext(credential("old")),
      now: 300,
      usageSucceeded: true,
    })
    expect(storageMock.set).not.toHaveBeenCalled()
    expect(await state.getEntry("one", context)).toEqual(entry)
  })

  it("starts the new credential with an independent failure streak", async () => {
    storageMock.get.mockResolvedValue(undefined)
    const fail = async (key: string) => {
      const profile = credential(key)
      readProfiles.mockResolvedValue({ profiles: [profile] })
      const context = await scheduledContext(profile)
      await apiCredentialTelemetryBackoff.recordOutcome({
        profileId: "one",
        usageSucceeded: false,
        context,
      })
      storageMock.get.mockResolvedValue(storageMock.set.mock.lastCall![1])
    }
    await fail("old")
    const replacement = await scheduledContext(credential("replacement"))
    expect(
      await apiCredentialTelemetryBackoff.getEntry("one", replacement),
    ).toBeUndefined()
    await fail("replacement")
    expect(
      (await apiCredentialTelemetryBackoff.getEntry("one", replacement))
        ?.consecutiveFailures,
    ).toBe(1)
  })
})
