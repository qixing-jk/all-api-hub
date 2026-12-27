import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountMutations } from "~/services/accounts/accountStorage/accountMutations"
import { accountRefresh } from "~/services/accounts/accountStorage/accountRefresh"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import * as limiter from "~/services/apiTransport/siteRequestLimiter"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { isCheckInMethodStatusCurrent } from "~/services/checkin/autoCheckin/domain"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { getCheckInFeedbackStatusRoutes } from "~/services/checkin/autoCheckin/providers/feedbackRoutes"
import {
  getAutoCheckinCandidateMethodIds,
  NON_REPEAT_SAFE_CHECKIN_METHOD_IDS,
} from "~/services/checkin/autoCheckin/providers/registry"
import {
  retryAutoCheckinAccount,
  runAutoCheckinNow,
  verifyAutoCheckinAccountStatus,
} from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { createKeyedTaskQueue } from "~/services/core/keyedTaskQueue"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { isolateWebLocks } from "~~/tests/test-utils/webLocks"

const origin = "https://zdxjl.com"
const methodId = "zdxjl:daily-checkin"
const account = buildSiteAccount({
  site_type: SITE_TYPES.SUB2API,
  site_url: origin,
})
const selectedAccount = (id: string) =>
  buildSiteAccount({
    ...account,
    id,
    configVersion: CURRENT_CONFIG_VERSION,
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: "manual", methodId },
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
const fetchMock = vi.fn<typeof fetch>()
const command = () => ({
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
})

describe("Zdxjl discovery and execution", () => {
  beforeEach(() => {
    isolateWebLocks()
    vi.spyOn(limiter, "withSiteApiRequestLease").mockImplementation(
      async (_key, start) => start().result,
    )
    vi.stubGlobal("fetch", fetchMock.mockReset())
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("lets a queued entry check in after a definitive rejection", async () => {
    let submissions = 0
    fetchMock.mockImplementation(async (_, init) => {
      if (init?.method === "GET")
        return Response.json({ checked_in_today: false })
      submissions++
      return submissions === 1
        ? Response.json({ code: 403 }, { status: 403 })
        : Response.json({ amount: 1 })
    })
    const run = (id: string) =>
      executeSelectedCheckIn({
        account: selectedAccount(id),
        globalAutomaticExecutionEnabled: true,
        context: command(),
      })
    const [first, second] = await Promise.all([run("owner"), run("duplicate")])
    expect(first).toMatchObject({
      result: { status: "failed", reasonCode: "permission_denied" },
    })
    expect(second).toMatchObject({ result: { status: "success" } })
    expect(submissions).toBe(2)
  })

  it.each([true, false])(
    "does not replay an unconfirmed submission through a duplicate saved entry (overlap=%s)",
    async (overlap) => {
      fetchMock.mockImplementation(async (_, init) => {
        if (init?.method === "POST") throw new TypeError("Response lost")
        return Response.json({ checked_in_today: false })
      })
      const run = (id: string) =>
        executeSelectedCheckIn({
          account: selectedAccount(id),
          globalAutomaticExecutionEnabled: true,
          context: command(),
        })
      const [first, other] = overlap
        ? await Promise.all([run("owner"), run("duplicate")])
        : [await run("owner"), await run("duplicate")]
      expect(first).toMatchObject({ result: { status: "uncertain" } })
      expect(
        fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
      ).toHaveLength(1)
      expect(other).toMatchObject({
        kind: "skipped",
        reason: "status_unavailable",
      })
      expect(
        (await autoCheckinStorage.getStatus())?.pendingClaims,
      ).toMatchObject([{ accountId: "owner" }])
    },
  )

  it("checks the site again after a duplicate saved entry finishes even when selection changes in the queue", async () => {
    let checked = false
    fetchMock.mockImplementation(async (_, init) => {
      if (init?.method === "GET")
        return Response.json({ checked_in_today: checked })
      checked = true
      return Response.json({ already_checked_in: false, amount: 1 })
    })
    const run = (id: string) =>
      executeSelectedCheckIn({
        account: buildSiteAccount({
          ...selectedAccount(id),
          checkIn: {
            automaticExecutionEnabled: true,
            selection: { mode: "automatic" },
            methodKnowledge: { methods: {} },
          },
        }),
        batchQueue: createKeyedTaskQueue(),
        revalidateAccount: async () => selectedAccount(id),
        globalAutomaticExecutionEnabled: true,
        context: command(),
      })
    await Promise.all([run("original"), run("duplicate")])
    const methods = fetchMock.mock.calls.map(([, init]) => init?.method)
    expect(methods.slice(0, 3)).toEqual(["GET", "POST", "GET"])
    expect(methods.filter((method) => method === "POST")).toHaveLength(1)
  })

  describe("activity receipts at local midnight", () => {
    const tomorrow = new Date(2026, 11, 27, 0, 0, 1)
    const state = (checked: boolean) =>
      Response.json({ checked_in_today: checked })
    const run = () =>
      runAutoCheckinNow({
        protectionBypassExecution: command().protectionBypassExecution,
      })
    const methods = () => fetchMock.mock.calls.map(([, init]) => init?.method)
    const history = async () =>
      (await autoCheckinStorage.getStatus())?.perAccount?.[account.id]
    const verify = () =>
      verifyAutoCheckinAccountStatus(
        account.id,
        userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.VerifyCheckinStatus,
        ),
      )
    const startInUtc = () => {
      const options = Intl.DateTimeFormat().resolvedOptions()
      const zone = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
      zone.mockReturnValue({ ...options, timeZone: "UTC" })
      vi.setSystemTime(new Date("2026-12-26T23:00:00Z"))
      return (timeZone: string) =>
        zone.mockReturnValue({ ...options, timeZone })
    }

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 11, 26, 23, 59, 59))
      vi.spyOn(accountRefresh, "refreshAccount").mockResolvedValue(null)
      await accountConfigStore.mutate((config) => {
        config.accounts = [selectedAccount(account.id)]
        return { changed: true, result: undefined }
      })
      fetchMock.mockResolvedValueOnce(state(false))
    })

    const replaceUser = () =>
      accountConfigStore.mutate((config) => {
        config.accounts[0]!.account_info.id = "another-user"
        return { changed: true, result: undefined }
      })

    it.each(
      ["batch", "retry"].flatMap((mode) =>
        ["GET", "POST"].map((phase) => ({ mode, phase })),
      ),
    )(
      "does not recreate a deleted account's history after a $mode $phase",
      async ({ mode, phase }) => {
        if (phase === "GET") fetchMock.mockReset()
        fetchMock.mockImplementationOnce(async () => {
          await accountMutations.deleteAccount(account.id)
          await autoCheckinStorage.pruneStatusForAccountIds([account.id])
          return phase === "GET" ? state(false) : Response.json({ amount: 1 })
        })
        if (mode === "batch") await run()
        else
          await expect(
            retryAutoCheckinAccount(
              account.id,
              TEMP_WINDOW_REQUEST_SOURCES.Background,
              userCommandExecution(
                PROTECTION_BYPASS_USER_COMMANDS.RetryCheckinAccount,
              ),
            ),
          ).resolves.toMatchObject({
            success: true,
            result: { status: phase === "GET" ? "skipped" : "success" },
          })
        expect(methods()).toEqual(phase === "GET" ? ["GET"] : ["GET", "POST"])
        expect(await accountConfigStore.readAccounts()).toEqual([])
        expect(accountRefresh.refreshAccount).not.toHaveBeenCalled()
        const status = await autoCheckinStorage.getStatus()
        expect(status?.perAccount?.[account.id]).toBeUndefined()
        expect(status?.accountsSnapshot ?? []).toEqual([])
        expect(status?.summary?.successCount ?? 0).toBe(0)
      },
    )

    it.each([true, false])(
      "settles a newer reservation separately from an older confirmed receipt (checked=%s)",
      async (checked) => {
        fetchMock
          .mockRejectedValueOnce(new TypeError("Response lost"))
          .mockResolvedValueOnce(state(false))
        await run()
        const pending = await history()
        expect(pending?.status).toBe("uncertain")
        const earlier = {
          accountId: account.id,
          accountName: account.site_name,
          status: "success" as const,
          methodId,
          executionReceiptId: "earlier",
          timestamp: Date.now() - 86400000,
          siteDay: "2026-12-25",
        }
        await autoCheckinStorage.updateStatus(() => ({
          patch: { perAccount: { [account.id]: earlier } },
        }))
        vi.setSystemTime(Date.now() + 100)
        fetchMock.mockResolvedValueOnce(state(checked))
        await expect(verify()).resolves.toMatchObject({ success: true })
        expect(await history()).toEqual(earlier)
        expect(
          (await autoCheckinStorage.getStatus())?.pendingClaims,
        ).toHaveLength(checked ? 0 : 1)
        expect(methods()).toEqual(["GET", "POST", "GET", "GET"])
      },
    )

    it("keeps the confirmed receipt if the locked account snapshot is unavailable", async () => {
      fetchMock.mockImplementationOnce(async () => {
        const config = await accountConfigStore.read()
        vi.spyOn(accountConfigStore, "readOrDefault").mockResolvedValue({
          ...config,
          accounts: [],
        })
        return Response.json({ amount: 1 })
      })
      await run()
      expect(methods()).toEqual(["GET", "POST"])
      expect(await history()).toMatchObject({ status: "success" })
    })

    it("does not publish a receipt under a replacement user", async () => {
      fetchMock.mockImplementationOnce(async () => {
        await replaceUser()
        return Response.json({ amount: 1 })
      })
      await run()
      expect(methods()).toEqual(["GET", "POST"])
      expect(await history()).toMatchObject({
        status: "skipped",
        reasonCode: "account_unavailable",
      })
      expect(accountRefresh.refreshAccount).not.toHaveBeenCalled()
    })

    it("rejects verification if the entry changes users between saving the observation and publishing history", async () => {
      await autoCheckinStorage.updateStatus(() => ({
        patch: { perAccount: {} },
      }))
      const save =
        accountCheckInState.prepareAccountForSelectedCheckIn.bind(
          accountCheckInState,
        )
      vi.spyOn(
        accountCheckInState,
        "prepareAccountForSelectedCheckIn",
      ).mockImplementationOnce(async (...args) => {
        const saved = await save(...args)
        await replaceUser()
        return saved
      })
      fetchMock.mockReset().mockResolvedValueOnce(state(true))
      await expect(verify()).resolves.toMatchObject({
        success: false,
        outcome: "not_saved",
      })
      expect(methods()).toEqual(["GET"])
      expect(await history()).toBeUndefined()
    })

    it.each(
      [403, 404, 405].flatMap((status) => [
        { status, checked: false, html: false },
        { status, checked: true, html: false },
        { status, checked: false, html: true },
      ]),
    )(
      "reconciles an unrecognized HTTP $status from status (checked=$checked, html=$html)",
      async ({ status, checked, html }) => {
        fetchMock
          .mockResolvedValueOnce(
            html
              ? new Response("<html>Error</html>", {
                  status,
                  headers: { "Content-Type": "text/html" },
                })
              : Response.json({}, { status }),
          )
          .mockResolvedValueOnce(state(checked))
        await run()
        expect(methods()).toEqual(["GET", "POST", "GET"])
        expect(await history()).toMatchObject(
          checked
            ? { status: "already_checked" }
            : { status: "uncertain", retryable: false },
        )
        expect(
          (await autoCheckinStorage.getStatus())?.pendingClaims,
        ).toHaveLength(checked ? 0 : 1)
      },
    )

    it("reserves and dates a receipt in the timezone of the admission GET", async () => {
      const travel = startInUtc()
      fetchMock
        .mockReset()
        .mockImplementationOnce(async () => {
          travel("Asia/Shanghai")
          return state(false)
        })
        .mockResolvedValueOnce(Response.json({ amount: 1 }))
      await run()
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain("timezone=UTC")
      expect(methods()).toEqual(["GET", "POST"])
      expect(await history()).toMatchObject({
        status: "success",
        siteDay: "2026-12-26",
        resetTimeZone: "UTC",
      })
    })

    it.each(["America/Los_Angeles", "Asia/Shanghai"])(
      "verifies a missing receipt in the original day after travel to %s",
      async (zone) => {
        const travel = startInUtc()
        fetchMock
          .mockRejectedValueOnce(new TypeError("Response lost"))
          .mockResolvedValueOnce(state(false))
        await run()
        const first = await history()
        const east = zone === "Asia/Shanghai"
        travel(zone)
        vi.setSystemTime(
          new Date(east ? "2026-12-26T23:30:00Z" : "2026-12-27T01:00:00Z"),
        )
        fetchMock.mockResolvedValueOnce(state(true))
        await expect(verify()).resolves.toMatchObject({
          verifiedStatus: "checked",
        })
        if (east) {
          expect(await history()).toMatchObject({
            status: "already_checked",
            siteDay: "2026-12-26",
            resetTimeZone: "UTC",
          })
        } else expect(await history()).toEqual(first)
        expect(
          (await autoCheckinStorage.getStatus())?.pendingClaims,
        ).toHaveLength(east ? 0 : 1)
      },
    )

    it("does not resubmit an unresolved attempt after travel advances the device date", async () => {
      const travel = startInUtc()
      fetchMock
        .mockRejectedValueOnce(new TypeError("Response lost"))
        .mockResolvedValueOnce(state(false))
      await run()
      const first = await history()
      travel("Asia/Shanghai")
      vi.setSystemTime(Date.now() + 1000)
      fetchMock.mockImplementation(async () => state(false))
      await run()
      expect(methods().filter((method) => method === "POST")).toHaveLength(1)
      expect(await history()).toEqual(first)
    })

    it.each([false, true])(
      "preserves a confirmed receipt on later verification (crossed midnight=%s)",
      async (late) => {
        fetchMock
          .mockImplementationOnce(async () => {
            if (late) vi.setSystemTime(tomorrow)
            return Response.json({ amount: 1 })
          })
          .mockImplementation(async () => state(late))
        await run()
        const original = await history()
        expect(original).toMatchObject({
          status: "success",
          siteDay: late ? null : "2026-12-26",
        })
        vi.setSystemTime(Date.now() + 100)
        await expect(verify()).resolves.toMatchObject({
          verifiedStatus: late ? "checked" : "not_checked",
        })
        expect(await history()).toEqual(original)
      },
    )

    it("keeps today's message for a duplicate received before midnight", async () => {
      fetchMock.mockResolvedValueOnce(
        Response.json({ already_checked_in: true }),
      )
      await run()
      expect(await history()).toMatchObject({
        status: "already_checked",
        siteDay: "2026-12-26",
        messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
      })
    })

    describe.each(["success", "already_checked"])("%s", (status) => {
      it.each(["checked", "not_checked", "unknown"])(
        "preserves the undated receipt separately from tomorrow's %s status",
        async (next) => {
          fetchMock
            .mockImplementationOnce(async () => {
              vi.setSystemTime(tomorrow)
              return Response.json({
                already_checked_in: status === "already_checked",
                amount: 1,
              })
            })
            .mockResolvedValueOnce(
              next === "unknown"
                ? Response.json({})
                : state(next === "checked"),
            )
          await run()
          expect(methods()).toEqual(["GET", "POST", "GET"])
          expect(await history()).toMatchObject({
            status,
            siteDay: null,
            messageKey:
              status === "already_checked"
                ? "autoCheckin:execution.status.alreadyChecked"
                : "autoCheckin:providerFallback.checkinSuccessful",
          })
          expect((await autoCheckinStorage.getStatus())?.pendingClaims).toEqual(
            [],
          )
          const [saved] = await accountConfigStore.readAccounts()
          const observed =
            saved?.checkIn.methodKnowledge.methods[methodId]?.status
          // An unreadable GET may leave yesterday's probe in storage.
          expect(isCheckInMethodStatusCurrent(methodId, observed)).toBe(
            next !== "unknown",
          )
          if (next !== "unknown")
            expect(observed).toMatchObject({ today: next })
          vi.setSystemTime(tomorrow.getTime() + 60000)
          fetchMock
            .mockResolvedValueOnce(state(false))
            .mockResolvedValueOnce(Response.json({ amount: 1 }))
          await run()
          if (next === "checked") {
            expect(methods()).toHaveLength(3)
            expect(await history()).toMatchObject({
              status: "skipped",
              reasonCode: "already_checked_today",
            })
          } else {
            expect(methods().slice(3)).toEqual(["GET", "POST"])
            expect(await history()).toMatchObject({
              status: "success",
              siteDay: "2026-12-27",
            })
          }
        },
      )
    })

    it.each(["immediate", "explicit", "same day"])(
      "only settles a missing receipt from the attempted day (%s)",
      async (mode) => {
        fetchMock
          .mockImplementationOnce(async () => {
            if (mode === "immediate") vi.setSystemTime(tomorrow)
            throw new TypeError("Response lost")
          })
          .mockResolvedValueOnce(state(mode === "immediate"))
        await run()
        expect(methods()).toEqual(["GET", "POST", "GET"])
        const result = await history()
        expect(result).toMatchObject({
          status: "uncertain",
          retryable: false,
          siteDay: "2026-12-26",
        })
        const pending = (await autoCheckinStorage.getStatus())?.pendingClaims
        expect(pending).toMatchObject([
          {
            methodId,
            siteDay: "2026-12-26",
            executionReceiptId: result?.executionReceiptId,
          },
        ])
        if (mode !== "immediate") {
          vi.setSystemTime(mode === "same day" ? Date.now() + 500 : tomorrow)
          fetchMock.mockResolvedValueOnce(state(true))
          await expect(verify()).resolves.toMatchObject({
            success: true,
            verifiedStatus: "checked",
          })
          expect(methods()).toEqual(["GET", "POST", "GET", "GET"])
          if (mode === "same day") {
            expect(await history()).toMatchObject({
              status: "already_checked",
              siteDay: "2026-12-26",
            })
            expect(
              (await autoCheckinStorage.getStatus())?.pendingClaims,
            ).toEqual([])
          } else {
            expect(await history()).toEqual(result)
            expect(
              (await autoCheckinStorage.getStatus())?.pendingClaims,
            ).toEqual(pending)
          }
        }
        const [saved] = await accountConfigStore.readAccounts()
        expect(
          saved?.checkIn.methodKnowledge.methods[methodId]?.status,
        ).toMatchObject({ today: "checked" })
      },
    )
  })

  it("scopes discovery to the exact HTTPS deployment and forbids queued retries", () => {
    expect(
      getAutoCheckinCandidateMethodIds(
        SITE_TYPES.SUB2API,
        origin + "/activity",
      ),
    ).toContain(methodId)
    for (const url of [
      undefined,
      "http://zdxjl.com",
      origin + ":8080",
      origin + ".example",
      "https://www.zdxjl.com",
    ])
      expect(
        getAutoCheckinCandidateMethodIds(SITE_TYPES.SUB2API, url),
      ).not.toContain(methodId)
    expect(
      getAutoCheckinCandidateMethodIds(SITE_TYPES.UNKNOWN, origin),
    ).not.toContain(methodId)
    expect(NON_REPEAT_SAFE_CHECKIN_METHOD_IDS.has(methodId)).toBe(true)
  })

  it("only offers the read route to feedback on this deployment", () => {
    const routes = (url: string) =>
      getCheckInFeedbackStatusRoutes(SITE_TYPES.SUB2API, url).filter(
        ({ path }) => path.startsWith("/api/v1/activity/"),
      )
    expect(routes(origin)).toEqual([
      {
        path:
          "/api/v1/activity/state?timezone=" +
          encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone),
      },
    ])
    expect(routes("https://other.example")).toEqual([])
  })

  it.each(["abort", "timeout"])(
    "bounds %s even when the server ignores cancellation",
    async (mode) => {
      const controller = new AbortController()
      fetchMock.mockImplementation(() => new Promise(() => {}))
      const discovery = discoverCheckInMethods({
        account,
        config: account.checkIn,
        methodIds: [methodId],
        signal: controller.signal,
        perAdapterTimeoutMs: 30,
      })
      if (mode === "abort") controller.abort()
      const result = await discovery
      expect(result.detections[methodId]?.outcome).toBe("unknown")
      expect(result.config.selection.methodId).toBeUndefined()
    },
  )

  it.each([404, 405])(
    "detects a missing GET route (HTTP %s)",
    async (status) => {
      fetchMock.mockResolvedValueOnce(Response.json({}, { status }))
      const result = await discoverCheckInMethods({
        account,
        config: account.checkIn,
        methodIds: [methodId],
      })
      expect(result.detections[methodId]?.outcome).toBe("unsupported")
    },
  )

  it("bounds a stalled status read without a caller deadline and never submits", async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(
            () => resolve(Response.json({ checked_in_today: true })),
            30_000,
          )
        }),
    )
    const run = executeSelectedCheckIn({
      account: selectedAccount("stalled"),
      globalAutomaticExecutionEnabled: true,
      context: command(),
    })
    await vi.advanceTimersByTimeAsync(14_999)
    const signal = fetchMock.mock.calls[0]?.[1]?.signal
    expect(signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(signal?.aborted).toBe(true)
    expect(await run).toMatchObject({ kind: "blocked" })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual([
      "GET",
    ])
  })

  it("keeps an explicit missing-route rejection definitive", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ checked_in_today: false }))
      .mockResolvedValueOnce(
        Response.json({ code: 404, message: "Not found" }, { status: 404 }),
      )
      .mockResolvedValueOnce(Response.json({ checked_in_today: false }))
    const result = await executeSelectedCheckIn({
      account: selectedAccount("unsupported"),
      globalAutomaticExecutionEnabled: true,
      context: command(),
    })
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "failed", reasonCode: "method_unsupported" },
    })
    expect(fetchMock.mock.calls.map(([, init]) => init?.method)).toEqual([
      "GET",
      "POST",
      "GET",
    ])
    expect((await autoCheckinStorage.getStatus())?.pendingClaims).toHaveLength(
      0,
    )
  })

  it.each([true, false])(
    "only reconciles a lost receipt from positive readback (checked=%s)",
    async (checked) => {
      fetchMock
        .mockResolvedValueOnce(Response.json({ checked_in_today: false }))
        .mockRejectedValueOnce(new TypeError("Response lost"))
        .mockResolvedValueOnce(Response.json({ checked_in_today: checked }))
      const result = await executeSelectedCheckIn({
        account: selectedAccount("lost-" + String(checked)),
        globalAutomaticExecutionEnabled: true,
        context: command(),
      })
      expect(
        fetchMock.mock.calls.map(([, options]) => options?.method),
      ).toEqual(["GET", "POST", "GET"])
      expect(result).toMatchObject({
        kind: "executed",
        result: {
          status: checked ? "already_checked" : "uncertain",
          retryable: false,
        },
      })
      expect(result).not.toHaveProperty("result.awards")
    },
  )
})
