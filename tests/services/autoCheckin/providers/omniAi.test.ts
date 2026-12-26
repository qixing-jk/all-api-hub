import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_EXECUTION_RESULT_KINDS,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { omniAiProvider } from "~/services/checkin/autoCheckin/providers/omniAi"
import { triggerAutoCheckinDailyAlarmNow } from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const methodId = AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn
const account = () =>
  buildSiteAccount({
    site_url: "https://calendar.example",
    site_type: SITE_TYPES.SUB2API,
    authType: AuthTypeEnum.AccessToken,
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: {
              outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
              evidence: {
                source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
                observedAt: 1,
              },
            },
          },
        },
      },
    },
  })
const available = {
  enabled: true,
  can_checkin: true,
  checked_in: false,
  period_key: "2026-12-26",
  month: "2026-12",
  next_reset_at: "2026-12-26T16:00:00Z",
  history: [],
  amount: 99,
  tomorrow_amount: 109,
}
const record = {
  date: "2026-12-26",
  at: "2026-12-26T13:00:00+08:00",
  amount: 8.75,
}
const checked = {
  ...available,
  can_checkin: false,
  checked_in: true,
  history: [record],
}
const ok = (data: unknown) => Response.json({ code: 0, data })
const context = () => ({
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
})
const execute = () =>
  executeSelectedCheckIn({
    account: account(),
    globalAutomaticExecutionEnabled: true,
    context: context(),
  })
const proof = () => ({
  outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
  availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
  today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
  evidence: {
    source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
    observedAt: Date.now(),
    periodKey: available.period_key,
  },
})
const requests: Request[] = []
const methods = () => requests.map((r) => r.method)
function replay(initial: unknown, reply?: () => Response, final?: unknown) {
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(url, init)
    requests.push(request)
    if (request.method === "POST") return reply?.()
    return ok(requests.length === 1 ? initial : final)
  })
}
beforeEach(() => {
  requests.length = 0
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-26T05:00:00Z"))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it("rejects missing or expired eligibility before sending a claim", async () => {
  replay(available)
  const site = account()
  const statusProof = proof()
  expect(await omniAiProvider.checkIn(site, context())).toMatchObject({
    reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
  })
  vi.setSystemTime(new Date(available.next_reset_at))
  expect(
    await omniAiProvider.checkIn(site, { ...context(), statusProof }),
  ).toMatchObject({ reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE })
  expect(methods()).toEqual([])
})

it("stops before submitting if the account is no longer admitted", async () => {
  replay(available)
  const result = await omniAiProvider.checkIn(account(), {
    ...context(),
    statusProof: proof(),
    beforeRecoveredMutation: async () => false,
  })
  expect(result).toMatchObject({
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
  })
  expect(methods()).toEqual([])
})

it("keeps a receipt unconfirmed when the calendar readback is malformed", async () => {
  replay({}, () => ok({ amount: record.amount }))
  const result = await omniAiProvider.checkIn(account(), {
    ...context(),
    statusProof: proof(),
  })
  expect(result.status).toBe(CHECKIN_RESULT_STATUS.UNCERTAIN)
  expect(result.awards).toBeUndefined()
  expect(methods()).toEqual(["POST", "GET"])
})

it("does not attribute a new grant to a lost POST solely from today's checked flag", async () => {
  replay(
    available,
    () => {
      throw new TypeError("Response lost")
    },
    checked,
  )
  expect(await execute()).toMatchObject({
    kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
    result: { status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED },
  })
  expect(methods()).toEqual(["GET", "POST", "GET"])
})

it("reads the admitted day back and credits only the receipt in site units", async () => {
  replay(available, () => ok({ amount: "8.750" }), checked)
  expect(await execute()).toMatchObject({
    kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
    siteDay: "2026-12-26",
    resetTimeZone: "Asia/Shanghai",
    result: {
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      awards: [
        {
          amount: {
            value: "8.75",
            source: { operation: "/api/checkin", inputs: ["amount"] },
          },
          asset: {
            id: "omniai:https://calendar.example:credits",
            kind: "quota",
            displayLabel: "credits",
            displayScale: 1,
          },
          target: "wallet",
          fulfillment: "credited",
        },
      ],
    },
  })
  expect(methods()).toEqual(["GET", "POST", "GET"])
  expect(requests[1]?.url).toBe("https://calendar.example/api/checkin")
  expect(requests[1]?.body).toBeNull()
  expect(requests[1]?.redirect).toBe("error")
})

it.each([
  { ...available, enabled: false, can_checkin: false },
  { ...available, can_checkin: false },
  checked,
  { ...available, history: [record] },
  { ...available, next_reset_at: "2026-12-27T12:00:00+08:00" },
])(
  "never submits on unavailable, completed or contradictory status %j",
  async (data) => {
    replay(data)
    await execute()
    expect(methods()).toEqual(["GET"])
  },
)

