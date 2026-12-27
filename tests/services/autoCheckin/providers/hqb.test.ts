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
import { hqbProvider } from "~/services/checkin/autoCheckin/providers/hqb"
import {
  runAutoCheckinNow,
  triggerAutoCheckinDailyAlarmNow,
  verifyAutoCheckinAccountStatus,
} from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS as statuses,
} from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { availableHqbWidget as available } from "~~/tests/test-utils/hqbWidget"
import { isolateWebLocks } from "~~/tests/test-utils/webLocks"

const methodId = AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn
const account = () =>
  buildSiteAccount({
    site_url: "https://widget.example",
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
const checked = {
  ...available,
  checked: true,
  today_amount: 8.75,
  balance: 12.75,
}
const ok = (data: unknown) => Response.json({ code: 0, data })
const receipt = () => ok({ amount: 8.75, balance: 12.75 })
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
  isolateWebLocks()
  requests.length = 0
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-26T05:00:00Z"))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it("does not send a claim with missing or previous-day widget proof", async () => {
  replay(available)
  const site = account()
  const statusProof = {
    outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
    availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
    today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
    evidence: {
      source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
      observedAt: new Date(2026, 11, 26, 23, 59, 59).getTime(),
    },
  }
  vi.setSystemTime(tomorrow)
  for (const proof of [undefined, statusProof]) {
    expect(
      await hqbProvider.checkIn(site, { ...context(), statusProof: proof }),
    ).toMatchObject({ reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE })
  }
  expect(methods()).toEqual([])
})

it("builds a direct claim from fresh proof and reads back the same site", async () => {
  replay(available, receipt, checked)
  const result = await hqbProvider.checkIn(account(), {
    ...context(),
    statusProof: {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: Date.now(),
      },
    },
  })
  expect(result).toMatchObject({ status: statuses.SUCCESS })
  expect(requests.map(({ method, url }) => [method, url])).toEqual([
    ["POST", "https://widget.example/api/checkin"],
    ["GET", "https://widget.example/api/checkin/status"],
  ])
})

it("reads the widget back and credits only the receipt in site units", async () => {
  replay(available, receipt, checked)
  expect(await execute()).toMatchObject({
    kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
    result: {
      status: statuses.SUCCESS,
      awards: [
        {
          amount: { value: "8.75" },
          asset: { kind: "quota", displayLabel: "credits" },
          target: "wallet",
          fulfillment: "credited",
        },
      ],
    },
  })
  expect(methods()).toEqual(["GET", "POST", "GET"])
  expect(requests[1]?.url).toBe("https://widget.example/api/checkin")
  expect(requests[1]?.body).toBeNull()
  expect(requests[1]?.redirect).toBe("error")
})

it("accepts a null message and compares a decimal receipt with the numeric readback", async () => {
  replay(
    available,
    () =>
      Response.json({
        code: 0,
        message: null,
        data: { amount: "8.750", balance: 12.75 },
      }),
    checked,
  )
  expect(await execute()).toMatchObject({
    kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
    result: {
      status: statuses.SUCCESS,
      awards: [
        {
          amount: { value: "8.75" },
          asset: { id: "hqb:https://widget.example:credits" },
        },
      ],
    },
  })
  expect(methods()).toEqual(["GET", "POST", "GET"])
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
    result: { status: statuses.ALREADY_CHECKED },
  })
  expect(methods()).toEqual(["GET", "POST", "GET"])
})

it.each([
  { ...available, enabled: false },
  { ...available, config: { ...available.config, enabled: false } },
  { ...available, checked: "false" },
  { ...available, config: undefined },
  { ...available, period_key: "2026-12-26" },
  checked,
])(
  "does not submit when the widget is ineligible or malformed %j",
  async (data) => {
    replay(data)
    await execute()
    expect(methods()).toEqual(["GET"])
  },
)

it.each([
  [
    "conflict",
    () => Response.json({ code: 409 }, { status: 409 }),
    checked,
    statuses.ALREADY_CHECKED,
  ],
  [
    "mismatched credit",
    () => ok({ amount: 8, balance: 12 }),
    checked,
    statuses.ALREADY_CHECKED,
  ],
  ["missing receipt", () => ok({}), checked, statuses.ALREADY_CHECKED],
  [
    "missing balance",
    () => ok({ amount: 8.75 }),
    checked,
    statuses.ALREADY_CHECKED,
  ],
  [
    "negative credit despite matching readback",
    () => ok({ amount: -1, balance: 3 }),
    { ...checked, today_amount: -1, balance: 3 },
    statuses.ALREADY_CHECKED,
  ],
  ["unconfirmed", receipt, available, statuses.UNCERTAIN],
  ["readback unavailable", receipt, null, statuses.UNCERTAIN],
  [
    "network loss",
    () => {
      throw new TypeError("lost")
    },
    available,
    statuses.UNCERTAIN,
  ],
] as const)(
  "reconciles %s without replay or a new award",
  async (_case, reply, final, status) => {
    replay(available, reply, final)
    const outcome = await execute()
    expect(outcome).toMatchObject({
      kind: CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed,
      result: { status },
      retryable: false,
    })
    if (outcome.kind === CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed)
      expect(outcome.result.awards).toBeUndefined()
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
    expect(result.detections[methodId]?.outcome).toBe(
      CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown,
    )
    expect(result.config.selection.methodId).toBeUndefined()
    if (mode === "missing token") expect(fetch).not.toHaveBeenCalled()
    if (mode === "timeout") expect(result.timedOutMethodIds).toContain(methodId)
  },
)

