import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fakeBrowser } from "wxt/testing/fake-browser"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import {
  AccountUpdateUserTimestampMode,
  applySiteAccountUpdates,
} from "~/services/accounts/editing/accountDefaults"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { buildAutoCheckinAccountSnapshot } from "~/services/checkin/autoCheckin/accountSnapshot"
import { normalizeCheckInConfigV7 } from "~/services/checkin/autoCheckin/configuration/configCodec"
import { hasConfirmedCheckInReplacement } from "~/services/checkin/autoCheckin/discovery/discovery"
import { inspectCheckInMethods } from "~/services/checkin/autoCheckin/domain"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import {
  AUTO_CHECKIN_METHOD_DEFINITIONS,
  getCheckInResetTimeZone,
  NON_REPEAT_SAFE_CHECKIN_METHOD_IDS,
} from "~/services/checkin/autoCheckin/providers/registry"
import {
  retryAutoCheckinAccount,
  runAutoCheckinNow,
  triggerAutoCheckinRetryAlarmNow,
} from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/apiTransport/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/apiTransport/request")>()),
  fetchApiResponse: vi.fn(),
}))
const origin = "https://openminds.one"
const grantRun = {
  Batch: "batch",
  ManualRetry: "manual retry",
  AutomaticRetry: "automatic retry",
} as const
const methodId = AUTO_CHECKIN_METHOD_IDS.OpenMindsDailyCheckIn
const provider = () => autoCheckinMethodRegistry.resolveById(methodId)!.provider
const site = () =>
  buildSiteAccount({
    site_type: SITE_TYPES.SUB2API,
    site_url: origin,
    authType: AuthTypeEnum.AccessToken,
    account_info: {
      ...buildSiteAccount().account_info,
      id: "42",
      access_token: "fixture",
    },
  })
const response = (body: unknown, status = 200) => ({
  body,
  status,
  ok: status === 200,
  headers: {},
})
const available = {
  enabled: true,
  claimed_today: false,
  available: "0.01",
  target_usd: 100,
}
const checked = { ...available, claimed_today: true, available: 0 }
const fetchMock = vi.mocked(fetchApiResponse)
const detect = () =>
  provider().detect!({ account: site(), observedAt: Date.now() })
const readStatusProof = async () => {
  const result = await detect()
  if (!("status" in result) || result.status?.outcome !== "known")
    throw new Error("Expected a known status")
  return result.status
}
const executionContext = () => ({
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
})
const selectedAccount = () => {
  const account = site()
  account.checkIn = normalizeCheckInConfigV7({
    automaticExecutionEnabled: true,
    selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
    methodKnowledge: {
      methods: {
        [methodId]: {
          detection: {
            outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
            evidence: {
              source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
              observedAt: Date.now(),
            },
          },
        },
      },
    },
  })
  return account
}
const run = async () => {
  return executeSelectedCheckIn({
    account: selectedAccount(),
    globalAutomaticExecutionEnabled: true,
    context: executionContext(),
  })
}

