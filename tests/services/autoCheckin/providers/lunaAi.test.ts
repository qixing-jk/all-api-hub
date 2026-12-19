import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { executeSub2ApiCheckInWithRecovery } from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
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

  it("obtains Turnstile in the native points page before posting", async () => {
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

    await expect(
      lunaAiProvider.checkIn(account, context),
    ).resolves.toMatchObject({
      status: "success",
      awards: [{ amount: { value: "30" } }],
    })
    expect(
      vi.mocked(tempWindowTurnstileFetch).mock.calls[0]?.[0],
    ).toMatchObject({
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
    expect(hooks?.dispatchTurnstileFetch).toBeTypeOf("function")
    expect(params.cookieAuthSessionCookie).toBeUndefined()
    expect(params).toMatchObject({
      authType: AuthTypeEnum.Cookie,
      fetchOptions: expect.objectContaining({ credentials: "omit" }),
      turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
    })
  })
})