const tomorrow = new Date(2026, 11, 27, 0, 0, 0, 500)

/** Lose the response just before local midnight and inspect the saved run. */
async function loseWidgetReceipt(
  crossMidnight: boolean,
  at = new Date(2026, 11, 26, 23, 59, 59),
  onLoss?: () => void,
) {
  const site = account()
  await accountConfigStore.mutate((config) => {
    config.accounts = [{ ...site, configVersion: CURRENT_CONFIG_VERSION }]
    return { changed: true, result: undefined }
  })
  vi.setSystemTime(at)
  replay(
    available,
    () => {
      if (onLoss) onLoss()
      else if (crossMidnight) vi.setSystemTime(tomorrow)
      throw new TypeError("Response lost")
    },
    crossMidnight ? checked : available,
  )
  await runAutoCheckinNow({
    protectionBypassExecution: userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
    ),
  })
  expect(methods()).toEqual(["GET", "POST", "GET"])
  const run = await autoCheckinStorage.getStatus()
  const result = run?.perAccount?.[site.id]
  expect(result).toMatchObject({
    status: statuses.UNCERTAIN,
    retryable: false,
    siteDay: "2026-12-26",
  })
  expect(result?.awards).toBeUndefined()
  expect(run?.pendingClaims).toMatchObject([
    {
      methodId,
      siteDay: "2026-12-26",
      executionReceiptId: result?.executionReceiptId,
    },
  ])
  return { site, result, pending: run?.pendingClaims }
}

it("keeps the original pending day when readback reports checked after midnight", async () => {
  await loseWidgetReceipt(true)
})

it.each(["same day", "next day"])(
  "only settles a lost widget receipt when verification belongs to its day (%s)",
  async (when) => {
    const { site, result, pending } = await loseWidgetReceipt(false)
    const sameDay = when === "same day"
    vi.setSystemTime(sameDay ? Date.now() + 500 : tomorrow)
    replay(checked, undefined, checked)
    await expect(
      verifyAutoCheckinAccountStatus(
        site.id,
        userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.VerifyCheckinStatus,
        ),
      ),
    ).resolves.toMatchObject({ success: true, verifiedStatus: "checked" })
    expect(methods()).toEqual(["GET", "POST", "GET", "GET"])
    const run = await autoCheckinStorage.getStatus()
    const verified = run?.perAccount?.[site.id]
    if (sameDay) {
      expect(verified).toMatchObject({
        status: statuses.ALREADY_CHECKED,
        reconciliation: "checked",
        siteDay: "2026-12-26",
      })
      expect(verified?.awards).toBeUndefined()
      expect(run?.pendingClaims).toEqual([])
    } else {
      expect(verified).toEqual(result)
      expect(run?.pendingClaims).toEqual(pending)
    }
  },
)

it("keeps the UTC reservation when the device moves west before fallback", async () => {
  const settings = Intl.DateTimeFormat().resolvedOptions()
  const zone = vi
    .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
    .mockReturnValue({ ...settings, timeZone: "UTC" })
  try {
    const { pending, result } = await loseWidgetReceipt(
      true,
      new Date("2026-12-26T23:00:00Z"),
      () => {
        zone.mockReturnValue({ ...settings, timeZone: "America/Los_Angeles" })
        vi.setSystemTime(new Date("2026-12-27T01:00:00Z"))
      },
    )
    expect(pending?.[0]?.resetTimeZone).toBe("UTC")
    expect(result?.resetTimeZone).toBe("UTC")
  } finally {
    zone.mockRestore()
  }
})