it.each([
  [
    "409",
    () => Response.json({ code: 409 }, { status: 409 }),
    checked,
    CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
  ],
  [
    "unconfirmed 409",
    () => Response.json({ code: 409 }, { status: 409 }),
    available,
    CHECKIN_RESULT_STATUS.UNCERTAIN,
  ],
  [
    "stale history",
    () => ok({ amount: 8.75 }),
    { ...checked, history: [{ ...record, date: "2026-12-25" }] },
    CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
  ],
  [
    "wrong amount",
    () => ok({ amount: 9 }),
    checked,
    CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
  ],
  [
    "history without a timezone",
    () => ok({ amount: 8.75 }),
    { ...checked, history: [{ ...record, at: "2026-12-26T04:00:00" }] },
    CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
  ],
  [
    "null message on a claim receipt",
    () => Response.json({ code: 0, message: null, data: { amount: 8.75 } }),
    checked,
    CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
  ],
  ["missing amount", () => ok({}), available, CHECKIN_RESULT_STATUS.UNCERTAIN],
  [
    "lost response",
    () => {
      throw new TypeError("lost")
    },
    available,
    CHECKIN_RESULT_STATUS.UNCERTAIN,
  ],
  [
    "ordinary 403",
    () => Response.json({ code: 403, message: "Forbidden" }, { status: 403 }),
    available,
    CHECKIN_RESULT_STATUS.FAILED,
    AUTO_CHECKIN_SKIP_REASON.PERMISSION_DENIED,
  ],
  [
    "paused during submission",
    () =>
      Response.json({ code: 403, message: "每日签到已暂停" }, { status: 403 }),
    { ...available, enabled: false, can_checkin: false },
    CHECKIN_RESULT_STATUS.FAILED,
    AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
  ],
  [
    "midnight",
    () => {
      vi.setSystemTime(new Date("2026-12-26T16:00:00Z"))
      return ok({ amount: 8.75 })
    },
    {
      ...checked,
      period_key: "2026-12-27",
      next_reset_at: "2026-12-27T16:00:00Z",
    },
    CHECKIN_RESULT_STATUS.UNCERTAIN,
  ],
] as const)(
  "reconciles %s without crediting a new award or repeating the POST",
  async (...[_case, reply, final, status, reasonCode]) => {
    replay(available, reply, final)
    const result = await execute()
    expect(result).toMatchObject({
      kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
      result: { status, ...(reasonCode && { reasonCode }) },
      retryable: false,
    })
    if (result.kind === CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed) {
      expect(result.result.awards).toBeUndefined()
    }
    expect(methods()).toEqual(["GET", "POST", "GET"])
  },
)

it.each(["missing token", "timeout", "abort"])(
  "keeps discovery passive and inconclusive for %s",
  async (mode) => {
    const site = account()
    if (mode === "missing token") site.account_info.access_token = ""
    const fetch = vi.fn(() => new Promise(() => {}))
    vi.stubGlobal("fetch", fetch)
    const controller = new AbortController()
    const pending = discoverCheckInMethods({
      account: site,
      config: {
        ...site.checkIn,
        selection: { mode: CHECK_IN_SELECTION_MODES.Automatic },
        methodKnowledge: { methods: {} },
      },
      methodIds: [methodId],
      perAdapterTimeoutMs: 40,
      signal: controller.signal,
    })
    if (mode === "abort") controller.abort()
    const result = await pending
    expect(result.detections[methodId]?.outcome).toBe("unknown")
    expect(result.config.selection.methodId).toBeUndefined()
    if (mode === "missing token") expect(fetch).not.toHaveBeenCalled()
    if (mode === "timeout") expect(result.timedOutMethodIds).toContain(methodId)
  },
)

it("rechecks a previously paused deployment on the next scheduled day", async () => {
  const site = account()
  site.configVersion = CURRENT_CONFIG_VERSION
  site.checkIn.methodKnowledge.methods[methodId]!.status = {
    outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
    availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
    today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
    evidence: {
      source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
      observedAt: Date.parse("2026-12-25T12:00:00+08:00"),
    },
  }
  await accountConfigStore.mutate((config) => {
    config.accounts = [site]
    return { changed: true, result: undefined }
  })
  await userPreferences.savePreferences({
    autoCheckin: { ...DEFAULT_PREFERENCES.autoCheckin!, globalEnabled: true },
  })
  const refresh = vi
    .spyOn(accountRefresh, "refreshAccount")
    .mockResolvedValue(null)
  try {
    replay(available, () => ok({ amount: "8.75" }), checked)
    await triggerAutoCheckinDailyAlarmNow()
    expect(methods()).toEqual(["GET", "POST", "GET"])
    expect(
      (await autoCheckinStorage.getStatus())?.perAccount?.[site.id],
    ).toMatchObject({
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      methodId,
      siteDay: "2026-12-26",
      resetTimeZone: "Asia/Shanghai",
      awards: [{ amount: { value: "8.75" } }],
    })
  } finally {
    refresh.mockRestore()
  }
})
