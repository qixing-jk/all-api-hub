import i18n from "i18next"
import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import autoCheckin from "~/locales/en/autoCheckin.json"
import { ROUTERPARK_SESSION_COOKIE_NAME } from "~/services/accountSiteDefinitions/identifiers"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { canAutomaticallyRetryCheckinResult } from "~/services/checkin/autoCheckin/execution/resultPolicy"
import { routerParkProvider } from "~/services/checkin/autoCheckin/providers/routerpark"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const origin = "https://routerpark.com"
const userId = "0f9f4d1e-6a3b-4c58-9d27-2b8e5a7c1f30"
const session = {
  user: { id: userId, name: "hang qi", email: "u@e.com" },
  expires: "2026-11-27T12:01:13.061Z",
}

const account = buildSiteAccount({
  site_type: SITE_TYPES.ROUTERPARK,
  site_url: origin,
  authType: AuthTypeEnum.Cookie,
  account_info: {
    id: userId,
    username: "hang qi",
    access_token: "",
    quota: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_quota_consumption: 0,
    today_requests_count: 0,
    today_income: 0,
  },
})

const readContext = (today: boolean) => ({
  request: {
    baseUrl: origin,
    directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    auth: { authType: AuthTypeEnum.Cookie, userId },
  },
  observedAt: Date.now(),
  __status: today,
})

