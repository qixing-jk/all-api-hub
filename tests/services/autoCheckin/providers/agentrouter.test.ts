import { describe, expect, it, vi } from "vitest"

import {
  ACCOUNT_LOGIN_METHODS,
  ACCOUNT_LOGIN_PROVIDERS,
  type AccountLoginProvider,
} from "~/constants/accountLogin"
import { BROWSER_LOGIN_FAILURE_REASONS } from "~/constants/browserLogin"
import { BROWSER_OAUTH_STATUS } from "~/constants/browserOAuth"
import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  canAutomaticallyRetryCheckinResult,
  canManuallyRetryCheckinResult,
} from "~/services/checkin/autoCheckin/execution/resultPolicy"
import {
  agentRouterProvider,
  createAgentRouterProvider,
} from "~/services/checkin/autoCheckin/providers/agentrouter"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const liveDependencies = vi.hoisted(() => ({ login: vi.fn(), status: vi.fn() }))
vi.mock("~/services/accountLogin", () => ({
  loginAccount: liveDependencies.login,
}))
vi.mock("~/services/apiService/agentrouter/status", () => ({
  fetchAgentRouterPublicStatus: liveDependencies.status,
}))

const context = {
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
}
const account = (
  provider: AccountLoginProvider | null = ACCOUNT_LOGIN_PROVIDERS.Github,
) =>
  buildSiteAccount({
    site_url: "https://agentrouter.org",
    site_type: SITE_TYPES.NEW_API,
    authType: AuthTypeEnum.AccessToken,
    checkIn: buildCheckInConfig(provider ? { loginCheckIn: { provider } } : {}),
  })
function setup() {
  const authenticate = vi.fn().mockResolvedValue({
    status: BROWSER_OAUTH_STATUS.Authenticated,
    identity: "1",
    evidence: { checkedIn: true },
  })
  const deps = {
    loginAccount: authenticate,
    fetchStatus: vi.fn().mockResolvedValue({
      success: true,
      data: { system_name: "Agent Router", github_oauth: true },
    }),
    createRequestId: () => "checkin-request",
  }
  return {
    ...deps,
    authenticate,
    provider: createAgentRouterProvider(deps),
  }
}

