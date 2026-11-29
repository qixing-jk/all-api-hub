import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { hubwayProvider } from "~/services/checkin/autoCheckin/providers/hubway"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { isolateWebLocks } from "~~/tests/test-utils/webLocks"

const origin = "https://hubway-fixture.example"
const now = new Date("2026-11-29T04:00:00Z").getTime()
const methodId = "hubway:daily-checkin"
const overview = () => ({
  today: "2026-11-29",
  sandbox: false,
  visibility: "all",
  portal: {
    version: 1,
    rules: {
      version: 20,
      enabled: true,
      daily: 50,
      visit: 0,
      milestones: [{ days: 7, cents: 500 }],
    },
  },
  state: {
    version: 1,
    scenario: "empty",
    checkins: [] as { date: string; source: string }[],
    grants: [] as { id: string; date: string; kind: string; cents: number }[],
  },
})

function createAccount() {
  const account = buildSiteAccount({
    site_url: origin,
    site_type: SITE_TYPES.SUB2API,
  })
  account.account_info.access_token = "fixture-token"
  account.checkIn = buildCheckInConfig({
    automaticExecutionEnabled: true,
    selection: { mode: "automatic", methodId },
    methodKnowledge: {
      methods: {
        [methodId]: {
          detection: {
            outcome: "matched",
            evidence: { source: "probe", observedAt: now },
          },
        },
      },
    },
  })
  return account
}

const execute = () =>
  executeSelectedCheckIn({
    account: createAccount(),
    globalAutomaticExecutionEnabled: true,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })

