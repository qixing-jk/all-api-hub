import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession/types"
import { accountSub2ApiAuthSession } from "~/services/accounts/accountSiteProfile/sub2apiAuthSession"
import * as browserAuth from "~/services/apiService/sub2api/auth/browserAuth"
import * as tokenRefresh from "~/services/apiService/sub2api/auth/tokenRefresh"
import { ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import { API_TRANSPORT_FETCH_CONTEXT_KINDS } from "~/services/apiTransport/type"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { daiguaProvider } from "~/services/checkin/autoCheckin/providers/daigua"
import { createAutoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers/registry"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { TURNSTILE_PRE_TRIGGER_KINDS } from "~/types/turnstile"
import { tempWindowTurnstileFetch } from "~/utils/browser/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/services/apiTransport/request", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/services/apiTransport/request")>()),
  fetchApiResponse: vi.fn(),
}))
vi.mock("~/utils/browser/tempWindowFetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/browser/tempWindowFetch")>()),
  tempWindowTurnstileFetch: vi.fn(),
}))

const METHOD_ID = "daigua:daily-checkin"
const account = () =>
  buildSiteAccount({
    id: "daigua-test",
    site_url: "https://api.daigua.icu",
    site_type: SITE_TYPES.SUB2API,
    authType: AuthTypeEnum.AccessToken,
    account_info: {
      id: "42",
      username: "Example",
      access_token: "example-token",
      quota: 0,
      today_quota_consumption: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_requests_count: 0,
      today_income: 0,
    },
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: "automatic", methodId: METHOD_ID },
      methodKnowledge: {
        methods: {
          [METHOD_ID]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: 100 },
            },
          },
        },
      },
    },
  })
const statusData = (checked = false) => ({
  enabled: true,
  luck_enabled: true,
  can_checkin: !checked,
  min_reward: 0.1,
  max_reward: 0.6,
})
const response = (data: unknown) => ({
  ok: true,
  status: 200,
  headers: {},
  body: { code: 0, message: "success", data },
})
const run = (siteAccount = account()) =>
  executeSelectedCheckIn({
    account: siteAccount,
    globalAutomaticExecutionEnabled: true,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })

