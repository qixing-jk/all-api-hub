import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"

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
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { buildAutoCheckinAccountSnapshot } from "~/services/checkin/autoCheckin/accountSnapshot"
import { executeAccountCheckin } from "~/services/checkin/autoCheckin/execution/accountExecution"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { getCheckInFeedbackStatusRoutes } from "~/services/checkin/autoCheckin/providers/feedbackRoutes"
import {
  getCheckInMethodNativePagePath,
  NON_REPEAT_SAFE_CHECKIN_METHOD_IDS,
} from "~/services/checkin/autoCheckin/providers/registry"
import {
  PROTECTION_BYPASS_AUTOMATIC_FEATURES,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { server } from "~~/tests/msw/server"
import {
  automaticExecution,
  userCommandExecution,
} from "~~/tests/services/protectionBypass/fixtures"
import { installCheckInPageFetch } from "~~/tests/test-utils/checkInPageFetch"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const methodId = AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn
const origin = "https://jarvisai.to"
const statusPath = "/perks/api/status"
const claimPath = "/perks/api/checkin"
const account = buildSiteAccount({
  site_url: origin,
  site_type: SITE_TYPES.SUB2API,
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
              observedAt: 100,
            },
          },
        },
      },
    },
  },
})
const profile = {
  user: { id: 1, banned: false },
  checkin: { done: false, today: "20261222", amount: 340 },
}
function fixture(
  body: object = profile,
  receipt: object = { amount: 16, streak: 3, capped: true, full: 340 },
  day = profile.checkin.today,
  status = 200,
  claimStatus = 200,
) {
  const calls: string[] = []
  let submitted = false
  server.use(
    http.all(origin + "/*", async ({ request }) => {
      const path = new URL(request.url).pathname
      calls.push(request.method + " " + path)
      if (request.headers.get("authorization") !== "Bearer test-token")
        return new HttpResponse(null, { status: 401 })
      if (path === statusPath)
        return HttpResponse.json(
          submitted
            ? {
                ...profile,
                checkin: { ...profile.checkin, today: day, done: true },
              }
            : body,
          { status },
        )
      if (
        path === claimPath &&
        request.method === "POST" &&
        !(await request.text())
      ) {
        submitted = claimStatus === 200
        return HttpResponse.json(receipt, { status: claimStatus })
      }
      return new HttpResponse(null, { status: 404 })
    }),
  )
  return calls
}
const detect = () =>
  autoCheckinMethodRegistry.resolveById(methodId)!.provider.detect!({
    account,
    observedAt: 123,
  })
const execute = (
  scheduled = false,
  admission?: Pick<
    Parameters<typeof executeSelectedCheckIn>[0],
    "revalidateAccount" | "isAutomaticExecutionEnabled"
  >,
) =>
  executeSelectedCheckIn({
    account,
    ...admission,
    globalAutomaticExecutionEnabled: true,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: scheduled
        ? automaticExecution(
            PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin,
            PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
          )
        : userCommandExecution(PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin),
    },
  })

