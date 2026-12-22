import { afterEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { getSiteCheckInDisplayState } from "~/features/AccountManagement/checkInStatus"
import { getAccountCheckInFilterValue } from "~/features/AccountManagement/components/AccountList/filtering/checkInFilter"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import * as authLifecycle from "~/services/apiService/sub2api/auth/authLifecycle"
import * as transport from "~/services/apiTransport/request"
import {
  API_DIRECT_REQUEST_REASONS,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { normalizeCheckInConfigV7 } from "~/services/checkin/autoCheckin/configuration/configCodec"
import { isCheckInMethodStatusCurrent } from "~/services/checkin/autoCheckin/domain"
import { executeAccountCheckin } from "~/services/checkin/autoCheckin/execution/accountExecution"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import * as tempWindow from "~/utils/browser/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import {
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"

const methodId = AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn
const request: ApiServiceRequest = {
  baseUrl: "https://kakouai.com",
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "fixture",
    userId: "42",
  },
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
}
const config = {
  versionId: "web",
  amount: 0.15,
  default_amount: 0.3,
  configured: true,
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
async function runSavedAccount() {
  const account = buildSiteAccount({
    configVersion: CURRENT_CONFIG_VERSION,
    site_url: request.baseUrl,
    site_type: SITE_TYPES.SUB2API,
    authType: AuthTypeEnum.AccessToken,
    checkIn: {
      automaticExecutionEnabled: true,
      continueWhenVerificationRequired: true,
      selection: { mode: "automatic", methodId },
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: Date.now() },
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

async function attemptClaim({
  assistance = true,
  device = false,
  checked = false,
  observedAt = Date.now(),
} = {}) {
  const account = buildSiteAccount({
    site_url: request.baseUrl,
    site_type: SITE_TYPES.SUB2API,
    authType: AuthTypeEnum.AccessToken,
  })
  account.account_info.id = "42"
  account.account_info.access_token = "fixture"
  account.checkIn.continueWhenVerificationRequired = assistance
  return candidate(request.baseUrl)?.provider.checkIn(account, {
    tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
    protectionBypassExecution: userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
    ),
    statusProof: {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: checked
        ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
        : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      deviceClaimedToday: device,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt,
      },
    },
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})
describe("Kakou web check-in", () => {
  it("only offers the native workflow on the two HTTPS consoles", () => {
    expect(candidate(request.baseUrl + "/dashboard")).toBeDefined()
    expect(candidate("https://kakouai.top/dashboard")).toBeDefined()
    expect(candidate("http://kakouai.top")).toBeUndefined()
    expect(candidate("https://api.kakouai.top")).toBeUndefined()
    expect(candidate("https://kakouai.top.example")).toBeUndefined()
    expect(candidate("https://other.example")).toBeUndefined()
    expect(candidate("http://kakouai.com")).toBeUndefined()
  })
  it("expires a checked account at Beijing midnight, independently of the device timezone", async () => {
    respond({ ...config, checked_in_today: true })
    const observedAt = Date.parse("2026-12-21T15:59:58Z")
    const result = await candidate(request.baseUrl)?.provider.detect?.({
      request,
      observedAt,
    })
    if (!result || !("status" in result))
      throw new Error("Missing status observation")
    expect(
      isCheckInMethodStatusCurrent(methodId, result.status, observedAt + 1000),
    ).toBe(true)
    expect(
      isCheckInMethodStatusCurrent(methodId, result.status, observedAt + 2000),
    ).toBe(false)
  })
  it.each([
    [false, false, "enabled", "not_checked"],
    [false, true, "enabled", "not_checked"],
    [true, true, "enabled", "checked"],
    [true, false, "enabled", "checked"],
  ] as const)(
    "reads account %s separately from device %s",
    async (checked, device, availability, today) => {
      const get = respond({
        ...config,
        checked_in_today: checked,
        device_claimed_today: device,
      })
      const result = await detect()
      expect(result).toMatchObject({
        detection: { outcome: "matched" },
        status: { availability, today },
      })
      expect(result).not.toMatchObject({
        status: { requiresManualVerification: true },
      })
      expect(get).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          auth: expect.objectContaining({ accessToken: "fixture" }),
        }),
        {
          endpoint: "/api/v1/client/checkin/reward?versionId=web",
          options: { method: "GET", cache: "no-store" },
        },
      )
    },
  )
  it("keeps the account unchecked while the device is locked, then expires the observation at Beijing midnight", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-21T15:59:59Z"))
    respond({ checked_in_today: false, device_claimed_today: true })
    const detected = await candidate(request.baseUrl)?.provider.detect?.({
      request,
      observedAt: Date.now(),
    })
    const checkIn = normalizeCheckInConfigV7(
      {
        automaticExecutionEnabled: true,
        selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
        methodKnowledge: { methods: { [methodId]: detected } },
      },
      request.baseUrl,
    )
    const site = buildDisplaySiteData({
      baseUrl: request.baseUrl,
      siteType: SITE_TYPES.SUB2API,
      checkIn,
    })
    expect(getAccountCheckInFilterValue(site)).toBe("not-checked-in")
    expect(getSiteCheckInDisplayState(site)).toMatchObject({
      kind: "current",
      checkedIn: false,
      deviceClaimedToday: true,
    })
    vi.setSystemTime(new Date("2026-12-21T16:00:00Z"))
    expect(getAccountCheckInFilterValue(site)).toBe("outdated")
    expect(getSiteCheckInDisplayState(site)).not.toHaveProperty(
      "deviceClaimedToday",
    )
  })
  it.each([
    [{ checked: true }, "status_unavailable"],
    [{ observedAt: 1 }, "status_unavailable"],
    [{ device: true }, "device_claimed_today"],
    [{ assistance: false }, "manual_verification_required"],
  ] as const)(
    "does not open a page without current admission (%j)",
    async (options, reasonCode) => {
      const click = vi.spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
      expect(await attemptClaim(options)).toMatchObject({ reasonCode })
      expect(click).not.toHaveBeenCalled()
    },
  )

  it("keeps a private browser session on the original rewards page", async () => {
    vi.spyOn(
      authLifecycle,
      "executeAuthenticatedSub2ApiRequest",
    ).mockImplementation((request, _path, execute) =>
      execute({
        ...request,
        fetchContext: {
          kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
          incognito: true,
        },
      }),
    )
    respond({ checked_in_today: false })
    const click = vi.spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
    const { result } = await runSavedAccount()
    expect(result).toMatchObject({
      reasonCode: "manual_verification_required",
      messageParams: { checkInUrl: "https://kakouai.com/welfare?tab=checkin" },
    })
    expect(click).not.toHaveBeenCalled()
  })

  it.each([
    ["day_expired", "status_unavailable"],
    ["verification_continuation_disabled", "manual_verification_required"],
  ] as const)(
    "honors the native page guard (%s)",
    async (reason, reasonCode) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date("2026-12-21T15:59:59Z"))
      const click = vi
        .spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
        .mockResolvedValue({ success: false, reason })
      const read = respond({ checked_in_today: true })
      const result = await attemptClaim()
      expect(click).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          dispatchDeadlineAt: Date.parse("2026-12-21T16:00:00Z"),
        }),
      )
      expect(result?.reasonCode).toBe(reasonCode)
      if (reason === "verification_continuation_disabled")
        expect(result?.messageKey).toBe(
          "autoCheckin:methods.kakouAi.assistanceOff",
        )
      expect(read).not.toHaveBeenCalled()
    },
  )

  it("saves a device limit first reported after the page action without marking the account checked", async () => {
    const read = respond({ checked_in_today: false })
    const click = vi
      .spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
      .mockImplementation(async () => {
        respond({ checked_in_today: false, device_claimed_today: true })
        throw new Error("Reply lost")
      })
    const { result, status } = await runSavedAccount()
    expect(click).toHaveBeenCalledOnce()
    expect(result).toMatchObject({
      status: "skipped",
      reasonCode: "device_claimed_today",
    })
    expect(status).toMatchObject({
      today: "not_checked",
      deviceClaimedToday: true,
    })
    expect(read).toHaveBeenCalledTimes(2)
  })
  it("keeps a post-midnight checked observation separate from the previous day's unconfirmed claim", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-21T15:59:59.900Z"))
    respond({ checked_in_today: false })
    const click = vi
      .spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
      .mockImplementation(async () => {
        vi.setSystemTime(new Date("2026-12-21T16:00:00Z"))
        respond({ checked_in_today: true })
        throw new Error("Reply lost")
      })
    const { result, status } = await runSavedAccount()
    expect(click).toHaveBeenCalledOnce()
    expect(result).toMatchObject({
      status: "uncertain",
      siteDay: "2026-12-21",
      retryable: false,
    })
    expect(status).toMatchObject({
      today: "checked",
      evidence: { observedAt: Date.now() },
    })
  })
  it("discards a checked readback spanning Beijing midnight and never replays the click", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-21T15:59:59.900Z"))
    const click = vi
      .spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
      .mockRejectedValueOnce(new Error("Reply lost"))
    const get = respond({
      ...config,
      checked_in_today: false,
    }).mockImplementationOnce(async () => {
      vi.setSystemTime(new Date("2026-12-21T16:00:00.100Z"))
      return {
        ok: true,
        status: 200,
        headers: {},
        body: {
          code: 0,
          message: "fixture",
          data: { ...config, checked_in_today: true },
        },
      }
    })
    const result = await attemptClaim()
    expect(result?.status).toBe("uncertain")
    expect(get).toHaveBeenCalledTimes(2)
    expect(click).toHaveBeenCalledOnce()
  })
  it.each([true, false])(
    "reads once after a lost click reply and never credits the configured amount (checked=%s)",
    async (checked) => {
      const click = vi
        .spyOn(tempWindow, "tempWindowTriggerCheckinPageAction")
        .mockRejectedValueOnce(new Error("Reply lost"))
      const get = respond({ ...config, checked_in_today: checked })
      const result = await attemptClaim()
      expect(click).toHaveBeenCalledOnce()
      expect(get).toHaveBeenCalledOnce()
      expect(result?.status).toBe(checked ? "success" : "failed")
      expect(result?.awards).toBeUndefined()
    },
  )
  it.each([
    config,
    { ...config, checked_in_today: 0 },
    { ...config, checked_in_today: false, device_claimed_today: "true" },
  ])("does not authorize a public or malformed response %#", async (data) => {
    respond(data)
    expect(await detect()).toMatchObject({ outcome: "unknown" })
  })
  it.each([
    [401, "unknown"],
    [404, "unsupported"],
    [429, "unknown"],
  ] as const)(
    "does not recover or submit on HTTP %i",
    async (status, outcome) => {
      const call = respond(null, status)
      expect(await detect()).toMatchObject({ outcome })
      expect(call).toHaveBeenCalledTimes(1)
    },
  )
})
