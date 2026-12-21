import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { executeSub2ApiCheckInWithRecovery } from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import * as transport from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { lunaAiProvider } from "~/services/checkin/autoCheckin/providers/lunaAi"
import { getSub2ApiCheckInReadiness } from "~/services/checkin/autoCheckin/providers/sub2apiShared"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { AUTO_CHECKIN_SKIP_REASON } from "~/types/autoCheckin"
import { TEMP_WINDOW_TURNSTILE_STATUSES } from "~/types/tempWindowFetch"
import { TURNSTILE_PRE_TRIGGER_KINDS } from "~/types/turnstile"
import { tempWindowTurnstileFetch } from "~/utils/browser/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock("~/utils/browser/tempWindowFetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/browser/tempWindowFetch")>()),
  tempWindowTurnstileFetch: vi.fn(),
}))

vi.mock(
  "~/services/apiService/sub2api/checkin/unauthorizedRecovery",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/unauthorizedRecovery")
    >()),
    executeSub2ApiCheckInWithRecovery: vi.fn(
      async (
        request: ApiServiceRequest,
        _endpoint: string,
        runner: (request: ApiServiceRequest) => Promise<unknown>,
      ) => runner(request),
    ),
  }),
)

const statusProof = {
  outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
  availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
  today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
  evidence: {
    source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
    observedAt: 100,
  },
}

const account = buildSiteAccount({
  id: "luna-account",
  site_url: "https://luna-ai.shop",
  site_type: SITE_TYPES.SUB2API,
  authType: AuthTypeEnum.Cookie,
})

const context = {
  tempWindowRequestSource: "background" as const,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
  statusProof,
}