it.each(["America/Los_Angeles", "Asia/Shanghai"])(
  "verifies travel against the UTC reservation in %s",
  async (destination) => {
    const east = destination === "Asia/Shanghai"
    const settings = Intl.DateTimeFormat().resolvedOptions()
    const zone = vi
      .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
      .mockReturnValue({ ...settings, timeZone: "UTC" })
    try {
      const { site, result, pending } = await loseWidgetReceipt(
        false,
        new Date("2026-12-26T23:00:00Z"),
      )
      expect(pending?.[0]?.resetTimeZone).toBe("UTC")
      zone.mockReturnValue({ ...settings, timeZone: destination })
      vi.setSystemTime(
        new Date(east ? "2026-12-26T23:30:00Z" : "2026-12-27T01:00:00Z"),
      )
      replay(checked, undefined, checked)
      await expect(
        verifyAutoCheckinAccountStatus(
          site.id,
          userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.VerifyCheckinStatus,
          ),
        ),
      ).resolves.toMatchObject({ success: true, verifiedStatus: "checked" })
      expect(methods()).toEqual(["GET", "POST", "GET", "GET"])
      const run = await autoCheckinStorage.getStatus()
      if (east) {
        expect(run?.pendingClaims).toEqual([])
        expect(run?.perAccount?.[site.id]).toMatchObject({
          status: statuses.ALREADY_CHECKED,
          siteDay: "2026-12-26",
          resetTimeZone: "UTC",
        })
      } else {
        expect(run?.pendingClaims).toEqual(pending)
        expect(run?.perAccount?.[site.id]).toEqual(result)
        await runAutoCheckinNow({
          protectionBypassExecution: userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
          ),
        })
        const repeat = await autoCheckinStorage.getStatus()
        expect(repeat?.pendingClaims).toEqual(pending)
        expect(repeat?.perAccount?.[site.id]).toEqual(result)
      }
    } finally {
      zone.mockRestore()
    }
  },
)

it("keeps the first account's reservation when a second account cancels the next day", async () => {
  const { pending } = await loseWidgetReceipt(false)
  const first = pending![0]!
  const second = {
    ...first,
    accountId: "other-account",
    pendingClaimIdentity: "other-user",
    executionReceiptId: "other-receipt",
    timestamp: tomorrow.getTime(),
    siteDay: "2026-12-27",
  }
  await autoCheckinStorage.reserveClaim(second)
  expect((await autoCheckinStorage.getStatus())?.pendingClaims).toHaveLength(2)
  await autoCheckinStorage.releaseClaim(second.executionReceiptId)
  expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual(pending)
})

it("dates a confirmed credit by the admission zone after travel during submission", async () => {
  const site = account()
  await accountConfigStore.mutate((config) => {
    config.accounts = [{ ...site, configVersion: CURRENT_CONFIG_VERSION }]
    return { changed: true, result: undefined }
  })
  const settings = Intl.DateTimeFormat().resolvedOptions()
  const zone = vi
    .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
    .mockReturnValue({ ...settings, timeZone: "UTC" })
  const refresh = vi
    .spyOn(accountRefresh, "refreshAccount")
    .mockResolvedValue(null)
  try {
    vi.setSystemTime(new Date("2026-12-26T16:01:00Z"))
    replay(
      available,
      () => {
        zone.mockReturnValue({ ...settings, timeZone: "Asia/Shanghai" })
        return receipt()
      },
      checked,
    )
    await runAutoCheckinNow({
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    })
    expect(methods()).toEqual(["GET", "POST", "GET"])
    const run = await autoCheckinStorage.getStatus()
    expect(run?.perAccount?.[site.id]).toMatchObject({
      status: statuses.SUCCESS,
      siteDay: "2026-12-26",
      resetTimeZone: "UTC",
      awards: [{ amount: { value: "8.75" } }],
    })
    expect(run?.pendingClaims).toEqual([])
  } finally {
    refresh.mockRestore()
    zone.mockRestore()
  }
})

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
    replay(available, receipt, checked)
    await triggerAutoCheckinDailyAlarmNow()
    expect(methods()).toEqual(["GET", "POST", "GET"])
    expect(
      (await autoCheckinStorage.getStatus())?.perAccount?.[site.id],
    ).toMatchObject({
      status: statuses.SUCCESS,
      methodId,
      awards: [{ amount: { value: "8.75" } }],
    })
  } finally {
    refresh.mockRestore()
  }
})

it("holds a lost widget claim through a repeat even when travel advances the device date", async () => {
  const settings = Intl.DateTimeFormat().resolvedOptions()
  const zone = vi
    .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
    .mockReturnValue({ ...settings, timeZone: "UTC" })
  try {
    vi.setSystemTime(new Date("2026-12-26T16:01:00Z"))
    replay(
      available,
      () => {
        throw new TypeError("lost")
      },
      available,
    )
    await execute()
    await execute()
    expect(methods().filter((method) => method === "POST")).toHaveLength(1)
    zone.mockReturnValue({ ...settings, timeZone: "Asia/Shanghai" })
    await execute()
    expect(methods().filter((method) => method === "POST")).toHaveLength(1)
    vi.setSystemTime(new Date("2026-12-27T00:01:00Z"))
    await execute()
    expect(methods().filter((method) => method === "POST")).toHaveLength(2)
  } finally {
    zone.mockRestore()
  }
})
