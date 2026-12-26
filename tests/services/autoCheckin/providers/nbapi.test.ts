import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import {
  getStaticAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { getCheckInSiteAttribution } from "~/services/checkin/autoCheckin/domain"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { getCheckInFeedbackStatusRoutes } from "~/services/checkin/autoCheckin/providers/feedbackRoutes"
import { nbapiProvider } from "~/services/checkin/autoCheckin/providers/nbapi"
import {
  AUTO_CHECKIN_METHOD_DEFINITIONS,
  getAutoCheckinCandidateMethodIds,
} from "~/services/checkin/autoCheckin/providers/registry"
import {
  PROTECTION_BYPASS_AUTOMATIC_FEATURES,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import type { CheckInMethodId } from "~/types/checkIn"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { server } from "~~/tests/msw/server"
import {
  automaticExecution,
  userCommandExecution,
} from "~~/tests/services/protectionBypass/fixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const nb = AUTO_CHECKIN_METHOD_IDS.NbapiDailyCheckIn
const ai = AUTO_CHECKIN_METHOD_IDS.AiRouterDailyCheckIn
const wx = AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn
const family = SITE_TYPES.SUB2API
const origin = "https://nbapi.moyuhut.top"
const aiOrigin = "https://ai-router.dev"
const wxOrigin = "https://api.wuxiankeneng.top"
const path = "/api/v1/user/daily-checkin"
const dated = () =>
  path +
  "?timezone=" +
  encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)
const shared: CheckInMethodId[] = [nb, ai, wx]

// Synthetic fixtures derived from the public page. No live response is implied.
const status = (checked_in = false) => ({
  checked_in,
  balance: 42,
  min_reward: 5,
  max_reward: 20,
  ...(checked_in ? { reward: 11 } : {}),
  next_reset_at: new Date(
    (Math.floor((Date.now() + 28800000) / 86400000) + 1) * 86400000 - 28800000,
  ).toISOString(),
})
const envelope = (data: unknown) =>
  HttpResponse.json({ code: 0, message: "ok", data })

function scenario(initial: unknown) {
  const account = buildSiteAccount({
    site_url: origin,
    site_type: family,
    checkIn: buildCheckInConfig({
      automaticExecutionEnabled: true,
      selection: { mode: "automatic", methodId: nb },
      methodKnowledge: {
        methods: {
          [nb]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: Date.now() },
            },
          },
        },
      },
    }),
  })
  const calls: {
    method: string
    url: string
    ui: string | null
  }[] = []
  server.use(
    http.all("*", ({ request }) => {
      const url = new URL(request.url)
      calls.push({
        method: request.method,
        url: request.url,
        ui: request.headers.get("X-User-UI-Request"),
      })
      if (request.method === "GET" && url.pathname === path) {
        return initial instanceof Response ? initial.clone() : envelope(initial)
      }
      return new HttpResponse(null, { status: 404 })
    }),
  )
  const run = (scheduled = false) =>
    executeSelectedCheckIn({
      account,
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
  const inspect = (config = buildCheckInConfig()) =>
    discoverCheckInMethods({ account, config, methodIds: shared })
  return { account, calls, run, inspect }
}

describe("same status path, independent Sub2API protocols", () => {
  it.each([
    [origin, [nb]],
    [aiOrigin, [ai]],
    [wxOrigin, [wx]],
    ["https://other.example", []],
    [origin + ".example", []],
    [origin + ":8443", []],
    ["http://nbapi.moyuhut.top", []],
  ] as const)("scopes both registries and feedback for %s", (url, expected) => {
    expect(
      getAutoCheckinCandidateMethodIds(family, url).filter((id) =>
        shared.includes(id),
      ),
    ).toEqual(expected)
    expect(
      autoCheckinMethodRegistry
        .getCandidates(family, url)
        .map(({ id }) => id)
        .filter((id) => shared.includes(id)),
    ).toEqual(expected)
    const routes = getCheckInFeedbackStatusRoutes(family, url)
      .map((r) => r.path)
      .filter((p) => p.startsWith(path))
    expect(routes).toEqual(expected.length ? [dated()] : [])
  })
})

describe("NBAPI discovery and admission", () => {
  it("preserves a custom page and otherwise opens /checkin before selection", () => {
    const target = { siteType: family, baseUrl: origin }
    expect(
      getStaticAccountSiteRouteUrl(
        { ...target, checkIn: buildCheckInConfig({ nativePagePath: "/mine" }) },
        SITE_ROUTE_KINDS.CheckIn,
      ),
    ).toBe(origin + "/mine")
    expect(getStaticAccountSiteRouteUrl(target, SITE_ROUTE_KINDS.CheckIn)).toBe(
      origin + "/checkin",
    )
  })
  it("declares a readback method with a native destination", () => {
    expect(AUTO_CHECKIN_METHOD_DEFINITIONS[nb]).toMatchObject({
      nativePagePath: "/checkin",
      supportsStatusReadback: true,
    })
  })
  it("uses the Shanghai day independently of the request timezone", () => {
    const midnight = Date.parse("2026-12-27T00:00:00+08:00")
    expect(
      [midnight - 1, midnight].map(
        (t) => getCheckInSiteAttribution(nb, t).siteDay,
      ),
    ).toEqual(["2026-12-26", "2026-12-27"])
  })
  it.each([false, true])(
    "reads checked_in=%s without opting an account in",
    async (checked) => {
      const { inspect, calls } = scenario(status(checked))
      const { config, statuses, detections } = await inspect()
      expect(calls).toMatchObject([
        { method: "GET", url: origin + dated(), ui: "1" },
      ])
      expect(detections[nb]?.outcome).toBe("matched")
      expect(statuses?.[nb]).toMatchObject({
        outcome: "known",
        availability: "enabled",
        today: checked ? "checked" : "not_checked",
      })
      expect(config).toMatchObject({
        automaticExecutionEnabled: false,
        selection: { mode: "automatic", methodId: nb },
      })
    },
  )
  it("selects NBAPI on full discovery when the other paths return 404", async () => {
    const { account, calls } = scenario(status())
    const config = buildCheckInConfig({ automaticExecutionEnabled: true })
    account.checkIn = config
    const discovery = await discoverCheckInMethods({ account, config })
    expect(calls.filter((c) => c.url.startsWith(origin + path))).toMatchObject([
      { method: "GET", url: origin + dated() },
    ])
    expect(discovery.config).toMatchObject({
      automaticExecutionEnabled: true,
      selection: { mode: "automatic", methodId: nb },
    })
  })
  it("keeps an explicit selection and automatic intent during rediscovery", async () => {
    const { inspect, calls } = scenario(status())
    const selection = {
      mode: "manual" as const,
      methodId: AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn,
    }
    const { config } = await inspect(
      buildCheckInConfig({ automaticExecutionEnabled: true, selection }),
    )
    expect(calls).toMatchObject([{ method: "GET", url: origin + dated() }])
    expect(config).toMatchObject({ automaticExecutionEnabled: true, selection })
  })
  it("does not send a discovery request without authentication", async () => {
    const { account, inspect, calls } = scenario(status())
    account.account_info.access_token = ""
    const { detections } = await inspect()
    expect(calls).toEqual([])
    expect(detections[nb]?.outcome).toBe("unknown")
  })
  it.each([401, 403, 404])(
    "distinguishes HTTP %i during discovery",
    async (code) => {
      const { inspect, calls } = scenario(
        HttpResponse.json({ message: "error" }, { status: code }),
      )
      const { detections } = await inspect()
      expect(detections[nb]).toMatchObject(
        code === 404
          ? { outcome: "unsupported" }
          : {
              outcome: "unknown",
              reason:
                code === 401 ? "authentication_required" : "permission_denied",
            },
      )
      expect(calls).toMatchObject([{ method: "GET", url: origin + dated() }])
    },
  )
  it("skips an already checked day before submission", async () => {
    const { run, calls } = scenario(status(true))
    expect(await run()).toMatchObject({
      kind: "skipped",
      reason: "already_checked",
    })
    expect(calls).toMatchObject([{ method: "GET", url: origin + dated() }])
  })
  it("leaves malformed statuses unresolved and never reports a claim", async () => {
    const { inspect, run, calls } = scenario({ checked_in: "false" })
    expect((await inspect()).detections[nb]?.outcome).toBe("unknown")
    expect((await run()).kind).not.toBe("executed")
    expect(calls.every((call) => call.method === "GET")).toBe(true)
  })
})

const shanghaiDay = () =>
  getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai")
const claimUrl = origin + path + "/claim"

const memberStatus = (checked: boolean) => ({
  checked_in: checked,
  balance: checked ? 23 : 10,
  reward: checked ? 13 : null,
  checkin_date: checked ? shanghaiDay() : null,
  next_reset_at: new Date(
    Date.parse(shanghaiDay() + "T00:00:00+08:00") + 86_400_000,
  ).toISOString(),
  min_reward: 5,
  max_reward: 20,
})

const claimReceipt = (overrides: Record<string, unknown> = {}) => ({
  claimed: true,
  already_checked_in: false,
  reward: 13,
  balance: 23,
  checked_in_at: new Date().toISOString(),
  next_reset_at: memberStatus(true).next_reset_at,
  min_reward: 5,
  max_reward: 20,
  ...overrides,
})

function claimScenario({
  status = (checked: boolean) => memberStatus(checked),
  receipt = () => claimReceipt(),
  claimResponse,
  readbackFailure,
}: {
  status?: (checked: boolean) => unknown
  receipt?: () => unknown
  claimResponse?: () => Response
  readbackFailure?: () => Response
} = {}) {
  const account = buildSiteAccount({
    site_url: origin,
    site_type: family,
    checkIn: buildCheckInConfig({
      automaticExecutionEnabled: true,
      selection: { mode: "automatic", methodId: nb },
      methodKnowledge: {
        methods: {
          [nb]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: Date.now() },
            },
          },
        },
      },
    }),
  })
  const calls: {
    method: string
    url: string
    ui: string | null
    auth: string | null
    body: string
  }[] = []
  let claims = 0
  let checked = false
  let readbackCount = 0
  server.use(
    http.all("*", async ({ request }) => {
      const url = new URL(request.url)
      calls.push({
        method: request.method,
        url: request.url,
        ui: request.headers.get("X-User-UI-Request"),
        auth: request.headers.get("authorization"),
        body: request.method === "POST" ? await request.text() : "",
      })
      if (request.method === "GET" && url.pathname === path) {
        if (claims > 0) {
          readbackCount++
          if (readbackFailure && readbackCount === 1) return readbackFailure()
        }
        return envelope(status(checked))
      }
      if (request.method === "POST" && url.pathname === path + "/claim") {
        claims++
        if (claimResponse) return claimResponse()
        checked = true
        return envelope(receipt())
      }
      return new HttpResponse(null, { status: 404 })
    }),
  )
  const run = (scheduled = false) =>
    executeSelectedCheckIn({
      account,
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
  return {
    account,
    calls,
    claims: () => claims,
    run,
  }
}

describe("NBAPI check-in execution", () => {
  it("requires admission before claiming even when called directly", async () => {
    const { account, calls } = claimScenario()
    const context = {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    }
    await expect(
      nbapiProvider.checkIn(account, context),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "status_unavailable",
    })
    expect(calls).toEqual([])
    await expect(
      nbapiProvider.checkIn(account, {
        ...context,
        statusProof: {
          outcome: "known",
          availability: "enabled",
          today: "not_checked",
          evidence: { source: "probe", observedAt: Date.now() },
        },
      }),
    ).resolves.toMatchObject({ status: "success" })
    expect(calls.map((call) => call.method)).toEqual(["POST", "GET"])
  })

  it.each([true, false])(
    "confirms an undated receipt without inventing a day (claimed %s)",
    async (claimed) => {
      const { run, claims } = claimScenario({
        status: (checked) => ({
          ...memberStatus(checked),
          checkin_date: undefined,
        }),
        receipt: () =>
          claimReceipt({
            claimed,
            already_checked_in: !claimed,
            checked_in_at: undefined,
          }),
      })
      expect(await run()).toMatchObject({
        kind: "executed",
        result: { status: claimed ? "success" : "already_checked" },
      })
      expect(claims()).toBe(1)
    },
  )

  it.each([true, false])(
    "submits the native claim once with the saved access token and reads back (scheduled=%s)",
    async (scheduled) => {
      const { run, calls, claims } = claimScenario()
      const attempt = await run(scheduled)
      expect(attempt).toMatchObject({
        kind: "executed",
        retryable: false,
        result: {
          status: "success",
          grantDay: shanghaiDay(),
          awards: [
            {
              asset: { kind: "currency", code: "USD" },
              amount: { status: "known", value: "13" },
              target: "wallet",
              fulfillment: "credited",
            },
          ],
        },
      })
      expect(claims()).toBe(1)
      expect(calls).toEqual([
        {
          method: "GET",
          url: origin + dated(),
          ui: "1",
          auth: "Bearer test-token",
          body: "",
        },
        {
          method: "POST",
          url: claimUrl,
          ui: "1",
          auth: "Bearer test-token",
          body: "",
        },
        {
          method: "GET",
          url: origin + dated(),
          ui: "1",
          auth: "Bearer test-token",
          body: "",
        },
      ])
    },
  )

  it("reports a duplicate claim receipt as already checked without a new award", async () => {
    const { run, calls, claims } = claimScenario({
      receipt: () => claimReceipt({ claimed: false, already_checked_in: true }),
    })
    const attempt = await run()
    expect(attempt).toMatchObject({
      kind: "executed",
      result: { status: "already_checked" },
    })
    if (attempt.kind === "executed")
      expect(attempt.result.awards ?? []).toEqual([])
    expect(claims()).toBe(1)
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET ${origin + dated()}`,
      `POST ${claimUrl}`,
      `GET ${origin + dated()}`,
    ])
  })

  it.each([
    [0, "0"],
    ["13.5", "13.5"],
    [13, "13"],
    [undefined, undefined],
    [-1, undefined],
    ["invalid", undefined],
    ["9".repeat(257), undefined],
  ])(
    "keeps only an authoritative reward amount (%j -> %j)",
    async (reward, expected) => {
      const { run } = claimScenario({
        receipt: () => claimReceipt({ reward }),
      })
      const attempt = await run()
      expect(attempt).toMatchObject({
        kind: "executed",
        result: { status: "success" },
      })
      if (attempt.kind !== "executed") return
      if (expected === undefined)
        expect(attempt.result.awards ?? []).toEqual([])
      else
        expect(attempt.result.awards).toMatchObject([
          { amount: { status: "known", value: expected } },
        ])
    },
  )

  it("maps a rejected claim token to authentication required without replaying", async () => {
    const { run, claims } = claimScenario({
      claimResponse: () =>
        HttpResponse.json(
          { code: "INVALID_TOKEN", message: "Invalid token" },
          { status: 401 },
        ),
    })
    const attempt = await run()
    expect(attempt).toMatchObject({
      kind: "executed",
      result: {
        status: "failed",
        reasonCode: "authentication_required",
        retryable: false,
      },
    })
    expect(claims()).toBe(1)
  })

  it("does not retry a dispatched claim after a lost response and an unchecked status", async () => {
    const { run, claims, calls } = claimScenario({
      claimResponse: () => HttpResponse.error(),
    })
    const attempt = await run(true)
    expect(attempt).toMatchObject({
      kind: "executed",
      retryable: false,
      result: { status: "uncertain", reasonCode: "mutation_outcome_unknown" },
    })
    expect(claims()).toBe(1)
    expect(calls.map((call) => call.method)).toEqual(["GET", "POST", "GET"])
  })

  it("dates an untimed grant at receipt before a later verification", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    try {
      const receivedAt = Date.parse("2026-12-27T23:59:57+08:00")
      vi.setSystemTime(receivedAt)
      const { run } = claimScenario({
        receipt: () => claimReceipt({ checked_in_at: undefined }),
        status: (checked) => {
          if (checked) vi.setSystemTime(receivedAt + 2000)
          return memberStatus(checked)
        },
      })
      expect(await run()).toMatchObject({
        kind: "executed",
        completedAt: receivedAt,
        result: { status: "success", grantDay: "2026-12-27" },
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("does not queue another claim when the receipt cannot be confirmed", async () => {
    const { run, calls, claims } = claimScenario({
      status: () => memberStatus(false),
    })
    const attempt = await run(true)
    expect(attempt).toMatchObject({
      kind: "executed",
      retryable: false,
      result: { status: "uncertain", reasonCode: "mutation_outcome_unknown" },
    })
    if (attempt.kind === "executed")
      expect(attempt.result.awards ?? []).toEqual([])
    expect(claims()).toBe(1)
    expect(calls.map((call) => call.method)).toEqual([
      "GET",
      "POST",
      "GET",
      "GET",
    ])
  })

  it.each([
    { code: 401, claimed: true, expected: "success" },
    { code: 404, claimed: true, expected: "success" },
    { code: 405, claimed: false, expected: "already_checked" },
    { code: 500, claimed: true, expected: "success" },
    { code: 500, claimed: false, expected: "already_checked" },
  ])(
    "preserves the $expected receipt when the first readback returns $code",
    async ({ code, claimed, expected }) => {
      const { run, calls, claims } = claimScenario({
        receipt: () => claimReceipt({ claimed, already_checked_in: !claimed }),
        status: (checked) => ({
          ...memberStatus(checked),
          reward: checked ? 7 : null,
        }),
        readbackFailure: () =>
          HttpResponse.json({ code, message: "temporary" }, { status: code }),
      })
      const attempt = await run()
      expect(claims()).toBe(1)
      expect(calls.map((call) => call.method)).toEqual([
        "GET",
        "POST",
        "GET",
        "GET",
      ])
      expect(attempt).toMatchObject({
        kind: "executed",
        retryable: false,
        result: {
          status: expected,
          reconciliation: "checked",
          messageKey: claimed
            ? "autoCheckin:providerFallback.checkinSuccessful"
            : "autoCheckin:providerFallback.alreadyCheckedToday",
        },
      })
      if (attempt.kind !== "executed") return
      if (claimed)
        expect(attempt.result.awards).toMatchObject([
          {
            asset: { kind: "currency", code: "USD" },
            amount: { status: "known", value: "13" },
            target: "wallet",
            fulfillment: "credited",
          },
        ])
      else expect(attempt.result.awards ?? []).toEqual([])
    },
  )

  it.each([200, 500])(
    "does not credit a receipt from a later Shanghai day's status (first GET %i)",
    async (code) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      try {
        vi.setSystemTime(new Date("2026-12-27T23:59:59+08:00"))
        const { run, claims } = claimScenario({
          receipt: () =>
            claimReceipt({
              checked_in_at:
                code === 200 ? undefined : new Date().toISOString(),
            }),
          readbackFailure: () => {
            vi.setSystemTime(new Date("2026-12-28T00:00:01+08:00"))
            return code === 200
              ? envelope(memberStatus(true))
              : new HttpResponse(null, { status: 500 })
          },
        })
        const attempt = await run()
        expect(claims()).toBe(1)
        expect(attempt).toMatchObject({
          kind: "executed",
          result: { status: "uncertain" },
          confirmation: { kind: "observed", status: { today: "checked" } },
        })
        if (attempt.kind === "executed")
          expect(attempt.result.awards ?? []).toEqual([])
      } finally {
        vi.useRealTimers()
      }
    },
  )
})
