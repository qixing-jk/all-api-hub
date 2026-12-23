import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { AUTO_CHECKIN_METHOD_DEFINITIONS } from "~/services/checkin/autoCheckin/providers/registry"
import {
  runAutoCheckinNow,
  triggerAutoCheckinDailyAlarmNow,
  verifyAutoCheckinAccountStatus,
} from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import {
  PROTECTION_BYPASS_AUTOMATIC_FEATURES,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { server } from "~~/tests/msw/server"
import {
  automaticExecution,
  userCommandExecution,
} from "~~/tests/services/protectionBypass/fixtures"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const origin = "https://www.workbuddy.cn"
const identity = origin + "/console/account"
const statusUrl = origin + "/v2/billing/meter/checkin-activity-status"
const claimUrl = origin + "/v2/billing/meter/daily-checkin"
const method = AUTO_CHECKIN_METHOD_IDS.WorkBuddyDailyCheckIn
const account = buildSiteAccount({
  site_type: SITE_TYPES.WORKBUDDY,
  site_url: origin,
  authType: AuthTypeEnum.Cookie,
  checkIn: {
    automaticExecutionEnabled: true,
    selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId: method },
    methodKnowledge: {
      methods: {
        [method]: {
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
  account_info: { ...buildSiteAccount().account_info, id: "009" },
})
const status = {
  active: true,
  today_checked_in: false,
  today_credit: 100,
  checkin_dates: [],
}
const ok = (data: unknown) => HttpResponse.json({ code: 0, data })
const context = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
}
const run = () =>
  executeSelectedCheckIn({
    account,
    globalAutomaticExecutionEnabled: true,
    context,
  })
const provider = () => autoCheckinMethodRegistry.resolveById(method)!.provider

const setGlobal = (globalEnabled: boolean) =>
  userPreferences.savePreferences({
    autoCheckin: { ...DEFAULT_PREFERENCES.autoCheckin!, globalEnabled },
  })

async function prepareBatch() {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 11, 22, 12))
  vi.spyOn(accountRefresh, "refreshAccount").mockResolvedValue(null)
  await accountConfigStore.mutate((config) => {
    config.accounts = [{ ...account, configVersion: CURRENT_CONFIG_VERSION }]
    return { changed: true, result: undefined }
  })
  await setGlobal(true)
}

const manual = () =>
  runAutoCheckinNow({
    protectionBypassExecution: context.protectionBypassExecution,
  })
const history = async () =>
  (await autoCheckinStorage.getStatus())?.perAccount?.[account.id]

describe("WorkBuddy daily credits", () => {
  beforeEach(() => {
    installCookieTransport("session", "www.workbuddy.cn")
    server.use(http.get(identity, () => ok({ uid: "009", type: "personal" })))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("keeps a lost claim on its original calendar when the device changes zones", async () => {
    await prepareBatch()
    const zone = vi
      .spyOn(AUTO_CHECKIN_METHOD_DEFINITIONS[method], "resetTimeZone", "get")
      .mockReturnValue("UTC")
    vi.setSystemTime(new Date("2026-12-22T16:59:00Z"))
    const claim = vi.fn(() => HttpResponse.error())
    server.use(
      http.post(statusUrl, () => ok(status)),
      http.post(claimUrl, claim),
    )
    await manual()
    const pending = (await autoCheckinStorage.getStatus())?.pendingClaims
    expect(pending).toMatchObject([
      { siteDay: "2026-12-22", resetTimeZone: "UTC" },
    ])

    zone.mockReturnValue("Asia/Shanghai")
    vi.setSystemTime(new Date("2026-12-22T17:00:00Z"))
    await manual()
    expect(claim).toHaveBeenCalledOnce()
    expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual(
      pending,
    )

    vi.setSystemTime(new Date("2026-12-23T00:01:00Z"))
    await manual()
    expect(claim).toHaveBeenCalledTimes(2)
    expect((await autoCheckinStorage.getStatus())?.pendingClaims).toMatchObject(
      [{ siteDay: "2026-12-23", resetTimeZone: "Asia/Shanghai" }],
    )
  })

  it.each([true, false])(
    "holds a lost manual claim across the daily alarm until confirmation or local rollover (confirmed %s)",
    async (confirmed) => {
      await prepareBatch()
      let checked = false
      const read = vi.fn(() => ok({ ...status, today_checked_in: checked }))
      const claim = vi.fn(() => HttpResponse.error())
      server.use(http.post(statusUrl, read), http.post(claimUrl, claim))
      await manual()
      const pending = await history()
      expect(pending).toMatchObject({ status: "uncertain", retryable: false })
      vi.setSystemTime(Date.now() + 1000)
      await triggerAutoCheckinDailyAlarmNow()
      expect(claim).toHaveBeenCalledOnce()
      expect(read).toHaveBeenCalledTimes(3)
      expect(await history()).toEqual(pending)
      expect(
        (await autoCheckinStorage.getStatus())?.pendingClaims,
      ).toMatchObject([
        {
          siteDay: "2026-12-22",
          methodId: method,
          executionReceiptId: pending?.executionReceiptId,
        },
      ])
      if (confirmed) {
        checked = true
        vi.setSystemTime(Date.now() + 1000)
        await verifyAutoCheckinAccountStatus(
          account.id,
          userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.VerifyCheckinStatus,
          ),
        )
        expect(await history()).toMatchObject({
          status: "already_checked",
          reconciliation: "checked",
        })
        expect((await history())?.awards).toBeUndefined()
        expect(claim).toHaveBeenCalledOnce()
      } else {
        vi.setSystemTime(new Date(2026, 11, 23, 0, 1))
        claim.mockImplementation(() => ok({ credit: 50 }))
        await triggerAutoCheckinDailyAlarmNow()
        expect(claim).toHaveBeenCalledTimes(2)
        expect(await history()).toMatchObject({
          status: "success",
          siteDay: "2026-12-23",
        })
      }
      expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual([])
    },
  )

  it("releases an unsent reservation when the calendar changes during the write", async () => {
    await prepareBatch()
    const reserve = autoCheckinStorage.reserveClaim.bind(autoCheckinStorage)
    vi.spyOn(autoCheckinStorage, "reserveClaim").mockImplementationOnce(
      async (claim) => {
        const result = await reserve(claim)
        vi.setSystemTime(new Date(2026, 11, 23, 0, 1))
        return result
      },
    )
    const claim = vi.fn(() => ok({ credit: 50 }))
    server.use(
      http.post(statusUrl, () => ok(status)),
      http.post(claimUrl, claim),
    )
    await manual()
    expect(claim).not.toHaveBeenCalled()
    expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual([])
    await manual()
    expect(claim).toHaveBeenCalledOnce()
  })

  it.each(["account", "global", "midnight"])(
    "stops a scheduled claim when %s changes during the second UID check",
    async (change) => {
      await prepareBatch()
      const claim = vi.fn(() => ok({ credit: 50 }))
      const read = vi.fn(() => ok(status))
      let changed = false
      server.use(
        http.post(statusUrl, read),
        http.get(identity, async () => {
          if (!changed && read.mock.calls.length) {
            changed = true
            if (change === "account") {
              await accountConfigStore.mutate((config) => {
                config.accounts[0]!.checkIn.automaticExecutionEnabled = false
                return { changed: true, result: undefined }
              })
            } else if (change === "global") {
              await setGlobal(false)
            } else {
              vi.setSystemTime(new Date(2026, 11, 23, 0, 1))
            }
          }
          return ok({ uid: "009", type: "personal" })
        }),
        http.post(claimUrl, claim),
      )
      await triggerAutoCheckinDailyAlarmNow()
      expect(changed).toBe(true)
      expect(claim).not.toHaveBeenCalled()
      expect(
        (await autoCheckinStorage.getStatus())?.pendingClaims ?? [],
      ).toEqual([])
      expect((await history())?.status).toBe("skipped")
      if (change === "global") {
        await manual()
        expect(claim).toHaveBeenCalledOnce()
      }
    },
  )

  it("keeps the lost claim bound to its original UID when a saved account is replaced", async () => {
    await prepareBatch()
    let uid = "009"
    const claim = vi.fn(() => HttpResponse.error())
    server.use(
      http.get(identity, () => ok({ uid, type: "personal" })),
      http.post(statusUrl, () => ok(status)),
      http.post(claimUrl, claim),
    )
    await manual()
    const original = await history()
    for (const next of ["010", "009"]) {
      vi.setSystemTime(Date.now() + 1000)
      uid = next
      await accountConfigStore.mutate((config) => {
        config.accounts[0]!.account_info.id = uid
        return { changed: true, result: undefined }
      })
      await manual()
      expect(claim).toHaveBeenCalledTimes(2)
    }
    expect((await history())?.executionReceiptId).toBe(
      original?.executionReceiptId,
    )
    expect((await autoCheckinStorage.getStatus())?.pendingClaims).toHaveLength(
      2,
    )
  })

  it("does not settle a lost claim with the next local day's checked status", async () => {
    await prepareBatch()
    let checked = false
    server.use(
      http.post(statusUrl, () => ok({ ...status, today_checked_in: checked })),
      http.post(claimUrl, () => {
        vi.setSystemTime(new Date(2026, 11, 23, 0, 1))
        checked = true
        return HttpResponse.error()
      }),
    )
    await manual()
    expect(await history()).toMatchObject({
      status: "uncertain",
      siteDay: "2026-12-22",
      retryable: false,
    })
    expect((await history())?.awards).toBeUndefined()
  })

  describe.each(["credited", "duplicate", "delayed"])(
    "undated %s receipt across midnight",
    (receipt) => {
      it.each([
        ["not_checked", "daily"],
        ["checked", "daily"],
        ["unknown", "daily"],
        ["not_checked", "manual"],
      ])(
        "keeps the receipt separate from the next day's %s readback on a %s run",
        async (nextDay, trigger) => {
          await prepareBatch()
          const runBatch =
            trigger === "manual" ? manual : triggerAutoCheckinDailyAlarmNow
          vi.setSystemTime(new Date(2026, 11, 22, 23, 59, 59))
          const read = vi
            .fn<() => Response>(() => ok(status))
            .mockImplementationOnce(() => ok(status))
            .mockImplementationOnce(() =>
              nextDay === "unknown"
                ? HttpResponse.error()
                : ok({ ...status, today_checked_in: nextDay === "checked" }),
            )
          const claim = vi
            .fn<() => Response>(() => ok({ credit: 50 }))
            .mockImplementationOnce(() => {
              vi.setSystemTime(new Date(2026, 11, 23, 0, 0, 2))
              if (receipt === "duplicate")
                return HttpResponse.json({ code: 1001 }, { status: 400 })
              return ok(
                receipt === "credited"
                  ? { credit: 75 }
                  : { credit_delayed: true },
              )
            })
          server.use(http.post(statusUrl, read), http.post(claimUrl, claim))
          await runBatch()
          const first = await history()
          expect(first).toMatchObject({
            status: receipt === "duplicate" ? "already_checked" : "success",
            siteDay: null,
          })
          if (receipt === "credited")
            expect(first?.awards).toMatchObject([{ amount: { value: "75" } }])
          else expect(first?.awards).toBeUndefined()
          if (receipt === "delayed")
            expect(first?.messageKey).toBe(
              "autoCheckin:providerFallback.creditDelayed",
            )
          expect(claim).toHaveBeenCalledOnce()
          expect(read).toHaveBeenCalledTimes(2)
          expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual(
            [],
          )
          const [saved] = await accountConfigStore.readAccounts()
          expect(
            saved!.checkIn.methodKnowledge.methods[method]?.status,
          ).toMatchObject(
            nextDay === "unknown"
              ? { outcome: "unknown" }
              : { outcome: "known", today: nextDay },
          )

          vi.setSystemTime(
            trigger === "manual"
              ? new Date(2026, 11, 23, 0, 1)
              : new Date(2026, 11, 23, 12),
          )
          await runBatch()
          if (nextDay === "checked") {
            expect(read).toHaveBeenCalledTimes(2)
            expect(claim).toHaveBeenCalledOnce()
            expect(await history()).toMatchObject({
              status: "skipped",
              reasonCode: "already_checked_today",
            })
          } else {
            expect(read).toHaveBeenCalledTimes(3)
            expect(claim).toHaveBeenCalledTimes(2)
            expect(await history()).toMatchObject({
              status: "success",
              siteDay: "2026-12-23",
              awards: [{ amount: { value: "50" } }],
            })
          }
        },
      )
    },
  )

  it("rechecks a closed activity on manual and daily runs, claiming only once it reopens", async () => {
    await prepareBatch()
    let active = false
    const read = vi.fn(() => ok({ ...status, active }))
    const claim = vi.fn(() => ok({ credit: 50 }))
    server.use(http.post(statusUrl, read), http.post(claimUrl, claim))
    await manual()
    expect(await history()).toMatchObject({
      status: "skipped",
      reasonCode: "method_disabled",
    })
    vi.setSystemTime(Date.now() + 1000)
    await triggerAutoCheckinDailyAlarmNow()
    expect(read).toHaveBeenCalledTimes(2)
    vi.setSystemTime(new Date(2026, 11, 23, 12))
    await manual()
    expect(read).toHaveBeenCalledTimes(3)
    expect(claim).not.toHaveBeenCalled()
    active = true
    vi.setSystemTime(Date.now() + 1000)
    await triggerAutoCheckinDailyAlarmNow()
    expect(await history()).toMatchObject({ status: "success" })
    expect(read).toHaveBeenCalledTimes(4)
    expect(claim).toHaveBeenCalledOnce()
  })

  it("discovers the domestic activity with a read-only Cookie POST even when the preview has credits", async () => {
    const seen: string[] = []
    server.use(
      http.post(statusUrl, async ({ request }) => {
        seen.push(await request.text())
        expect(request.headers.get("cookie")).toBe("session=browser-account")
        expect(request.headers.has("authorization")).toBe(false)
        return ok(status)
      }),
    )
    expect(
      autoCheckinMethodRegistry.getCandidates(
        SITE_TYPES.WORKBUDDY,
        "https://copilot.tencent.com",
      ),
    ).toEqual([])
    await expect(
      provider().detect!({ account, observedAt: 42 }),
    ).resolves.toMatchObject({
      detection: { outcome: "matched" },
      status: {
        outcome: "known",
        availability: "enabled",
        today: "not_checked",
      },
    })
    expect(seen).toEqual(["{}"])
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
  })

  it("claims once, records only the granted credits and short-circuits a same-day repeat", async () => {
    const submitted: string[] = []
    const read = vi.fn(() =>
      ok({ ...status, today_checked_in: submitted.length > 0 }),
    )
    server.use(
      http.post(statusUrl, read),
      http.post(claimUrl, async ({ request }) => {
        submitted.push(await request.text())
        expect(request.headers.get("cookie")).toBe("session=browser-account")
        return ok({ credit: 125, bonus_credit: 25, streak_days: 26 })
      }),
    )
    await expect(run()).resolves.toMatchObject({
      result: {
        status: "success",
        awards: [
          {
            amount: { status: "known", value: "125" },
            asset: { kind: "quota", id: "workbuddy-credits" },
            fulfillment: "credited",
          },
        ],
      },
    })
    expect(read).toHaveBeenCalledTimes(1)
    await expect(run()).resolves.toMatchObject({
      kind: "skipped",
      reason: "already_checked",
    })
    expect(submitted).toEqual(["{}"])
  })

  it.each([
    [{ active: false }, "disabled", undefined],
    [{ ...status, active: false }, "disabled", "not_checked"],
    [{ ...status, today_checked_in: true }, "enabled", "checked"],
  ] as const)(
    "reads explicit activity flags for %j",
    async (data, availability, today) => {
      server.use(http.post(statusUrl, () => ok(data)))
      await expect(
        provider().getStatus!({ account, observedAt: 42 }),
      ).resolves.toMatchObject({ availability, today })
    },
  )

  it.each([
    { active: false, today_checked_in: false },
    { active: true },
    { active: true, today_checked_in: "false" },
    { today_checked_in: false },
  ])("never claims a closed or inconclusive activity %j", async (data) => {
    const claim = vi.fn(() => ok({ credit: 1 }))
    server.use(
      http.post(statusUrl, () => ok(data)),
      http.post(claimUrl, claim),
    )
    await run()
    expect(claim).not.toHaveBeenCalled()
  })

  it.each([
    [{ ...status, today_checked_in: true }, "already_checked"],
    [{ active: false }, "failed"],
    [{ active: true }, "failed"],
    [status, "success"],
  ] as const)(
    "checks activity without a supplied status proof %j",
    async (data, expected) => {
      const claim = vi.fn(() => ok({ credit: 50 }))
      server.use(
        http.post(statusUrl, () => ok(data)),
        http.post(claimUrl, claim),
      )
      await expect(provider().checkIn(account, context)).resolves.toMatchObject(
        { status: expected },
      )
      expect(claim).toHaveBeenCalledTimes(expected === "success" ? 1 : 0)
    },
  )

  it("refuses a status request missing the expected personal UID before network access", async () => {
    await expect(
      provider().getStatus!({
        observedAt: Date.now(),
        request: {
          baseUrl: origin,
          auth: { authType: AuthTypeEnum.Cookie },
          directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
        },
      }),
    ).resolves.toMatchObject({
      outcome: "unknown",
      reason: "authentication_required",
    })
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("does not expose a non-string rejection message", async () => {
    server.use(
      http.post(statusUrl, () => ok(status)),
      http.post(claimUrl, () =>
        HttpResponse.json(
          { code: 400, msg: { detail: "private" } },
          { status: 400 },
        ),
      ),
    )
    const outcome = await run()
    expect(outcome).toMatchObject({
      result: { status: "failed", reasonCode: "upstream_rejected" },
    })
    expect(JSON.stringify(outcome)).not.toContain("private")
  })

  it.each([
    [400, 1001, "already_checked", undefined],
    [200, 1002, "failed", "upstream_rejected"],
    [200, 9999, "failed", "upstream_rejected"],
    [400, 1003, "failed", "method_disabled"],
    [401, 401, "failed", "authentication_required"],
    [403, 403, "failed", "upstream_rejected"],
    [400, 400, "failed", "upstream_rejected"],
  ] as const)(
    "distinguishes claim HTTP %i code %i",
    async (httpStatus, code, result, reason) => {
      const claim = vi.fn(() =>
        HttpResponse.json({ code, msg: "refused" }, { status: httpStatus }),
      )
      server.use(
        http.post(statusUrl, () => ok(status)),
        http.post(claimUrl, claim),
      )
      const outcome = await run()
      expect(outcome).toMatchObject({
        result: { status: result, ...(reason ? { reasonCode: reason } : {}) },
      })
      if (httpStatus === 401)
        expect(outcome).toHaveProperty(
          "result.messageKey",
          "messages:cookieTransport.sessionUnavailable",
        )
      expect(claim).toHaveBeenCalledTimes(1)
    },
  )

  it.each([
    [
      401,
      "authentication_required",
      "messages:cookieTransport.sessionUnavailable",
    ],
    [
      403,
      "upstream_rejected",
      "autoCheckin:providerFallback.checkinAppRequired",
    ],
  ] as const)(
    "explains an empty HTTP %i claim rejection and allows a same-day manual retry",
    async (httpStatus, reasonCode, messageKey) => {
      await prepareBatch()
      const claim = vi
        .fn<() => Response>(() => ok({ credit: 50 }))
        .mockImplementationOnce(
          () => new HttpResponse(null, { status: httpStatus }),
        )
      server.use(
        http.post(statusUrl, () => ok(status)),
        http.post(claimUrl, claim),
      )
      await manual()
      expect(await history()).toMatchObject({
        status: "failed",
        reasonCode,
        messageKey,
      })
      expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual([])
      expect(claim).toHaveBeenCalledOnce()
      vi.setSystemTime(Date.now() + 1000)
      await manual()
      expect(await history()).toMatchObject({ status: "success" })
      expect(claim).toHaveBeenCalledTimes(2)
    },
  )

  it.each([200, 500, 502])(
    "keeps an empty HTTP %i claim pending on a same-day repeat",
    async (httpStatus) => {
      await prepareBatch()
      const claim = vi.fn(() => new HttpResponse(null, { status: httpStatus }))
      server.use(
        http.post(statusUrl, () => ok(status)),
        http.post(claimUrl, claim),
      )
      await manual()
      const pending = await history()
      expect(pending).toMatchObject({ status: "uncertain", retryable: false })
      vi.setSystemTime(Date.now() + 1000)
      await manual()
      expect(await history()).toEqual(pending)
      expect(
        (await autoCheckinStorage.getStatus())?.pendingClaims,
      ).toHaveLength(1)
      expect(claim).toHaveBeenCalledOnce()
    },
  )

  it("reports deferred delivery without booking credits", async () => {
    server.use(
      http.post(statusUrl, () => ok(status)),
      http.post(claimUrl, () => ok({ credit: 100, credit_delayed: true })),
    )
    const outcome = await run()
    expect(outcome).toMatchObject({
      result: {
        status: "success",
        messageKey: "autoCheckin:providerFallback.creditDelayed",
      },
    })
    expect(outcome).not.toHaveProperty("result.awards")
  })

  it.each([true, false])(
    "only reconciles an ambiguous claim from readback (checked %s)",
    async (checked) => {
      const claim = vi.fn(() => ok({}))
      const read = vi.fn(() =>
        ok({
          ...status,
          today_checked_in: checked && claim.mock.calls.length > 0,
        }),
      )
      server.use(http.post(statusUrl, read), http.post(claimUrl, claim))
      const outcome = await run()
      expect(outcome).toMatchObject({
        result: {
          status: checked ? "already_checked" : "uncertain",
          retryable: false,
        },
      })
      expect(outcome).not.toHaveProperty("result.awards")
      expect(read).toHaveBeenCalledTimes(2)
      expect(claim).toHaveBeenCalledTimes(1)
    },
  )

  it("stops before billing on a changed personal identity", async () => {
    server.use(
      http.get(identity, () => ok({ uid: "different", type: "personal" })),
    )
    await expect(
      provider().detect!({ account, observedAt: 42 }),
    ).resolves.toMatchObject({
      outcome: "unknown",
      reason: "identity_mismatch",
    })
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it.each(["saved", "browser", "/v2", new URL(claimUrl).pathname])(
    "keeps verified session parts and URL-specific cookies through the claim (%s)",
    async (mode) => {
      const login = (await browser.cookies.getAll({}))[0]!
      const tail = { ...login, name: "session_2", value: "own" }
      vi.mocked(browser.cookies.getAll).mockResolvedValue([
        login,
        tail,
        { ...login, name: "feature", value: "wanted", path: "/v2" },
        ...(mode.startsWith("/")
          ? [{ ...tail, value: "other", path: mode }]
          : []),
      ])
      const saved = "session=saved; session_2=saved-tail"
      const verified =
        mode === "saved" ? saved : "session=browser-account; session_2=own"
      const billing = mode === "saved" ? saved : "feature=wanted; " + verified
      const requests: [string, string | null][] = []
      server.use(
        http.all(origin + "/*", ({ request }) => {
          requests.push([request.url, request.headers.get("cookie")])
          if (request.url === identity)
            return ok({ uid: "009", type: "personal" })
          if (request.url === statusUrl) return ok(status)
          return ok({ credit: 125 })
        }),
      )
      await executeSelectedCheckIn({
        account:
          mode === "saved"
            ? { ...account, cookieAuth: { sessionCookie: saved } }
            : account,
        globalAutomaticExecutionEnabled: true,
        context,
      })
      expect(requests).toEqual([
        [identity, verified],
        [statusUrl, billing],
        [identity, verified],
        [claimUrl, billing],
      ])
    },
  )

  it("stops before a claim when the verified split login is out of scope despite an identical first part", async () => {
    const login = (await browser.cookies.getAll({}))[0]!
    const tail = { ...login, name: "session_2" }
    const claim = vi.fn(() => ok({ credit: 125 }))
    server.use(
      http.post(statusUrl, () => {
        // The next operation must bind the claim to its own identity GET.
        vi.mocked(browser.cookies.getAll).mockResolvedValue([
          { ...login, path: "/console" },
          { ...tail, path: "/console", value: "own" },
          { ...login, path: "/v2" },
          { ...tail, path: "/v2", value: "other" },
        ])
        return ok(status)
      }),
      http.post(claimUrl, claim),
    )
    const result = await run()
    expect(result).toMatchObject({ result: { status: "failed" } })
    expect(claim).not.toHaveBeenCalled()
    expect(vi.mocked(globalThis.fetch).mock.calls.map(([url]) => url)).toEqual([
      identity,
      statusUrl,
      identity,
      identity,
    ])
  })

  it("rejects two split logins sharing the same first part at identity verification", async () => {
    const login = (await browser.cookies.getAll({}))[0]!
    const tail = { ...login, name: "session_2", value: "own" }
    vi.mocked(browser.cookies.getAll).mockResolvedValue([
      login,
      tail,
      { ...login, path: "/console" },
      { ...tail, path: "/console", value: "other" },
    ])
    await run()
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("keeps identical single-part logins usable across paths", async () => {
    const login = (await browser.cookies.getAll({}))[0]!
    vi.mocked(browser.cookies.getAll).mockResolvedValue([
      login,
      { ...login, path: "/v2" },
    ])
    const claim = vi.fn(() => ok({ credit: 125 }))
    server.use(
      http.post(statusUrl, () => ok(status)),
      http.post(claimUrl, claim),
    )
    await run()
    expect(claim).toHaveBeenCalledOnce()
  })

  it("rejects a Cookie switch between admission and submission", async () => {
    const claim = vi.fn(() => ok({ credit: 100 }))
    server.use(
      http.post(statusUrl, () => {
        server.use(
          http.get(identity, () => ok({ uid: "999", type: "personal" })),
        )
        return ok(status)
      }),
      http.post(claimUrl, claim),
    )
    await expect(run()).resolves.toMatchObject({ result: { status: "failed" } })
    expect(claim).not.toHaveBeenCalled()
  })

  it("reports login loss without any billing requests", async () => {
    server.use(
      http.get(identity, () => HttpResponse.redirect(origin + "/login", 302)),
    )
    await expect(
      provider().detect!({ account, observedAt: 42 }),
    ).resolves.toMatchObject({
      outcome: "unknown",
      reason: "authentication_required",
    })
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it("respects canceled discovery and missing login Cookies", async () => {
    await expect(
      provider().detect!({
        account,
        observedAt: 42,
        signal: AbortSignal.abort(),
      }),
    ).resolves.toMatchObject({ outcome: "unknown" })
    vi.mocked(browser.cookies.getAll).mockResolvedValue([])
    await expect(
      provider().detect!({ account, observedAt: 42 }),
    ).resolves.toMatchObject({
      outcome: "unknown",
      reason: "authentication_required",
    })
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it("does not replay a lost claim after a negative readback", async () => {
    const claim = vi.fn(() => HttpResponse.error())
    server.use(
      http.post(statusUrl, () => ok(status)),
      http.post(claimUrl, claim),
    )
    await expect(run()).resolves.toMatchObject({
      result: { status: "uncertain", retryable: false },
    })
    expect(claim).toHaveBeenCalledTimes(1)
  })

  it.each([
    [1001, "enabled", "checked"],
    [1003, "disabled", undefined],
  ] as const)(
    "reads business status %i without claiming",
    async (code, availability, today) => {
      server.use(
        http.post(statusUrl, () =>
          HttpResponse.json({ code }, { status: 400 }),
        ),
      )
      await expect(
        provider().getStatus!({ account, observedAt: 42 }),
      ).resolves.toMatchObject({
        outcome: "known",
        availability,
        ...(today ? { today } : {}),
      })
    },
  )

  it("only submits scheduled check-ins while the account allows automation", async () => {
    const claim = vi.fn(() => ok({ credit: 70 }))
    server.use(
      http.post(statusUrl, () => ok(status)),
      http.post(claimUrl, claim),
    )
    const scheduled = (enabled: boolean) =>
      executeSelectedCheckIn({
        account: {
          ...account,
          checkIn: { ...account.checkIn, automaticExecutionEnabled: enabled },
        },
        globalAutomaticExecutionEnabled: true,
        context: {
          ...context,
          protectionBypassExecution: automaticExecution(
            PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin,
            PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
          ),
        },
      })
    await expect(scheduled(false)).resolves.toMatchObject({ kind: "skipped" })
    expect(claim).not.toHaveBeenCalled()
    await expect(scheduled(true)).resolves.toMatchObject({
      result: { status: "success" },
    })
    expect(claim).toHaveBeenCalledTimes(1)
  })

  it.each([
    [401, "authentication_required"],
    [403, "permission_denied"],
    [504, "timeout"],
  ] as const)(
    "does not admit a claim after an activity HTTP %i",
    async (statusCode, reason) => {
      const claim = vi.fn(() => ok({ credit: 100 }))
      server.use(
        http.post(statusUrl, () =>
          HttpResponse.json({ code: statusCode }, { status: statusCode }),
        ),
        http.post(claimUrl, claim),
      )
      await expect(
        provider().detect!({ account, observedAt: 42 }),
      ).resolves.toMatchObject({
        outcome: "unknown",
        reason,
      })
      await run()
      expect(claim).not.toHaveBeenCalled()
    },
  )
})