describe("Luna AI check-in verification", () => {
  beforeEach(() => vi.clearAllMocks())

  it("admits a Luna browser-cookie account while keeping other tokenless accounts blocked", () => {
    expect(getSub2ApiCheckInReadiness(account)).toEqual({ ready: true })
    expect(
      getSub2ApiCheckInReadiness(
        buildSiteAccount({
          ...account,
          site_url: "https://other.example",
          account_info: { ...account.account_info, access_token: "" },
        }),
      ).ready,
    ).toBe(false)
  })

  it("blocks missing admission, already checked and unusable page URLs without opening verification", async () => {
    for (const proof of [
      undefined,
      { ...statusProof, today: CHECK_IN_METHOD_TODAY_STATUSES.Checked },
    ]) {
      expect(
        await lunaAiProvider.checkIn(account, {
          ...context,
          statusProof: proof,
        }),
      ).toMatchObject({
        reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
      })
    }
    expect(
      await lunaAiProvider.checkIn(
        { ...account, site_url: "invalid" },
        context,
      ),
    ).toMatchObject({
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE,
    })
    expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
  })
  it.each(["upstream refused", undefined])(
    "keeps a verified but refused claim failed (%s)",
    async (error) => {
      vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
        success: false,
        status: 403,
        error,
        turnstile: {
          status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
          hasTurnstile: true,
        },
      })
      const result = await lunaAiProvider.checkIn(
        { ...account, authType: AuthTypeEnum.AccessToken },
        {
          ...context,
          mutationLifecycle: {
            dispatched: false,
            responseReceived: false,
            onDispatch: vi.fn(),
            onResponse: vi.fn(),
          },
        },
      )
      expect(result.status).toBe("failed")
      expect(tempWindowTurnstileFetch).toHaveBeenCalledOnce()
    },
  )
  it("returns the verification page URL when a challenge must be finished manually", async () => {
    const pageUrl = "https://luna-ai.shop/points?verify=1"
    vi.mocked(tempWindowTurnstileFetch).mockResolvedValueOnce({
      success: false,
      pageUrl,
      turnstile: {
        status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
        hasTurnstile: true,
      },
    })
    expect(await lunaAiProvider.checkIn(account, context)).toMatchObject({
      messageParams: { checkInUrl: pageUrl },
    })
  })
  it("accepts a verified award when the page omits the HTTP status", async () => {
    vi.mocked(tempWindowTurnstileFetch).mockResolvedValue({
      success: true,
      data: {
        code: 0,
        message: "success",
        data: { attendance: { awarded_points: 30 } },
      },
      turnstile: {
        status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
        hasTurnstile: true,
      },
    })

    await expect(
      lunaAiProvider.checkIn(account, context),
    ).resolves.toMatchObject({
      status: "success",
      awards: [{ amount: { value: "30" } }],
    })
    expect(
      vi.mocked(tempWindowTurnstileFetch).mock.calls[0]?.[0],
    ).toMatchObject({
      allowManualVerification: false,
      pageUrl: "https://luna-ai.shop/points",
      fetchUrl: "https://luna-ai.shop/api/v1/user/points/check-in",
      turnstileTokenPlacement: "json-body",
      turnstileParamName: "turnstile_token",
      turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
    })
  })

  it("does not submit when the native page cannot provide a token", async () => {
    vi.mocked(tempWindowTurnstileFetch).mockResolvedValue({
      success: false,
      error: "Turnstile token unavailable",
      turnstile: {
        status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
        hasTurnstile: true,
      },
    })

    await expect(
      lunaAiProvider.checkIn(account, context),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    })
  })

  it("uses the authenticated bearer token for an AccessToken account", async () => {
    const accessTokenAccount = buildSiteAccount({
      ...account,
      authType: AuthTypeEnum.AccessToken,
      account_info: { ...account.account_info, access_token: "access-token" },
    })
    vi.mocked(tempWindowTurnstileFetch).mockResolvedValue({
      success: true,
      status: 200,
      data: {
        code: 0,
        message: "success",
        data: { attendance: { awarded_points: 30 } },
      },
      turnstile: {
        status: TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained,
        hasTurnstile: true,
      },
    })

    await lunaAiProvider.checkIn(accessTokenAccount, context)

    expect(
      vi.mocked(tempWindowTurnstileFetch).mock.calls[0]?.[0],
    ).toMatchObject({
      authType: AuthTypeEnum.AccessToken,
      fetchOptions: expect.objectContaining({
        credentials: "omit",
        headers: expect.objectContaining({
          Authorization: "Bearer access-token",
        }),
      }),
    })
  })

  it("passes recovered mutation admission into the authenticated execution", async () => {
    const beforeRecoveredMutation = vi.fn().mockResolvedValue(true)

    vi.mocked(tempWindowTurnstileFetch).mockResolvedValue({
      success: false,
      error: "Turnstile token unavailable",
      turnstile: {
        status: TEMP_WINDOW_TURNSTILE_STATUSES.Timeout,
        hasTurnstile: true,
      },
    })

    await lunaAiProvider.checkIn(account, {
      ...context,
      beforeRecoveredMutation,
    })

    expect(executeSub2ApiCheckInWithRecovery).toHaveBeenCalledWith(
      expect.any(Object),
      "/api/v1/user/points/check-in",
      expect.any(Function),
      expect.any(Function),
      expect.objectContaining({ beforeRecoveredMutation }),
    )
  })

  it("supplies a fresh read of the points state before retrying an unauthorized claim", async () => {
    const get = vi.spyOn(transport, "fetchApiResponse").mockResolvedValue({
      ok: true,
      status: 200,
      headers: {},
      body: { code: 0, message: "ok", data: { checked_in_today: true } },
    })
    try {
      vi.mocked(executeSub2ApiCheckInWithRecovery).mockImplementationOnce(
        async (request, _endpoint, _run, readStatus) => {
          const state = await readStatus(request)
          if (state.checkedInToday) throw new Error("Already checked in")
          return undefined
        },
      )
      await lunaAiProvider.checkIn(
        {
          ...account,
          authType: AuthTypeEnum.AccessToken,
          account_info: { ...account.account_info, access_token: "test-token" },
        },
        context,
      )
      expect(get).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          endpoint: "/api/v1/user/points",
          options: expect.objectContaining({ method: "GET" }),
        }),
      )
      expect(tempWindowTurnstileFetch).not.toHaveBeenCalled()
    } finally {
      get.mockRestore()
    }
  })

  it("keeps cookie-session requests isolated and does not click the check-in button", async () => {
    vi.mocked(tempWindowTurnstileFetch).mockResolvedValue({
      success: false,
      error: "Turnstile token unavailable",
      turnstile: {
        status: TEMP_WINDOW_TURNSTILE_STATUSES.NotPresent,
        hasTurnstile: false,
      },
    })

    await lunaAiProvider.checkIn(account, context)

    const [params, hooks] = vi.mocked(tempWindowTurnstileFetch).mock.calls[0]!
    expect(hooks?.boundCheckIn?.request.auth.authType).toBe(AuthTypeEnum.Cookie)
    expect(params.cookieAuthSessionCookie).toBeUndefined()
    expect(params).toMatchObject({
      authType: AuthTypeEnum.Cookie,
      fetchOptions: expect.objectContaining({ credentials: "omit" }),
      turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
    })
  })
})