describe("AgentRouter login check-in", () => {
  it.each([
    [ACCOUNT_LOGIN_PROVIDERS.Github, "GitHub"],
    [ACCOUNT_LOGIN_PROVIDERS.LinuxDo, "Linux DO"],
  ] as const)(
    "retains the challenged provider %s without scheduling another login",
    async (id, label) => {
      const { provider, authenticate } = setup()
      authenticate.mockResolvedValue({
        status: BROWSER_OAUTH_STATUS.InteractionRequired,
        reason: BROWSER_LOGIN_FAILURE_REASONS.AuthorizationVerificationRequired,
      })
      const result = await provider.checkIn(account(id), context)
      expect(result).toMatchObject({
        status: "failed",
        reasonCode: "manual_verification_required",
        messageKey: "autoCheckin:providerFallback.authorizationVerification",
        messageParams: { provider: label },
      })
      expect(
        canAutomaticallyRetryCheckinResult(
          result,
          AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
        ),
      ).toBe(false)
    },
  )
  it.each([
    [
      BROWSER_LOGIN_FAILURE_REASONS.ProviderLoginPage,
      "authentication_required",
      "linuxDoLogin",
    ],
    [
      BROWSER_LOGIN_FAILURE_REASONS.AuthorizationTimeout,
      "authentication_required",
      "linuxDoTimeout",
    ],
  ] as const)(
    "explains Linux DO %s without enabling unattended retries",
    async (reason, reasonCode, key) => {
      const { provider, authenticate } = setup()
      authenticate.mockResolvedValue({
        status: BROWSER_OAUTH_STATUS.InteractionRequired,
        reason,
      })
      const result = await provider.checkIn(
        account(ACCOUNT_LOGIN_PROVIDERS.LinuxDo),
        context,
      )
      expect(result).toMatchObject({
        status: "failed",
        reasonCode,
        messageKey: "autoCheckin:providerFallback." + key,
      })
      expect(
        canAutomaticallyRetryCheckinResult(
          result,
          AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
        ),
      ).toBe(false)
    },
  )

  it("does not queue or offer a new login after an unconfirmed consent submission", async () => {
    const { provider, authenticate } = setup()
    authenticate.mockResolvedValue({
      status: BROWSER_OAUTH_STATUS.Uncertain,
      reason: BROWSER_LOGIN_FAILURE_REASONS.AuthorizationUnconfirmed,
    })
    const result = await provider.checkIn(
      account(ACCOUNT_LOGIN_PROVIDERS.LinuxDo),
      context,
    )
    expect(result).toMatchObject({
      status: "uncertain",
      reasonCode: "mutation_outcome_unknown",
      messageKey: "autoCheckin:skipReasons.mutation_outcome_unknown",
    })
    const methodId = AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn
    expect(canAutomaticallyRetryCheckinResult(result, methodId)).toBe(false)
    expect(
      canManuallyRetryCheckinResult({
        accountId: "17",
        accountName: "member",
        timestamp: 1,
        methodId,
        status: "uncertain",
        reconciliation: "unavailable",
        reasonCode: result.reasonCode,
        messageKey: result.messageKey,
      }),
    ).toBe(false)
  })

  it("explains that the check-in stopped before third-party authorization", async () => {
    const { provider, authenticate } = setup()
    authenticate.mockResolvedValue({
      status: "failed",
      reason: "oauth_preparation_failed",
    })
    await expect(provider.checkIn(account(), context)).resolves.toEqual({
      status: "failed",
      reasonCode: "upstream_error",
      messageKey: "autoCheckin:providerFallback.oauthPreparationFailed",
    })
  })

  it.each([
    [
      "interaction_required",
      "verification_required",
      "failed",
      "manual_verification_required",
    ],
    ["failed", "invalid_response", "failed", "source_unavailable"],
    ["failed", "network_error", "failed", "network_error"],
    [
      "uncertain",
      "verification_required",
      "uncertain",
      "manual_verification_required",
    ],
  ] as const)(
    "keeps the %s / %s cause in the final check-in result",
    async (status, reason, expectedStatus, reasonCode) => {
      const { provider, authenticate } = setup()
      authenticate.mockResolvedValue({ status, reason })
      const result = await provider.checkIn(account(), context)
      expect(result).toMatchObject({
        status: expectedStatus,
        reasonCode,
        messageKey: `autoCheckin:skipReasons.${reason === "verification_required" ? "manual_verification_required" : reasonCode}`,
      })
      if (reason === "verification_required")
        expect(
          canAutomaticallyRetryCheckinResult(
            result,
            AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
          ),
        ).toBe(false)
    },
  )
  it("requires complete saved password credentials before starting login check-in", async () => {
    const { provider, authenticate } = setup()
    const saved = account()
    saved.login = { methodId: ACCOUNT_LOGIN_METHODS.Password }
    await expect(provider.checkIn(saved, context)).resolves.toMatchObject({
      status: "failed",
      reasonCode: "authentication_required",
    })
    expect(authenticate).not.toHaveBeenCalled()
  })
  it("uses saved password credentials only when password was explicitly selected, without claiming an OAuth identity", async () => {
    const { provider, authenticate } = setup()
    const saved = account()
    saved.login = {
      methodId: ACCOUNT_LOGIN_METHODS.Password,
      credentials: { username: "alice", password: "secret" },
    }
    await expect(provider.checkIn(saved, context)).resolves.toMatchObject({
      status: "success",
    })
    expect(authenticate).toHaveBeenCalledWith(
      expect.objectContaining({
        account: saved,
        methodId: ACCOUNT_LOGIN_METHODS.Password,
      }),
    )
  })

  it("preserves an uncertain password login rather than reporting check-in success", async () => {
    const { provider, authenticate } = setup()
    const saved = account()
    saved.login = {
      methodId: ACCOUNT_LOGIN_METHODS.Password,
      credentials: { username: "alice", password: "secret" },
    }
    authenticate.mockResolvedValue({ status: "uncertain" })
    const result = await provider.checkIn(saved, context)
    expect(result.status).toBe("uncertain")
    expect(result.reasonCode).toBe("checkin_unconfirmed")
  })
  it.each([SITE_TYPES.NEW_API, SITE_TYPES.ONE_API, SITE_TYPES.UNKNOWN])(
    "works on %s accounts without changing authentication",
    async (siteType) => {
      const { provider, authenticate } = setup()
      const saved = account()
      saved.site_type = siteType
      const before = structuredClone(saved)
      await expect(provider.checkIn(saved, context)).resolves.toMatchObject({
        status: "success",
      })
      expect(saved).toEqual(before)
      expect(authenticate).toHaveBeenCalledWith({
        account: saved,
        methodId: "github",
        requestId: "checkin-request",
        attended: false,
        sessionMode: "fresh",
      })
    },
  )
  it("uses the provider selected in check-in settings", async () => {
    const { provider, authenticate } = setup()
    const saved = account(ACCOUNT_LOGIN_PROVIDERS.LinuxDo)
    await provider.checkIn(saved, context)
    expect(authenticate).toHaveBeenCalledWith({
      account: saved,
      methodId: "linuxdo",
      requestId: "checkin-request",
      attended: false,
      sessionMode: "fresh",
    })
  })

  it.each([
    TEMP_WINDOW_REQUEST_SOURCES.Background,
    TEMP_WINDOW_REQUEST_SOURCES.Popup,
    TEMP_WINDOW_REQUEST_SOURCES.Options,
    TEMP_WINDOW_REQUEST_SOURCES.Sidepanel,
  ])(
    "keeps login check-in unattended when the run came from %s",
    async (source) => {
      const { provider, authenticate } = setup()
      await provider.checkIn(account(), {
        ...context,
        tempWindowRequestSource: source,
      })
      expect(authenticate).toHaveBeenCalledWith(
        expect.objectContaining({ attended: false }),
      )
    },
  )
  it("does not fall back to GitHub when no provider is selected", async () => {
    const { provider, authenticate } = setup()
    await expect(
      provider.checkIn(account(null), context),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "login_provider_required",
      messageKey: "autoCheckin:providerFallback.loginProviderRequired",
    })
    expect(authenticate).not.toHaveBeenCalled()
  })

  it("keeps a missing login method out of the automatic retry queue", async () => {
    const { provider } = setup()

    const result = await provider.checkIn(account(null), context)

    // No run can succeed until the user picks a login method, so the retry
    // queue has to treat this as a dead end.
    expect(
      canAutomaticallyRetryCheckinResult(
        result,
        AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
      ),
    ).toBe(false)
  })

  it("rejects an unknown persisted provider without a login attempt", async () => {
    const { provider, authenticate } = setup()
    const saved = account()
    saved.checkIn.loginCheckIn = { provider: "untrusted" as never }
    await expect(provider.checkIn(saved, context)).resolves.toMatchObject({
      status: "failed",
      messageKey: "autoCheckin:providerFallback.loginProviderRequired",
    })
    expect(authenticate).not.toHaveBeenCalled()
  })
  it.each([false, undefined])(
    "does not report success without confirmed check-in (%s)",
    async (checkedIn) => {
      const { provider, authenticate } = setup()
      authenticate.mockResolvedValue({
        status: BROWSER_OAUTH_STATUS.Authenticated,
        identity: "1",
        evidence: { checkedIn },
      })
      await expect(provider.checkIn(account(), context)).resolves.toMatchObject(
        { status: "uncertain", reasonCode: "checkin_unconfirmed" },
      )
    },
  )
  it.each([
    BROWSER_OAUTH_STATUS.IdentityMismatch,
    BROWSER_OAUTH_STATUS.Failed,
    BROWSER_OAUTH_STATUS.Cancelled,
  ])("reports %s as an upstream failure", async (status) => {
    const { provider, authenticate } = setup()
    authenticate.mockResolvedValue({ status })
    await expect(provider.checkIn(account(), context)).resolves.toMatchObject({
      status: "failed",
      reasonCode: "upstream_error",
    })
  })
  it("treats authentication without optional evidence as an uncertain check-in", async () => {
    const { provider, authenticate } = setup()
    authenticate.mockResolvedValue({ status: "authenticated", identity: "1" })
    await expect(provider.checkIn(account(), context)).resolves.toMatchObject({
      status: "uncertain",
      reasonCode: "checkin_unconfirmed",
    })
  })
  it("reports required browser interaction", async () => {
    const { provider, authenticate } = setup()
    authenticate.mockResolvedValue({
      status: BROWSER_OAUTH_STATUS.InteractionRequired,
    })
    await expect(provider.checkIn(account(), context)).resolves.toMatchObject({
      status: "failed",
      reasonCode: "authentication_required",
    })
  })

  it("reports a session busy with another login without claiming it expired", async () => {
    const { provider, authenticate } = setup()
    authenticate.mockResolvedValue({
      status: BROWSER_OAUTH_STATUS.SessionBusy,
    })
    const result = await provider.checkIn(account(), context)
    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "session_busy",
      messageKey: "autoCheckin:providerFallback.sessionBusy",
    })
  })

  it.each(["Agent Router", "agent router", "AgentRouter", "Agent Router Pro"])(
    "discovers the deployment with system_name %s without requiring OAuth flags",
    async (system_name) => {
      const { provider, fetchStatus } = setup()
      fetchStatus.mockResolvedValue({
        success: true,
        data: { system_name },
      })
      await expect(
        provider.detect!({ account: account(), observedAt: 123 }),
      ).resolves.toMatchObject({ outcome: "matched" })
    },
  )

  it.each(["New API", "One API", "Router", "Agent", "", undefined])(
    "rejects discovery when system_name is %s",
    async (system_name) => {
      const { provider, fetchStatus } = setup()
      fetchStatus.mockResolvedValue({
        success: true,
        data: { system_name },
      })
      await expect(
        provider.detect!({ account: account(), observedAt: 123 }),
      ).resolves.toMatchObject({ outcome: "unsupported" })
    },
  )

  it("rejects discovery when status request fails", async () => {
    const { provider, fetchStatus } = setup()
    fetchStatus.mockResolvedValue({
      success: false,
      data: { system_name: "Agent Router" },
    })
    await expect(
      provider.detect!({ account: account(), observedAt: 123 }),
    ).resolves.toMatchObject({ outcome: "unsupported" })
  })

  it.each([
    "https://other.example",
    "http://agentrouter.org",
    "https://agentrouter.org.attacker.example",
    "https://agentrouter.org:444",
    "http://ps.air-outer.com",
    "https://ps.air-outer.com.attacker.example",
    "https://ps.air-outer.com:444",
  ])("rejects %s before requests or login", async (site_url) => {
    const { provider, authenticate, fetchStatus } = setup()
    const saved = { ...account(), site_url }
    await expect(
      provider.detect!({ account: saved, observedAt: 123 }),
    ).resolves.toMatchObject({ outcome: "unsupported" })
    await expect(provider.checkIn(saved, context)).resolves.toMatchObject({
      status: "failed",
    })
    expect(authenticate).not.toHaveBeenCalled()
    expect(fetchStatus).not.toHaveBeenCalled()
  })
  it("accepts known mirror ps.air-outer.com for detection and check-in", async () => {
    const { provider, authenticate, fetchStatus } = setup()
    const saved = { ...account(), site_url: "https://ps.air-outer.com" }
    await expect(
      provider.detect!({ account: saved, observedAt: 123 }),
    ).resolves.toMatchObject({ outcome: "matched" })
    await expect(provider.checkIn(saved, context)).resolves.toMatchObject({
      status: "success",
    })
    expect(fetchStatus).toHaveBeenCalled()
    expect(authenticate).toHaveBeenCalledWith(
      expect.objectContaining({
        account: saved,
      }),
    )
  })
  it("requires an account identity", async () => {
    const { provider, authenticate } = setup()
    const saved = account()
    saved.account_info.id = ""
    expect(provider.getReadiness(saved)).toMatchObject({ ready: false })
    await expect(provider.checkIn(saved, context)).resolves.toMatchObject({
      status: "failed",
    })
    expect(authenticate).not.toHaveBeenCalled()
  })
  it("wires public discovery and login without forwarding saved credentials", async () => {
    const saved = account()
    liveDependencies.status.mockResolvedValue({
      success: true,
      data: { system_name: "Agent Router", github_oauth: true },
    })
    expect(agentRouterProvider.getReadiness(saved)).toEqual({ ready: true })
    await expect(
      agentRouterProvider.detect!({ account: saved, observedAt: 123 }),
    ).resolves.toMatchObject({ outcome: "matched" })
    expect(liveDependencies.status).toHaveBeenCalledWith(
      {
        baseUrl: saved.site_url,
        auth: { authType: AuthTypeEnum.None },
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      },
      undefined,
    )
    liveDependencies.login.mockResolvedValue({
      status: BROWSER_OAUTH_STATUS.Authenticated,
      identity: saved.account_info.id,
      evidence: { checkedIn: true },
    })
    await expect(
      agentRouterProvider.checkIn(saved, context),
    ).resolves.toMatchObject({ status: "success" })
    expect(liveDependencies.login).toHaveBeenCalledWith(
      expect.objectContaining({
        account: saved,
        methodId: "github",
        requestId: expect.any(String),
      }),
    )
  })
})