describe("OpenMinds daily balance top-up", () => {
  afterEach(() => vi.restoreAllMocks())
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue(response(available))
  })
  it.each(Object.values(grantRun))(
    "serializes an identity edit arriving during the OpenMinds history write (%s)",
    async (runKind) => {
      const account = selectedAccount()
      account.configVersion = CURRENT_CONFIG_VERSION
      await accountConfigStore.mutate((config) => {
        config.accounts = [account]
        return { changed: true, result: undefined }
      })
      vi.spyOn(accountRefresh, "refreshAccount").mockResolvedValue(null)
      if (runKind === grantRun.AutomaticRetry) {
        await userPreferences.savePreferences({
          autoCheckin: {
            ...DEFAULT_PREFERENCES.autoCheckin!,
            globalEnabled: true,
            retryStrategy: {
              enabled: true,
              intervalMinutes: 30,
              maxAttemptsPerDay: 3,
            },
          },
        })
        await autoCheckinStorage.updateStatus(() => ({
          patch: {
            retryState: {
              day: formatLocalDayKey(),
              attemptsByAccount: { [account.id]: 1 },
              pendingAccountIds: [account.id],
            },
            pendingRetry: true,
          },
        }))
      }
      fetchMock
        .mockResolvedValueOnce(response(available))
        .mockResolvedValueOnce(response({ amount: "0.013" }))
        .mockResolvedValueOnce(response(checked))

      const local = fakeBrowser.storage.local
      const write = local.set.bind(local)
      const userId = async () =>
        (await accountConfigStore.read()).accounts[0]!.account_info.id
      let edit: Promise<void> | undefined
      let userAtWrite: typeof account.account_info.id | undefined
      vi.spyOn(local, "set").mockImplementation(async (items) => {
        if (!edit && AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS in items) {
          edit = accountConfigStore.mutate((config) => {
            config.accounts[0]!.account_info.id = "replacement"
            return { changed: true, result: undefined }
          })
          // Let the fake storage finish any unblocked edit before committing history.
          await new Promise<void>((resolve) => setImmediate(resolve))
          userAtWrite = await userId()
        }
        return write(items)
      })

      if (runKind === grantRun.Batch)
        await runAutoCheckinNow(executionContext())
      else if (runKind === grantRun.ManualRetry)
        await retryAutoCheckinAccount(
          account.id,
          TEMP_WINDOW_REQUEST_SOURCES.Background,
          userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.RetryCheckinAccount,
          ),
        )
      else await triggerAutoCheckinRetryAlarmNow()
      await edit
      expect(
        (await autoCheckinStorage.getStatus())?.perAccount?.[account.id],
      ).toMatchObject({
        status: "success",
        awards: [{ amount: { value: "0.013" } }],
        executionReceiptId: expect.any(String),
      })
      expect(await userId()).toBe("replacement")
      expect(userAtWrite).toBe("42")
    },
  )
  it("confines the independent claim app to the verified console and exposes only its GET for feedback", () => {
    const candidates = (url: string) =>
      autoCheckinMethodRegistry
        .getCandidates(SITE_TYPES.SUB2API, url)
        .map((c) => c.id)
    expect(candidates(origin)).toContain("openminds:daily-checkin")
    expect(candidates(origin + ".example")).not.toContain(methodId)
    expect(AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]).toMatchObject({
      feedbackStatusRoutes: [{ path: "/claim/api/status" }],
      nativePagePath: "/custom/claim",
    })
    expect(getCheckInResetTimeZone(methodId)).toBe("Asia/Shanghai")
    expect(NON_REPEAT_SAFE_CHECKIN_METHOD_IDS.has(methodId)).toBe(true)
  })
  it.each([
    [available, "enabled", "not_checked", false],
    [checked, "enabled", "checked", false],
    [{ ...available, available: 0.009 }, "enabled", "not_checked", true],
    [{ ...available, enabled: false }, "disabled", "not_checked", false],
  ] as const)(
    "discovers without claiming %j",
    async (body, availability, today, dailyBalanceFull) => {
      fetchMock.mockResolvedValue(response(body))
      await expect(detect()).resolves.toMatchObject({
        detection: { outcome: "matched" },
        status: { availability, today, dailyBalanceFull },
      })
      expect(fetchMock).toHaveBeenCalledOnce()
      expect(fetchMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          endpoint: "/claim/api/status",
          options: { method: "GET", cache: "no-store" },
        }),
      )
    },
  )
  it.each([
    { claimed_today: "false" },
    { enabled: 1 },
    { available: null },
    { available: "unknown" },
    { error: "no claim" },
  ])("never admits an ambiguous status %j", async (changes) => {
    fetchMock.mockResolvedValue(response({ ...available, ...changes }))
    await expect(detect()).resolves.toMatchObject({
      outcome: "unknown",
      reason: "invalid_response",
    })
    await run()
    expect(
      fetchMock.mock.calls.every(([, init]) => init.options?.method === "GET"),
    ).toBe(true)
  })
  it("distinguishes missing credentials, expired sessions and absent routes without recovery", async () => {
    const account = site()
    account.account_info.access_token = ""
    expect(provider().getReadiness(account).ready).toBe(false)
    await expect(
      provider().detect!({ account, observedAt: Date.now() }),
    ).resolves.toMatchObject({ outcome: "unknown" })
    expect(fetchMock).not.toHaveBeenCalled()
    fetchMock.mockResolvedValueOnce(response({ error: "请先登录" }, 401))
    await expect(detect()).resolves.toMatchObject({
      outcome: "unknown",
      reason: "authentication_required",
    })
    fetchMock.mockResolvedValueOnce(response(null, 404))
    await expect(detect()).resolves.toMatchObject({ outcome: "unsupported" })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it.each([
    checked,
    { ...available, enabled: false },
    { ...available, available: 0 },
  ])("skips a claim when not eligible %j", async (body) => {
    fetchMock.mockResolvedValue(response(body))
    const result = await run()
    expect(result.kind).toBe("skipped")
    if (!body.claimed_today) {
      expect(result).toMatchObject({
        reason: body.enabled ? "daily_balance_full" : "method_disabled",
      })
      expect(result).not.toHaveProperty("rawMessage")
    }
    expect(fetchMock).toHaveBeenCalledOnce()
  })
  it("reports a full, unclaimed balance as a temporary skip in account readiness", async () => {
    fetchMock.mockResolvedValue(response({ ...available, available: 0 }))
    const account = site()
    account.checkIn = normalizeCheckInConfigV7({
      automaticExecutionEnabled: true,
      selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
      methodKnowledge: { methods: { [methodId]: await detect() } },
    })
    expect(buildAutoCheckinAccountSnapshot(account, "OpenMinds")).toMatchObject(
      {
        skipReason: "daily_balance_full",
        isCheckedInToday: false,
        providerAvailable: true,
      },
    )
  })

  it.each([
    undefined,
    { ...available, enabled: false },
    checked,
    { ...available, available: 0 },
  ])(
    "refuses a direct claim without eligible status proof %j",
    async (body) => {
      if (body) fetchMock.mockResolvedValueOnce(response(body))
      const proof = body ? await readStatusProof() : undefined
      fetchMock.mockClear()
      await expect(
        provider().checkIn(site(), {
          ...executionContext(),
          statusProof: proof,
        }),
      ).resolves.toMatchObject({
        status: "failed",
        reasonCode: "status_unavailable",
      })
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("rejects undated legacy evidence before claiming", async () => {
    const proof = await readStatusProof()
    fetchMock.mockClear()
    await expect(
      provider().checkIn(site(), {
        ...executionContext(),
        statusProof: {
          ...proof,
          evidence: {
            source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.LegacyMigration,
          },
        },
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "status_unavailable",
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("submits and reads back a proven direct claim without an execution wrapper", async () => {
    const proof = await readStatusProof()
    fetchMock
      .mockClear()
      .mockResolvedValueOnce(response({ amount: 2 }))
      .mockResolvedValueOnce(response(checked))
    await expect(
      provider().checkIn(site(), {
        ...executionContext(),
        statusProof: proof,
      }),
    ).resolves.toMatchObject({
      status: "success",
      awards: [{ amount: { value: "2" } }],
    })
    expect(
      fetchMock.mock.calls.map(([, init]) => init.options?.method),
    ).toEqual(["POST", "GET"])
  })

  it("persists full eligibility independently of the UI language", async () => {
    fetchMock.mockResolvedValue(response({ ...available, available: 0 }))
    const knowledge = await detect()
    const config = normalizeCheckInConfigV7({
      methodKnowledge: { methods: { [methodId]: knowledge } },
    })
    const status = config.methodKnowledge.methods[methodId]?.status
    expect(status).toMatchObject({
      availability: "enabled",
      dailyBalanceFull: true,
      today: "not_checked",
    })
    // Preserve the previous eligibility gate for switching away from a stale method.
    expect(
      hasConfirmedCheckInReplacement(
        config.methodKnowledge.methods[methodId]?.detection,
        status,
      ),
    ).toBe(false)
    expect(status).not.toHaveProperty("availabilityMessage")
  })
  it("expires a full balance at Shanghai midnight even on the same UTC date", async () => {
    const observedAt = Date.parse("2026-12-21T23:59:00+08:00")
    fetchMock.mockResolvedValue(response({ ...available, available: 0 }))
    const knowledge = await provider().detect!({ account: site(), observedAt })
    const config = normalizeCheckInConfigV7({
      automaticExecutionEnabled: true,
      selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
      methodKnowledge: { methods: { [methodId]: knowledge } },
    })
    const eligibility = (now: number) =>
      inspectCheckInMethods({
        config,
        candidateMethodIds: [methodId],
        timeZone: "UTC",
        now,
      }).executionEligibility
    expect(eligibility(observedAt)).toEqual({
      eligible: false,
      skipReason: "daily_balance_full",
    })
    expect(eligibility(Date.parse("2026-12-22T00:01:00+08:00"))).toEqual({
      eligible: true,
      methodId,
    })
  })
  it("clears a cached full balance when the next probe reports available funds", async () => {
    fetchMock.mockResolvedValueOnce(response({ ...available, available: 0 }))
    const detectedConfig = async () =>
      normalizeCheckInConfigV7({
        methodKnowledge: { methods: { [methodId]: await detect() } },
      })
    const account = site()
    account.checkIn = await detectedConfig()
    const refreshed = applySiteAccountUpdates({
      account,
      updates: { checkIn: await detectedConfig() },
      now: Date.now(),
      userTimestampMode: AccountUpdateUserTimestampMode.Preserve,
    })
    expect(
      refreshed.checkIn.methodKnowledge.methods[methodId]?.status,
    ).toMatchObject({
      availability: "enabled",
      dailyBalanceFull: false,
    })
  })
  it("explains an expired session on a rejected POST without replay", async () => {
    fetchMock
      .mockResolvedValueOnce(response(available))
      .mockImplementationOnce(async (request) => {
        request.observer?.onDispatch()
        return response({ error: "请先登录" }, 401)
      })
    await expect(run()).resolves.toMatchObject({
      result: {
        status: "failed",
        reasonCode: "authentication_required",
        messageKey: "autoCheckin:skipReasons.authentication_required",
      },
      retryable: false,
    })
    expect(
      fetchMock.mock.calls.filter(
        ([, init]) => init.options?.method === "POST",
      ),
    ).toHaveLength(1)
  })
  it("recognizes a previously saved full notice without retaining its language", async () => {
    const detected = await detect()
    const config = normalizeCheckInConfigV7({
      methodKnowledge: {
        methods: {
          [methodId]: {
            ...detected,
            status: {
              outcome: "known",
              availability: "disabled",
              today: "not_checked",
              availabilityMessage:
                "Your daily balance is full. Use some and claim again later today.",
              evidence: { source: "probe", observedAt: Date.now() },
            },
          },
        },
      },
    })
    const status = config.methodKnowledge.methods[methodId]?.status
    expect(status).toMatchObject({
      availability: "enabled",
      dailyBalanceFull: true,
    })
    expect(status).not.toHaveProperty("availabilityMessage")
  })
  it("checks an ambiguous 401 with grant data instead of assuming a login rejection", async () => {
    fetchMock
      .mockResolvedValueOnce(response(available))
      .mockImplementationOnce(async (request) => {
        request.observer?.onDispatch()
        return response({ error: "请先登录", amount: 50 }, 401)
      })
      .mockResolvedValueOnce(response(checked))
    const outcome = await run()
    expect(outcome).toMatchObject({
      result: { status: "success" },
      retryable: false,
    })
    expect(outcome).not.toHaveProperty("result.awards")
    expect(
      fetchMock.mock.calls.map(([, init]) => init.options?.method),
    ).toEqual(["GET", "POST", "GET"])
  })
  it("reads back after a bodyless daily POST and credits only the receipt", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-22T16:01:00Z"))
    fetchMock
      .mockResolvedValueOnce(response(available))
      .mockResolvedValueOnce(response({ amount: "0.013", target_usd: 100 }))
      .mockResolvedValueOnce(response(checked))
    await expect(run()).resolves.toMatchObject({
      kind: "executed",
      result: {
        status: "success",
        awards: [{ amount: { value: "0.013" }, asset: { code: "USD" } }],
      },
      confirmation: { kind: "observed", status: { today: "checked" } },
    })
    expect(fetchMock.mock.calls.map(([, input]) => input.endpoint)).toEqual([
      "/claim/api/status",
      "/claim/api/daily",
      "/claim/api/status",
    ])
    expect(fetchMock.mock.calls[1]![1].options).toEqual({
      method: "POST",
      cache: "no-store",
      redirect: "error",
      dispatchDeadlineAt: Date.parse("2026-12-23T16:00:00Z"),
    })
  })
  it("keeps a confirmed receipt when the subsequent read fails", async () => {
    fetchMock
      .mockResolvedValueOnce(response(available))
      .mockResolvedValueOnce(response({ amount: 1.5 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await expect(run()).resolves.toMatchObject({
      result: { status: "success", awards: [{ amount: { value: "1.5" } }] },
      confirmation: { kind: "response" },
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it("does not replay a dispatched claim if its receipt and status are both lost", async () => {
    fetchMock
      .mockResolvedValueOnce(response(available))
      .mockImplementationOnce(async (request) => {
        request.observer?.onDispatch()
        throw new TypeError("Failed to fetch")
      })
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await expect(run()).resolves.toMatchObject({
      kind: "executed",
      result: { status: "uncertain" },
      retryable: false,
    })
    expect(
      fetchMock.mock.calls.map(([, input]) => input.options?.method),
    ).toEqual(["GET", "POST", "GET"])
  })

  it.each([
    { amount: null },
    { amount: -1 },
    { amount: "oops" },
    { error: "failed", amount: 100 },
  ])("never invents a grant from %j", async (receipt) => {
    fetchMock
      .mockResolvedValueOnce(response(available))
      .mockResolvedValueOnce(response(receipt))
    const result = await run()
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "failed" },
    })
    expect(result).not.toHaveProperty("result.awards")
  })
})