function serveOverview(data: unknown) {
  server.use(
    http.get(`${origin}/api/v1/checkins/overview`, () =>
      HttpResponse.json({ code: 0, message: "success", data }),
    ),
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
beforeEach(() => vi.spyOn(Date, "now").mockReturnValue(now))

describe("HUBWAY check-in over HTTP", () => {
  it("discovers the native overview on another Sub2API origin using only GETs", async () => {
    vi.spyOn(Date, "now").mockReturnValue(now)
    const requests: string[] = []
    server.use(
      http.all(`${origin}/*`, ({ request }) => {
        const path = new URL(request.url).pathname
        requests.push(`${request.method} ${path}`)
        if (path === "/api/v1/checkins/overview") {
          expect(request.headers.get("authorization")).toBe(
            "Bearer fixture-token",
          )
          return HttpResponse.json({
            code: 0,
            message: "success",
            data: overview(),
          })
        }
        return new HttpResponse("404 page not found", { status: 404 })
      }),
    )
    const account = createAccount()
    const result = await discoverCheckInMethods({
      account,
      config: buildCheckInConfig(),
    })

    expect(result.decision).toEqual({
      outcome: "resolved",
      methodId: "hubway:daily-checkin",
    })
    expect(requests).toContain("GET /api/v1/checkins/overview")
    expect(requests.every((request) => request.startsWith("GET "))).toBe(true)
  })

  it("keeps a checked day eligible until its web visit and due milestone grants are collected", async () => {
    vi.spyOn(Date, "now").mockReturnValue(now)
    const data = overview()
    data.state.checkins = [23, 24, 25, 26, 27, 28, 29].map((day) => ({
      date: `2026-11-${day}`,
      source: "qq",
    }))
    data.state.grants = [
      { id: "daily:2026-11-29", date: data.today, kind: "daily", cents: 50 },
    ]
    serveOverview(data)
    const read = () =>
      hubwayProvider.getStatus!({ account: createAccount(), observedAt: now })
    await expect(read()).resolves.toMatchObject({
      availability: "enabled",
      today: "not_checked",
    })
    data.state.grants.push({
      id: "visit:2026-11-29",
      date: data.today,
      kind: "visit",
      cents: 0,
    })
    await expect(read()).resolves.toMatchObject({ today: "not_checked" })
    data.state.grants.push({
      id: "milestone:2026-11:7",
      date: data.today,
      kind: "milestone",
      cents: 500,
    })
    await expect(read()).resolves.toMatchObject({ today: "checked" })
  })

  it.each(["sandbox", "paused", "disabled"])(
    "does not admit a %s overview for real rewards",
    async (state) => {
      vi.spyOn(Date, "now").mockReturnValue(now)
      const data = overview()
      if (state === "sandbox") data.sandbox = true
      if (state === "paused") data.state.scenario = "paused"
      if (state === "disabled") data.portal.rules.enabled = false
      serveOverview(data)
      await expect(
        hubwayProvider.getStatus!({
          account: createAccount(),
          observedAt: now,
        }),
      ).resolves.toMatchObject({ availability: "disabled" })
    },
  )

  it.each([
    [
      "stale server day",
      (data: ReturnType<typeof overview>) => {
        data.today = "2026-11-28"
      },
    ],
    [
      "malformed day",
      (data: ReturnType<typeof overview>) => {
        data.today = "2026-11-32"
      },
    ],
    [
      "missing sandbox flag",
      (data: ReturnType<typeof overview>) => {
        delete (data as Partial<typeof data>).sandbox
      },
    ],
    [
      "invalid grant",
      (data: ReturnType<typeof overview>) => {
        data.state.grants.push({
          id: "visit:2026-11-29",
          date: data.today,
          kind: "visit",
          cents: -1,
        })
      },
    ],
    [
      "invalid milestone",
      (data: ReturnType<typeof overview>) => {
        data.portal.rules.milestones = [{ days: 0, cents: 500 }]
      },
    ],
    [
      "invalid check-in day",
      (data: ReturnType<typeof overview>) => {
        data.state.checkins.push({ date: "invalid", source: "web" })
      },
    ],
  ])(
    "keeps %s inconclusive rather than permitting a claim",
    async (_name, mutate) => {
      vi.spyOn(Date, "now").mockReturnValue(now)
      const data = overview()
      mutate(data)
      serveOverview(data)
      await expect(
        hubwayProvider.detect!({ account: createAccount(), observedAt: now }),
      ).resolves.toMatchObject({
        outcome: "unknown",
        reason: "invalid_response",
      })
    },
  )

  it("retries a previous-day overview when the read crosses Beijing midnight", async () => {
    const clock = vi.mocked(Date.now)
    const beforeReset = Date.parse("2026-11-29T15:59:59Z")
    const afterReset = Date.parse("2026-11-29T16:00:01Z")
    clock.mockReturnValue(beforeReset)
    let reads = 0
    server.use(
      http.get(`${origin}/api/v1/checkins/overview`, () => {
        reads++
        if (reads === 1) {
          clock.mockReturnValue(afterReset)
          const stale = overview()
          stale.today = "2026-11-29"
          return HttpResponse.json({
            code: 0,
            message: "success",
            data: stale,
          })
        }
        return HttpResponse.json({
          code: 0,
          message: "success",
          data: { ...overview(), today: "2026-11-30" },
        })
      }),
    )

    await expect(
      hubwayProvider.getStatus!({ account: createAccount(), observedAt: now }),
    ).resolves.toMatchObject({
      availability: "enabled",
      today: "not_checked",
    })
    expect(reads).toBe(2)
  })

  it("rejects a wrong-day overview when the read stays on one Beijing day", async () => {
    const data = overview()
    data.today = "2026-11-28"
    serveOverview(data)

    await expect(
      hubwayProvider.detect!({ account: createAccount(), observedAt: now }),
    ).resolves.toMatchObject({
      outcome: "unknown",
      reason: "invalid_response",
    })
  })

  it.each(["selected execution", "expired admission"])(
    "uses the new day's completion when %s reads across Beijing midnight",
    async (entryPoint) => {
      const clock = vi.mocked(Date.now)
      clock.mockReturnValue(Date.parse("2026-11-29T15:59:59Z"))
      const requests: string[] = []
      server.use(
        http.all(`${origin}/*`, ({ request }) => {
          requests.push(`${request.method} ${new URL(request.url).pathname}`)
          const data = overview()
          clock.mockReturnValue(Date.parse("2026-11-29T16:00:01Z"))
          if (requests.length > 1) {
            data.today = "2026-11-30"
            data.state.checkins.push({ date: data.today, source: "web" })
            data.state.grants = ["daily", "visit"].map((kind) => ({
              id: `${kind}:${data.today}`,
              date: data.today,
              kind,
              cents: kind === "daily" ? 50 : 0,
            }))
          }
          return HttpResponse.json({ code: 0, message: "success", data })
        }),
      )

      if (entryPoint === "selected execution") {
        await expect(execute()).resolves.toMatchObject({
          kind: "skipped",
          reason: "already_checked",
        })
      } else {
        await expect(
          hubwayProvider.checkIn(createAccount(), {
            tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
            protectionBypassExecution: userCommandExecution(
              PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
            ),
            statusProof: {
              outcome: "known",
              availability: "enabled",
              today: "not_checked",
              evidence: {
                source: "probe",
                observedAt: Date.parse("2026-11-28T15:59:59Z"),
              },
            },
          }),
        ).resolves.toMatchObject({ status: "already_checked" })
      }
      expect(requests).toEqual(Array(2).fill("GET /api/v1/checkins/overview"))
    },
  )

  it.each([undefined, null, 7, "", "   ", "paused "])(
    "keeps a scenario of %j inconclusive and blocks selected execution",
    async (scenario) => {
      const data = overview()
      serveOverview({ ...data, state: { ...data.state, scenario } })
      const claim = vi.fn(() => HttpResponse.json({ code: 0, data: {} }))
      server.use(http.post(`${origin}/api/v1/checkins/claim`, claim))

      const detection = await hubwayProvider.detect!({
        account: createAccount(),
        observedAt: now,
      })
      await execute()

      expect.soft(detection).toMatchObject({
        outcome: "unknown",
        reason: "invalid_response",
      })
      expect(claim).not.toHaveBeenCalled()
    },
  )

  it("claims once with the native empty JSON body and reports receipt cents as USD", async () => {
    vi.spyOn(Date, "now").mockReturnValue(now)
    serveOverview(overview())
    let claims = 0
    server.use(
      http.post(`${origin}/api/v1/checkins/claim`, async ({ request }) => {
        claims++
        expect(await request.json()).toEqual({})
        expect(request.headers.get("authorization")).toBe(
          "Bearer fixture-token",
        )
        return HttpResponse.json({
          code: 0,
          message: "success",
          data: {
            alreadyClaimed: false,
            sandbox: false,
            awardedCents: 575,
          },
        })
      }),
    )
    await expect(execute()).resolves.toMatchObject({
      kind: "executed",
      result: {
        status: "success",
        awards: [
          {
            asset: { kind: "currency", code: "USD" },
            amount: { status: "known", value: "5.75" },
          },
        ],
      },
    })
    expect(claims).toBe(1)
  })

  it.each([0, undefined, -1, 1.5, "50"])(
    "preserves zero and leaves invalid or missing receipt amount %s unknown",
    async (awardedCents) => {
      serveOverview(overview())
      server.use(
        http.post(`${origin}/api/v1/checkins/claim`, () =>
          HttpResponse.json({
            code: 0,
            message: "success",
            data: { alreadyClaimed: false, sandbox: false, awardedCents },
          }),
        ),
      )
      const outcome = await execute()
      expect(outcome).toMatchObject({
        kind: "executed",
        result: { status: "success" },
      })
      if (outcome.kind !== "executed") throw new Error("expected execution")
      if (awardedCents === 0)
        expect(outcome.result.awards).toMatchObject([
          { amount: { status: "known", value: "0" } },
        ])
      else expect(outcome.result.awards ?? []).toEqual([])
    },
  )

  it("does not count a duplicate receipt as a new award", async () => {
    serveOverview(overview())
    server.use(
      http.post(`${origin}/api/v1/checkins/claim`, () =>
        HttpResponse.json({
          code: 0,
          message: "success",
          data: { alreadyClaimed: true, sandbox: false, awardedCents: 50 },
        }),
      ),
    )
    const outcome = await execute()
    expect(outcome).toMatchObject({
      kind: "executed",
      result: { status: "already_checked" },
    })
    if (outcome.kind === "executed")
      expect(outcome.result.awards ?? []).toEqual([])
  })

  it.each([401, 403, 429, 500])(
    "keeps HTTP %s inconclusive without attempting authentication or a claim",
    async (status) => {
      const requests: string[] = []
      server.use(
        http.all(`${origin}/*`, ({ request }) => {
          requests.push(`${request.method} ${new URL(request.url).pathname}`)
          return HttpResponse.json(
            { code: "ERROR", message: "Unavailable" },
            { status },
          )
        }),
      )
      await expect(
        hubwayProvider.detect!({ account: createAccount(), observedAt: now }),
      ).resolves.toMatchObject({ outcome: "unknown" })
      expect(requests).toEqual(["GET /api/v1/checkins/overview"])
    },
  )

  it("does not claim when paused or credentials are missing", async () => {
    const requests: string[] = []
    server.use(
      http.all(`${origin}/*`, ({ request }) => {
        requests.push(request.method)
        const data = overview()
        data.portal.rules.enabled = false
        return HttpResponse.json({ code: 0, message: "success", data })
      }),
    )
    expect(await execute()).toMatchObject({ kind: "skipped" })
    const account = createAccount()
    account.account_info.access_token = ""
    expect(hubwayProvider.getReadiness?.(account)).toMatchObject({
      ready: false,
    })
    expect(requests).toEqual(["GET"])
  })

  it.each(["sandbox", "malformed", "lost"])(
    "reads status after a %s claim response without replaying it",
    async (failure) => {
      const data = overview()
      let claims = 0
      serveOverview(data)
      server.use(
        http.post(`${origin}/api/v1/checkins/claim`, () => {
          claims++
          if (failure === "lost") return HttpResponse.error()
          return HttpResponse.json({
            code: 0,
            message: "success",
            data:
              failure === "sandbox"
                ? { sandbox: true, alreadyClaimed: false, awardedCents: 50 }
                : {},
          })
        }),
      )
      const outcome = await execute()
      expect(outcome).toMatchObject({
        kind: "executed",
        result: { status: "failed" },
      })
      expect(claims).toBe(1)
      if (outcome.kind === "executed")
        expect(outcome.result.awards ?? []).toEqual([])
    },
  )

  it("rechecks a proof that expired at Beijing midnight before submitting", async () => {
    const data = overview()
    data.state.checkins = [{ date: data.today, source: "web" }]
    data.state.grants = [
      { id: `daily:${data.today}`, date: data.today, kind: "daily", cents: 50 },
      { id: `visit:${data.today}`, date: data.today, kind: "visit", cents: 0 },
    ]
    serveOverview(data)
    let claims = 0
    server.use(
      http.post(`${origin}/api/v1/checkins/claim`, () => {
        claims++
        return HttpResponse.json({
          code: 0,
          message: "success",
          data: { alreadyClaimed: false, sandbox: false, awardedCents: 50 },
        })
      }),
    )
    const result = await hubwayProvider.checkIn(createAccount(), {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
      statusProof: {
        outcome: "known",
        availability: "enabled",
        today: "not_checked",
        evidence: {
          source: "probe",
          observedAt: Date.parse("2026-11-28T15:59:59Z"),
        },
      },
    })
    expect(result.status).toBe("already_checked")
    expect(claims).toBe(0)
  })

  it("skips execution when the status proof is unavailable", async () => {
    const result = await hubwayProvider.checkIn(createAccount(), {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    })

    expect(result.status).toBe("failed")
  })

  it("blocks a recovered claim when the account is disabled before mutation", async () => {
    serveOverview(overview())
    let revalidationCalls = 0
    const result = await hubwayProvider.checkIn(createAccount(), {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
      beforeRecoveredMutation: async () => {
        revalidationCalls++
        return revalidationCalls === 1
      },
      statusProof: {
        outcome: "known",
        availability: "enabled",
        today: "not_checked",
        evidence: {
          source: "probe",
          observedAt: Date.parse("2026-11-28T15:59:59Z"),
        },
      },
    })

    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "account_unavailable",
    })
  })

  it("blocks a recovered claim when its refreshed status expires before mutation", async () => {
    serveOverview(overview())
    const clock = vi.mocked(Date.now)
    const beforeReset = Date.parse("2026-11-29T15:59:59Z")
    const afterReset = Date.parse("2026-11-29T16:00:01Z")
    clock.mockReturnValue(beforeReset)
    let revalidationCalls = 0
    const result = await hubwayProvider.checkIn(createAccount(), {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
      beforeRecoveredMutation: async () => {
        revalidationCalls++
        if (revalidationCalls === 2) clock.mockReturnValue(afterReset)
        return true
      },
      statusProof: {
        outcome: "known",
        availability: "enabled",
        today: "not_checked",
        evidence: {
          source: "probe",
          observedAt: Date.parse("2026-11-28T15:59:59Z"),
        },
      },
    })

    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "status_unavailable",
    })
  })

  it.each([
    { proof: "current", crossesReset: true, claims: 0 },
    { proof: "refreshed", crossesReset: true, claims: 0 },
    { proof: "refreshed", crossesReset: false, claims: 1 },
  ])(
    "dispatches $claims queued claims for $proof admission (crosses reset: $crossesReset)",
    async ({ proof, crossesReset, claims }) => {
      const clock = vi.mocked(Date.now)
      const beforeReset = Date.parse("2026-11-29T15:59:59Z")
      clock.mockReturnValue(beforeReset)
      isolateWebLocks()
      vi.stubGlobal("chrome", { runtime: { id: "extension-id" } })

      const lockName = "all-api-hub:request-header-overrides"
      const release = createDeferred<void>()
      let heldLockName: string | undefined
      let blocker: Promise<void> | undefined
      const holdTransport = () => {
        blocker = navigator.locks.request(lockName, (lock) => {
          heldLockName = lock?.name
          return release.promise
        })
      }
      const read = vi.fn(() => {
        // Queue the exclusive lock while the refreshed GET holds a shared lock.
        holdTransport()
        return HttpResponse.json({
          code: 0,
          message: "success",
          data: overview(),
        })
      })
      const claim = vi.fn(() =>
        HttpResponse.json({
          code: 0,
          message: "success",
          data: { alreadyClaimed: false, sandbox: false, awardedCents: 50 },
        }),
      )
      server.use(
        http.get(`${origin}/api/v1/checkins/overview`, read),
        http.post(`${origin}/api/v1/checkins/claim`, claim),
      )
      if (proof === "current") holdTransport()

      const mutation = hubwayProvider.checkIn(createAccount(), {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
        statusProof: {
          outcome: "known",
          availability: "enabled",
          today: "not_checked",
          evidence: {
            source: "probe",
            observedAt:
              proof === "current"
                ? beforeReset
                : Date.parse("2026-11-28T15:59:59Z"),
          },
        },
      })
      try {
        await vi.waitFor(async () => {
          const { pending } = await navigator.locks.query()
          expect(heldLockName).toBeDefined()
          expect(pending).toContainEqual(
            expect.objectContaining({ name: heldLockName, mode: "shared" }),
          )
        })
        expect(read).toHaveBeenCalledTimes(proof === "current" ? 0 : 1)
        expect(claim).not.toHaveBeenCalled()
        if (crossesReset)
          clock.mockReturnValue(Date.parse("2026-11-29T16:00:01Z"))
      } finally {
        release.resolve()
        await mutation
        await blocker
      }
      expect(claim).toHaveBeenCalledTimes(claims)
    },
  )

  it.each(["lost", "malformed"])(
    "confirms an applied grant after a %s receipt without replaying or inventing an award",
    async (failure) => {
      const data = overview()
      const requests: string[] = []
      server.use(
        http.get(`${origin}/api/v1/checkins/overview`, () => {
          requests.push("GET")
          return HttpResponse.json({ code: 0, message: "success", data })
        }),
        http.post(`${origin}/api/v1/checkins/claim`, () => {
          requests.push("POST")
          data.state.checkins = [{ date: data.today, source: "web" }]
          data.state.grants = [
            {
              id: `daily:${data.today}`,
              date: data.today,
              kind: "daily",
              cents: 50,
            },
            {
              id: `visit:${data.today}`,
              date: data.today,
              kind: "visit",
              cents: 0,
            },
          ]
          return failure === "lost"
            ? HttpResponse.error()
            : HttpResponse.json({ code: 0, message: "success", data: {} })
        }),
      )
      const outcome = await execute()
      expect(outcome).toMatchObject({
        kind: "executed",
        result: { status: "success" },
      })
      expect(outcome).not.toHaveProperty("result.awards")
      expect(requests).toEqual(["GET", "POST", "GET"])
    },
  )

  it("honors a saved disable while the status read is in flight", async () => {
    const requests: string[] = []
    server.use(
      http.all(`${origin}/*`, ({ request }) => {
        requests.push(request.method)
        return HttpResponse.json({
          code: 0,
          message: "success",
          data: overview(),
        })
      }),
    )
    const account = createAccount()
    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
      },
      revalidateAccount: async (refreshedConfig) => ({
        ...account,
        checkIn: {
          ...(refreshedConfig ?? account.checkIn),
          automaticExecutionEnabled: false,
        },
      }),
    })
    expect(result).toMatchObject({
      kind: "skipped",
      reason: "automatic_execution_disabled",
    })
    expect(requests).toEqual(["GET"])
  })
})