describe("JarvisAI perks", () => {
  let pageFetch: ReturnType<typeof installCheckInPageFetch>
  beforeEach(() => {
    pageFetch = installCheckInPageFetch(origin)
  })
  it("limits the custom perks application and feedback to its Sub2API deployment", () => {
    const candidates = (url: string) =>
      autoCheckinMethodRegistry
        .getCandidates(SITE_TYPES.SUB2API, url)
        .map((entry) => entry.id)
    expect(candidates(origin)).toContain(methodId)
    expect(candidates(origin + ".example")).not.toContain(methodId)
    expect(
      autoCheckinMethodRegistry
        .getCandidates(SITE_TYPES.NEW_API, origin)
        .map((entry) => entry.id),
    ).not.toContain(methodId)
    expect(getCheckInMethodNativePagePath(methodId)).toBe("/perks/")
    expect(NON_REPEAT_SAFE_CHECKIN_METHOD_IDS.has(methodId)).toBe(true)
    expect(
      getCheckInFeedbackStatusRoutes(SITE_TYPES.SUB2API, origin).filter(
        (route) => route.path.startsWith("/perks/"),
      ),
    ).toEqual([{ path: statusPath }])
  })
  it("requires a usable console session and does not open a login on missing credentials", async () => {
    const calls = fixture()
    const provider = autoCheckinMethodRegistry.resolveById(methodId)!.provider
    const missing = {
      ...account,
      account_info: { ...account.account_info, access_token: "" },
    }
    expect(provider.getReadiness(missing)).toMatchObject({
      ready: false,
      reason: "credentials_missing",
    })
    expect(
      await provider.detect!({ account: missing, observedAt: 123 }),
    ).toMatchObject({ outcome: "unknown" })
    expect(calls).toEqual([])
  })

  it("keeps the disabled method in readiness before any check-in run", () => {
    const restricted = structuredClone(account)
    restricted.checkIn.methodKnowledge.methods[methodId]!.status = {
      outcome: "known",
      availability: "disabled",
      evidence: { source: "probe", observedAt: Date.now() },
    }
    expect(buildAutoCheckinAccountSnapshot(restricted, "Jarvis")).toMatchObject(
      {
        skipReason: "method_disabled",
        disabledMethodId: methodId,
      },
    )
  })

  it("uses the ordinary demo receipt in a scheduled run and shares concurrent execution", async () => {
    const calls = fixture(profile, { amount: 340, streak: 3 })
    const results = await Promise.all([execute(true), execute(true)])
    for (const outcome of results)
      expect(outcome).toMatchObject({
        kind: "executed",
        result: {
          status: "success",
          messageKey: "autoCheckin:providerFallback.checkinSuccessful",
          awards: [{ amount: { value: "340" } }],
        },
      })
    expect(calls.filter((call) => call === "POST " + claimPath)).toHaveLength(1)
    expect(pageFetch).toHaveBeenCalledTimes(1)
    expect(pageFetch.mock.calls[0]?.[0]).toMatchObject({
      task: { params: { fetchUrl: origin + claimPath } },
    })
  })
  it("requires fresh day evidence even when called without an execution session", async () => {
    const calls = fixture()
    const provider = autoCheckinMethodRegistry.resolveById(methodId)!.provider
    const context = {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    }
    expect(await provider.checkIn(account, context)).toMatchObject({
      status: "failed",
      reasonCode: "status_unavailable",
    })
    expect(calls).toEqual([])
    const statusProof = await provider.getStatus!({
      account,
      observedAt: Date.now(),
    })
    if (statusProof?.outcome !== "known")
      throw new Error("Expected a dated status")
    expect(
      await provider.checkIn(account, { ...context, statusProof }),
    ).toMatchObject({
      status: "success",
      awards: [{ amount: { value: "16" } }],
    })
    expect(calls).toEqual([
      "GET " + statusPath,
      "POST " + claimPath,
      "GET " + statusPath,
    ])
  })

  it.each(["global disabled", "account deleted"])(
    "does not submit when admission changes during page loading (%s)",
    async (change) => {
      const calls = fixture()
      let loading = false
      const dispatch = pageFetch.getMockImplementation()!
      pageFetch.mockImplementationOnce((...args) => {
        loading = true
        return dispatch(...args)
      })
      const outcome = await execute(true, {
        revalidateAccount: async () =>
          loading && change === "account deleted" ? null : account,
        isAutomaticExecutionEnabled: async () =>
          !(loading && change === "global disabled"),
      })
      expect(loading).toBe(true)
      expect(calls).not.toContain("POST " + claimPath)
      expect(outcome).toMatchObject({
        result: { status: "failed", reasonCode: "account_unavailable" },
      })
    },
  )

  it("detects by passive GET and uses the reported day without a timezone guess", async () => {
    const calls = fixture()
    expect(await detect()).toMatchObject({
      detection: { outcome: "matched" },
      status: {
        availability: "enabled",
        today: "not_checked",
        evidence: { periodKey: "2026-12-22" },
      },
    })
    expect(calls).toEqual(["GET " + statusPath])
  })
  it.each([
    { ...profile, user: { id: 1, banned: true } },
    { ...profile, checkin: { ...profile.checkin, done: true } },
  ])("skips a blocked or completed account %j", async (body) => {
    const calls = fixture(body)
    expect((await execute()).kind).toBe("skipped")
    expect(calls).toEqual(["GET " + statusPath])
  })
  it.each([
    { ...profile, user: { id: 2, banned: false } },
    { ...profile, user: { id: 1 } },
    { ...profile, checkin: { ...profile.checkin, done: "false" } },
    { ...profile, checkin: { ...profile.checkin, today: "20260230" } },
    { code: 0, data: profile },
    { ...profile, error: "failed" },
  ])("never submits on inconclusive status %j", async (body) => {
    const calls = fixture(body)
    expect(await detect()).toMatchObject({ outcome: "unknown" })
    await execute()
    expect(calls.every((call) => call === "GET " + statusPath)).toBe(true)
  })
  it("does not renew credentials when passive detection returns the native 401", async () => {
    const calls = fixture({ error: "请先登录" }, undefined, undefined, 401)
    expect(await detect()).toMatchObject({
      outcome: "unknown",
      reason: "authentication_required",
    })
    expect(calls).toEqual(["GET " + statusPath])
  })
  it("attributes only the actual credited amount, then reads back the server day", async () => {
    const calls = fixture()
    expect(await execute()).toMatchObject({
      kind: "executed",
      siteDay: "2026-12-22",
      result: {
        status: "success",
        grantDay: "2026-12-22",
        messageKey: "autoCheckin:providerJarvisAi.partial",
        awards: [{ amount: { value: "16" }, asset: { code: "USD" } }],
      },
    })
    expect(calls).toEqual([
      "GET " + statusPath,
      "POST " + claimPath,
      "GET " + statusPath,
    ])
  })
  it("reports an origin refusal after submission and reads back without retrying", async () => {
    const calls = fixture(profile, { error: "bad origin" }, undefined, 200, 403)
    expect(await execute()).toMatchObject({
      result: {
        status: "failed",
        reasonCode: "origin_rejected",
        retryable: false,
      },
      confirmation: { status: { today: "not_checked" } },
    })
    expect(calls).toEqual([
      "GET " + statusPath,
      "POST " + claimPath,
      "GET " + statusPath,
    ])
  })
  it("distinguishes an unavailable page from a failed admission read", async () => {
    const calls = fixture()
    pageFetch.mockResolvedValueOnce({
      success: false,
      code: API_ERROR_CODES.TEMP_WINDOW_DISABLED,
    })
    expect(await execute(true)).toMatchObject({
      result: { status: "failed", reasonCode: "checkin_page_unavailable" },
    })
    expect(calls).not.toContain("POST " + claimPath)
  })
  it("does not label an ambiguous submission as a skipped status read", async () => {
    fixture(profile, { error: "other" }, undefined, 200, 403)
    expect(await execute()).toMatchObject({
      result: { status: "failed", reasonCode: "checkin_unconfirmed" },
    })
  })
  it("keeps zero as a reported amount when no credit fits under the cap", async () => {
    fixture(profile, { amount: 0, capped: true, streak: 3 })
    expect(await execute()).toMatchObject({
      result: {
        status: "success",
        messageKey: "autoCheckin:providerJarvisAi.capped",
        awards: [{ amount: { value: "0" } }],
      },
    })
  })
  it.each([
    { error: "rejected" },
    { amount: -1, streak: 3 },
    { streak: 3 },
    { amount: 4 },
    { amount: 9, streak: 3, error: "failed" },
  ])(
    "reconciles an unrecognized receipt without inventing a grant %j",
    async (receipt) => {
      const calls = fixture(profile, receipt)
      const outcome = await execute()
      expect(outcome).toMatchObject({
        kind: "executed",
        result: { status: "success" },
      })
      if (outcome.kind === "executed")
        expect(outcome.result.awards ?? []).toHaveLength(0)
      expect(calls).toEqual([
        "GET " + statusPath,
        "POST " + claimPath,
        "GET " + statusPath,
      ])
    },
  )
  it("keeps a valid grant when the final calendar cannot be read", async () => {
    const receivedAt = Date.parse("2026-12-22T10:00:00Z")
    const attemptedAt = receivedAt + 5000
    const clock = vi.spyOn(Date, "now").mockReturnValue(receivedAt - 1000)
    onTestFinished(() => clock.mockRestore())
    const calls = fixture(profile, { amount: 340, streak: 3 }, "invalid")
    server.use(
      http.post(origin + claimPath, () => {
        clock.mockReturnValue(receivedAt)
      }),
      http.get(origin + statusPath, () => {
        if (calls.includes("POST " + claimPath))
          clock.mockReturnValue(attemptedAt)
      }),
    )
    const execution = await execute()
    expect(execution).toMatchObject({
      kind: "executed",
      result: {
        status: "success",
        grantDay: null,
        awards: [{ amount: { value: "340" } }],
      },
      confirmation: {
        kind: "observed",
        status: {
          outcome: "unknown",
          reason: "source_unavailable",
          attemptedAt,
          lastKnown: {
            today: "checked",
            evidence: { source: "execution", observedAt: receivedAt },
          },
        },
      },
    })
    expect(execution).not.toHaveProperty(
      "confirmation.status.lastKnown.evidence.periodKey",
    )
    expect(calls.at(-1)).toBe("GET " + statusPath)
  })
  it("keeps a grant undated across a reset while saving the new checked day", async () => {
    const calls = fixture(profile, { amount: 17, streak: 4 }, "20261223")
    const saved = { ...account, configVersion: CURRENT_CONFIG_VERSION }
    await accountConfigStore.mutate((config) => {
      config.accounts = [saved]
      return { changed: true, result: undefined }
    })
    const { result } = await executeAccountCheckin(
      saved,
      saved.site_name,
      TEMP_WINDOW_REQUEST_SOURCES.Background,
      userCommandExecution(PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin),
    )
    expect(result).toMatchObject({
      status: "success",
      siteDay: null,
      awards: [{ amount: { value: "17" } }],
    })
    const updated = await accountQueries.getAccountById(saved.id)
    expect(
      updated?.checkIn.methodKnowledge.methods[methodId]?.status,
    ).toMatchObject({
      today: "checked",
      evidence: { periodKey: "2026-12-23" },
    })
    expect(calls).toEqual([
      "GET " + statusPath,
      "POST " + claimPath,
      "GET " + statusPath,
    ])
  })
  it("does not confirm a lost receipt from a different server day", async () => {
    fixture(profile, {}, "20261223")
    expect(await execute()).toMatchObject({
      kind: "executed",
      result: { status: "uncertain" },
    })
  })
})
