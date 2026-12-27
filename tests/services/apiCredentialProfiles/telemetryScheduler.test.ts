import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  API_CREDENTIAL_ALLOWANCE_LEVELS,
  buildAllowanceSignals,
} from "~/features/ApiCredentialProfiles/allowance/apiCredentialAllowance"
import { MEASUREMENT_UNIT_KINDS } from "~/services/amounts/financialConstants"
import {
  ScheduledTelemetryDeferredError,
  TelemetryRefreshSupersededError,
} from "~/services/apiCredentialProfiles/telemetry/contracts"
import { credentialTelemetryScheduler } from "~/services/apiCredentialProfiles/telemetryScheduler"
import { SiteHealthStatus } from "~/types"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import {
  API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES,
  API_CREDENTIAL_TELEMETRY_MODES,
  API_CREDENTIAL_TELEMETRY_SOURCES,
  API_CREDENTIAL_TELEMETRY_QUOTA_WINDOW_TYPES as WINDOWS,
} from "~/types/apiCredentialProfiles"
import {
  TASK_NOTIFICATION_STATUSES,
  TASK_NOTIFICATION_TASKS,
} from "~/types/taskNotifications"
import { createDeferred } from "~~/tests/test-utils/deferred"

const {
  mockListProfiles,
  mockGetProfileById,
  mockListProfileIdsOrThrow,
  mockRefreshTelemetry,
  mockGetLevel,
  mockRecordLevel,
  mockPrune,
  mockNotifyTaskResult,
  mockCreateAlarm,
  mockClearAlarm,
  mockGetAlarm,
  mockHasAlarmsAPI,
  mockOnAlarm,
  mockBackoffGetEntry,
  mockBackoffRecordOutcome,
  mockBackoffPrune,
} = vi.hoisted(() => ({
  mockListProfiles: vi.fn(),
  mockGetProfileById: vi.fn(),
  mockListProfileIdsOrThrow: vi.fn(),
  mockRefreshTelemetry: vi.fn(),
  mockGetLevel: vi.fn(),
  mockRecordLevel: vi.fn(),
  mockPrune: vi.fn(),
  mockNotifyTaskResult: vi.fn(),
  mockCreateAlarm: vi.fn(),
  mockClearAlarm: vi.fn(),
  mockGetAlarm: vi.fn(),
  mockHasAlarmsAPI: vi.fn(),
  mockOnAlarm: vi.fn(),
  mockBackoffGetEntry: vi.fn(),
  mockBackoffRecordOutcome: vi.fn(),
  mockBackoffPrune: vi.fn(),
}))

vi.mock("~/services/apiCredentialProfiles/storage/profiles", () => ({
  apiCredentialProfilesStorage: {
    listProfiles: mockListProfiles,
    getProfileById: mockGetProfileById,
  },
}))

vi.mock("~/services/apiCredentialProfiles/storage/configCodec", () => ({
  coerceApiCredentialTelemetryConfig: vi.fn((raw: unknown) => raw),
}))

vi.mock("~/services/apiCredentialProfiles/storage/configReader", () => ({
  listApiCredentialProfileIdsOrThrow: mockListProfileIdsOrThrow,
}))

vi.mock("~/services/apiCredentialProfiles/telemetry", () => ({
  refreshApiCredentialProfileTelemetry: mockRefreshTelemetry,
}))

vi.mock(
  "~/services/apiCredentialProfiles/allowanceAlertState",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiCredentialProfiles/allowanceAlertState")
    >()),
    apiCredentialAllowanceAlertState: {
      getLevel: mockGetLevel,
      recordLevel: mockRecordLevel,
      pruneDeletedProfiles: mockPrune,
    },
  }),
)

vi.mock(
  "~/services/apiCredentialProfiles/telemetryRefreshBackoff",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/apiCredentialProfiles/telemetryRefreshBackoff")
      >()
    return {
      ...actual,
      apiCredentialTelemetryBackoff: {
        getEntry: mockBackoffGetEntry,
        recordOutcome: mockBackoffRecordOutcome,
        pruneDeletedProfiles: mockBackoffPrune,
      },
    }
  },
)

vi.mock("~/services/notifications/taskNotificationService", () => ({
  notifyTaskResult: mockNotifyTaskResult,
}))

vi.mock("~/utils/browser/alarms", () => ({
  clearAlarm: mockClearAlarm,
  createAlarm: mockCreateAlarm,
  getAlarm: mockGetAlarm,
  hasAlarmsAPI: mockHasAlarmsAPI,
  onAlarm: mockOnAlarm,
}))

vi.mock("~/utils/i18n/core", () => ({
  t: vi.fn(
    (key: string, options?: Record<string, unknown>) =>
      key.replace(/^.*:/, "") + (options ? ` ${JSON.stringify(options)}` : ""),
  ),
}))

const usdMoney = {
  kind: MEASUREMENT_UNIT_KINDS.Money,
  currency: "USD",
  decimalPlaces: 2,
} as const

function buildProfile(
  overrides: Partial<ApiCredentialProfile> = {},
): ApiCredentialProfile {
  return {
    id: "profile-1",
    name: "Profile One",
    apiType: "openai",
    baseUrl: "https://relay.example.invalid/v1",
    apiKey: "sk-test",
    createdAt: 1,
    updatedAt: 1,
    telemetryConfig: { mode: API_CREDENTIAL_TELEMETRY_MODES.Auto },
    telemetrySnapshot: {
      lastSyncTime: 1000,
      health: { status: SiteHealthStatus.Healthy },
      // A usage adapter's source is the signal the scheduler reads as
      // "this provider is readable"; without it the refresh counts as failed.
      source: API_CREDENTIAL_TELEMETRY_SOURCES.NewApiTokenUsage,
      attempts: [],
      facts: {
        quota: {
          windows: [
            {
              type: WINDOWS.FiveHour,
              unit: { kind: MEASUREMENT_UNIT_KINDS.Percent },
              remainingPercent: 10,
            },
          ],
        },
      },
    },
    ...overrides,
  } as ApiCredentialProfile
}