describe("registered DaiGua daily check-in", () => {
  afterEach(() => vi.restoreAllMocks())

  it("returns a failure if account credentials disappeared before the claim", async () => {
    const saved = account()
    saved.account_info.access_token = ""
    await expect(
      daiguaProvider.checkIn(saved, {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
        statusProof: {
          outcome: "known",
          availability: "enabled",
          today: "not_checked",
          evidence: { source: "probe", observedAt: Date.now() },
        },
      }),
    ).resolves.toMatchObject({ status: "failed" })
    expect(fetchApiResponse).not.toHaveBeenCalled()
  })

  it("keeps a recovered tab for the ordinary claim and readback and leaves verification to that tab", async () => {
    const saved = account()
    let token = saved.account_info.access_token
    vi.spyOn(accountSub2ApiAuthSession, "getLatestAuth").mockImplementation(
      async () => ({
        origin: saved.site_url,
        userId: "42",
        accessToken: token,
        sub2apiAuth: { refreshToken: "fixture-refresh" },
      }),
    )
    vi.spyOn(accountSub2ApiAuthSession, "persistAuthUpdate").mockImplementation(
      async (_, update) => {
        token = update.accessToken
        return { status: "persisted" }
      },
    )
    const tab = {
      kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
      tabId: 7,
      origin: saved.site_url,
    }
    const refresh = vi
      .spyOn(tokenRefresh, "refreshSub2ApiTokens")
      .mockRejectedValue(new Error("unexpected rotation"))
    const recover = vi
      .spyOn(browserAuth, "recoverSub2ApiBrowserAuth")
      .mockResolvedValue({
        accessToken: "renewed",
        userId: "42",
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
        fetchContext: tab,
      })
    vi.mocked(fetchApiResponse)
      .mockResolvedValueOnce({
        ...response(null),
        ok: false,
        status: 401,
        body: { code: "SESSION_BINDING_MISMATCH", message: "session mismatch" },
      })
      .mockResolvedValueOnce(response(statusData()))
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        headers: {},
        body: {
          code: 400,
          message: "verification failed",
          reason: "TURNSTILE_VERIFICATION_FAILED",
        },
      })
      .mockResolvedValue(response(statusData()))

    await expect(run()).resolves.toMatchObject({
      kind: "executed",
      result: { status: "failed", reasonCode: "manual_verification_required" },
    })
    expect(recover).toHaveBeenCalledTimes(1)
    expect(refresh).not.toHaveBeenCalled()
    const calls = vi.mocked(fetchApiResponse).mock.calls
    expect(calls.map(([, options]) => options.options?.method)).toEqual([
      "GET",
      "GET",
      "POST",
      "GET",
    ])
    for (const [request] of calls.slice(1)) {
      expect(request).toMatchObject({
        fetchContext: tab,
        currentTabFallback: "forbid",
        auth: { accessToken: "renewed" },
      })
    }
    expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
  })

  it("does not replay a verification rejection when both assisted admission reads cross midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 0, 31, 23, 59, 59))
    try {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          headers: {},
          body: {
            code: 400,
            message: "turnstile verification failed",
            reason: "TURNSTILE_VERIFICATION_FAILED",
          },
        })
        .mockImplementation(async () => {
          vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1_000)
          return response(statusData(true))
        })
      await expect(
        daiguaProvider.checkIn(account(), {
          tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
          protectionBypassExecution: userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
          ),
          statusProof: {
            outcome: "known",
            availability: "enabled",
            today: "not_checked",
            evidence: { source: "probe", observedAt: Date.now() },
          },
        }),
      ).resolves.toMatchObject({
        status: "failed",
        reasonCode: "manual_verification_required",
      })
      expect(fetchApiResponse).toHaveBeenCalledTimes(3)
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    } finally {
      vi.mocked(fetchApiResponse).mockReset()
      vi.useRealTimers()
    }
  })

  it("rereads the assisted admission gate delivered across month-end without replaying a claim", async () => {
    const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
    vi.useFakeTimers()
    vi.setSystemTime(startedAt)
    try {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          headers: {},
          body: {
            code: 400,
            message: "turnstile verification failed",
            reason: "TURNSTILE_VERIFICATION_FAILED",
          },
        })
        .mockImplementationOnce(async () => {
          await Promise.resolve()
          vi.setSystemTime(startedAt + 2_000)
          return response(statusData(true))
        })
        .mockResolvedValueOnce(response({ ...statusData(), enabled: false }))
      await expect(
        daiguaProvider.checkIn(account(), {
          tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
          protectionBypassExecution: userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
          ),
          statusProof: {
            outcome: "known",
            availability: "enabled",
            today: "not_checked",
            evidence: { source: "probe", observedAt: startedAt },
          },
        }),
      ).resolves.toMatchObject({
        status: "failed",
        reasonCode: "manual_verification_required",
      })
      expect(fetchApiResponse).toHaveBeenCalledTimes(3)
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  beforeEach(() => {
    vi.mocked(fetchApiResponse)
      .mockReset()
      .mockResolvedValue(response(statusData()))
    vi.mocked(tempWindowTurnstileFetch)
      .mockReset()
      .mockResolvedValue({
        success: false,
        error: "token unavailable",
        turnstile: { status: "timeout", hasTurnstile: true },
      })
  })

  it("discovers a matching Sub2API deployment without posting", async () => {
    vi.mocked(fetchApiResponse).mockResolvedValue(response(statusData()))
    const method = autoCheckinMethodRegistry
      .getCandidates(SITE_TYPES.SUB2API, "https://another.example")
      .find(({ id }) => id === METHOD_ID)
    expect(method).toBeDefined()
    await expect(
      method!.provider.detect!({ account: account(), observedAt: 200 }),
    ).resolves.toMatchObject({
      detection: { outcome: "matched" },
      status: { availability: "enabled", today: "not_checked" },
    })
    expect(fetchApiResponse).toHaveBeenCalledTimes(1)
    expect(fetchApiResponse).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        options: { method: "GET", cache: "no-store" },
      }),
    )
  })

  it.each([undefined, "https://api.daigua.icu/rewards?tab=daily"])(
    "reports mandatory verification at the resolved page without retrying (%s)",
    async (pageUrl) => {
      if (pageUrl)
        vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
          success: false,
          pageUrl,
          turnstile: { status: "timeout", hasTurnstile: true },
        })
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(response(statusData()))
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          headers: {},
          body: {
            code: 400,
            message: "turnstile verification failed",
            reason: "TURNSTILE_VERIFICATION_FAILED",
          },
        })
        .mockResolvedValueOnce(response(statusData()))
      await expect(run()).resolves.toMatchObject({
        kind: "executed",
        retryable: false,
        result: {
          status: "failed",
          reasonCode: "manual_verification_required",
          messageParams: {
            checkInUrl: pageUrl ?? "https://api.daigua.icu/checkin",
          },
        },
      })
      expect(fetchApiResponse).toHaveBeenCalledTimes(4)
    },
  )

  it.each(["timeout", "not_present", "rejected"] as const)(
    "confirms native completion after verification %s without another claim",
    async (verification) => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(response(statusData()))
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          headers: {},
          body: {
            code: 400,
            message: "turnstile verification failed",
            reason: "TURNSTILE_VERIFICATION_FAILED",
          },
        })
        .mockResolvedValueOnce(response(statusData()))
        .mockResolvedValueOnce(response(statusData(true)))

      vi.mocked(tempWindowTurnstileFetch).mockResolvedValue(
        verification === "rejected"
          ? {
              success: false,
              status: 400,
              error: "turnstile verification failed",
              turnstile: { status: "token_obtained", hasTurnstile: true },
            }
          : {
              success: false,
              error: "token unavailable",
              turnstile: {
                status: verification,
                hasTurnstile: verification !== "not_present",
              },
            },
      )

      const outcome = await run()
      expect(outcome).toMatchObject({
        kind: "executed",
        retryable: false,
        result: { status: "success", reconciliation: "checked" },
      })
      if (outcome.kind === "executed") {
        expect(outcome.result.reward).toBeUndefined()
        expect(outcome.result.reasonCode).toBeUndefined()
      }
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.filter(
            ([, options]) => options?.options?.method === "POST",
          ),
      ).toHaveLength(1)
    },
  )

  it.each(["direct", "assisted"])(
    "uses the confirmed %s grant and reward without an additional status read",
    async (mode) => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(response(statusData()))
        .mockResolvedValueOnce(
          mode === "direct"
            ? response({ reward_amount: 0.19, checkin_type: "normal" })
            : {
                ok: false,
                status: 400,
                headers: {},
                body: {
                  code: 400,
                  message: "turnstile verification failed",
                  reason: "TURNSTILE_VERIFICATION_FAILED",
                },
              },
        )
      if (mode === "assisted") {
        vi.mocked(fetchApiResponse).mockResolvedValueOnce(
          response(statusData()),
        )
        vi.mocked(tempWindowTurnstileFetch).mockResolvedValue({
          success: true,
          status: 200,
          data: {
            code: 0,
            message: "success",
            data: { reward_amount: 0.19, checkin_type: "normal" },
          },
          turnstile: { status: "token_obtained", hasTurnstile: true },
        })
      }
      vi.mocked(fetchApiResponse).mockRejectedValueOnce(
        new TypeError("Failed to fetch"),
      )

      await expect(run()).resolves.toMatchObject({
        kind: "executed",
        retryable: false,
        result: {
          status: "success",
          awards: [
            {
              asset: { kind: "currency", code: "USD" },
              amount: { status: "known", value: "0.19" },
            },
          ],
        },
        confirmation: { kind: "response" },
      })
      expect(
        vi.mocked(fetchApiResponse).mock.calls.at(-1)?.[1]?.options?.method,
      ).toBe(mode === "direct" ? "POST" : "GET")
      expect(fetchApiResponse).toHaveBeenCalledTimes(mode === "direct" ? 2 : 3)
    },
  )

  it("preserves manual guidance when final status is unavailable", async () => {
    vi.mocked(fetchApiResponse)
      .mockResolvedValueOnce(response(statusData()))
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        headers: {},
        body: {
          code: 400,
          message: "turnstile verification failed",
          reason: "TURNSTILE_VERIFICATION_FAILED",
        },
      })
      .mockResolvedValueOnce(response(statusData()))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))

    await expect(run()).resolves.toMatchObject({
      kind: "executed",
      retryable: false,
      result: { status: "failed", reasonCode: "manual_verification_required" },
    })
  })

  it.each([undefined, "/rewards?tab=daily#/claim"])(
    "tries shared assistance using native page override %s",
    async (nativePagePath) => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(response(statusData()))
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          headers: {},
          body: {
            code: 400,
            message: "turnstile verification failed",
            reason: "TURNSTILE_VERIFICATION_FAILED",
          },
        })
        .mockResolvedValueOnce(response(statusData()))
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValue({
        success: true,
        status: 200,
        data: {
          code: 0,
          message: "success",
          data: { reward_amount: 0.29, checkin_type: "normal" },
        },
        turnstile: { status: "token_obtained", hasTurnstile: true },
      })
      const siteAccount = account()
      siteAccount.checkIn.nativePagePath = nativePagePath
      siteAccount.checkIn.continueWhenVerificationRequired = false
      await expect(run(siteAccount)).resolves.toMatchObject({
        kind: "executed",
        result: {
          status: "success",
          awards: [
            {
              asset: { kind: "currency", code: "USD" },
              amount: { status: "known", value: "0.29" },
            },
          ],
        },
      })
      expect(tempWindowTurnstileFetch).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          allowManualVerification: false,
          pageUrl: `https://api.daigua.icu${nativePagePath ?? "/checkin"}`,
          fetchUrl: "https://api.daigua.icu/api/v1/checkin",
          turnstileTokenPlacement: "json-body",
          turnstileParamName: "turnstile_token",
          turnstilePreTrigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: '[data-testid="header-normal-checkin"]',
            throttle: { maxAttempts: 1 },
          },
          fetchOptions: expect.objectContaining({
            method: "POST",
            body: "{}",
            credentials: "omit",
            headers: {
              Authorization: "Bearer example-token",
              "Content-Type": "application/json",
            },
          }),
        }),
        expect.objectContaining({ withFetchDispatch: expect.any(Function) }),
      )
    },
  )

  it.each([
    "eligible",
    "checked",
    "disabled",
    "revoked",
    "limited",
    "day changed",
    "unstable",
  ] as const)(
    "only dispatches verified DaiGua claims after fresh admission (%s)",
    async (scenario) => {
      const site = account()
      const post = vi.fn()
      let verified = false
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(response(statusData()))
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          headers: {},
          body: {
            code: 400,
            message: "turnstile verification failed",
            reason: "TURNSTILE_VERIFICATION_FAILED",
          },
        })
        .mockResolvedValueOnce(response(statusData()))
        .mockResolvedValueOnce(
          response({
            ...statusData(scenario === "checked"),
            enabled: scenario !== "disabled",
          }),
        )
      vi.mocked(tempWindowTurnstileFetch).mockImplementationOnce(
        async (_params, hooks) => {
          verified = true
          if (scenario === "unstable") {
            let now = Date.now()
            vi.spyOn(Date, "now").mockImplementation(() => now)
            vi.mocked(fetchApiResponse)
              .mockReset()
              .mockImplementation(async () => {
                now += 86400000
                return response(statusData())
              })
          }
          return hooks!.withFetchDispatch!(async (recheck, onReply) => {
            await recheck()
            post()
            const reply = {
              success: scenario !== "limited",
              status: scenario === "limited" ? 429 : 200,
              data: {
                code: 0,
                message: "success",
                data: { reward_amount: 0.29, checkin_type: "normal" },
              },
              turnstile: {
                status: "token_obtained" as const,
                hasTurnstile: true,
              },
              transportLifecycle: {
                upstreamRequestDispatched: true,
                upstreamResponseReceived: true,
              },
            }
            onReply(reply)
            return reply
          })
        },
      )
      const outcome = await executeSelectedCheckIn({
        account: site,
        globalAutomaticExecutionEnabled: true,
        context: {
          tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
          protectionBypassExecution: userCommandExecution(
            PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
          ),
          beforeRecoveredMutation: async (check) => {
            check?.(site)
            if (verified && scenario === "day changed")
              vi.spyOn(Date, "now").mockReturnValue(Date.now() + 86400000)
            return !verified || scenario !== "revoked"
          },
        },
      })
      expect(verified).toBe(true)
      expect(post).toHaveBeenCalledTimes(
        ["eligible", "limited"].includes(scenario) ? 1 : 0,
      )
      expect(outcome).toMatchObject({
        result:
          scenario === "eligible"
            ? { status: "success" }
            : scenario === "checked"
              ? { status: "already_checked" }
              : {
                  reasonCode:
                    scenario === "limited"
                      ? "upstream_rejected"
                      : scenario === "revoked"
                        ? "account_unavailable"
                        : "status_unavailable",
                },
      })
    },
  )

  it("preserves the cooldown if the eligibility read spans consecutive day changes", async () => {
    const limiter = await import("~/services/apiTransport/siteRequestLimiter")
    const retryAt = Date.now() + 3 * 86400000
    let now = Date.now()
    vi.spyOn(Date, "now").mockImplementation(() => now)
    vi.mocked(fetchApiResponse).mockImplementation(async () => {
      now += 86400000
      vi.spyOn(limiter, "getSiteCooldown").mockReturnValue(retryAt)
      return response(statusData())
    })
    await expect(run()).resolves.toMatchObject({ kind: "blocked", retryAt })
    expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
  })

  it.each(["unavailable", "error"])(
    "does not submit when a %s status read starts a cooldown",
    async (scenario) => {
      const limiter = await import("~/services/apiTransport/siteRequestLimiter")
      const retryAt = Date.now() + 50000
      vi.mocked(fetchApiResponse).mockImplementationOnce(async () => {
        vi.spyOn(limiter, "getSiteCooldown").mockReturnValue(retryAt)
        if (scenario === "error") throw new Error("throttled")
        return response(null)
      })
      await expect(run()).resolves.toMatchObject({ kind: "blocked", retryAt })
      expect(fetchApiResponse).toHaveBeenCalledOnce()
    },
  )

  it("defers before reading status or opening verification when another account is cooling down", async () => {
    const limiter = await import("~/services/apiTransport/siteRequestLimiter")
    const retryAt = Date.now() + 60000
    vi.spyOn(limiter, "getSiteCooldown").mockReturnValue(retryAt)
    await expect(run()).resolves.toMatchObject({
      kind: "blocked",
      retryable: true,
      retryAt,
    })
    expect(fetchApiResponse).not.toHaveBeenCalled()
    expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
  })

  it("preserves the USD award through registered execution", async () => {
    vi.mocked(fetchApiResponse)
      .mockResolvedValueOnce(response(statusData()))
      .mockResolvedValueOnce(
        response({ reward_amount: 0.29, checkin_type: "normal" }),
      )
    await expect(run()).resolves.toMatchObject({
      kind: "executed",
      result: {
        status: "success",
        awards: [
          {
            asset: { kind: "currency", code: "USD" },
            amount: { status: "known", value: "0.29" },
          },
        ],
      },
    })
    expect(fetchApiResponse).toHaveBeenCalledTimes(2)
  })

  it.each([
    statusData(true),
    { ...statusData(), enabled: false },
    {
      ...statusData(),
      can_checkin: false,
      unavailable_reason: "admin_disabled",
    },
  ])(
    "does not claim a completed, disabled or blocked day (%j)",
    async (data) => {
      vi.mocked(fetchApiResponse).mockResolvedValue(response(data))
      await run()
      expect(fetchApiResponse).toHaveBeenCalledTimes(1)
      expect(
        vi.mocked(fetchApiResponse).mock.calls[0]?.[1]?.options?.method,
      ).toBe("GET")
    },
  )

  it.each([true, false])(
    "reads back an uncertain grant without queuing another mutation (checked=%s)",
    async (checked) => {
      let reads = 0
      vi.mocked(fetchApiResponse).mockImplementation(
        async (request, options) => {
          if (options?.options?.method === "POST") {
            request.observer?.onDispatch()
            throw new TypeError("Failed to fetch")
          }
          return response(statusData(reads++ === 0 ? false : checked))
        },
      )
      await expect(run()).resolves.toMatchObject({
        kind: "executed",
        retryable: false,
      })
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.filter(
            ([, options]) => options?.options?.method === "POST",
          ),
      ).toHaveLength(1)
    },
  )

  it("requires an authoritative eligible status before invoking the provider write", async () => {
    await expect(
      daiguaProvider.checkIn(account(), {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "status_unavailable",
    })
    expect(fetchApiResponse).not.toHaveBeenCalled()
  })

  it("does not submit when fresh status is unavailable", async () => {
    vi.mocked(fetchApiResponse).mockRejectedValue(
      new TypeError("Failed to fetch"),
    )
    await expect(run()).resolves.toMatchObject({ kind: "blocked" })
    expect(fetchApiResponse).toHaveBeenCalledTimes(1)
  })

  it("does not invoke verification assistance on an uncertain mutation", async () => {
    vi.mocked(fetchApiResponse).mockImplementation(async (request, options) => {
      if (options?.options?.method === "POST") {
        request.observer?.onDispatch()
        throw new TypeError("Failed to fetch")
      }
      return response(statusData())
    })
    await run()
    expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
  })

  it("skips browser assistance after selection or account intent changed", async () => {
    vi.mocked(fetchApiResponse).mockResolvedValue({
      ok: false,
      status: 400,
      headers: {},
      body: {
        code: 400,
        message: "turnstile verification failed",
        reason: "TURNSTILE_VERIFICATION_FAILED",
      },
    })
    await expect(
      daiguaProvider.checkIn(account(), {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        ),
        statusProof: {
          outcome: "known",
          availability: "enabled",
          today: "not_checked",
          evidence: { source: "probe", observedAt: 100 },
        },
        beforeRecoveredMutation: async () => false,
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "account_unavailable",
    })
    expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
  })

  it("reports manual verification when the acquired token is rejected", async () => {
    vi.mocked(fetchApiResponse)
      .mockResolvedValueOnce(response(statusData()))
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        headers: {},
        body: {
          code: 400,
          message: "turnstile verification failed",
          reason: "TURNSTILE_VERIFICATION_FAILED",
        },
      })
      .mockResolvedValueOnce(response(statusData()))
    vi.mocked(tempWindowTurnstileFetch).mockResolvedValue({
      success: false,
      status: 400,
      error: "turnstile verification failed",
      turnstile: { status: "token_obtained", hasTurnstile: true },
    })
    await expect(run()).resolves.toMatchObject({
      kind: "executed",
      retryable: false,
      result: { status: "failed", reasonCode: "manual_verification_required" },
    })
    expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    [statusData(true), "already_checked"],
    [{ ...statusData(), enabled: false }, "failed"],
  ])(
    "does not attempt verification after eligibility changes (%j)",
    async (freshStatus, expectedStatus) => {
      vi.mocked(fetchApiResponse)
        .mockResolvedValueOnce(response(statusData()))
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          headers: {},
          body: {
            code: 400,
            message: "verification failed",
            reason: "TURNSTILE_VERIFICATION_FAILED",
          },
        })
        .mockResolvedValue(response(freshStatus))
      await expect(run()).resolves.toMatchObject({
        kind: "executed",
        result: { status: expectedStatus },
        retryable: false,
      })
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
      expect(
        vi
          .mocked(fetchApiResponse)
          .mock.calls.filter(
            ([, options]) => options?.options?.method === "POST",
          ),
      ).toHaveLength(1)
    },
  )

  it("maps a browser assistance authentication failure without replaying the claim", async () => {
    vi.mocked(fetchApiResponse)
      .mockResolvedValueOnce(response(statusData()))
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        headers: {},
        body: {
          code: 400,
          message: "verification failed",
          reason: "TURNSTILE_VERIFICATION_FAILED",
        },
      })
      .mockResolvedValue(response(statusData()))
    vi.mocked(tempWindowTurnstileFetch).mockRejectedValue(
      new ApiError("Unauthorized", 401),
    )
    await expect(run()).resolves.toMatchObject({
      kind: "executed",
      result: { status: "failed", reasonCode: "authentication_required" },
      retryable: false,
    })
    expect(tempWindowTurnstileFetch).toHaveBeenCalledTimes(1)
    expect(
      vi
        .mocked(fetchApiResponse)
        .mock.calls.filter(
          ([, options]) => options?.options?.method === "POST",
        ),
    ).toHaveLength(1)
  })

  it.each(["abort", "timeout"])(
    "finishes %s discovery even if the transport ignores cancellation",
    async (mode) => {
      const controller = new AbortController()
      let resolve!: (value: ReturnType<typeof response>) => void
      let started!: () => void
      const dispatched = new Promise<void>((done) => {
        started = done
      })
      vi.mocked(fetchApiResponse).mockImplementation(
        () =>
          new Promise((done) => {
            resolve = done
            started()
          }),
      )
      const registry = createAutoCheckinMethodRegistry(
        autoCheckinMethodRegistry
          .getCandidates(SITE_TYPES.SUB2API)
          .filter(({ id }) => id === METHOD_ID),
      )
      const saved = account()
      const pending = discoverCheckInMethods({
        account: saved,
        config: saved.checkIn,
        registry,
        signal: controller.signal,
        perAdapterTimeoutMs: 10,
        deadlineMs: 100,
      })
      await dispatched
      if (mode === "abort") controller.abort()
      const result = await pending
      expect(result.detections[METHOD_ID]).not.toMatchObject({
        outcome: "matched",
      })
      resolve(response(statusData()))
      await Promise.resolve()
      expect(result.detections[METHOD_ID]).not.toMatchObject({
        outcome: "matched",
      })
      expect(fetchApiResponse).toHaveBeenCalledTimes(1)
    },
  )
})