describe("routerParkProvider", () => {
  beforeEach(() => {
    i18n.addResourceBundle("en", "autoCheckin", autoCheckin, true, true)
    installCookieTransport(ROUTERPARK_SESSION_COOKIE_NAME, "routerpark.com")
  })
  afterEach(() => vi.restoreAllMocks())

  it.each([true, false])(
    "reads the console's own gate for today=%s without mutating",
    async (hasCheckedInToday) => {
      const methods: string[] = []
      server.use(
        http.get(`${origin}/api/auth/session`, () =>
          HttpResponse.json({
            user: { id: userId, name: "hang qi", email: "u@e.com" },
            expires: "2026-11-27T12:01:13.061Z",
          }),
        ),
        http.all(`${origin}/api/user/check-in`, ({ request: req }) => {
          methods.push(req.method)
          return HttpResponse.json({
            success: true,
            data: { totalCheckIns: 2, hasCheckedInToday },
          })
        }),
      )
      const context = readContext(hasCheckedInToday)
      const status = await routerParkProvider.getStatus!(context)
      expect(status).toMatchObject({
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: hasCheckedInToday
          ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
          : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      })
      // The claim's captcha answer is machine-readable, so the method is not
      // reported as needing a human step.
      expect(
        "requiresManualVerification" in status!
          ? status.requiresManualVerification
          : undefined,
      ).toBeUndefined()
      expect(methods).toEqual(["GET"])
      const detection = await routerParkProvider.detect!(context)
      expect(
        "detection" in detection ? detection.detection : detection,
      ).toMatchObject({
        outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
      })
    },
  )

  it("classifies an unreadable session as authentication-required status", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () =>
        HttpResponse.json(null, { status: 401 }),
      ),
    )
    const status = await routerParkProvider.getStatus!(readContext(true))
    expect(status).toMatchObject({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
      reason: "authentication_required",
    })
  })

  it("keeps identity-bound readiness for the cookie account", () => {
    expect(routerParkProvider.getReadiness(account)).toEqual({ ready: true })
    expect(
      routerParkProvider.getReadiness({
        ...account,
        account_info: { ...account.account_info, id: "" },
      }),
    ).toMatchObject({ ready: false })
  })

  it("reads the same status from the saved account and forwards cancellation", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/check-in`, () =>
        HttpResponse.json({
          success: true,
          data: { totalCheckIns: 2, hasCheckedInToday: false },
        }),
      ),
    )
    const signal = new AbortController().signal
    await expect(
      routerParkProvider.getStatus!({ account, signal, observedAt: 42 }),
    ).resolves.toMatchObject({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: { observedAt: 42 },
    })
    await expect(
      routerParkProvider.getStatus!({ observedAt: 42 }),
    ).resolves.toBeUndefined()
  })

  it("does not dispatch check-in for an account without Cookie authentication", async () => {
    const request = vi.fn()
    server.use(
      http.get(`${origin}/api/auth/session`, () => {
        request()
        return HttpResponse.json(session)
      }),
    )
    await expect(
      routerParkProvider.checkIn(
        { ...account, authType: AuthTypeEnum.None },
        {
          tempWindowRequestSource: {} as never,
          protectionBypassExecution: {} as never,
        },
      ),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING,
    })
    expect(request).not.toHaveBeenCalled()
  })

  it.each([
    { token: "", image: "" },
    { token: "token", image: "not-an-svg-data-uri" },
    { token: "token", image: "data:image/svg+xml;base64,@" },
    {
      token: "token",
      image: `data:image/svg+xml;base64,${btoa("<svg><text>12</text></svg>")}`,
    },
  ])("keeps malformed challenge data out of the claim (%j)", async (data) => {
    const post = vi.fn(() => HttpResponse.error())
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/user/${userId}/console`, () =>
        HttpResponse.html(
          '<html><script>{"checkInToken":"fixture"}</script></html>',
        ),
      ),
      http.get(`${origin}/api/user/check-in/captcha`, () =>
        HttpResponse.json({ success: true, data }),
      ),
      http.post(`${origin}/api/user/check-in`, post),
    )
    await expect(
      routerParkProvider.checkIn(account, {
        tempWindowRequestSource: {} as never,
        protectionBypassExecution: {} as never,
      }),
    ).resolves.toMatchObject({
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    })
    expect(post).not.toHaveBeenCalled()
  })

  it("stops before reading a claim challenge when the console is signed into a different account", async () => {
    const readChallenge = vi.fn()
    server.use(
      http.get(`${origin}/api/auth/session`, () =>
        HttpResponse.json({
          ...session,
          user: { ...session.user, id: "dc652642-d253-47cf-a78c-acc896f9f3d2" },
        }),
      ),
      http.get(`${origin}/user/${userId}/console`, () => {
        readChallenge()
        return HttpResponse.html("<html></html>")
      }),
    )
    const outcome = await routerParkProvider.checkIn(account, {
      tempWindowRequestSource: {} as never,
      protectionBypassExecution: {} as never,
    })
    expect(readChallenge).not.toHaveBeenCalled()
    expect(outcome.status).toBe(CHECKIN_RESULT_STATUS.FAILED)
    expect(outcome.awards).toBeUndefined()
  })

  it("reports the manual step when the challenge is unreadable", async () => {
    // The console needs a captcha, but its answer is unreadable or expired, so
    // no claim is dispatched and the user is sent to finish it themselves.
    server.use(
      http.get(`${origin}/api/auth/session`, () =>
        HttpResponse.json({
          user: { id: userId, name: "hang qi" },
          expires: "2026-11-27T12:01:13.061Z",
        }),
      ),
      http.get(`${origin}/user/${userId}/console`, () =>
        HttpResponse.text("<!doctype html><html></html>"),
      ),
      http.get(`${origin}/api/user/check-in/captcha`, () =>
        HttpResponse.json({ success: true, data: { token: "", image: "" } }),
      ),
    )
    const outcome = await routerParkProvider.checkIn(account, {
      tempWindowRequestSource: {} as never,
      protectionBypassExecution: {} as never,
    })
    expect(outcome).toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageKey: "autoCheckin:providerFallback.nativePageVerificationRequired",
      messageParams: {
        checkInUrl: `${origin}/user/${userId}/console`,
      },
    })
    // A planned manual step is never retried by the background queue.
    expect(canAutomaticallyRetryCheckinResult(outcome)).toBe(false)
  })

  it("keeps a transient challenge transport failure retryable", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/user/${userId}/console`, () =>
        HttpResponse.html(
          `<html><body><script>self.__next_f.push([1,"{\\"checkInToken\\":\\"1793641944954.f8fc39\\"}"])</script></body></html>`,
          { headers: { "Content-Type": "text/html; charset=utf-8" } },
        ),
      ),
      http.get(`${origin}/api/user/check-in/captcha`, () =>
        HttpResponse.text("<html><body>Service Unavailable</body></html>", {
          status: 503,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
      ),
    )
    const outcome = await routerParkProvider.checkIn(account, {
      tempWindowRequestSource: {} as never,
      protectionBypassExecution: {} as never,
    })
    expect(outcome).toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.SOURCE_UNAVAILABLE,
    })
    expect(canAutomaticallyRetryCheckinResult(outcome)).toBe(true)
  })

  it.each([
    { admitted: true, response: "confirmed" },
    { admitted: false, response: "confirmed" },
    { admitted: true, response: "lost" },
    { admitted: true, response: "malformed" },
    { admitted: true, response: "interceptor" },
    { admitted: true, response: "empty-401" },
  ])(
    "tracks claim admission and uncertain dispatch ($admitted, $response)",
    async ({ admitted, response }) => {
      const posts: unknown[] = []
      server.use(
        http.get(`${origin}/api/auth/session`, () =>
          HttpResponse.json(session),
        ),
        http.get(`${origin}/api/user/check-in`, () =>
          HttpResponse.json({
            success: true,
            data: { totalCheckIns: 2, hasCheckedInToday: false },
          }),
        ),
        // The console render ships its per-render claim token in the RSC payload.
        http.get(`${origin}/user/${userId}/console`, () =>
          HttpResponse.html(
            `<html><body><script>self.__next_f.push([1,"{\\"checkInToken\\":\\"1793641944954.f8fc39\\"}"])</script></body></html>`,
            { headers: { "Content-Type": "text/html; charset=utf-8" } },
          ),
        ),
        http.get(`${origin}/api/user/check-in/captcha`, () =>
          HttpResponse.json({
            success: true,
            data: {
              token: "captcha-token",
              // The digits are literal `<text>` nodes inside the delivered SVG.
              image: `data:image/svg+xml;base64,${Buffer.from(
                `<svg xmlns="http://www.w3.org/2000/svg"><text x="15">6</text><text x="45">7</text><text x="75">5</text><text x="105">6</text></svg>`,
              ).toString("base64")}`,
            },
          }),
        ),
        http.post(`${origin}/api/user/check-in`, async ({ request: req }) => {
          posts.push(await req.json())
          if (response === "lost") return HttpResponse.error()
          if (response === "interceptor")
            return HttpResponse.html("<html>sign in again</html>", {
              status: 401,
            })
          if (response === "empty-401")
            return new HttpResponse(null, { status: 401 })
          if (response === "malformed")
            return HttpResponse.json({ success: true, data: null })
          return HttpResponse.json({
            success: true,
            data: { reward: 500, newBalance: 3500 },
          })
        }),
      )
      const beforeRecoveredMutation = vi.fn(async () => {
        // The ambient login can disappear after the challenge is read.
        vi.mocked(browser.cookies.getAll).mockResolvedValue([])
        return admitted
      })
      const mutationLifecycle = {
        dispatched: false,
        responseReceived: false,
        onDispatch: vi.fn(() => {
          mutationLifecycle.dispatched = true
        }),
        onResponse: vi.fn(),
        onMutationAccepted: vi.fn(),
      }
      const outcome = await routerParkProvider.checkIn(account, {
        beforeRecoveredMutation,
        mutationLifecycle,
        tempWindowRequestSource: {} as never,
        protectionBypassExecution: {} as never,
      })
      expect(beforeRecoveredMutation).toHaveBeenCalledOnce()
      expect(mutationLifecycle.onDispatch).toHaveBeenCalledTimes(
        admitted ? 1 : 0,
      )
      expect(mutationLifecycle.onMutationAccepted).toHaveBeenCalledTimes(
        admitted && ["confirmed", "malformed"].includes(response) ? 1 : 0,
      )
      if (!admitted) {
        expect(posts).toEqual([])
        expect(outcome).toMatchObject({
          status: CHECKIN_RESULT_STATUS.SKIPPED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
        })
        return
      }
      expect(posts).toEqual([
        {
          token: "1793641944954.f8fc39",
          captchaToken: "captcha-token",
          captchaCode: "6756",
        },
      ])
      if (response !== "confirmed") {
        expect(outcome.status).toBe(CHECKIN_RESULT_STATUS.UNCERTAIN)
        expect(outcome.awards).toBeUndefined()
        return
      }
      expect(outcome).toMatchObject({
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        // 500 cents is the site's own award for one claim.
        awards: [
          expect.objectContaining({
            asset: { kind: "currency", code: "USD" },
            amount: expect.objectContaining({
              status: "known",
              value: "5",
              source: expect.objectContaining({
                adapter: "routerpark",
                inputs: ["reward"],
              }),
            }),
            target: "wallet",
            fulfillment: "credited",
          }),
        ],
      })
    },
  )

  it.each([401, 400])(
    "treats a rejected captcha as a manual step without replaying the claim (HTTP %s)",
    async (status) => {
      let posts = 0
      server.use(
        http.get(`${origin}/api/auth/session`, () =>
          HttpResponse.json(session),
        ),
        http.get(`${origin}/api/user/check-in`, () =>
          HttpResponse.json({
            success: true,
            data: { totalCheckIns: 2, hasCheckedInToday: false },
          }),
        ),
        http.get(`${origin}/user/${userId}/console`, () =>
          HttpResponse.html(
            `<html><body><script>self.__next_f.push([1,"{\\"checkInToken\\":\\"1793641944954.f8fc39\\"}"])</script></body></html>`,
            { headers: { "Content-Type": "text/html; charset=utf-8" } },
          ),
        ),
        http.get(`${origin}/api/user/check-in/captcha`, () =>
          HttpResponse.json({
            success: true,
            data: {
              token: "captcha-token",
              image: `data:image/svg+xml;base64,${Buffer.from(
                `<svg xmlns="http://www.w3.org/2000/svg"><text>1</text><text>2</text><text>3</text><text>4</text></svg>`,
              ).toString("base64")}`,
            },
          }),
        ),
        http.post(`${origin}/api/user/check-in`, () => {
          posts += 1
          return HttpResponse.json({ error: "验证码错误或已过期" }, { status })
        }),
      )
      const outcome = await routerParkProvider.checkIn(account, {
        tempWindowRequestSource: {} as never,
        protectionBypassExecution: {} as never,
      })
      expect(posts).toBe(1)
      expect(outcome).toMatchObject({
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      })
    },
  )

  it("enables automatic claims for new accounts now that the claim is unattended", async () => {
    const completion = getSiteTypeCapabilities(SITE_TYPES.ROUTERPARK).account
      ?.completion
    expect(completion).toBeDefined()
    const initialCheckIn: unknown[] = []
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
    )
    const result = await completion!.complete(
      {
        url: origin,
        requestedAuthType: AuthTypeEnum.Cookie,
        detected: { userId },
        context: {},
      } as never,
      {
        createServiceRequest: (input: object) => ({
          ...input,
          directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        }),
        createInitialCheckInConfig: (input: {
          automaticExecutionEnabled?: boolean
        }) => {
          initialCheckIn.push(input)
          return {} as never
        },
        captureRecoveryData: () => {},
      } as never,
    )
    expect(result).toMatchObject({ authType: AuthTypeEnum.Cookie, userId })
    // The claim needs no human step, so a new account may start automatic.
    expect(initialCheckIn).toEqual([
      { supported: true, automaticExecutionEnabled: true },
    ])
  })
})