describe("credentialTelemetryScheduler", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHasAlarmsAPI.mockReturnValue(true)
    mockGetAlarm.mockResolvedValue(null)
    mockCreateAlarm.mockResolvedValue(undefined)
    mockClearAlarm.mockResolvedValue(true)
    mockOnAlarm.mockReturnValue(vi.fn())
    mockPrune.mockResolvedValue({ removed: 0 })
    mockNotifyTaskResult.mockResolvedValue(true)
    mockGetLevel.mockResolvedValue(undefined)
    mockRecordLevel.mockResolvedValue(undefined)
    mockBackoffGetEntry.mockResolvedValue(undefined)
    mockBackoffRecordOutcome.mockResolvedValue(undefined)
    mockBackoffPrune.mockResolvedValue({ removed: 0 })
  })

  it("runs only its own alarm and registers once across repeated startup", async () => {
    mockListProfiles.mockResolvedValue([])
    await credentialTelemetryScheduler.initialize()
    await credentialTelemetryScheduler.initialize()
    expect(mockOnAlarm).toHaveBeenCalledTimes(1)
    const onAlarm = mockOnAlarm.mock.calls[0]![0]
    await onAlarm({ name: "other" })
    expect(mockListProfiles).not.toHaveBeenCalled()
    await onAlarm({ name: "credentialTelemetryRefresh" })
    expect(mockListProfiles).toHaveBeenCalledTimes(1)

    expect(mockCreateAlarm).toHaveBeenCalledWith(
      "credentialTelemetryRefresh",
      expect.objectContaining({ periodInMinutes: 30 }),
    )
  })

  it("keeps the existing cadence and tolerates unavailable alarms", async () => {
    mockHasAlarmsAPI.mockReturnValueOnce(false)
    await credentialTelemetryScheduler.setupAlarm()
    expect(mockGetAlarm).not.toHaveBeenCalled()
    mockGetAlarm.mockResolvedValueOnce({ periodInMinutes: 30 })
    await credentialTelemetryScheduler.setupAlarm()
    expect(mockClearAlarm).not.toHaveBeenCalled()
    expect(mockCreateAlarm).not.toHaveBeenCalled()
  })

  it("allows a later startup to retry after alarm registration fails", async () => {
    vi.resetModules()
    const { credentialTelemetryScheduler: scheduler } =
      await import("~/services/apiCredentialProfiles/telemetryScheduler")
    mockOnAlarm.mockImplementationOnce(() => {
      throw new Error("unavailable")
    })
    await scheduler.initialize()
    expect(mockCreateAlarm).not.toHaveBeenCalled()
    mockCreateAlarm.mockRejectedValueOnce(new Error("unavailable"))
    await scheduler.initialize()
    await scheduler.setupAlarm()
    expect(mockCreateAlarm).toHaveBeenCalledTimes(2)
  })

  it("does not register a listener without browser alarm support", async () => {
    vi.resetModules()
    const { credentialTelemetryScheduler: scheduler } =
      await import("~/services/apiCredentialProfiles/telemetryScheduler")
    mockHasAlarmsAPI.mockReturnValue(false)
    await scheduler.initialize()
    expect(mockOnAlarm).not.toHaveBeenCalled()
    expect(mockCreateAlarm).not.toHaveBeenCalled()
  })

  it("leaves history intact if profiles cannot be listed", async () => {
    mockListProfiles.mockRejectedValueOnce(new Error("offline"))
    expect(await credentialTelemetryScheduler.runScheduledRefresh()).toEqual({
      refreshed: 0,
      failed: 0,
      skipped: 0,
      notified: 0,
    })
    expect(mockPrune).not.toHaveBeenCalled()
    expect(mockBackoffPrune).not.toHaveBeenCalled()
  })

  it("never records a superseded attempt against the replacement", async () => {
    mockListProfiles.mockResolvedValueOnce([buildProfile()])
    mockRefreshTelemetry.mockRejectedValueOnce(
      new TelemetryRefreshSupersededError(),
    )
    expect(
      await credentialTelemetryScheduler.runScheduledRefresh(),
    ).toMatchObject({
      failed: 1,
      skipped: 0,
    })
    expect(mockBackoffRecordOutcome).not.toHaveBeenCalled()
    expect(mockNotifyTaskResult).not.toHaveBeenCalled()
  })

  it("keeps a local cooldown when no snapshot or persisted retry delay is available", async () => {
    const profile = buildProfile({ telemetrySnapshot: undefined })
    mockListProfiles.mockResolvedValueOnce([
      profile,
      { ...profile, id: "deferred" },
    ])
    mockBackoffGetEntry.mockResolvedValueOnce(undefined).mockResolvedValueOnce({
      lastAttemptAt: Date.now(),
      consecutiveFailures: 1,
    })
    mockRefreshTelemetry.mockRejectedValueOnce(new Error("offline"))
    mockGetProfileById.mockRejectedValueOnce(new Error("unreadable"))
    expect(
      await credentialTelemetryScheduler.runScheduledRefresh(),
    ).toMatchObject({ failed: 1, skipped: 1, notified: 0 })
    expect(mockBackoffRecordOutcome).toHaveBeenCalledTimes(1)
    expect(mockBackoffRecordOutcome.mock.calls[0]![0]).not.toHaveProperty(
      "retryAfterMs",
    )
  })

  it("skips stale or unreadable alerts and keeps other deliveries if pruning fails", async () => {
    const profile = buildProfile()
    profile.telemetrySnapshot!.facts = {
      usage: { expiresAt: Date.now() + 3600000 },
    }
    mockListProfiles.mockResolvedValueOnce([
      { ...profile, id: "deleted" },
      { ...profile, id: "unreadable" },
      profile,
    ])
    mockGetProfileById
      .mockResolvedValueOnce({ ...profile, id: "deleted" })
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("unreadable"))
      .mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    mockPrune.mockRejectedValueOnce(new Error("locked"))
    expect(
      await credentialTelemetryScheduler.runScheduledRefresh(),
    ).toMatchObject({ refreshed: 3, notified: 1 })
    expect(mockNotifyTaskResult).toHaveBeenCalledTimes(1)
    expect(mockNotifyTaskResult.mock.calls[0]![0].title).toContain(
      "allowanceAlert.low",
    )
    expect(mockRecordLevel).toHaveBeenCalledTimes(1)
  })

  it("does not refresh profiles with telemetry disabled", async () => {
    mockListProfiles.mockResolvedValue([
      buildProfile({
        id: "disabled",
        telemetryConfig: { mode: API_CREDENTIAL_TELEMETRY_MODES.Disabled },
      }),
    ])

    const result = await credentialTelemetryScheduler.runScheduledRefresh()

    expect(mockRefreshTelemetry).not.toHaveBeenCalled()
    expect(result).toEqual({ refreshed: 0, failed: 0, skipped: 0, notified: 0 })
  })

  it("isolates per-profile refresh failures", async () => {
    mockListProfiles.mockResolvedValue([
      buildProfile({ id: "a" }),
      buildProfile({ id: "b" }),
    ])
    mockRefreshTelemetry.mockImplementation(async (id: string) => {
      if (id === "a") throw new Error("boom")
      return { source: API_CREDENTIAL_TELEMETRY_SOURCES.GlmQuota } as never
    })
    mockGetProfileById.mockImplementation(async (id: string) =>
      id === "b"
        ? buildProfile({
            id: "b",
            telemetrySnapshot: {
              lastSyncTime: 1,
              health: { status: SiteHealthStatus.Healthy },
              source: API_CREDENTIAL_TELEMETRY_SOURCES.GlmQuota,
              attempts: [],
              facts: {},
            } as never,
          })
        : null,
    )

    const result = await credentialTelemetryScheduler.runScheduledRefresh()

    expect(result.refreshed).toBe(1)
    expect(result.failed).toBe(1)
  })

  it("counts a models-only success as a failed usage attempt", async () => {
    const modelsOnly = buildProfile({
      telemetrySnapshot: {
        lastSyncTime: 1,
        health: { status: SiteHealthStatus.Healthy },
        // No `source`: only the model list answered, so no usage was read.
        attempts: [],
        facts: {},
      } as never,
    })
    mockListProfiles.mockResolvedValue([modelsOnly])
    mockRefreshTelemetry.mockResolvedValue({} as never)

    const result = await credentialTelemetryScheduler.runScheduledRefresh()

    expect(result.refreshed).toBe(0)
    expect(result.failed).toBe(1)
    expect(mockBackoffRecordOutcome).toHaveBeenCalledWith(
      expect.objectContaining({
        profileId: "profile-1",
        usageSucceeded: false,
      }),
    )
  })

  it("skips a profile that is still inside its backoff window", async () => {
    mockListProfiles.mockResolvedValue([buildProfile()])
    mockBackoffGetEntry.mockResolvedValue({
      profileId: "profile-1",
      consecutiveFailures: 5,
      lastAttemptAt: Date.now() - 60_000,
    })

    const result = await credentialTelemetryScheduler.runScheduledRefresh()

    expect(mockRefreshTelemetry).not.toHaveBeenCalled()
    expect(result.skipped).toBe(1)
    expect(result.refreshed).toBe(0)
  })

  it.each([undefined, 1])(
    "honors a snapshot cooldown after interruption with prior attempt at %s",
    async (lastAttemptAt) => {
      const profile = buildProfile()
      const snapshot = profile.telemetrySnapshot!
      snapshot.lastSyncTime = 10_000_000
      snapshot.attempts = [
        {
          source: API_CREDENTIAL_TELEMETRY_SOURCES.GlmQuota,
          endpoint: "/usage",
          status: API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES.Error,
          retryAfterMs: 7200000,
        },
      ]
      mockListProfiles.mockResolvedValue([profile])
      mockGetProfileById.mockResolvedValue(profile)
      mockRefreshTelemetry.mockResolvedValue(snapshot)
      mockBackoffGetEntry.mockResolvedValue(
        lastAttemptAt ? { lastAttemptAt, consecutiveFailures: 0 } : undefined,
      )
      const clock = vi
        .spyOn(Date, "now")
        .mockReturnValue(snapshot.lastSyncTime + 7199999)
      try {
        expect(
          await credentialTelemetryScheduler.runScheduledRefresh(),
        ).toMatchObject({ skipped: 1, notified: 0 })
        expect(mockRefreshTelemetry).not.toHaveBeenCalled()
        expect(mockBackoffRecordOutcome).not.toHaveBeenCalled()
        clock.mockReturnValue(snapshot.lastSyncTime + 7200000)
        expect(
          (await credentialTelemetryScheduler.runScheduledRefresh()).refreshed,
        ).toBe(1)
      } finally {
        clock.mockRestore()
      }
    },
  )

  it("records the server cooldown when a refresh returns a 429 attempt", async () => {
    const profile = buildProfile()
    mockListProfiles.mockResolvedValue([profile])
    mockRefreshTelemetry.mockResolvedValue({
      attempts: [
        {
          source: API_CREDENTIAL_TELEMETRY_SOURCES.GlmQuota,
          endpoint: "/usage",
          status: API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES.Error,
          message: "请求失败: 429",
          retryAfterMs: 300_000,
        },
      ],
    } as never)

    await credentialTelemetryScheduler.runScheduledRefresh()

    expect(mockBackoffRecordOutcome).toHaveBeenCalledWith(
      expect.objectContaining({
        profileId: "profile-1",
        usageSucceeded: false,
        retryAfterMs: 300_000,
      }),
    )
  })

  it("recovers the persisted cooldown when the refresh throws", async () => {
    const profile = buildProfile({
      telemetrySnapshot: {
        lastSyncTime: 1,
        health: { status: SiteHealthStatus.Warning },
        attempts: [
          {
            source: API_CREDENTIAL_TELEMETRY_SOURCES.GlmQuota,
            endpoint: "/usage",
            status: API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES.Error,
            message: "请求失败: 429",
            retryAfterMs: 60_000,
          },
        ],
        facts: {},
      } as never,
    })
    mockListProfiles.mockResolvedValue([profile])
    mockRefreshTelemetry.mockRejectedValue(new Error("boom"))
    mockGetProfileById.mockResolvedValue(profile)

    await credentialTelemetryScheduler.runScheduledRefresh()

    expect(mockBackoffRecordOutcome).toHaveBeenCalledWith(
      expect.objectContaining({
        profileId: "profile-1",
        usageSucceeded: false,
        retryAfterMs: 60_000,
      }),
    )
  })

  it("resets the failure streak when usage is readable", async () => {
    const profile = buildProfile()
    mockListProfiles.mockResolvedValue([profile])
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    mockGetProfileById.mockResolvedValue(profile)

    await credentialTelemetryScheduler.runScheduledRefresh()

    expect(mockBackoffRecordOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ profileId: "profile-1", usageSucceeded: true }),
    )
  })

  it("tracks weekly depletion through missing and restored five-hour windows", async () => {
    const profile = buildProfile()
    const quota = profile.telemetrySnapshot!.facts!.quota!
    const fiveHour = { ...quota.windows[0]!, remainingPercent: 90 }
    const levels = new Map<string, string>()
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    mockGetLevel.mockImplementation((_, id) => levels.get(id))
    mockRecordLevel.mockImplementation(({ signalId, nextLevel }) =>
      levels.set(signalId, nextLevel),
    )
    const deliveries = []
    for (const [active, remainingPercent] of [
      [true, 10],
      [false, 10],
      [false, 90],
      [true, 10],
    ] as const) {
      quota.windows = [
        ...(active ? [fiveHour] : []),
        {
          type: WINDOWS.Weekly,
          unit: { kind: MEASUREMENT_UNIT_KINDS.Percent },
          remainingPercent,
        },
      ]
      deliveries.push(
        (await credentialTelemetryScheduler.runScheduledRefresh()).notified,
      )
    }
    expect(deliveries).toEqual([1, 0, 0, 1])
  })

  it("does not deliver or record a manual observation made during another scheduled refresh", async () => {
    const first = buildProfile()
    const scheduled = structuredClone(first.telemetrySnapshot!)
    scheduled.facts!.quota!.windows[0]!.remainingPercent = 90
    const second = buildProfile({ id: "second" })
    mockListProfiles.mockResolvedValue([first, second])
    mockRefreshTelemetry
      .mockResolvedValueOnce(scheduled)
      .mockImplementationOnce(async () => {
        first.telemetrySnapshot!.lastSyncTime += 1
        return { attempts: [] }
      })
    mockGetProfileById.mockResolvedValue(first)
    expect(
      (await credentialTelemetryScheduler.runScheduledRefresh()).notified,
    ).toBe(0)
    expect(mockRecordLevel).not.toHaveBeenCalled()
  })

  it("keeps known expiry but ignores stale quota when reading the cooldown fails", async () => {
    const profile = buildProfile()
    profile.telemetrySnapshot!.facts!.usage = { expiresAt: 1000 }
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockBackoffGetEntry.mockRejectedValueOnce(new Error("storage"))
    expect(
      await credentialTelemetryScheduler.runScheduledRefresh(),
    ).toMatchObject({ failed: 1, notified: 1 })
    expect(mockRefreshTelemetry).not.toHaveBeenCalled()
    expect(mockNotifyTaskResult.mock.calls[0]![0].message).toMatch(
      /^allowanceAlert.lastConfirmedExpiry [^\n]+$/,
    )
  })

  it("coalesces overlapping alarms until the previous delivery finishes", async () => {
    const profile = buildProfile()
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    const started = createDeferred<void>()
    const delivered = createDeferred<boolean>()
    mockNotifyTaskResult.mockImplementationOnce(() => {
      started.resolve()
      return delivered.promise
    })
    const first = credentialTelemetryScheduler.runScheduledRefresh()
    await started.promise
    const overlap = credentialTelemetryScheduler.runScheduledRefresh()
    delivered.resolve(true)
    await Promise.all([first, overlap])
    expect(mockNotifyTaskResult).toHaveBeenCalledOnce()
    await credentialTelemetryScheduler.runScheduledRefresh()
    expect(mockRefreshTelemetry).toHaveBeenCalledTimes(2)
  })

  it("isolates an unreadable cooldown without changing it or losing other alerts", async () => {
    const profiles = ["a", "b", "c"].map((id) => buildProfile({ id }))
    mockListProfiles.mockResolvedValue(profiles)
    mockBackoffGetEntry
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("storage"))
    mockRefreshTelemetry.mockResolvedValue(profiles[0]!.telemetrySnapshot)
    mockGetProfileById.mockImplementation((id) =>
      profiles.find((profile) => profile.id === id),
    )
    expect(
      await credentialTelemetryScheduler.runScheduledRefresh(),
    ).toMatchObject({ refreshed: 2, failed: 1, notified: 2 })
    expect(mockRefreshTelemetry).not.toHaveBeenCalledWith("b")
    expect(mockBackoffRecordOutcome).toHaveBeenCalledTimes(2)
  })

  it("includes reset countdown and avoids rounding ten minutes to a day", async () => {
    const profile = buildProfile()
    const facts = profile.telemetrySnapshot!.facts!
    facts.quota!.windows[0]!.resetTime = Date.now() + 90.5 * 60_000
    facts.usage = { expiresAt: Date.now() + 10.5 * 60_000 }
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    await credentialTelemetryScheduler.runScheduledRefresh()
    const message = mockNotifyTaskResult.mock.calls[0]![0].message
    expect
      .soft(message)
      .toContain('countdown.hoursMinutes {"hours":1,"minutes":30}')
    expect(message).toContain("expiresSoon")
    expect(message).not.toContain('"days":1')
  })

  it.each([
    ["//legacy.invalid/usage", undefined, false, undefined],
    ["/usage", "independent", false, undefined],
    ["https://other.example.invalid/usage", undefined, false, undefined],
    ["/usage", undefined, true, undefined],
    ["/usage", undefined, false, { aUThorization: "Bearer override" }],
  ] as const)(
    "only delivers key expiry when the custom query uses the profile key (%s, %s)",
    async (endpoint, bearerToken, bound, requestHeaders) => {
      const profile = buildProfile({
        requestHeaders,
        telemetryConfig: {
          mode: API_CREDENTIAL_TELEMETRY_MODES.CustomReadOnlyEndpoint,
          customEndpoint: {
            endpoint,
            bearerToken,
            jsonPaths: { expiresAt: "expiry" },
          },
        },
      })
      const snapshot = profile.telemetrySnapshot!
      snapshot.source = API_CREDENTIAL_TELEMETRY_SOURCES.CustomReadOnlyEndpoint
      snapshot.facts!.usage = { expiresAt: Date.now() - 1000 }
      mockListProfiles.mockResolvedValue([profile])
      mockGetProfileById.mockResolvedValue(profile)
      mockRefreshTelemetry.mockResolvedValue(snapshot)
      expect(
        (await credentialTelemetryScheduler.runScheduledRefresh()).notified,
      ).toBe(1)
      // The low quota still reaches the channel independently of the expiry.
      expect(mockRecordLevel).toHaveBeenCalledTimes(bound ? 2 : 1)
      expect(
        mockNotifyTaskResult.mock.calls[0]![0].message.includes("expired"),
      ).toBe(bound)
    },
  )

  it("rearms a delivered expiry while the renewed advance warning is paused", async () => {
    const profile = buildProfile()
    const snapshot = profile.telemetrySnapshot!
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(snapshot)
    mockRecordLevel.mockImplementation(({ nextLevel }) => {
      mockGetLevel.mockResolvedValue(nextLevel)
    })
    const start = Date.now()
    const renewal = start + 3_600_000
    const now = vi.spyOn(Date, "now")
    const deliveries = []
    try {
      for (const minutes of [-1, 0, 30, 60, 61]) {
        now.mockReturnValue(start + minutes * 60_000)
        if (minutes === 0) {
          profile.pausedExpiry = renewal
          profile.pausedBeforeExpiry = true
        }
        snapshot.facts = {
          usage: { expiresAt: minutes < 0 ? start - 120_000 : renewal },
        }
        deliveries.push(
          (await credentialTelemetryScheduler.runScheduledRefresh()).notified,
        )
      }
    } finally {
      now.mockRestore()
    }
    expect(deliveries).toEqual([1, 0, 0, 1, 0])
  })

  it("delivers the actual expiry after a paused advance warning", async () => {
    const expiresAt = Date.now() + 60_000
    const profile = buildProfile({
      pausedExpiry: expiresAt,
      pausedBeforeExpiry: true,
    })
    profile.telemetrySnapshot!.facts = { usage: { expiresAt } }
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    expect(
      (await credentialTelemetryScheduler.runScheduledRefresh()).notified,
    ).toBe(0)
    const now = vi.spyOn(Date, "now").mockReturnValue(expiresAt)
    try {
      expect(
        (await credentialTelemetryScheduler.runScheduledRefresh()).notified,
      ).toBe(1)
    } finally {
      now.mockRestore()
    }
  })

  it("retries an undelivered crossing, then suppresses duplicates", async () => {
    const profile = buildProfile()
    const levels = new Map<string, string>()
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    mockGetLevel.mockImplementation((_, id) => levels.get(id))
    mockRecordLevel.mockImplementation(({ signalId, nextLevel }) =>
      levels.set(signalId, nextLevel),
    )
    mockNotifyTaskResult.mockResolvedValueOnce(false)
    for (const notified of [0, 1, 0]) {
      expect(
        (await credentialTelemetryScheduler.runScheduledRefresh()).notified,
      ).toBe(notified)
    }
    expect(mockNotifyTaskResult).toHaveBeenCalledTimes(2)
  })

  it("acknowledges only unchanged alerts when a manual refresh completes during delivery", async () => {
    const profile = buildProfile()
    const snapshot = profile.telemetrySnapshot!
    snapshot.facts!.usage = {
      expiresAt: 1000,
      userAvailable: { value: 0, unit: usdMoney },
    }
    const levels = new Map<string, string>()
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockImplementation(
      async () => profile.telemetrySnapshot,
    )
    mockGetLevel.mockImplementation((_, id, context) =>
      levels.get(context + id),
    )
    mockRecordLevel.mockImplementation(({ context, signalId, nextLevel }) =>
      levels.set(context + signalId, nextLevel),
    )
    mockNotifyTaskResult.mockImplementationOnce(async () => {
      // The quota is still critical, the deadline changed and the wallet recovered.
      profile.telemetrySnapshot = {
        ...snapshot,
        lastSyncTime: snapshot.lastSyncTime + 1,
        facts: {
          ...snapshot.facts,
          usage: {
            expiresAt: 2000,
            userAvailable: { value: 1, unit: usdMoney },
          },
        },
      }
      return true
    })

    await credentialTelemetryScheduler.runScheduledRefresh()
    expect(mockRecordLevel).toHaveBeenCalledTimes(1)
    expect(mockRecordLevel).toHaveBeenCalledWith(
      expect.objectContaining({ signalId: expect.stringMatching(/^quota:/) }),
    )
    await credentialTelemetryScheduler.runScheduledRefresh()
    expect(mockNotifyTaskResult).toHaveBeenCalledTimes(2)
    expect(mockNotifyTaskResult.mock.calls[1]![0].message).not.toContain("\n")
    expect(mockRecordLevel).toHaveBeenLastCalledWith(
      expect.objectContaining({ signalId: "expiry:token" }),
    )
    await credentialTelemetryScheduler.runScheduledRefresh()
    expect(mockNotifyTaskResult).toHaveBeenCalledTimes(2)
  })

  it("retains delivered quota but rechecks the deadline after a failed manual refresh", async () => {
    const profile = buildProfile()
    const snapshot = profile.telemetrySnapshot!
    snapshot.facts!.usage = { expiresAt: 1000 }
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(snapshot)
    const levels = new Map<string, string>()
    mockGetLevel.mockImplementation((_, id) => levels.get(id))
    mockRecordLevel.mockImplementation(({ signalId, nextLevel }) =>
      levels.set(signalId, nextLevel),
    )
    mockNotifyTaskResult.mockImplementationOnce(async () => {
      mockGetProfileById.mockResolvedValueOnce({
        ...profile,
        telemetrySnapshot: {
          ...snapshot,
          source: undefined,
          lastSyncTime: 2000,
          facts: {},
          lastConfirmedExpiry: 1500,
        },
      })
      return true
    })
    await credentialTelemetryScheduler.runScheduledRefresh()
    expect([...levels.keys()]).toEqual([expect.stringMatching(/^quota:/)])
    await credentialTelemetryScheduler.runScheduledRefresh()
    expect(mockNotifyTaskResult.mock.calls[1]![0].message).not.toContain("\n")
    expect(levels.has("expiry:token")).toBe(true)
  })

  it("rearms a recovered wallet even behind an unchanged critical quota", async () => {
    const profile = buildProfile()
    const facts = profile.telemetrySnapshot!.facts!
    const levels = new Map<string, string>()
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    mockGetLevel.mockImplementation((_, id) => levels.get(id))
    mockRecordLevel.mockImplementation(({ signalId, nextLevel }) =>
      levels.set(signalId, nextLevel),
    )
    for (const [value, notified] of [
      [0, 1],
      [1, 0],
      [0, 1],
    ] as const) {
      facts.usage = { userAvailable: { value, unit: usdMoney } }
      expect(
        (await credentialTelemetryScheduler.runScheduledRefresh()).notified,
      ).toBe(notified)
    }
    expect(mockNotifyTaskResult.mock.calls[0]?.[0].message).toContain("\n")
    expect(mockNotifyTaskResult.mock.calls[1]?.[0].message).not.toContain("\n")
  })

  it("mutes only the paused expiry and evaluates other signals", async () => {
    const profile = buildProfile({ pausedExpiry: 1000 })
    const facts = profile.telemetrySnapshot!.facts!
    facts.usage = { expiresAt: 1000 }
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    await credentialTelemetryScheduler.runScheduledRefresh()
    expect(mockRecordLevel).toHaveBeenCalledTimes(1)
    expect(mockRecordLevel).toHaveBeenCalledWith(
      expect.objectContaining({ signalId: expect.stringMatching(/^quota:/) }),
    )
    facts.usage.expiresAt = 2000
    await credentialTelemetryScheduler.runScheduledRefresh()
    expect(mockRecordLevel).toHaveBeenCalledWith(
      expect.objectContaining({ signalId: "expiry:token" }),
    )
  })

  it("notifies once when a level crosses into critical", async () => {
    const critical = buildProfile()
    mockListProfiles.mockResolvedValue([critical])
    mockRefreshTelemetry.mockResolvedValue(critical.telemetrySnapshot)
    mockGetProfileById.mockResolvedValue(critical)
    // First run: nothing stored yet.
    mockGetLevel.mockResolvedValue(undefined)

    const first = await credentialTelemetryScheduler.runScheduledRefresh()

    expect(first.notified).toBe(1)
    expect(mockNotifyTaskResult).toHaveBeenCalledTimes(1)
    expect(mockNotifyTaskResult).toHaveBeenCalledWith(
      expect.objectContaining({
        task: TASK_NOTIFICATION_TASKS.CredentialAllowance,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
      expect.objectContaining({ isCurrent: expect.any(Function) }),
    )
    expect(mockRecordLevel).toHaveBeenCalledWith({
      context: expect.stringMatching(/^[a-f0-9]{64}$/),
      profileId: "profile-1",
      signalId: expect.any(String),
      nextLevel: API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
    })
  })

  it("does not re-notify when the level stays critical", async () => {
    const critical = buildProfile()
    mockListProfiles.mockResolvedValue([critical])
    mockRefreshTelemetry.mockResolvedValue(critical.telemetrySnapshot)
    mockGetProfileById.mockResolvedValue(critical)
    mockGetLevel.mockResolvedValue(API_CREDENTIAL_ALLOWANCE_LEVELS.Critical)

    const result = await credentialTelemetryScheduler.runScheduledRefresh()

    expect(result.notified).toBe(0)
    expect(mockNotifyTaskResult).not.toHaveBeenCalled()
  })

  it("notifies again after a recovery reset", async () => {
    const normal = buildProfile({
      telemetrySnapshot: {
        lastSyncTime: 1,
        health: { status: SiteHealthStatus.Healthy },
        source: API_CREDENTIAL_TELEMETRY_SOURCES.GlmQuota,
        attempts: [],
        facts: {
          quota: {
            windows: [
              {
                type: WINDOWS.FiveHour,
                unit: { kind: MEASUREMENT_UNIT_KINDS.Percent },
                remainingPercent: 80,
              },
            ],
          },
        },
      } as never,
    })
    mockListProfiles.mockResolvedValue([normal])
    mockRefreshTelemetry.mockResolvedValue(normal.telemetrySnapshot)
    mockGetProfileById.mockResolvedValue(normal)
    mockGetLevel.mockResolvedValue(API_CREDENTIAL_ALLOWANCE_LEVELS.Critical)

    const result = await credentialTelemetryScheduler.runScheduledRefresh()

    expect(result.notified).toBe(0)
    expect(mockNotifyTaskResult).not.toHaveBeenCalled()
    expect(mockRecordLevel).toHaveBeenCalledWith({
      context: expect.stringMatching(/^[a-f0-9]{64}$/),
      profileId: "profile-1",
      signalId: expect.any(String),
      nextLevel: API_CREDENTIAL_ALLOWANCE_LEVELS.Normal,
    })
  })

  it("skips notification when telemetry produces no usable signal", async () => {
    const profile = buildProfile({
      telemetrySnapshot: {
        lastSyncTime: 1,
        health: { status: SiteHealthStatus.Healthy },
        source: API_CREDENTIAL_TELEMETRY_SOURCES.DeepSeekBalance,
        attempts: [],
        facts: {
          balances: [{ amount: 30, unit: usdMoney, semantics: "cash" }],
        },
      } as never,
    })
    mockListProfiles.mockResolvedValue([profile])
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    mockGetProfileById.mockResolvedValue(profile)

    // Balance without spend rate yields runway=undefined -> unknown level.
    const signals = buildAllowanceSignals(
      (profile.telemetrySnapshot as never as { facts: never }).facts,
    )
    expect(signals.every((s) => s.level === "unknown")).toBe(true)

    const result = await credentialTelemetryScheduler.runScheduledRefresh()
    expect(result.notified).toBe(0)
    expect(mockNotifyTaskResult).not.toHaveBeenCalled()
  })

  it("notifies from a new-api grant crossing even without today's spend", async () => {
    // The pre-new-api-judgment gap: a New API token without todayCost
    // produced only an unknown-runway balance signal and never notified.
    // The grant signal now judges remaining/granted the way new-api does.
    const budgetUnit = {
      kind: MEASUREMENT_UNIT_KINDS.Quota,
      code: "usd-equivalent",
      label: "USD-equivalent budget",
    } as const
    const profile = buildProfile({
      telemetrySnapshot: {
        lastSyncTime: 1,
        health: { status: SiteHealthStatus.Healthy },
        source: API_CREDENTIAL_TELEMETRY_SOURCES.NewApiTokenUsage,
        attempts: [],
        facts: {
          balances: [
            {
              amount: 0.4,
              unit: budgetUnit,
              semantics: "budget-equivalent",
            },
          ],
          usage: {
            totalGranted: { value: 100, unit: budgetUnit },
            totalAvailable: { value: 0.4, unit: budgetUnit },
          },
        },
      } as never,
    })
    mockListProfiles.mockResolvedValue([profile])
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    mockGetProfileById.mockResolvedValue(profile)
    mockGetLevel.mockResolvedValue(undefined)

    const result = await credentialTelemetryScheduler.runScheduledRefresh()

    expect(result.notified).toBe(1)
    expect(mockNotifyTaskResult).toHaveBeenCalledWith(
      expect.objectContaining({
        task: TASK_NOTIFICATION_TASKS.CredentialAllowance,
      }),
      expect.objectContaining({ isCurrent: expect.any(Function) }),
    )
    expect(mockRecordLevel).toHaveBeenCalledWith(
      expect.objectContaining({
        signalId: "grant:total",
        nextLevel: API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
      }),
    )
  })
  it.each(["failure", "backoff", "throw"])(
    "uses only the last confirmed deadline during %s",
    async (reason) => {
      const expiresAt = Date.now() - 1000
      const profile = buildProfile({
        pausedExpiry: expiresAt,
        pausedBeforeExpiry: true,
      })
      const snapshot = profile.telemetrySnapshot!
      snapshot.facts!.usage = { expiresAt }
      mockListProfiles.mockResolvedValue([profile])
      if (reason === "backoff")
        mockBackoffGetEntry.mockResolvedValue({
          lastAttemptAt: Date.now(),
          consecutiveFailures: 2,
        })
      else if (reason === "throw")
        mockRefreshTelemetry.mockRejectedValue(new Error("offline"))
      else {
        const failed = {
          ...snapshot,
          source: undefined,
          lastConfirmedExpiry: expiresAt,
          lastSyncTime: 2000,
          facts: {},
        }
        mockRefreshTelemetry.mockResolvedValue(failed)
        mockGetProfileById.mockResolvedValue({
          ...profile,
          telemetrySnapshot: failed,
        })
      }
      if (reason !== "failure") mockGetProfileById.mockResolvedValue(profile)
      expect(
        (await credentialTelemetryScheduler.runScheduledRefresh()).notified,
      ).toBe(1)
      expect(mockNotifyTaskResult.mock.calls[0]![0].message).toMatch(
        /^allowanceAlert.lastConfirmedExpiry .+$/,
      )
      expect(mockRecordLevel).toHaveBeenCalledTimes(1)
    },
  )
  it("still alerts for a known expiry while a manual check is pending", async () => {
    const profile = buildProfile()
    profile.telemetrySnapshot!.facts!.usage = { expiresAt: 1000 }
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockRejectedValueOnce(
      new ScheduledTelemetryDeferredError(),
    )
    expect(
      await credentialTelemetryScheduler.runScheduledRefresh(),
    ).toMatchObject({
      skipped: 1,
      notified: 1,
    })
    expect(mockNotifyTaskResult.mock.calls[0]![0].message).toMatch(
      /^allowanceAlert.lastConfirmedExpiry [^\n]+$/,
    )
    expect(mockBackoffRecordOutcome).not.toHaveBeenCalled()
  })

  it.each(["apiKey", "telemetryConfig", "name", "pausedExpiry"])(
    "prevents a later channel from sending stale details after changing %s",
    async (field) => {
      const profile = buildProfile()
      profile.telemetrySnapshot!.facts = { usage: { expiresAt: 1000 } }
      mockListProfiles.mockResolvedValue([profile])
      mockGetProfileById.mockResolvedValue(profile)
      mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
      await credentialTelemetryScheduler.runScheduledRefresh()
      const guard = mockNotifyTaskResult.mock.calls[0]![1]?.isCurrent
      expect(await guard()).toBe(true)
      const changes = {
        apiKey: "new",
        telemetryConfig: { mode: "disabled" },
        name: "other",
        pausedExpiry: 1000,
      }
      mockGetProfileById.mockResolvedValue({
        ...profile,
        [field]: changes[field as keyof typeof changes],
      })
      expect(await guard()).toBe(false)
    },
  )

  it("honors a pause completed during an alert history read", async () => {
    const profile = buildProfile()
    const expiresAt = Date.now() + 86400000
    profile.telemetrySnapshot!.facts = { usage: { expiresAt } }
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(profile.telemetrySnapshot)
    mockGetLevel.mockImplementationOnce(async () => {
      mockGetProfileById.mockResolvedValue({
        ...profile,
        pausedExpiry: expiresAt,
        pausedBeforeExpiry: true,
      })
    })
    expect(
      (await credentialTelemetryScheduler.runScheduledRefresh()).notified,
    ).toBe(0)
  })
  it("starts a cooldown at completion and skips acknowledgment after a key change", async () => {
    const profile = buildProfile()
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    const clock = vi.spyOn(Date, "now").mockReturnValue(100)
    try {
      mockRefreshTelemetry.mockImplementationOnce(async () => {
        clock.mockReturnValue(4500)
        return profile.telemetrySnapshot
      })
      mockNotifyTaskResult.mockImplementationOnce(async () => {
        mockGetProfileById.mockResolvedValue({
          ...profile,
          apiKey: "replacement",
        })
        return true
      })
      await credentialTelemetryScheduler.runScheduledRefresh()
      expect(mockBackoffRecordOutcome).toHaveBeenCalledWith(
        expect.objectContaining({ now: 4500 }),
      )
      expect(mockRecordLevel).not.toHaveBeenCalled()
    } finally {
      clock.mockRestore()
    }
  })
  it.each([0, 1800000])(
    "keeps a healthy profile on the next tick unless a completion-based cooldown of %i ms still applies",
    async (delay) => {
      const profile = buildProfile()
      const snapshot = profile.telemetrySnapshot!
      snapshot.facts = {}
      if (delay)
        snapshot.attempts = [
          {
            status: API_CREDENTIAL_TELEMETRY_ATTEMPT_STATUSES.Error,
            source: API_CREDENTIAL_TELEMETRY_SOURCES.GlmQuota,
            endpoint: "/usage",
            retryAfterMs: delay,
          },
        ]
      mockListProfiles
        .mockResolvedValueOnce([buildProfile({ telemetrySnapshot: undefined })])
        .mockResolvedValue([profile])
      mockGetProfileById.mockResolvedValue(profile)
      const clock = vi.spyOn(Date, "now").mockReturnValue(10000)
      try {
        mockRefreshTelemetry
          .mockImplementationOnce(async () => {
            clock.mockReturnValue(11000)
            return snapshot
          })
          .mockResolvedValue(snapshot)
        await credentialTelemetryScheduler.runScheduledRefresh()
        const outcome = mockBackoffRecordOutcome.mock.calls[0]![0]
        mockBackoffGetEntry.mockResolvedValue({
          ...outcome,
          consecutiveFailures: 0,
          lastAttemptAt: outcome.now,
        })
        clock.mockReturnValue(1810000)
        expect(
          (await credentialTelemetryScheduler.runScheduledRefresh()).refreshed,
        ).toBe(delay ? 0 : 1)
        if (delay) {
          clock.mockReturnValue(1811000)
          expect(
            (await credentialTelemetryScheduler.runScheduledRefresh())
              .refreshed,
          ).toBe(1)
        }
      } finally {
        clock.mockRestore()
      }
    },
  )
  it("announces changed deadlines at the same severity once each", async () => {
    const profile = buildProfile()
    const snapshot = profile.telemetrySnapshot!
    const levels = new Map()
    mockGetLevel.mockImplementation((_, id, context) =>
      levels.get(id + context),
    )
    mockRecordLevel.mockImplementation(({ signalId, context, nextLevel }) =>
      levels.set(signalId + context, nextLevel),
    )
    mockListProfiles.mockResolvedValue([profile])
    mockGetProfileById.mockResolvedValue(profile)
    mockRefreshTelemetry.mockResolvedValue(snapshot)
    const deadline = Date.now() - 60000
    for (const expiresAt of [deadline, deadline, deadline + 1000]) {
      snapshot.facts = { usage: { expiresAt } }
      await credentialTelemetryScheduler.runScheduledRefresh()
    }
    expect(mockNotifyTaskResult).toHaveBeenCalledTimes(2)
  })
})
