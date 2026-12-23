import { afterEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import * as transport from "~/services/apiTransport/request"
import {
  API_DIRECT_REQUEST_REASONS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { isCheckInMethodStatusCurrent } from "~/services/checkin/autoCheckin/domain"
import { executeAccountCheckin } from "~/services/checkin/autoCheckin/execution/accountExecution"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS,
  TEMP_WINDOW_REQUEST_SOURCES,
} from "~/types/tempWindowFetch"
import {
  CHECKIN_PAGE_ACTION_REASONS,
  CHECKIN_PAGE_ACTION_STATUSES,
  PAGE_VERIFICATION_PROVIDERS,
  PAGE_VERIFICATION_STATUSES,
} from "~/types/turnstile"
import * as tempWindow from "~/utils/browser/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const methodId = AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn
const request: ApiServiceRequest = {
  baseUrl: "https://sui-xiang.com",
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "fixture",
    userId: "42",
  },
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
}
const candidate = (url: string) =>
  autoCheckinMethodRegistry
    .getCandidates(SITE_TYPES.SUB2API, url)
    .find((x) => x.id === methodId)
const detect = () =>
  candidate(request.baseUrl)?.provider.detect?.({ request, observedAt: 123 })
function respond(data: unknown, status = 200) {
  return vi.spyOn(transport, "fetchApiResponse").mockResolvedValue({
    ok: status === 200,
    status,
    headers: {},
    body: { code: status === 200 ? 0 : status, message: "fixture", data },
  })
}
async function runSavedAccount(assistance = true) {
  const account = buildSiteAccount({
    configVersion: CURRENT_CONFIG_VERSION,
    site_url: request.baseUrl,
    site_type: SITE_TYPES.SUB2API,
    authType: AuthTypeEnum.AccessToken,
    checkIn: {
      automaticExecutionEnabled: true,
      continueWhenVerificationRequired: assistance,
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
    },
  })
  await accountConfigStore.mutate((config) => {
    config.accounts = [account]
    return { changed: true, result: undefined }
  })
  const { result } = await executeAccountCheckin(
    account,
    account.site_name,
    TEMP_WINDOW_REQUEST_SOURCES.Background,
    userCommandExecution(PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin),
  )
  const saved = await accountQueries.getAccountById(account.id)
  return {
    result,
    status: saved?.checkIn.methodKnowledge.methods[methodId]?.status,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe("Suixiang daily check-in", () => {
  it("only targets the published HTTPS consoles", () => {
    for (const host of [
      "sui-xiang.com",
      "www.sui-xiang.net",
      "www.sui-xiang.vip",
    ])
      expect(candidate("https://" + host + "/dashboard")).toBeDefined()
    for (const url of [
      "http://sui-xiang.com",
      "https://sui-xiang.com.example",
      "https://loxo.cc",
    ])
      expect(candidate(url)).toBeUndefined()
  })

  it.each([
    [undefined, false, "enabled", "not_checked"],
    [true, false, "enabled", "not_checked"],
    [false, false, "disabled", "not_checked"],
    [false, true, "enabled", "checked"],
  ] as const)(
    "reads eligibility %s and signed %s without a claim",
    async (eligible, today_signed, availability, today) => {
      const get = respond({ eligible, today_signed, today_reward: 1 })
      expect(await detect()).toMatchObject({
        detection: { outcome: "matched" },
        status: { availability, today },
      })
      expect(get).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          auth: expect.objectContaining({ accessToken: "fixture" }),
        }),
        {
          endpoint: "/api/v1/user/check-in/status",
          options: { method: "GET", cache: "no-store" },
        },
      )
    },
  )
  it("expires a checked status at Shanghai midnight", async () => {
    respond({ today_signed: true })
    const observedAt = Date.parse("2026-12-23T15:59:59Z")
    const result = await candidate(request.baseUrl)?.provider.detect?.({
      request,
      observedAt,
    })
    if (!result || !("status" in result)) throw new Error("Missing status")
    expect(
      isCheckInMethodStatusCurrent(methodId, result.status, observedAt),
    ).toBe(true)
    expect(
      isCheckInMethodStatusCurrent(methodId, result.status, observedAt + 1000),
    ).toBe(false)
  })
  it.each([
    { checked_in_today: false },
    { today_signed: 0 },
    { today_signed: false, eligible: "yes" },
  ])("rejects unrelated or malformed data %#", async (data) => {
    respond(data)
    expect(await detect()).toMatchObject({ outcome: "unknown" })
  })
  it.each([401, 429])("keeps HTTP %i inconclusive", async (code) => {
    const get = respond(null, code)
    expect(await detect()).toMatchObject({ outcome: "unknown" })
    expect(get).toHaveBeenCalledOnce()
  })
  it("offers the dashboard when assistance is off", async () => {
    respond({ today_signed: false, eligible: true })
    const click = vi.spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
    expect((await runSavedAccount(false)).result).toMatchObject({
      reasonCode: "manual_verification_required",
      messageParams: { checkInUrl: "https://sui-xiang.com/dashboard" },
    })
    expect(click).not.toHaveBeenCalled()
  })
  it.each([{ today_signed: true }, { today_signed: false, eligible: false }])(
    "does not click for a completed or ineligible day %#",
    async (data) => {
      respond(data)
      const click = vi.spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
      await runSavedAccount()
      expect(click).not.toHaveBeenCalled()
    },
  )
  it.each([0.38, 0, undefined])(
    "clicks once and records only a checked USD receipt %s",
    async (reward) => {
      const get = respond({
        today_signed: false,
        today_reward: 9,
        eligible: true,
      })
      const click = vi
        .spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
        .mockImplementation(async () => {
          respond({ today_signed: true, today_reward: reward, eligible: true })
          return {
            success: true,
            reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.Clicked,
          }
        })
      const { result, status } = await runSavedAccount()
      expect(click).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          pageUrl: "https://sui-xiang.com/dashboard",
          trigger: expect.objectContaining({
            selector: "button.checkin-banner__cta:not(:disabled)",
            throttle: { maxAttempts: 1 },
          }),
        }),
        expect.objectContaining({ waitForTargetBeforeGuard: true }),
      )
      expect(get).toHaveBeenCalledTimes(2)
      expect(result.status).toBe("success")
      expect(status).toMatchObject({ outcome: "known", today: "checked" })
      if (reward === undefined) expect(result.awards).toBeUndefined()
      else
        expect(result.awards).toMatchObject([
          {
            asset: { kind: "currency", code: "USD" },
            amount: {
              value: String(reward),
              source: { inputs: ["today_reward"] },
            },
          },
        ])
    },
  )
  it.each([
    [PAGE_VERIFICATION_STATUSES.Required, "nativePageVerificationRequired"],
    [PAGE_VERIFICATION_STATUSES.Completed, "nativePageStatusUnconfirmed"],
  ] as const)(
    "does not infer a grant from a %s challenge",
    async (verification, message) => {
      vi.useFakeTimers({ now: new Date("2026-12-23T04:00:00Z") })
      respond({ today_signed: false, eligible: true, today_reward: 9 })
      const click = vi
        .spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
        .mockResolvedValue({
          success: true,
          reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.Clicked,
          trigger: {
            status: CHECKIN_PAGE_ACTION_STATUSES.Clicked,
            clicked: true,
            reason: CHECKIN_PAGE_ACTION_REASONS.Clicked,
            detection: {
              hasTurnstile: false,
              score: 0,
              reasons: [],
              title: "",
              url: null,
            },
            verification: {
              status: verification,
              provider: PAGE_VERIFICATION_PROVIDERS.Interactive,
            },
          },
        })
      const pending = runSavedAccount()
      // Account storage may finish after the clock advances. Wait for the
      // native action before expiring its status readback window.
      await vi.waitFor(() => expect(click).toHaveBeenCalledOnce())
      await vi.advanceTimersByTimeAsync(10_000)
      const { result } = await pending
      expect(click).toHaveBeenCalledOnce()
      expect(result).toMatchObject({
        retryable: false,
        messageKey: "autoCheckin:providerFallback." + message,
      })
      expect(result.awards).toBeUndefined()
    },
  )
  it("never retries a lost reply or credits an unsigned offer", async () => {
    respond({ today_signed: false, eligible: true, today_reward: 9 })
    const click = vi
      .spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
      .mockRejectedValue(new Error("Reply lost"))
    const { result } = await runSavedAccount()
    expect(click).toHaveBeenCalledOnce()
    expect(result).toMatchObject({
      status: "failed",
      retryable: false,
      messageKey: "autoCheckin:providerFallback.nativePageClickUnconfirmed",
      messageParams: { checkInUrl: "https://sui-xiang.com/dashboard" },
    })
    expect(result.awards).toBeUndefined()
  })
})
