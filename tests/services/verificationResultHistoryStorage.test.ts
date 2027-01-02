import type { MockInstance } from "vitest"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { browser } from "wxt/browser"

import { Storage } from "@plasmohq/storage"

import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { coerceApiCredentialProfilesConfig } from "~/services/apiCredentialProfiles/storage/configCodec"
import * as profileConfigReader from "~/services/apiCredentialProfiles/storage/configReader"
import {
  API_VERIFICATION_HISTORY_STORAGE_KEYS,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import {
  API_TYPES,
  API_VERIFICATION_PROBE_IDS,
} from "~/services/verification/aiApiVerification"
import { API_VERIFICATION_REQUEST_PROFILES } from "~/services/verification/aiApiVerification/types"
import {
  DRAWING_VERIFICATION_OUTCOMES,
  PELICAN_EXECUTION_MODES,
} from "~/services/verification/modelQuality/constants"
import { CONTEXT_CAPACITY_REASONS } from "~/services/verification/modelQuality/contextCapacityConstants"
import type { ApiVerificationHistorySummary } from "~/services/verification/verificationResultHistory"
import {
  createAccountModelVerificationHistoryTarget,
  createProfileModelVerificationHistoryTarget,
  createProfileVerificationHistoryTarget,
  createVerificationHistorySummary,
  verificationResultHistoryStorage,
} from "~/services/verification/verificationResultHistory"
import {
  ORPHAN_SWEEP_INTERVAL_MS,
  VERIFICATION_SUMMARY_MAX_AGE_MS,
} from "~/services/verification/verificationResultHistory/retention"
import { API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION } from "~/services/verification/verificationResultHistory/types"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

describe("verificationResultHistoryStorage", () => {
  it("persists only compact context results and clears by owner", async () => {
    const target = createProfileModelVerificationHistoryTarget(
      "context-profile",
      "test-model",
    )!
    const summary = {
      target,
      targetKey: "ignored",
      scopeKey: "a".repeat(64),
      verifiedAt: Date.now(),
      apiType: API_TYPES.OPENAI,
      modelId: "test-model",
      lowerBoundTokens: 131004,
      counter: { encoding: "o200k_base", estimated: true },
      reason: CONTEXT_CAPACITY_REASONS.TestLimit,
      requests: 1,
      outputLimited: true,
      apiKey: "secret",
      prompt: "private long text",
      attempts: [{ message: "private response" }],
    }
    await verificationResultHistoryStorage.upsertContextSummary(summary)
    const restored = await verificationResultHistoryStorage.getContextSummary(
      summary.scopeKey,
      target,
    )
    expect(restored).toMatchObject({
      lowerBoundTokens: 131004,
      outputLimited: true,
    })
    expect(restored).not.toHaveProperty("apiKey")
    expect(restored).not.toHaveProperty("prompt")
    expect(restored).not.toHaveProperty("attempts")
    expect(
      await verificationResultHistoryStorage.getContextSummary(
        "b".repeat(64),
        target,
      ),
    ).toBeNull()
    await verificationResultHistoryStorage.reconcileOwners({
      remapProfileIds: new Map([["context-profile", "new-profile"]]),
    })
    const destination = createProfileModelVerificationHistoryTarget(
      "new-profile",
      "test-model",
    )!
    expect(
      await verificationResultHistoryStorage.getContextSummary(
        summary.scopeKey,
        destination,
      ),
    ).not.toBeNull()
    await verificationResultHistoryStorage.clearTarget(destination)
    expect(
      await verificationResultHistoryStorage.getContextSummary(
        summary.scopeKey,
        destination,
      ),
    ).toBeNull()
  })

  it("retains anonymous context observations through owner sweeps but expires old ones", async () => {
    stubLiveOwners({ accountIds: [], profileIds: [] })
    const summary = {
      targetKey: "",
      scopeKey: "c".repeat(64),
      verifiedAt: Date.now(),
      apiType: API_TYPES.OPENAI,
      modelId: "test",
      lowerBoundTokens: 4096,
      counter: { encoding: "o200k_base", estimated: true },
      reason: CONTEXT_CAPACITY_REASONS.TestLimit,
      requests: 1,
      outputLimited: false,
    }
    await verificationResultHistoryStorage.upsertContextSummary(summary)
    await verificationResultHistoryStorage.sweepOrphans({
      now: Date.now() + ORPHAN_SWEEP_INTERVAL_MS,
    })
    expect(
      await verificationResultHistoryStorage.getContextSummary(
        summary.scopeKey,
      ),
    ).not.toBeNull()
    await verificationResultHistoryStorage.upsertContextSummary({
      ...summary,
      scopeKey: "d".repeat(64),
      verifiedAt: Date.now() - VERIFICATION_SUMMARY_MAX_AGE_MS - 1000,
    })
    expect(
      await verificationResultHistoryStorage.getContextSummary("d".repeat(64)),
    ).toBeNull()
  })

  it("looks up an account result only with its effective request scope", async () => {
    stubLiveOwners({ accountIds: ["context-account"] })
    const target = createAccountModelVerificationHistoryTarget(
      "context-account",
      "model",
    )!
    await verificationResultHistoryStorage.upsertContextSummary({
      target,
      targetKey: "",
      scopeKey: "a".repeat(64),
      verifiedAt: Date.now(),
      apiType: API_TYPES.OPENAI,
      modelId: "model",
      lowerBoundTokens: 4096,
      counter: { encoding: "o200k_base", estimated: true },
      reason: CONTEXT_CAPACITY_REASONS.TestLimit,
      requests: 1,
      outputLimited: false,
    })
    expect(
      await verificationResultHistoryStorage.getContextSummary(
        "a".repeat(64),
        target,
      ),
    ).toMatchObject({ lowerBoundTokens: 4096 })
    expect(
      await verificationResultHistoryStorage.getContextSummary(
        "c".repeat(64),
        target,
      ),
    ).toBeNull()
  })
  let readAccountsSpy: MockInstance
  let listProfileIdsSpy: MockInstance

  const stubLiveOwners = (owners: {
    accountIds?: string[]
    profileIds?: string[]
  }) => {
    readAccountsSpy.mockResolvedValue(
      (owners.accountIds ?? []).map((id) => ({ id })) as any,
    )
    listProfileIdsSpy.mockResolvedValue(owners.profileIds ?? [])
  }

  afterEach(() => vi.restoreAllMocks())

  beforeEach(async () => {
    await verificationResultHistoryStorage.clearAllData()

    // An unreadable owner store means "liveness unknown", which makes the orphan
    // sweep a no-op. Retention tests stub these explicitly so a summary is only
    // reaped when the test says its owner is gone.
    readAccountsSpy = vi
      .spyOn(accountConfigStore, "readAccounts")
      .mockRejectedValue(new Error("accounts unavailable"))
    listProfileIdsSpy = vi
      .spyOn(profileConfigReader, "listApiCredentialProfileIdsOrThrow")
      .mockRejectedValue(new Error("profiles unavailable"))
  })

  it.each([
    { apiKey: "replacement" },
    { baseUrl: "https://new.example" },
    { apiType: API_TYPES.OPENAI },
    { id: "other-profile" },
    { requestHeaders: { Authorization: "Bearer other" } },
    { requestHeaders: { "x-organization": "other" } },
  ])(
    "rejects a delayed result if its profile changed before the history lock (%j)",
    async (change) => {
      const target = createProfileModelVerificationHistoryTarget(
        "live",
        "model",
      )!
      const expected = {
        apiKey: "test-original",
        baseUrl: "https://old.example",
      }
      const profile = {
        id: "live",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        ...expected,
      }
      const read = vi
        .spyOn(profileConfigReader, "readApiCredentialProfilesConfig")
        .mockResolvedValue(
          coerceApiCredentialProfilesConfig({ profiles: [profile] }),
        )
      const summary = createVerificationHistorySummary({
        target,
        apiType: profile.apiType,
        results: [
          {
            id: "text-generation",
            status: "pass",
            summary: "OK",
            latencyMs: 2,
          },
        ],
      })!
      await verificationResultHistoryStorage.upsertLatestSummary(
        summary,
        expected,
      )
      expect(
        await verificationResultHistoryStorage.getLatestSummary(target),
      ).toMatchObject({ status: "pass" })
      expect(
        JSON.stringify(await verificationResultHistoryStorage.listSummaries()),
      ).not.toContain(expected.apiKey)
      await verificationResultHistoryStorage.reconcileOwners({
        removeProfileIds: [profile.id],
      })
      read.mockClear()
      let delayed!: Promise<ApiVerificationHistorySummary | null>
      await withExtensionStorageWriteLock(
        STORAGE_LOCKS.API_VERIFICATION_HISTORY,
        async () => {
          delayed = verificationResultHistoryStorage.upsertLatestSummary(
            summary,
            expected,
          )
          expect(read).not.toHaveBeenCalled()
          read.mockResolvedValue(
            coerceApiCredentialProfilesConfig({
              profiles: [{ ...profile, ...change }],
            }),
          )
        },
      )
      await expect(delayed).rejects.toThrow("Credential changed")
      expect(
        await verificationResultHistoryStorage.getLatestSummary(target),
      ).toBeNull()
    },
  )

  it("keeps library history when the page did not test its custom headers", async () => {
    const target = createProfileVerificationHistoryTarget("live")!
    const expected = { apiKey: "test-original", baseUrl: "https://old.example" }
    const profile = {
      id: "live",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      ...expected,
    }
    const read = vi
      .spyOn(profileConfigReader, "readApiCredentialProfilesConfig")
      .mockResolvedValue(
        coerceApiCredentialProfilesConfig({
          profiles: [
            { ...profile, requestHeaders: { Authorization: "Bearer other" } },
          ],
        }),
      )
    const summary = (status: "pass" | "fail") =>
      createVerificationHistorySummary({
        target,
        apiType: profile.apiType,
        results: [{ id: "models", status, latencyMs: 2, summary: status }],
      })!
    await verificationResultHistoryStorage.upsertLatestSummary(summary("fail"))
    await expect(
      verificationResultHistoryStorage.upsertLatestSummary(
        summary("pass"),
        expected,
      ),
    ).rejects.toThrow("Credential changed")
    expect(
      await verificationResultHistoryStorage.getLatestSummary(target),
    ).toMatchObject({ status: "fail" })
    read.mockResolvedValue(
      coerceApiCredentialProfilesConfig({
        profiles: [{ ...profile, requestHeaders: {}, notes: "Edited" }],
      }),
    )
    await verificationResultHistoryStorage.upsertLatestSummary(
      summary("pass"),
      expected,
    )
    expect(
      await verificationResultHistoryStorage.getLatestSummary(target),
    ).toMatchObject({ status: "pass" })
  })

  it("stores a drawing summary separately from API compatibility and clears both for the target", async () => {
    const target = createProfileModelVerificationHistoryTarget(
      "drawing-profile",
      "gpt-test",
    )!
    const drawing = {
      target,
      targetKey: "ignored",
      verifiedAt: Date.now(),
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
      latencyMs: 120,
      executionMode: PELICAN_EXECUTION_MODES.Agent,
      outcome: DRAWING_VERIFICATION_OUTCOMES.Generated,
      steps: 3,
      calls: 2,
      files: 1,
    }
    await verificationResultHistoryStorage.upsertDrawingSummary(drawing)
    expect(
      await verificationResultHistoryStorage.getDrawingSummary(target),
    ).toMatchObject({
      outcome: DRAWING_VERIFICATION_OUTCOMES.Generated,
      steps: 3,
      calls: 2,
    })
    expect(
      await verificationResultHistoryStorage.getLatestSummary(target),
    ).toBeNull()
    await verificationResultHistoryStorage.clearTarget(target)
    expect(
      await verificationResultHistoryStorage.getDrawingSummary(target),
    ).toBeNull()
  })

  it("keeps drawings when ordinary results are updated, strips raw content, and reconciles their owners", async () => {
    const target = createProfileModelVerificationHistoryTarget(
      "source",
      "model",
    )!
    const drawing = {
      target,
      targetKey: "ignored",
      verifiedAt: Date.now(),
      apiType: API_TYPES.OPENAI,
      modelId: "model",
      latencyMs: 10,
      executionMode: PELICAN_EXECUTION_MODES.Reply,
      outcome: DRAWING_VERIFICATION_OUTCOMES.Generated,
      steps: 1,
      calls: 0,
      files: 0,
      svg: "private SVG",
      text: "private prompt",
      apiKey: "secret",
    }
    await verificationResultHistoryStorage.upsertDrawingSummary(drawing)
    await verificationResultHistoryStorage.upsertLatestSummary(
      createVerificationHistorySummary({
        target,
        apiType: API_TYPES.OPENAI,
        results: [
          {
            id: "text-generation",
            status: "pass",
            summary: "OK",
            latencyMs: 1,
          },
        ],
      })!,
    )
    const restored =
      await verificationResultHistoryStorage.getDrawingSummary(target)
    expect(restored).toMatchObject({
      outcome: DRAWING_VERIFICATION_OUTCOMES.Generated,
    })
    expect(restored).not.toHaveProperty("svg")
    expect(restored).not.toHaveProperty("apiKey")
    expect(restored).not.toHaveProperty("text")
    await verificationResultHistoryStorage.reconcileOwners({
      remapProfileIds: new Map([["source", "destination"]]),
    })
    const destination = createProfileModelVerificationHistoryTarget(
      "destination",
      "model",
    )!
    expect(
      await verificationResultHistoryStorage.getDrawingSummary(target),
    ).toBeNull()
    expect(
      await verificationResultHistoryStorage.getDrawingSummary(destination),
    ).toMatchObject({ outcome: DRAWING_VERIFICATION_OUTCOMES.Generated })
    await verificationResultHistoryStorage.reconcileOwners({
      removeProfileIds: ["destination"],
    })
    expect(
      await verificationResultHistoryStorage.getDrawingSummary(destination),
    ).toBeNull()
  })

  it("removes expired drawing summaries and drawing owners absent from a complete sweep", async () => {
    stubLiveOwners({ profileIds: ["live"] })
    const target = createProfileModelVerificationHistoryTarget("live", "model")!
    const summary = {
      target,
      targetKey: "ignored",
      verifiedAt: Date.now() - VERIFICATION_SUMMARY_MAX_AGE_MS - 1,
      apiType: API_TYPES.OPENAI,
      modelId: "model",
      latencyMs: 10,
      executionMode: PELICAN_EXECUTION_MODES.Reply,
      outcome: DRAWING_VERIFICATION_OUTCOMES.Generated,
      steps: 1,
      calls: 0,
      files: 0,
    }
    await verificationResultHistoryStorage.upsertDrawingSummary(summary)
    expect(
      await verificationResultHistoryStorage.getDrawingSummary(target),
    ).toBeNull()
    await verificationResultHistoryStorage.upsertDrawingSummary({
      ...summary,
      verifiedAt: Date.now(),
    })
    stubLiveOwners({})
    const swept = await verificationResultHistoryStorage.sweepOrphans({
      now: Date.now() + ORPHAN_SWEEP_INTERVAL_MS + 1,
    })
    expect(swept.removed).toBe(1)
    expect(
      await verificationResultHistoryStorage.getDrawingSummary(target),
    ).toBeNull()
  })

  it("retains the request profile after saving and reloading a verification summary", async () => {
    const target = createProfileVerificationHistoryTarget("request-profile")!
    const summary = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      results: [
        {
          id: "text-generation",
          status: "pass",
          latencyMs: 1,
          summary: "OK",
          requestProfile: API_VERIFICATION_REQUEST_PROFILES.Codex,
          requestProfileEnhanced: true,
        },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(summary)
    expect(
      (await verificationResultHistoryStorage.getLatestSummary(target))
        ?.probes[0],
    ).toMatchObject({
      requestProfile: API_VERIFICATION_REQUEST_PROFILES.Codex,
      requestProfileEnhanced: true,
    })
  })

  it("retains every target now that the entry cap is gone", async () => {
    const seededAt = Date.now()
    const summaries = Array.from({ length: 500 }, (_, index) =>
      createVerificationHistorySummary({
        target: createProfileVerificationHistoryTarget(`profile-${index}`)!,
        apiType: API_TYPES.OPENAI,
        verifiedAt: seededAt,
        results: [
          {
            id: "models",
            status: "pass",
            latencyMs: 1,
            summary: "Available",
          },
        ],
      })!,
    )
    const storage = new Storage({ area: "local" })
    await storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      {
        version: API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION,
        summaries,
        lastUpdated: seededAt,
      },
    )
    const added = createVerificationHistorySummary({
      target: createProfileVerificationHistoryTarget("new-profile")!,
      apiType: API_TYPES.OPENAI,
      verifiedAt: seededAt,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!

    await verificationResultHistoryStorage.upsertLatestSummary(added)

    const stored = await verificationResultHistoryStorage.listSummaries()
    expect(stored).toHaveLength(501)
    expect(atIndex(stored, 0)).toEqual(added)
    // The oldest target must survive: the store no longer evicts by count.
    expect(
      stored.some((item) => item.targetKey === atIndex(summaries, 0).targetKey),
    ).toBe(true)
  })

  it("rewrites the whole store per batch write, so written bytes scale with stored entries", async () => {
    const buildSeeded = (index: number): ApiVerificationHistorySummary =>
      createVerificationHistorySummary({
        target: createProfileVerificationHistoryTarget(
          `profile-seed-${index}`,
        )!,
        apiType: API_TYPES.OPENAI,
        results: [
          { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
        ],
      })!

    const setSpy = vi.spyOn(browser.storage.local, "set")

    const measureBatchWriteBytes = async (seededCount: number) => {
      await verificationResultHistoryStorage.clearAllData()
      await verificationResultHistoryStorage.upsertLatestSummaries(
        Array.from({ length: seededCount }, (_, index) => buildSeeded(index)),
      )

      setSpy.mockClear()
      await verificationResultHistoryStorage.upsertLatestSummaries([
        buildSeeded(seededCount + 1),
      ])

      return JSON.stringify(setSpy.mock.calls.at(-1)).length
    }

    const small = await measureBatchWriteBytes(10)
    const large = await measureBatchWriteBytes(1_000)

    // Pins the single-key contract: every batch write serializes all stored
    // summaries, so one write costs O(whole store). Sharding by owner would
    // flatten this ratio, and that change should update this expectation.
    expect(large).toBeGreaterThan(small * 50)
  })

  it("expires summaries older than the retention window on the next write", async () => {
    const expiredTarget =
      createProfileVerificationHistoryTarget("profile-expired")!
    const expired = createVerificationHistorySummary({
      target: expiredTarget,
      apiType: API_TYPES.OPENAI,
      verifiedAt: Date.now() - VERIFICATION_SUMMARY_MAX_AGE_MS - 1000,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!
    await expect(
      verificationResultHistoryStorage.upsertLatestSummary(expired),
    ).resolves.toBeNull()

    // The write path itself expires old rows, so a fresh write is enough to
    // collect them without waiting for an orphan sweep.
    const freshTarget = createProfileVerificationHistoryTarget("profile-fresh")!
    const fresh = createVerificationHistorySummary({
      target: freshTarget,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(fresh)

    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([fresh])
  })

  it.each(["streaming", "non-streaming"] as const)(
    "preserves the tested %s mode when results are persisted and reloaded",
    async (mode) => {
      const target = createProfileVerificationHistoryTarget("p-mode")!
      const summary = createVerificationHistorySummary({
        target,
        apiType: API_TYPES.OPENAI,
        results: [
          {
            id: "text-generation",
            status: "pass",
            latencyMs: 1,
            summary: "Text generation succeeded",
            mode,
          },
        ],
      })!

      await verificationResultHistoryStorage.upsertLatestSummary(summary)
      const stored =
        await verificationResultHistoryStorage.getLatestSummary(target)
      expect(stored?.probes[0]).toMatchObject({ mode })
    },
  )

  it("stores and returns the latest sanitized summary for a target", async () => {
    const target = createProfileVerificationHistoryTarget("p-1")
    if (!target) {
      throw new Error("Expected history target")
    }

    const summary = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      results: [
        {
          id: "models",
          status: "pass",
          latencyMs: 12,
          summary: "Fetched models",
          summaryKey: "verifyDialog.summaries.modelsFetched",
          summaryParams: { count: 2, ignored: { nested: true } },
          input: { endpoint: "/v1/models" },
          output: { modelCount: 2 },
        },
      ],
    })

    if (!summary) {
      throw new Error("Expected verification summary")
    }

    await verificationResultHistoryStorage.upsertLatestSummary(summary)

    const stored =
      await verificationResultHistoryStorage.getLatestSummary(target)
    expect(stored?.targetKey).toBe("profile:p-1")
    expect(stored?.status).toBe("pass")
    expect(stored?.probes[0]).toEqual({
      id: "models",
      verifiedAt: expect.any(Number),
      status: "pass",
      latencyMs: 12,
      summary: "Fetched models",
      summaryKey: "verifyDialog.summaries.modelsFetched",
      summaryParams: { count: 2 },
    })
  })

  it("replaces an existing summary for the same target and clears it", async () => {
    const target = createProfileVerificationHistoryTarget("p-1")
    if (!target) {
      throw new Error("Expected history target")
    }

    const firstSummary = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      results: [
        {
          id: "models",
          status: "pass",
          latencyMs: 8,
          summary: "Pass",
        },
      ],
    })
    const secondSummary = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      results: [
        {
          id: "models",
          status: "fail",
          latencyMs: 3,
          summary: "Fail",
        },
      ],
    })

    if (!firstSummary || !secondSummary) {
      throw new Error("Expected verification summaries")
    }

    await verificationResultHistoryStorage.upsertLatestSummary(firstSummary)
    await verificationResultHistoryStorage.upsertLatestSummary(secondSummary)

    const summaries = await verificationResultHistoryStorage.listSummaries()
    expect(summaries).toHaveLength(1)
    expect(summaries[0]?.status).toBe("fail")

    const cleared = await verificationResultHistoryStorage.clearTarget(target)
    expect(cleared).toBe(true)
    expect(
      await verificationResultHistoryStorage.getLatestSummary(target),
    ).toBeNull()
  })

  it("stores data under the dedicated storage key", async () => {
    const storage = new Storage({ area: "local" })
    const target = createProfileVerificationHistoryTarget("p-2")
    if (!target) {
      throw new Error("Expected history target")
    }

    const summary = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      results: [
        {
          id: "models",
          status: "pass",
          latencyMs: 4,
          summary: "Stored",
        },
      ],
    })

    if (!summary) {
      throw new Error("Expected verification summary")
    }

    await verificationResultHistoryStorage.upsertLatestSummary(summary)

    expect(
      await storage.get(
        API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      ),
    ).toBeTruthy()
  })

  it("returns null for empty trimmed target identifiers", () => {
    expect(createProfileVerificationHistoryTarget("   ")).toBeNull()
    expect(
      createProfileModelVerificationHistoryTarget("profile-1", "   "),
    ).toBeNull()
    expect(
      createAccountModelVerificationHistoryTarget("   ", "model-1"),
    ).toBeNull()
  })

  it("rehydrates legacy raw storage across target kinds and drops invalid summaries", async () => {
    const storage = new Storage({ area: "local" })

    await storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      {
        version: 0,
        lastUpdated: 0,
        summaries: [
          {
            target: {
              kind: "profile-model",
              profileId: " profile-1 ",
              modelId: " gpt-4.1 ",
            },
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            status: "unsupported",
            verifiedAt: -5,
            resolvedModelId: " resolved-model ",
            probes: [
              {
                id: "models",
                status: "unsupported",
                latencyMs: -2.4,
                summary: "  fetched \n models  ",
                summaryKey: " summary.key ",
                summaryParams: {
                  " bool ": true,
                  count: 2,
                  text: "  spaced value  ",
                  blank: "   ",
                  nested: { keep: false },
                  nan: Number.NaN,
                  "   ": "ignored",
                },
              },
            ],
          },
          {
            target: {
              kind: "account-model",
              accountId: " account-1 ",
              modelId: " claude-3.7 ",
            },
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            status: "pass",
            verifiedAt: 12.6,
            probes: [
              {
                id: "models",
                status: "pass",
                latencyMs: 4.6,
                mode: "unknown-mode",
                summary: " ok ",
              },
            ],
          },
          {
            target: {
              kind: "account-model",
              accountId: "account-1",
              modelId: "claude-3.7",
            },
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            status: "fail",
            verifiedAt: 30,
            probes: [
              {
                id: "models",
                status: "fail",
                latencyMs: 1,
                summary: "duplicate should be dropped",
              },
            ],
          },
          {
            target: {
              kind: "mystery-kind",
              profileId: "nope",
            },
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            probes: [
              {
                id: "models",
                status: "pass",
                summary: "invalid target",
              },
            ],
          },
          {
            target: {
              kind: "profile",
              profileId: "   ",
            },
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            probes: [
              {
                id: "models",
                status: "pass",
                summary: "invalid blank profile target",
              },
            ],
          },
          {
            target: {
              kind: "profile",
              profileId: "profile-invalid-api",
            },
            apiType: "invalid-api-type",
            probes: [
              {
                id: "models",
                status: "pass",
                summary: "invalid api type",
              },
            ],
          },
          {
            target: {
              kind: "profile",
              profileId: "profile-invalid-probe",
            },
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            probes: [
              {
                id: "unknown-probe",
                status: "pass",
                summary: "invalid probe",
              },
            ],
          },
        ],
      },
    )

    const summaries = await verificationResultHistoryStorage.listSummaries()

    expect(summaries).toHaveLength(2)
    expect(summaries[0]).toEqual({
      target: {
        kind: "profile-model",
        profileId: "profile-1",
        modelId: "gpt-4.1",
      },
      targetKey: "profile:profile-1:model:gpt-4.1",
      status: "pass",
      verifiedAt: expect.any(Number),
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      resolvedModelId: "resolved-model",
      probes: [
        {
          id: "models",
          verifiedAt: expect.any(Number),
          status: "unsupported",
          metrics: undefined,
          latencyMs: 0,
          summary: "fetched models",
          summaryKey: "summary.key",
          summaryParams: {
            bool: true,
            count: 2,
            text: "spaced value",
          },
        },
      ],
    })
    expect(summaries[1]).toEqual({
      target: {
        kind: "account-model",
        accountId: "account-1",
        modelId: "claude-3.7",
      },
      targetKey: "account:account-1:model:claude-3.7",
      status: "pass",
      verifiedAt: 13,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      resolvedModelId: undefined,
      probes: [
        {
          id: "models",
          verifiedAt: 13,
          status: "pass",
          metrics: undefined,
          latencyMs: 5,
          summary: "ok",
          summaryKey: undefined,
          summaryParams: undefined,
        },
      ],
    })
  })

  it("migrates a legacy payload's drawing entries and drops malformed ones", async () => {
    const storage = new Storage({ area: "local" })
    await storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      // Version 0 predates drawing summaries, so this is the boundary check for
      // a payload a previous build produced.
      {
        version: 0,
        lastUpdated: 0,
        summaries: [],
        drawingSummaries: [
          {
            target: {
              kind: "profile-model",
              profileId: " profile-1 ",
              modelId: " gpt-4.1 ",
            },
            verifiedAt: 12.6,
            apiType: API_TYPES.OPENAI,
            modelId: " gpt-4.1 ",
            latencyMs: 120.4,
            executionMode: "unknown-mode",
            outcome: DRAWING_VERIFICATION_OUTCOMES.Generated,
            steps: 3.2,
            calls: -1,
            files: "nope",
          },
          { target: { kind: "profile" }, outcome: "not-a-real-outcome" },
          { target: { kind: "profile-model", profileId: "p", modelId: "m" } },
          "not-an-object",
        ],
      },
    )

    const target = createProfileModelVerificationHistoryTarget(
      "profile-1",
      "gpt-4.1",
    )!
    const migrated =
      await verificationResultHistoryStorage.getDrawingSummary(target)

    expect(migrated).toEqual({
      target: {
        kind: "profile-model",
        profileId: "profile-1",
        modelId: "gpt-4.1",
      },
      targetKey: "profile:profile-1:model:gpt-4.1",
      verifiedAt: 13,
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-4.1",
      latencyMs: 120,
      executionMode: PELICAN_EXECUTION_MODES.Reply,
      outcome: DRAWING_VERIFICATION_OUTCOMES.Generated,
      steps: 3,
      calls: 0,
      files: 0,
    })
  })

  it("returns keyed summaries for requested targets and an empty map for no targets", async () => {
    const profileTarget = createProfileModelVerificationHistoryTarget(
      "profile-9",
      "gpt-5",
    )
    const accountTarget = createAccountModelVerificationHistoryTarget(
      "account-9",
      "claude-4",
    )
    const missingTarget =
      createProfileVerificationHistoryTarget("missing-profile")

    if (!profileTarget || !accountTarget || !missingTarget) {
      throw new Error("Expected history targets")
    }

    const profileSummary = createVerificationHistorySummary({
      target: profileTarget,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      results: [
        {
          id: "models",
          status: "pass",
          latencyMs: 6,
          summary: "profile summary",
        },
      ],
    })
    const accountSummary = createVerificationHistorySummary({
      target: accountTarget,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      results: [
        {
          id: "models",
          status: "fail",
          latencyMs: 9,
          summary: "account summary",
        },
      ],
    })

    if (!profileSummary || !accountSummary) {
      throw new Error("Expected verification summaries")
    }

    await verificationResultHistoryStorage.upsertLatestSummary(profileSummary)
    await verificationResultHistoryStorage.upsertLatestSummary(accountSummary)

    expect(
      await verificationResultHistoryStorage.getLatestSummaries([]),
    ).toEqual({})

    expect(
      await verificationResultHistoryStorage.getLatestSummaries([
        profileTarget,
        missingTarget,
        accountTarget,
      ]),
    ).toEqual({
      [profileSummary.targetKey]: expect.objectContaining({
        targetKey: profileSummary.targetKey,
        status: "pass",
      }),
      [accountSummary.targetKey]: expect.objectContaining({
        targetKey: accountSummary.targetKey,
        status: "fail",
      }),
    })
  })

  it("returns false when clearing a target that has no stored summary", async () => {
    const target = createProfileVerificationHistoryTarget("never-stored")
    if (!target) {
      throw new Error("Expected history target")
    }

    await expect(
      verificationResultHistoryStorage.clearTarget(target),
    ).resolves.toBe(false)
  })

  it("returns the newest API verification summary for each profile", async () => {
    const profileTarget = createProfileVerificationHistoryTarget("profile-1")
    const olderModelTarget = createProfileModelVerificationHistoryTarget(
      "profile-1",
      "older-model",
    )
    const newerModelTarget = createProfileModelVerificationHistoryTarget(
      "profile-1",
      "newer-model",
    )
    if (!profileTarget || !olderModelTarget || !newerModelTarget) {
      throw new Error("Expected history targets")
    }

    const base = Date.now()
    for (const [target, verifiedAt] of [
      [profileTarget, base + 50],
      [olderModelTarget, base + 100],
      [newerModelTarget, base + 200],
    ] as const) {
      const summary = createVerificationHistorySummary({
        target,
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        verifiedAt,
        results: [
          {
            id: "text-generation",
            status: "pass",
            latencyMs: 1,
            summary: "Generated text",
          },
        ],
      })
      if (!summary) throw new Error("Expected verification summary")
      await verificationResultHistoryStorage.upsertLatestSummary(summary)
    }

    const accountTarget = createAccountModelVerificationHistoryTarget(
      "account-1",
      "account-model",
    )
    if (!accountTarget) throw new Error("Expected account history target")
    const accountSummary = createVerificationHistorySummary({
      target: accountTarget,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      verifiedAt: base + 300,
      results: [
        {
          id: "models",
          status: "pass",
          latencyMs: 1,
          summary: "Account model",
        },
      ],
    })
    if (!accountSummary) throw new Error("Expected account summary")
    await verificationResultHistoryStorage.upsertLatestSummary(accountSummary)

    await expect(
      verificationResultHistoryStorage.getLatestProfileSummaries([
        "   ",
        "profile-1",
        "missing-profile",
      ]),
    ).resolves.toEqual({
      "profile:profile-1": expect.objectContaining({
        targetKey: "profile:profile-1:model:newer-model",
        verifiedAt: base + 200,
      }),
    })
  })

  it("returns no latest profile summaries for empty identifiers", async () => {
    await expect(
      verificationResultHistoryStorage.getLatestProfileSummaries(["", "   "]),
    ).resolves.toEqual({})
  })

  it("rejects invalid summaries before writing to storage", async () => {
    await expect(
      verificationResultHistoryStorage.upsertLatestSummary({
        target: {
          kind: "profile",
          profileId: "profile-1",
        },
        targetKey: "profile:profile-1",
        status: "pass",
        verifiedAt: Date.now(),
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        probes: [],
      } as any),
    ).rejects.toThrow("Invalid verification history summary")
    await expect(
      verificationResultHistoryStorage.upsertDrawingSummary({
        target: { kind: "profile", profileId: "profile-1" },
        targetKey: "profile:profile-1",
        verifiedAt: Date.now(),
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        modelId: "gpt-test",
        latencyMs: 1,
        executionMode: PELICAN_EXECUTION_MODES.Reply,
        outcome: "not-a-real-outcome",
        steps: 1,
        calls: 0,
        files: 0,
      } as any),
    ).rejects.toThrow("Invalid drawing verification summary")
  })

  it("resolves a profile-target drawing to its newest model run", async () => {
    const older = createProfileModelVerificationHistoryTarget("p", "old")!
    const newer = createProfileModelVerificationHistoryTarget("p", "new")!
    const drawing = (
      target: typeof older,
      verifiedAt: number,
      modelId: string,
    ) =>
      ({
        target,
        targetKey: "ignored",
        verifiedAt,
        apiType: API_TYPES.OPENAI,
        modelId,
        latencyMs: 10,
        executionMode: PELICAN_EXECUTION_MODES.Reply,
        outcome: DRAWING_VERIFICATION_OUTCOMES.Generated,
        steps: 1,
        calls: 0,
        files: 0,
      }) as const

    await verificationResultHistoryStorage.upsertDrawingSummary(
      drawing(older, Date.now() - 1000, "old"),
    )
    // An unrelated profile must not satisfy the lookup.
    await verificationResultHistoryStorage.upsertDrawingSummary(
      drawing(
        createProfileModelVerificationHistoryTarget("other", "x")!,
        Date.now(),
        "x",
      ),
    )
    await verificationResultHistoryStorage.upsertDrawingSummary(
      drawing(newer, Date.now(), "new"),
    )

    expect(
      await verificationResultHistoryStorage.getDrawingSummary(
        createProfileVerificationHistoryTarget("p")!,
      ),
    ).toMatchObject({ modelId: "new" })
    expect(
      await verificationResultHistoryStorage.getDrawingSummary(
        createProfileVerificationHistoryTarget("missing")!,
      ),
    ).toBeNull()
  })

  it("writes one batch with a single storage write", async () => {
    const batch = ["m-1", "m-2", "m-3"].map((modelId) =>
      createVerificationHistorySummary({
        target: createAccountModelVerificationHistoryTarget(
          "account-1",
          modelId,
        )!,
        apiType: API_TYPES.OPENAI,
        results: [
          {
            id: "models",
            status: "pass",
            latencyMs: 1,
            summary: "Available",
          },
        ],
      })!,
    )
    const setSpy = vi.spyOn(browser.storage.local, "set")

    await verificationResultHistoryStorage.upsertLatestSummaries(batch)

    expect(setSpy).toHaveBeenCalledTimes(1)
    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toHaveLength(3)
  })

  it("keeps the most recently verified result across delayed flushes and within a batch", async () => {
    const now = Date.now()
    const summary = (id: string, verifiedAt: number) =>
      createVerificationHistorySummary({
        target: createProfileVerificationHistoryTarget(id)!,
        apiType: API_TYPES.OPENAI,
        verifiedAt,
        results: [
          {
            id: "models",
            status: verifiedAt === now ? "pass" : "fail",
            latencyMs: 1,
            summary: "Probe",
          },
        ],
      })!
    const latest = summary("profile-1", now)
    const other = summary("profile-2", now)
    await verificationResultHistoryStorage.upsertLatestSummary(latest)
    await verificationResultHistoryStorage.upsertLatestSummaries([
      summary("profile-1", now - 1),
      other,
      summary("profile-2", now - 2),
    ])
    expect(await verificationResultHistoryStorage.listSummaries()).toEqual([
      other,
      latest,
    ])
  })

  it("merges a fresh probe after a clear without restoring a delayed result", async () => {
    const target = createAccountModelVerificationHistoryTarget(
      "account-1",
      "model-a",
    )!
    const now = Date.now()
    const result = (verifiedAt: number, id: "models" | "text-generation") =>
      createVerificationHistorySummary({
        target,
        apiType: API_TYPES.OPENAI,
        verifiedAt,
        results: [{ id, status: "pass", latencyMs: 1, summary: "Probe" }],
      })!
    const store = verificationResultHistoryStorage
    const order = ["models", "text-generation"] as const
    await store.clearTarget(target)
    await expect(
      store.recoverLatestSummary(result(now - 1, "models"), {
        mergeInOrder: [...order],
      }),
    ).resolves.toBeNull()
    const fresh = Date.now() + 1
    await store.upsertLatestSummary(result(fresh, "models"))
    await store.recoverLatestSummary(result(fresh + 1, "text-generation"), {
      mergeInOrder: [...order],
    })
    await store.upsertLatestSummaries([result(now - 1, "models")])
    expect(
      (await store.getLatestSummary(target))?.probes.map((p) => p.id),
    ).toEqual(order)
  })

  it.each(["clear", "newer"])(
    "acknowledges only accepted single writes after a competing %s",
    async (action) => {
      const target = createProfileModelVerificationHistoryTarget(
        "profile-1",
        "model-a",
      )!
      const summary = (verifiedAt: number, status: "pass" | "fail") =>
        createVerificationHistorySummary({
          target,
          verifiedAt,
          apiType: API_TYPES.OPENAI,
          results: [
            { id: "text-generation", status, latencyMs: 1, summary: "Probe" },
          ],
        })!
      const now = Date.now()
      const earlier = summary(now - 1, "fail")
      const latest = summary(now, "pass")
      const store = verificationResultHistoryStorage
      if (action === "clear") await store.clearTarget(target)
      else await store.upsertLatestSummaries([latest])

      await expect(store.upsertLatestSummary(earlier)).resolves.toBeNull()
      await expect(store.getLatestSummary(target)).resolves.toEqual(
        action === "clear" ? null : latest,
      )
      const fresh = summary(Date.now() + 1, "fail")
      await expect(store.upsertLatestSummary(fresh)).resolves.toEqual(fresh)
      await expect(store.getLatestSummary(target)).resolves.toEqual(fresh)
    },
  )

  it.each(["clear-first", "flush-first", "already-empty"])(
    "keeps explicitly cleared history empty after a buffered write (%s)",
    async (order) => {
      const now = Date.now()
      const target = createAccountModelVerificationHistoryTarget(
        "account-1",
        "model-a",
      )!
      const other = createAccountModelVerificationHistoryTarget(
        "account-1",
        "model-b",
      )!
      const result = (
        historyTarget: typeof target,
        verifiedAt: number,
        status: "pass" | "fail",
      ) =>
        createVerificationHistorySummary({
          target: historyTarget,
          verifiedAt,
          apiType: API_TYPES.OPENAI,
          results: [{ id: "models", status, latencyMs: 1, summary: "Probe" }],
        })!
      const batch = [
        result(target, now - 2, "fail"),
        result(other, now - 2, "pass"),
      ]
      if (order !== "already-empty") {
        await verificationResultHistoryStorage.upsertLatestSummary(
          result(target, now - 1, "pass"),
        )
      }
      if (order === "flush-first")
        await verificationResultHistoryStorage.upsertLatestSummaries(batch)

      expect(await verificationResultHistoryStorage.clearTarget(target)).toBe(
        order !== "already-empty",
      )
      if (order !== "flush-first")
        await verificationResultHistoryStorage.upsertLatestSummaries(batch)

      await expect(
        verificationResultHistoryStorage.getLatestSummary(target),
      ).resolves.toBeNull()
      await expect(
        verificationResultHistoryStorage.getLatestSummary(other),
      ).resolves.toEqual(batch[1])

      const fresh = result(target, Date.now() + 1, "pass")
      await verificationResultHistoryStorage.upsertLatestSummary(fresh)
      await expect(
        verificationResultHistoryStorage.getLatestSummary(target),
      ).resolves.toEqual(fresh)
    },
  )

  it("lets the last entry win within one batch", async () => {
    const target = createProfileVerificationHistoryTarget("profile-1")!
    const passing = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Pass" },
      ],
    })!
    const failing = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "fail", latencyMs: 1, summary: "Fail" },
      ],
    })!

    await verificationResultHistoryStorage.upsertLatestSummaries([
      { ...passing, verifiedAt: failing.verifiedAt },
      failing,
    ])

    const stored = await verificationResultHistoryStorage.listSummaries()
    expect(stored).toHaveLength(1)
    expect(stored[0]).toEqual(failing)
  })

  it("moves a replaced target to its latest position in the batch", async () => {
    const targetA = createProfileModelVerificationHistoryTarget(
      "profile-1",
      "model-a",
    )!
    const targetB = createProfileModelVerificationHistoryTarget(
      "profile-1",
      "model-b",
    )!
    const now = Date.now()
    const result = (target: NonNullable<typeof targetA>, verifiedAt: number) =>
      createVerificationHistorySummary({
        target,
        verifiedAt,
        apiType: API_TYPES.OPENAI,
        results: [
          { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
        ],
      })!
    const batch = [
      result(targetA, now),
      result(targetB, now + 1),
      result(targetA, now + 2),
    ]

    await verificationResultHistoryStorage.upsertLatestSummaries(batch)
    const batched = await verificationResultHistoryStorage.listSummaries()

    await verificationResultHistoryStorage.clearAllData()
    for (const summary of batch) {
      await verificationResultHistoryStorage.upsertLatestSummary(summary)
    }
    const sequential = await verificationResultHistoryStorage.listSummaries()

    expect(batched).toEqual(sequential)
    expect(batched.map((summary) => summary.targetKey)).toEqual([
      batch[2]!.targetKey,
      batch[1]!.targetKey,
    ])
  })

  it("lands a batch in the same order as sequential upserts", async () => {
    // One batch reused for both runs: rebuilding it would give the two runs
    // different `verifiedAt` values and compare unequal for the wrong reason.
    const batch = ["b-1", "b-2", "b-3"].map((modelId) =>
      createVerificationHistorySummary({
        target: createProfileModelVerificationHistoryTarget(
          "profile-1",
          modelId,
        )!,
        apiType: API_TYPES.OPENAI,
        results: [
          {
            id: "models",
            status: "pass",
            latencyMs: 1,
            summary: "Available",
          },
        ],
      })!,
    )

    await verificationResultHistoryStorage.upsertLatestSummaries(batch)
    const batched = await verificationResultHistoryStorage.listSummaries()

    await verificationResultHistoryStorage.clearAllData()
    for (const summary of batch) {
      await verificationResultHistoryStorage.upsertLatestSummary(summary)
    }
    const sequential = await verificationResultHistoryStorage.listSummaries()

    expect(batched).toEqual(sequential)
  })

  it("removes every result owned by a deleted account", async () => {
    const batch = [
      createVerificationHistorySummary({
        target: createAccountModelVerificationHistoryTarget("a-gone", "m-1")!,
        apiType: API_TYPES.OPENAI,
        results: [
          { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
        ],
      })!,
      createVerificationHistorySummary({
        target: createAccountModelVerificationHistoryTarget("a-live", "m-1")!,
        apiType: API_TYPES.OPENAI,
        results: [
          { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
        ],
      })!,
    ]
    await verificationResultHistoryStorage.upsertLatestSummaries(batch)

    await expect(
      verificationResultHistoryStorage.reconcileOwners({
        removeAccountIds: ["a-gone"],
      }),
    ).resolves.toEqual({ removed: 1, remapped: 0 })

    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([batch[1]])
  })

  it("removes profile-scoped and model-scoped results for a deleted profile", async () => {
    const batch = [
      createVerificationHistorySummary({
        target: createProfileVerificationHistoryTarget("p-gone")!,
        apiType: API_TYPES.OPENAI,
        results: [
          { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
        ],
      })!,
      createVerificationHistorySummary({
        target: createProfileModelVerificationHistoryTarget("p-gone", "m-1")!,
        apiType: API_TYPES.OPENAI,
        results: [
          { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
        ],
      })!,
      createVerificationHistorySummary({
        target: createProfileVerificationHistoryTarget("p-live")!,
        apiType: API_TYPES.OPENAI,
        results: [
          { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
        ],
      })!,
    ]
    await verificationResultHistoryStorage.upsertLatestSummaries(batch)

    await expect(
      verificationResultHistoryStorage.reconcileOwners({
        removeProfileIds: ["p-gone"],
      }),
    ).resolves.toEqual({ removed: 2, remapped: 0 })

    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([batch[2]])
  })

  it("rewrites profile-scoped results when a profile id is remapped", async () => {
    const loserTarget = createProfileVerificationHistoryTarget("p-loser")!
    const loserModelTarget = createProfileModelVerificationHistoryTarget(
      "p-loser",
      "m-1",
    )!
    const results = [
      {
        id: "models" as const,
        status: "pass" as const,
        latencyMs: 1,
        summary: "Available",
      },
    ]
    await verificationResultHistoryStorage.upsertLatestSummaries([
      createVerificationHistorySummary({
        target: loserTarget,
        apiType: API_TYPES.OPENAI,
        results,
      })!,
      createVerificationHistorySummary({
        target: loserModelTarget,
        apiType: API_TYPES.OPENAI,
        results,
      })!,
    ])

    await expect(
      verificationResultHistoryStorage.reconcileOwners({
        remapProfileIds: new Map([["p-loser", "p-winner"]]),
      }),
    ).resolves.toEqual({ removed: 0, remapped: 2 })

    await expect(
      verificationResultHistoryStorage.getLatestSummary({
        kind: "profile",
        profileId: "p-winner",
      }),
    ).resolves.toEqual(
      expect.objectContaining({ targetKey: "profile:p-winner" }),
    )
    await expect(
      verificationResultHistoryStorage.getLatestSummary({
        kind: "profile-model",
        profileId: "p-winner",
        modelId: "m-1",
      }),
    ).resolves.toEqual(
      expect.objectContaining({ targetKey: "profile:p-winner:model:m-1" }),
    )
  })

  it("does not write when a reconcile touches no stored result", async () => {
    const setSpy = vi.spyOn(browser.storage.local, "set")

    await expect(
      verificationResultHistoryStorage.reconcileOwners({
        removeProfileIds: ["p-never-stored"],
        remapProfileIds: new Map([["p-identity", "p-identity"]]),
      }),
    ).resolves.toEqual({ removed: 0, remapped: 0 })
    expect(setSpy).not.toHaveBeenCalled()
  })

  it("discards malformed drawing collections when migrating history", async () => {
    const storage = new Storage({ area: "local" })
    await storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      {
        version: 0,
        summaries: [],
        drawingSummaries: { unexpected: "object" },
        lastUpdated: 1,
      },
    )
    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([])
    const persisted = await storage.get<{ drawingSummaries?: unknown }>(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
    )
    expect(persisted?.drawingSummaries).toBeUndefined()
  })

  it("trusts a payload written at the current schema version", async () => {
    const storage = new Storage({ area: "local" })
    // Deliberately unsanitized: a payload this store wrote itself is read back
    // as-is instead of being re-validated on every read.
    const unsanitized = {
      target: { kind: "profile", profileId: "  p-raw  " },
      targetKey: "profile:  p-raw  ",
      status: "unsupported",
      verifiedAt: 12.6,
      apiType: API_TYPES.OPENAI,
      probes: [
        {
          id: "models",
          status: "pass",
          latencyMs: -2.4,
          summary: "  raw \n text  ",
        },
      ],
    }
    await storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      {
        version: API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION,
        summaries: [unsanitized],
        lastUpdated: Date.now(),
      },
    )

    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([unsanitized])
  })

  it("sanitizes a current-version payload with an invalid timestamp", async () => {
    const storage = new Storage({ area: "local" })
    const summary = createVerificationHistorySummary({
      target: createProfileVerificationHistoryTarget("invalid-timestamp")!,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!
    await storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      {
        version: API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION,
        summaries: [summary],
        lastUpdated: 0,
      },
    )

    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([summary])
    const persisted = (await storage.get(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
    )) as { lastUpdated: number }
    expect(persisted.lastUpdated).toBeGreaterThan(0)
  })

  it("returns sanitized results when persisting a read migration fails", async () => {
    const storage = new Storage({ area: "local" })
    const summary = createVerificationHistorySummary({
      target: createProfileVerificationHistoryTarget("migration-failure")!,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!
    await storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      {
        version: API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION - 1,
        summaries: [summary],
        lastUpdated: Date.now(),
      },
    )
    const setSpy = vi
      .spyOn(browser.storage.local, "set")
      .mockRejectedValueOnce(new Error("migration write failed"))

    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([summary])

    setSpy.mockRestore()
  })

  it("clones listed summaries through the JSON fallback", async () => {
    const summary = createVerificationHistorySummary({
      target: createProfileVerificationHistoryTarget("json-fallback")!,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(summary)
    vi.stubGlobal("structuredClone", undefined)

    try {
      await expect(
        verificationResultHistoryStorage.listSummaries(),
      ).resolves.toEqual([summary])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("sanitizes and upgrades a payload from the previous schema version", async () => {
    const storage = new Storage({ area: "local" })
    await storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      {
        version: API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION - 1,
        clearedAtByTarget: {
          "profile:kept": 1700000010000,
          "profile:invalid-type": "1700000010000",
          "profile:invalid-value": -42,
        },
        summaries: [
          {
            target: { kind: "profile", profileId: " p-legacy " },
            apiType: API_TYPES.OPENAI,
            status: "pass",
            verifiedAt: -5,
            probes: [
              {
                id: "models",
                status: "pass",
                latencyMs: 3,
                summary: "  spaced \n summary  ",
              },
            ],
          },
        ],
        lastUpdated: 0,
      },
    )

    const migrated = await verificationResultHistoryStorage.listSummaries()
    expect(migrated).toEqual([
      expect.objectContaining({
        target: { kind: "profile", profileId: "p-legacy" },
        targetKey: "profile:p-legacy",
        probes: [expect.objectContaining({ summary: "spaced summary" })],
      }),
    ])

    // The upgrade is persisted once so later reads take the trusted path.
    await expect(
      storage.get(
        API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      ),
    ).resolves.toEqual(
      expect.objectContaining({
        version: API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION,
        clearedAtByTarget: { "profile:kept": 1700000010000 },
      }),
    )
  })

  it("reaps orphaned results and records the sweep", async () => {
    const summary = createVerificationHistorySummary({
      target: createProfileVerificationHistoryTarget("p-gone")!,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(summary)

    stubLiveOwners({ profileIds: [], accountIds: [] })

    const now = Date.now() + ORPHAN_SWEEP_INTERVAL_MS
    await expect(
      verificationResultHistoryStorage.sweepOrphans({ now }),
    ).resolves.toEqual({ removed: 1, swept: true })
    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([])
  })

  it("keeps account-scoped results when the account store cannot be read", async () => {
    const summary = createVerificationHistorySummary({
      target: createAccountModelVerificationHistoryTarget("a-any", "m-1")!,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(summary)
    // The account read is left rejecting from beforeEach; make the profile read
    // resolve so a partial owner failure is the only reason anything survives.
    listProfileIdsSpy.mockResolvedValue([])

    await expect(
      verificationResultHistoryStorage.sweepOrphans({
        now: Date.now() + ORPHAN_SWEEP_INTERVAL_MS,
      }),
    ).resolves.toEqual({ removed: 0, swept: false })
    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([summary])
  })

  it("keeps profile-scoped results when the profile store cannot be read", async () => {
    const summary = createVerificationHistorySummary({
      target: createProfileVerificationHistoryTarget("p-any")!,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(summary)
    // The profile read is left rejecting from beforeEach; make the account read
    // resolve so an unreadable profile store cannot pass for "no profiles".
    readAccountsSpy.mockResolvedValue([] as any)

    await expect(
      verificationResultHistoryStorage.sweepOrphans({
        now: Date.now() + ORPHAN_SWEEP_INTERVAL_MS,
      }),
    ).resolves.toEqual({ removed: 0, swept: false })
    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([summary])
  })

  it("sweeps when the stored payload has no sweep marker", async () => {
    const storage = new Storage({ area: "local" })
    const summary = createVerificationHistorySummary({
      target: createProfileVerificationHistoryTarget("p-gone")!,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!
    // A payload written before the sweep marker existed must not disable sweeps.
    await storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      {
        version: API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION,
        summaries: [summary],
        lastUpdated: Date.now(),
      },
    )
    stubLiveOwners({ profileIds: [], accountIds: [] })

    await expect(
      verificationResultHistoryStorage.sweepOrphans({ now: Date.now() }),
    ).resolves.toEqual({ removed: 1, swept: true })
    await expect(
      verificationResultHistoryStorage.listSummaries(),
    ).resolves.toEqual([])
  })

  it("skips a sweep that is not due yet", async () => {
    stubLiveOwners({ profileIds: [], accountIds: [] })

    const now = Date.now()
    await expect(
      verificationResultHistoryStorage.sweepOrphans({ now }),
    ).resolves.toEqual({ removed: 0, swept: true })
    listProfileIdsSpy.mockClear()

    await expect(
      verificationResultHistoryStorage.sweepOrphans({
        now: now + ORPHAN_SWEEP_INTERVAL_MS - 1,
      }),
    ).resolves.toEqual({ removed: 0, swept: false })
    expect(listProfileIdsSpy).not.toHaveBeenCalled()
  })

  it("returns a committed summary when post-commit orphan cleanup fails", async () => {
    const target = createProfileVerificationHistoryTarget("cleanup-profile")!
    const summary = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      results: [
        { id: "models", status: "pass", latencyMs: 1, summary: "Available" },
      ],
    })!
    vi.spyOn(
      verificationResultHistoryStorage as unknown as {
        sweepOrphansInternal: (now: number) => Promise<unknown>
      },
      "sweepOrphansInternal",
    ).mockRejectedValueOnce(new Error("orphan cleanup unavailable"))

    await expect(
      verificationResultHistoryStorage.upsertLatestSummary(summary),
    ).resolves.toEqual(summary)
    await expect(
      verificationResultHistoryStorage.getLatestSummary(target),
    ).resolves.toEqual(summary)
  })

  it.each(
    (["replace", "merge"] as const).flatMap((mode) =>
      (["earlier clear", "later clear", "newer write"] as const).map(
        (interleaving) => ({ mode, interleaving }),
      ),
    ),
  )(
    "recovers after a $mode read failure with $interleaving",
    async ({ mode, interleaving }) => {
      const target = createProfileModelVerificationHistoryTarget(
        `unknown-clear-revision-${mode}`,
        "model",
      )!
      const store = verificationResultHistoryStorage
      const order = [
        API_VERIFICATION_PROBE_IDS.Models,
        API_VERIFICATION_PROBE_IDS.TextGeneration,
      ]
      const clearedAt = Date.now()
      vi.spyOn(Date, "now").mockReturnValueOnce(clearedAt)
      await store.clearTarget(target)
      const verifiedAt = clearedAt + 10
      const result = (
        id: (typeof order)[number],
        timestamp: number,
        text: string = id,
      ) =>
        createVerificationHistorySummary({
          target,
          apiType: API_TYPES.OPENAI,
          verifiedAt: timestamp,
          results: [{ id, status: "pass", latencyMs: 1, summary: text }],
        })!
      const draft = { replace: mode === "replace" }
      const read = vi.spyOn(browser.storage.local, "get")
      read.mockRejectedValueOnce(new Error("history read unavailable"))
      if (mode === "merge") {
        read.mockRejectedValueOnce(new Error("history read unavailable"))
      }
      try {
        await expect(
          store.recoverLatestSummary(
            result(order[0]!, verifiedAt),
            mode === "merge"
              ? { draft, mergeInOrder: order }
              : { draft, replace: true },
          ),
        ).rejects.toThrow("history read unavailable")
      } finally {
        read.mockRestore()
      }
      if (interleaving === "later clear") {
        vi.spyOn(Date, "now").mockReturnValueOnce(verifiedAt + 1)
        await store.clearTarget(target)
      } else if (interleaving === "newer write") {
        await store.upsertLatestSummary(
          result(order[0]!, verifiedAt + 1, "Committed newer result"),
        )
      }
      await store.recoverLatestSummary(result(order[1]!, verifiedAt + 2), {
        draft,
        mergeInOrder: order,
      })
      const saved = await store.getLatestSummary(target)
      expect(saved?.probes.map((p) => p.id)).toEqual(
        interleaving === "later clear" ? [order[1]] : order,
      )
      if (interleaving === "newer write")
        expect(saved?.probes[0]?.summary).toBe("Committed newer result")
    },
  )

  it.each(
    (["replace", "merge"] as const).flatMap((mode) =>
      (["recover", "clear again", "newer write"] as const).map((next) => ({
        mode,
        next,
      })),
    ),
  )(
    "recovers the post-clear result after a failed $mode and failed read ($next)",
    async ({ mode, next }) => {
      const target = createProfileModelVerificationHistoryTarget(
        `successive-failures-${mode}`,
        "model",
      )!
      const store = verificationResultHistoryStorage
      const order = [
        API_VERIFICATION_PROBE_IDS.Models,
        API_VERIFICATION_PROBE_IDS.TextGeneration,
        API_VERIFICATION_PROBE_IDS.ToolCalling,
      ] as const
      const now = Date.now()
      const result = (
        id: (typeof order)[number],
        offset: number,
        text: string = id,
      ) =>
        createVerificationHistorySummary({
          target,
          apiType: API_TYPES.OPENAI,
          verifiedAt: now + offset,
          results: [{ id, status: "pass", latencyMs: 1, summary: text }],
        })!
      const draft = { replace: mode === "replace" }
      const write = vi.spyOn(browser.storage.local, "set")
      write.mockRejectedValueOnce(new Error("first save unavailable"))
      try {
        await expect(
          store.recoverLatestSummary(
            result(order[0], 0),
            mode === "replace"
              ? { draft, replace: true }
              : { draft, mergeInOrder: [...order] },
          ),
        ).rejects.toThrow("first save unavailable")
      } finally {
        write.mockRestore()
      }
      vi.spyOn(Date, "now").mockReturnValueOnce(now + 1)
      await store.clearTarget(target)

      const read = vi.spyOn(browser.storage.local, "get")
      read
        .mockRejectedValueOnce(new Error("history read unavailable"))
        .mockRejectedValueOnce(new Error("history read unavailable"))
      try {
        await expect(
          store.recoverLatestSummary(result(order[1], 2), {
            draft,
            mergeInOrder: [...order],
          }),
        ).rejects.toThrow("history read unavailable")
      } finally {
        read.mockRestore()
      }

      if (next === "clear again") {
        vi.spyOn(Date, "now").mockReturnValueOnce(now + 3)
        await store.clearTarget(target)
      } else if (next === "newer write") {
        await store.upsertLatestSummary(
          result(order[1], 3, "Newer committed text"),
        )
      }

      await store.recoverLatestSummary(result(order[2], 4), {
        draft,
        mergeInOrder: [...order],
      })
      const saved = await store.getLatestSummary(target)
      expect(saved?.probes.map((probe) => probe.id)).toEqual(
        next === "clear again" ? [order[2]] : [order[1], order[2]],
      )
      if (next === "newer write") {
        expect(saved?.probes[0]?.summary).toBe("Newer committed text")
      }
    },
  )

  it("preserves unsaved siblings after an ordinary write", async () => {
    const target = createProfileModelVerificationHistoryTarget(
      "ordinary-write-profile",
      "model",
    )!
    const order = [
      API_VERIFICATION_PROBE_IDS.Models,
      API_VERIFICATION_PROBE_IDS.TextGeneration,
      API_VERIFICATION_PROBE_IDS.ToolCalling,
      API_VERIFICATION_PROBE_IDS.StructuredOutput,
    ]
    const verifiedAt = Date.now()
    const base = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.Models,
          status: "pass",
          latencyMs: 1,
          summary: "Models",
        },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(base)

    const draft = { replace: false }
    const failedText = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          status: "fail",
          latencyMs: 2,
          summary: "Text failed",
        },
      ],
    })!
    const setSpy = vi.spyOn(browser.storage.local, "set")
    setSpy.mockRejectedValueOnce(new Error("save failed"))
    await expect(
      verificationResultHistoryStorage.recoverLatestSummary(failedText, {
        draft,
        mergeInOrder: order,
      }),
    ).rejects.toThrow("save failed")
    setSpy.mockRestore()

    const ordinary = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.Models,
          status: "pass",
          latencyMs: 1,
          summary: "Models",
        },
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          status: "fail",
          latencyMs: 3,
          summary: "Newer text failure",
        },
        {
          id: API_VERIFICATION_PROBE_IDS.ToolCalling,
          status: "pass",
          latencyMs: 4,
          summary: "Tool calling",
        },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(ordinary)

    const structured = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.StructuredOutput,
          status: "pass",
          latencyMs: 4,
          summary: "Structured output",
        },
      ],
    })!
    await verificationResultHistoryStorage.recoverLatestSummary(structured, {
      draft,
      mergeInOrder: order,
    })

    await expect(
      verificationResultHistoryStorage.getLatestSummary(target),
    ).resolves.toMatchObject({
      status: "fail",
      probes: [
        { id: API_VERIFICATION_PROBE_IDS.Models },
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          status: "fail",
          latencyMs: 3,
          summary: "Newer text failure",
        },
        { id: API_VERIFICATION_PROBE_IDS.ToolCalling },
        { id: API_VERIFICATION_PROBE_IDS.StructuredOutput },
      ],
    })
  })

  it.each(["replace", "merge"] as const)(
    "uses per-probe ordering after an unread $mode draft and sibling write",
    async (mode) => {
      const target = createProfileModelVerificationHistoryTarget(
        `unread-sibling-${mode}`,
        "model",
      )!
      const now = Date.now()
      const summary = (
        id: (typeof API_VERIFICATION_PROBE_IDS)[keyof typeof API_VERIFICATION_PROBE_IDS],
        verifiedAt: number,
        text: string,
      ) =>
        createVerificationHistorySummary({
          target,
          apiType: API_TYPES.OPENAI,
          verifiedAt,
          results: [{ id, status: "pass", latencyMs: 1, summary: text }],
        })!
      await verificationResultHistoryStorage.upsertLatestSummary(
        summary(API_VERIFICATION_PROBE_IDS.TextGeneration, now, "old text"),
      )
      const draft = { replace: mode === "replace" }
      const get = vi.spyOn(browser.storage.local, "get")
      get.mockRejectedValueOnce(new Error("history read unavailable"))
      if (mode === "merge")
        get.mockRejectedValueOnce(new Error("history read unavailable"))
      try {
        await expect(
          verificationResultHistoryStorage.recoverLatestSummary(
            summary(
              API_VERIFICATION_PROBE_IDS.TextGeneration,
              now + 1,
              "unsaved text",
            ),
            mode === "replace"
              ? { draft, replace: true }
              : {
                  draft,
                  mergeInOrder: [
                    API_VERIFICATION_PROBE_IDS.Models,
                    API_VERIFICATION_PROBE_IDS.TextGeneration,
                    API_VERIFICATION_PROBE_IDS.ToolCalling,
                  ],
                },
          ),
        ).rejects.toThrow("history read unavailable")
      } finally {
        get.mockRestore()
      }
      await verificationResultHistoryStorage.upsertLatestSummary(
        summary(API_VERIFICATION_PROBE_IDS.ToolCalling, now + 2, "tool"),
      )
      await verificationResultHistoryStorage.recoverLatestSummary(
        summary(
          API_VERIFICATION_PROBE_IDS.StructuredOutput,
          now + 3,
          "structured",
        ),
        {
          draft,
          mergeInOrder: [
            API_VERIFICATION_PROBE_IDS.Models,
            API_VERIFICATION_PROBE_IDS.TextGeneration,
            API_VERIFICATION_PROBE_IDS.ToolCalling,
            API_VERIFICATION_PROBE_IDS.StructuredOutput,
          ],
        },
      )
      await expect(
        verificationResultHistoryStorage.getLatestSummary(target),
      ).resolves.toMatchObject({
        probes: [
          {
            id: API_VERIFICATION_PROBE_IDS.TextGeneration,
            summary: "unsaved text",
          },
          { id: API_VERIFICATION_PROBE_IDS.ToolCalling },
          { id: API_VERIFICATION_PROBE_IDS.StructuredOutput },
        ],
      })
    },
  )

  it("keeps an unread probe after a trusted legacy sibling merge", async () => {
    const target = createProfileModelVerificationHistoryTarget(
      "legacy-unread-sibling",
      "model",
    )!
    const now = Date.now()
    const order = [
      API_VERIFICATION_PROBE_IDS.Models,
      API_VERIFICATION_PROBE_IDS.TextGeneration,
      API_VERIFICATION_PROBE_IDS.ToolCalling,
      API_VERIFICATION_PROBE_IDS.StructuredOutput,
    ]
    const summary = (
      id: (typeof API_VERIFICATION_PROBE_IDS)[keyof typeof API_VERIFICATION_PROBE_IDS],
      verifiedAt: number,
      text: string,
    ) =>
      createVerificationHistorySummary({
        target,
        apiType: API_TYPES.OPENAI,
        verifiedAt,
        results: [{ id, status: "pass", latencyMs: 1, summary: text }],
      })!
    const original = summary(
      API_VERIFICATION_PROBE_IDS.TextGeneration,
      now,
      "stored text",
    )
    const legacy = {
      ...original,
      probes: original.probes.map((probe) => {
        const { verifiedAt: _verifiedAt, ...legacyProbe } = probe
        return legacyProbe
      }),
    }
    const storage = new Storage({ area: "local" })
    await storage.set(
      API_VERIFICATION_HISTORY_STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
      {
        version: API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION,
        summaries: [legacy],
        lastUpdated: now,
      },
    )

    const draft = { replace: false }
    const get = vi.spyOn(browser.storage.local, "get")
    get
      .mockRejectedValueOnce(new Error("history read unavailable"))
      .mockRejectedValueOnce(new Error("history read unavailable"))
    try {
      await expect(
        verificationResultHistoryStorage.recoverLatestSummary(
          summary(
            API_VERIFICATION_PROBE_IDS.TextGeneration,
            now + 1,
            "unsaved text",
          ),
          { draft, mergeInOrder: order },
        ),
      ).rejects.toThrow("history read unavailable")
    } finally {
      get.mockRestore()
    }

    await verificationResultHistoryStorage.recoverLatestSummary(
      summary(API_VERIFICATION_PROBE_IDS.ToolCalling, now + 2, "tool"),
      { mergeInOrder: order },
    )
    await verificationResultHistoryStorage.recoverLatestSummary(
      summary(
        API_VERIFICATION_PROBE_IDS.StructuredOutput,
        now + 3,
        "structured",
      ),
      { draft, mergeInOrder: order },
    )

    await expect(
      verificationResultHistoryStorage.getLatestSummary(target),
    ).resolves.toMatchObject({
      probes: [
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          summary: "unsaved text",
        },
        { id: API_VERIFICATION_PROBE_IDS.ToolCalling },
        { id: API_VERIFICATION_PROBE_IDS.StructuredOutput },
      ],
    })
  })

  it("keeps a draft sibling when an ordinary write omits that probe", async () => {
    const target = createProfileModelVerificationHistoryTarget(
      "ordinary-write-omits-text",
      "model",
    )!
    const order = [
      API_VERIFICATION_PROBE_IDS.Models,
      API_VERIFICATION_PROBE_IDS.TextGeneration,
      API_VERIFICATION_PROBE_IDS.ToolCalling,
      API_VERIFICATION_PROBE_IDS.StructuredOutput,
    ]
    const verifiedAt = Date.now()
    const base = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.Models,
          status: "pass",
          latencyMs: 1,
          summary: "Models",
        },
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          status: "pass",
          latencyMs: 2,
          summary: "Old text",
        },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(base)

    const draft = { replace: false }
    const failedText = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          status: "fail",
          latencyMs: 3,
          summary: "Text failed",
        },
      ],
    })!
    const setSpy = vi.spyOn(browser.storage.local, "set")
    setSpy.mockRejectedValueOnce(new Error("save failed"))
    await expect(
      verificationResultHistoryStorage.recoverLatestSummary(failedText, {
        draft,
        mergeInOrder: order,
      }),
    ).rejects.toThrow("save failed")
    setSpy.mockRestore()

    const toolOnly = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.Models,
          status: "pass",
          latencyMs: 1,
          summary: "Models",
        },
        {
          id: API_VERIFICATION_PROBE_IDS.ToolCalling,
          status: "pass",
          latencyMs: 4,
          summary: "Tool calling",
        },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(toolOnly)

    const structured = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.StructuredOutput,
          status: "pass",
          latencyMs: 5,
          summary: "Structured output",
        },
      ],
    })!
    await verificationResultHistoryStorage.recoverLatestSummary(structured, {
      draft,
      mergeInOrder: order,
    })

    await expect(
      verificationResultHistoryStorage.getLatestSummary(target),
    ).resolves.toMatchObject({
      status: "fail",
      probes: [
        { id: API_VERIFICATION_PROBE_IDS.Models },
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          status: "fail",
          latencyMs: 3,
          summary: "Text failed",
        },
        { id: API_VERIFICATION_PROBE_IDS.ToolCalling },
        { id: API_VERIFICATION_PROBE_IDS.StructuredOutput },
      ],
    })
  })

  it("keeps a newer probe row after a later draft write fails", async () => {
    const target = createProfileModelVerificationHistoryTarget(
      "ordinary-write-second-failure",
      "model",
    )!
    const order = [
      API_VERIFICATION_PROBE_IDS.Models,
      API_VERIFICATION_PROBE_IDS.TextGeneration,
      API_VERIFICATION_PROBE_IDS.ToolCalling,
      API_VERIFICATION_PROBE_IDS.StructuredOutput,
    ]
    const verifiedAt = Date.now()
    const base = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          status: "pass",
          latencyMs: 1,
          summary: "Old text",
        },
      ],
    })!
    await verificationResultHistoryStorage.upsertLatestSummary(base)

    const draft = { replace: false }
    const failedText = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          status: "fail",
          latencyMs: 2,
          summary: "Draft text failure",
        },
      ],
    })!
    const setSpy = vi.spyOn(browser.storage.local, "set")
    setSpy.mockRejectedValueOnce(new Error("first save failed"))
    await expect(
      verificationResultHistoryStorage.recoverLatestSummary(failedText, {
        draft,
        mergeInOrder: order,
      }),
    ).rejects.toThrow("first save failed")
    setSpy.mockRestore()

    const newerText = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          status: "fail",
          latencyMs: 3,
          summary: "Committed text failure",
        },
      ],
    })!
    await verificationResultHistoryStorage.recoverLatestSummary(newerText, {
      draft: { replace: false },
      mergeInOrder: order,
    })

    const tool = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.ToolCalling,
          status: "pass",
          latencyMs: 4,
          summary: "Tool calling",
        },
      ],
    })!
    const secondSetSpy = vi.spyOn(browser.storage.local, "set")
    secondSetSpy.mockRejectedValueOnce(new Error("second save failed"))
    await expect(
      verificationResultHistoryStorage.recoverLatestSummary(tool, {
        draft,
        mergeInOrder: order,
      }),
    ).rejects.toThrow("second save failed")
    secondSetSpy.mockRestore()

    const structured = createVerificationHistorySummary({
      target,
      apiType: API_TYPES.OPENAI,
      verifiedAt,
      results: [
        {
          id: API_VERIFICATION_PROBE_IDS.StructuredOutput,
          status: "pass",
          latencyMs: 5,
          summary: "Structured output",
        },
      ],
    })!
    await verificationResultHistoryStorage.recoverLatestSummary(structured, {
      draft,
      mergeInOrder: order,
    })

    await expect(
      verificationResultHistoryStorage.getLatestSummary(target),
    ).resolves.toMatchObject({
      status: "fail",
      probes: [
        {
          id: API_VERIFICATION_PROBE_IDS.TextGeneration,
          status: "fail",
          latencyMs: 3,
          summary: "Committed text failure",
        },
        { id: API_VERIFICATION_PROBE_IDS.ToolCalling },
        { id: API_VERIFICATION_PROBE_IDS.StructuredOutput },
      ],
    })
  })
})
