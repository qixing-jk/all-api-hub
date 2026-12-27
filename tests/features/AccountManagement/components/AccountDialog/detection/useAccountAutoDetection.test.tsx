import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AUTO_DETECT_FAILURE_REASONS } from "~/constants/autoDetect"
import { DIALOG_MODES } from "~/constants/dialogModes"
import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import { useAccountAutoDetection } from "~/features/AccountManagement/components/AccountDialog/detection/useAccountAutoDetection"
import type { OpenRouterOnboardingStart } from "~/features/AccountManagement/components/AccountDialog/form/useOpenRouterAccountOnboarding"
import { createEmptyAccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/models"
import { AutoDetectErrorType } from "~/services/accounts/utils/autoDetectUtils"
import {
  SITE_REQUEST_SOURCES,
  SITE_REQUEST_WAIT_REASONS,
} from "~/services/apiTransport/requestScheduling"
import {
  getSiteCooldown,
  subscribeSiteCooldown,
} from "~/services/apiTransport/siteRequestLimiter"

vi.mock("~/services/apiTransport/siteRequestLimiter", async (original) => ({
  ...(await original<
    typeof import("~/services/apiTransport/siteRequestLimiter")
  >()),
  getSiteCooldown: vi.fn(),
  subscribeSiteCooldown: vi.fn(() => vi.fn()),
}))

const { autoDetectAccount } = vi.hoisted(() => ({
  autoDetectAccount: vi.fn(),
}))
vi.mock("~/services/accounts/accountAutoDetection", () => ({
  autoDetectAccount,
}))

const { onboardRequestyAccount } = vi.hoisted(() => ({
  onboardRequestyAccount: vi.fn(),
}))
vi.mock("~/services/apiAdapters/requesty/account/accountOnboarding", () => ({
  onboardRequestyAccount,
  requestyOnboardingDefaults: { siteType: "requesty" },
  isCanonicalRequestyUrl: (url: string) =>
    new URL(url).origin === "https://app.requesty.ai",
}))

const { complete } = vi.hoisted(() => ({ complete: vi.fn() }))
const { notifyInfo, notifyWarning } = vi.hoisted(() => ({
  notifyInfo: vi.fn(),
  notifyWarning: vi.fn(),
}))
vi.mock("~/lib/notify", () => ({
  default: {
    info: notifyInfo,
    warning: notifyWarning,
    success: vi.fn(),
    error: vi.fn(),
  },
}))
vi.mock(
  "~/features/AccountManagement/components/AccountDialog/analytics",
  () => ({
    startAccountDialogAnalyticsAction: () => ({ complete }),
  }),
)
vi.mock("~/utils/browser", async (original) => ({
  ...(await original<typeof import("~/utils/browser")>()),
  isExtensionPopup: () => false,
}))

describe("account detection onboarding outcomes", () => {
  beforeEach(() => vi.clearAllMocks())

  const setup = (start: OpenRouterOnboardingStart) => {
    const hook = renderHook(() =>
      useAccountAutoDetection({ isOpen: true, mode: DIALOG_MODES.ADD }),
    )
    const form = {
      applyDetected: vi.fn().mockResolvedValue(true),
      applyRecovery: vi.fn(),
      enterManual: vi.fn(),
      setAccessToken: vi.fn(),
      beforeDetect: vi.fn(),
      onOpenRouterStarted: vi.fn(),
      onManagementKeyCredentialCreated: vi.fn(),
      setAuthType: vi.fn(),
    }
    const run = (
      url = "https://openrouter.ai",
      credentialScope: { url: string; siteType: AccountSiteType } | null = null,
      accessToken = "",
    ) =>
      hook.result.current.run({
        url,
        mode: DIALOG_MODES.ADD,
        isDetected: false,
        draft: { ...createEmptyAccountDialogDraft(), accessToken },
        credentialScope,
        form,
        onboarding: {
          tryPrepareForStart: () => ({
            clearCreatedCredential: false,
            preparation: { run: (work) => work(start) },
          }),
          abandonForOtherAutoDetect: () => ({ clearCreatedCredential: false }),
        },
      })
    return { ...hook, form, run }
  }

  it.each(["already cooling", "completion", "exception"])(
    "keeps the draft and waits when limited during %s",
    async (phase) => {
      const { run, form, result } = setup(vi.fn())
      const until = Date.now() + 60000
      const recoveryData = { userId: "123", username: "known" }
      if (phase !== "already cooling")
        autoDetectAccount.mockImplementationOnce(async () => {
          vi.mocked(getSiteCooldown).mockReturnValue(until)
          if (phase === "exception") throw new Error("rate limited")
          return { success: false, recoveryData }
        })
      else vi.mocked(getSiteCooldown).mockReturnValue(until)
      await act(() => run("https://fixture.example"))
      vi.mocked(getSiteCooldown).mockReset()
      expect(result.current.state.retryAt).toBe(until)
      expect(form.enterManual).not.toHaveBeenCalled()
      if (phase === "completion")
        expect(form.applyRecovery).toHaveBeenCalledWith(
          recoveryData,
          undefined,
          false,
          expect.any(Function),
        )
      if (phase === "already cooling")
        expect(autoDetectAccount).not.toHaveBeenCalled()
    },
  )

  it("keeps the cooldown when recovering the site type invalidates detection", async () => {
    const { run, form, result } = setup(vi.fn())
    const until = Date.now() + 60000
    const recoveryData = { siteType: SITE_TYPES.AIMLAPI }
    autoDetectAccount.mockImplementationOnce(async () => {
      vi.mocked(getSiteCooldown).mockReturnValue(until)
      return { success: false, recoveryData }
    })
    form.applyRecovery.mockImplementationOnce(() => {
      result.current.invalidate()
      return true
    })

    await act(() => run("https://aimlapi.com"))
    vi.mocked(getSiteCooldown).mockReset()
    expect(form.applyRecovery).toHaveBeenCalledOnce()
    expect(form.enterManual).not.toHaveBeenCalled()
    expect(result.current.state).toMatchObject({
      retryAt: until,
      isDetecting: false,
    })
    act(() => result.current.invalidate())
    expect(result.current.state.retryAt).toBeUndefined()
  })

  it("cancels queued detection without changing the draft or entering manual mode", async () => {
    const { run, form, result } = setup(vi.fn())
    let signal: AbortSignal | undefined
    autoDetectAccount.mockImplementationOnce(
      async (_url, _auth, _execution, _cookie, options) => {
        signal = options.isCurrent.probeSignal
        options.isCurrent.probeScheduling.onWait({
          id: 1,
          queuedAt: Date.now(),
          source: SITE_REQUEST_SOURCES.Detection,
          reason: SITE_REQUEST_WAIT_REASONS.Budget,
          earliestAt: Date.now() + 2000,
        })
        await new Promise((resolve) =>
          signal?.addEventListener("abort", resolve),
        )
        options.isCurrent.probeScheduling.onWait({
          id: 2,
          reason: "budget",
          source: "detection",
          queuedAt: Date.now(),
        })
        return { success: false }
      },
    )
    let pending!: Promise<void>
    await act(async () => {
      pending = run("https://fixture.example")
    })
    expect(result.current.state.siteWait?.reason).toBe(
      SITE_REQUEST_WAIT_REASONS.Budget,
    )
    await act(async () => {
      result.current.cancelWait()
      await pending
    })
    const listener = vi.mocked(subscribeSiteCooldown).mock.calls[0]![0]
    act(() => listener())
    vi.mocked(getSiteCooldown).mockReturnValueOnce(Date.now() + 5000)
    act(() => listener())
    expect(result.current.state.retryAt).toBeUndefined()
    expect(signal?.aborted).toBe(true)
    expect(result.current.state.siteWait).toBeUndefined()
    expect(form.enterManual).not.toHaveBeenCalled()
    expect(result.current.state.isDetecting).toBe(false)
  })

  it("creates and detects Requesty from the automatic onboarding entrypoint", async () => {
    const data = {
      siteType: "requesty",
      accessToken: "created-manage-key",
      checkIn: createEmptyAccountDialogDraft().checkIn,
    }
    onboardRequestyAccount.mockResolvedValueOnce({ success: true, data })
    const { run, form, result } = setup(vi.fn())
    await act(() => run("https://app.requesty.ai/api-keys"))
    expect(onboardRequestyAccount).toHaveBeenCalledOnce()
    expect(form.applyDetected).toHaveBeenCalledWith(data, expect.any(Function))
    expect(form.enterManual).not.toHaveBeenCalled()
    expect(result.current.state.detectionError).toBeNull()
  })

  it.each([SITE_TYPES.REQUESTY, SITE_TYPES.OPENROUTER, SITE_TYPES.UNKNOWN])(
    "forwards only a credential owned by the Requesty draft (%s)",
    async (siteType) => {
      onboardRequestyAccount.mockImplementationOnce(
        async ({ accessToken, onCredentialCreated }) => {
          expect(accessToken).toBe(
            siteType === SITE_TYPES.REQUESTY ? "entered-key" : undefined,
          )
          onCredentialCreated("new-key")
          return {
            success: true,
            data: { siteType: "requesty", accessToken: "new-key" },
          }
        },
      )
      const { run, form } = setup(vi.fn())
      await act(() =>
        run(
          "https://app.requesty.ai",
          {
            url: "https://app.requesty.ai",
            siteType,
          },
          "entered-key",
        ),
      )
      expect(
        form.onManagementKeyCredentialCreated,
      ).toHaveBeenCalledExactlyOnceWith(
        "new-key",
        "https://app.requesty.ai",
        "requesty",
      )
    },
  )

  it("keeps Requesty recovery and its actionable failure in the manual form", async () => {
    const recoveryData = { siteType: "requesty", accessToken: "one-time-key" }
    const detailedError = {
      type: "invalid_response",
      message: "Check the API Keys page before retrying",
    }
    onboardRequestyAccount.mockResolvedValueOnce({
      success: false,
      recoveryData,
      detailedError,
    })
    const { run, form, result } = setup(vi.fn())
    await act(() => run("https://app.requesty.ai"))
    expect(form.applyRecovery).toHaveBeenLastCalledWith(
      recoveryData,
      undefined,
      false,
      expect.any(Function),
    )
    expect(form.enterManual).toHaveBeenCalledOnce()
    expect(result.current.state.detectionError).toEqual(detailedError)
  })

  it("reports expected token verification as action required while preserving manual recovery", async () => {
    const recoveryData = { userId: "123", username: "local-only-name" }
    const detailedError = {
      type: AutoDetectErrorType.ACCESS_TOKEN_VERIFICATION_REQUIRED,
      message: "local-only-verification-instructions",
    }
    autoDetectAccount.mockResolvedValueOnce({
      success: false,
      autoDetectFailureReason:
        AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired,
      autoDetectContext: { siteType: "new-api" },
      recoveryData,
      detailedError,
    })
    const { run, form, result } = setup(vi.fn())

    await act(() => run("https://example.com"))

    expect(complete).toHaveBeenCalledExactlyOnceWith(
      "action_required",
      expect.objectContaining({
        insights: expect.objectContaining({
          accountAutoDetectFailureReason: "access_token_verification_required",
          accountAutoDetectIdentityDetected: true,
        }),
      }),
    )
    expect(complete.mock.lastCall?.[1]).not.toHaveProperty("diagnostics")
    expect(JSON.stringify(complete.mock.calls)).not.toContain("local-only")
    expect(form.applyRecovery).toHaveBeenCalledWith(
      recoveryData,
      "new-api",
      true,
      expect.any(Function),
    )
    expect(form.enterManual).toHaveBeenCalledOnce()
    expect(form.applyDetected).not.toHaveBeenCalled()
    expect(result.current.state.detectionError).toEqual(detailedError)
    expect(result.current.state.isDetecting).toBe(false)
  })

  it.each([
    AUTO_DETECT_FAILURE_REASONS.UserDataMissing,
    AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed,
    AUTO_DETECT_FAILURE_REASONS.AccountIdentityMismatch,
    AUTO_DETECT_FAILURE_REASONS.UnexpectedException,
    undefined,
  ])(
    "keeps %s as a failure instead of assuming verification",
    async (reason) => {
      autoDetectAccount.mockResolvedValueOnce({
        success: false,
        autoDetectFailureReason: reason,
        detailedError: {
          type: AutoDetectErrorType.UNKNOWN,
          message: "local-only-error",
        },
      })
      const { run, form } = setup(vi.fn())
      await act(() => run("https://example.com"))

      expect(complete).toHaveBeenCalledExactlyOnceWith(
        "failure",
        expect.objectContaining({
          diagnostics: {
            failure: expect.objectContaining({ stage: "detection" }),
          },
          insights: expect.objectContaining(
            reason ? { accountAutoDetectFailureReason: reason } : {},
          ),
        }),
      )
      expect(form.enterManual).toHaveBeenCalledOnce()
      expect(JSON.stringify(complete.mock.calls)).not.toContain(
        "local-only-error",
      )
    },
  )

  it("keeps an invalidated verification attempt cancelled without applying recovery", async () => {
    let finish!: (value: unknown) => void
    autoDetectAccount.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const { run, form, result } = setup(vi.fn())
    let pending!: Promise<void>
    await act(async () => {
      pending = run("https://example.com")
    })
    act(() => result.current.invalidate())
    await act(async () => {
      finish({
        success: false,
        autoDetectFailureReason:
          AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired,
        recoveryData: { userId: "123" },
      })
      await pending
    })
    expect(complete).toHaveBeenCalledExactlyOnceWith(
      "cancelled",
      expect.any(Object),
    )
    expect(form.applyRecovery).not.toHaveBeenCalled()
    expect(form.enterManual).not.toHaveBeenCalled()
  })

  it("reports a detection timeout without including the upstream message", async () => {
    autoDetectAccount.mockResolvedValueOnce({
      success: false,
      autoDetectContext: undefined,
      detailedError: {
        type: AutoDetectErrorType.TIMEOUT,
        message: "local-only-timeout",
      },
    })
    const { run } = setup(vi.fn())

    await act(() => run("https://example.com"))

    expect(complete).toHaveBeenCalledExactlyOnceWith(
      "failure",
      expect.objectContaining({
        diagnostics: {
          failure: expect.objectContaining({
            category: "timeout",
            stage: "detection",
          }),
        },
      }),
    )
    expect(JSON.stringify(complete.mock.calls)).not.toContain(
      "local-only-timeout",
    )
  })

  it("records a successful retry after verification as success", async () => {
    autoDetectAccount
      .mockResolvedValueOnce({
        success: false,
        autoDetectFailureReason:
          AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired,
      })
      .mockResolvedValueOnce({
        success: true,
        data: {
          siteType: "new-api",
          checkIn: createEmptyAccountDialogDraft().checkIn,
        },
      })
    const { run, form } = setup(vi.fn())
    await act(() => run("https://example.com"))
    await act(() => run("https://example.com"))
    expect(complete.mock.calls.map(([outcome]) => outcome)).toEqual([
      "action_required",
      "success",
    ])
    expect(form.applyDetected).toHaveBeenCalledOnce()
  })

  it("admits only one Requesty create and discards results after a URL change", async () => {
    let finish!: (value: unknown) => void
    let capture!: (credential: string) => void
    onboardRequestyAccount.mockImplementationOnce(({ onCredentialCreated }) => {
      capture = onCredentialCreated
      return new Promise((resolve) => {
        finish = resolve
      })
    })
    const { run, form, result } = setup(vi.fn())
    let pending!: Promise<void>
    await act(async () => {
      pending = run("https://app.requesty.ai")
    })
    await act(() => run("https://app.requesty.ai"))
    expect(onboardRequestyAccount).toHaveBeenCalledOnce()
    act(() => result.current.invalidate())
    await act(async () => {
      capture("late-key")
      finish({
        success: true,
        data: { siteType: "requesty", accessToken: "late-key" },
      })
      await pending
    })
    expect(form.applyRecovery.mock.calls).not.toContainEqual([
      expect.objectContaining({ accessToken: "late-key" }),
      expect.anything(),
    ])
    expect(form.applyDetected).not.toHaveBeenCalled()
    expect(form.onManagementKeyCredentialCreated).not.toHaveBeenCalled()
    expect(form.enterManual).not.toHaveBeenCalled()
  })

  it.each([
    ["cancelled_before_dispatch", false, "cancelled"],
    ["ignored", true, "success"],
    ["ignored", false, "failure"],
  ] as const)(
    "records %s with success=%s without applying stale account data",
    async (status, success, outcome) => {
      const start = vi
        .fn<OpenRouterOnboardingStart>()
        .mockResolvedValue({ status, success })
      const { result, form, run } = setup(start)
      await act(run)
      expect(start).toHaveBeenCalledTimes(1)
      expect(complete).toHaveBeenCalledExactlyOnceWith(
        outcome,
        expect.objectContaining({
          insights: expect.objectContaining({ fallbackUsed: false }),
        }),
      )
      expect(form.applyDetected).not.toHaveBeenCalled()
      expect(form.enterManual).not.toHaveBeenCalled()
      expect(result.current.state.isDetecting).toBe(false)
    },
  )

  it("shows manual fallback errors and records safe failure diagnostics", async () => {
    const { result, form, run } = setup(async ({ onManualFallback }) => {
      onManualFallback({
        error: new Error("private-credential"),
        showDetectionError: true,
      })
      return { status: "manual_fallback", success: false }
    })
    await act(run)
    expect(form.enterManual).toHaveBeenCalledTimes(1)
    expect(form.applyDetected).not.toHaveBeenCalled()
    expect(result.current.state.detectionError).not.toBeNull()
    expect(result.current.state.isDetecting).toBe(false)
    expect(complete).toHaveBeenCalledExactlyOnceWith(
      "failure",
      expect.objectContaining({
        diagnostics: {
          failure: expect.objectContaining({ stage: "detection" }),
        },
        insights: expect.objectContaining({ fallbackUsed: true }),
      }),
    )
    expect(JSON.stringify(complete.mock.calls)).not.toContain(
      "private-credential",
    )
  })
})

describe("Requesty credential reuse notice", () => {
  beforeEach(() => vi.clearAllMocks())

  const setup = () => {
    const hook = renderHook(() =>
      useAccountAutoDetection({ isOpen: true, mode: DIALOG_MODES.ADD }),
    )
    const form = {
      applyDetected: vi.fn().mockResolvedValue(true),
      applyRecovery: vi.fn(),
      enterManual: vi.fn(),
      setAccessToken: vi.fn(),
      beforeDetect: vi.fn(),
      onOpenRouterStarted: vi.fn(),
      onManagementKeyCredentialCreated: vi.fn(),
      setAuthType: vi.fn(),
    }
    const run = () =>
      hook.result.current.run({
        url: "https://app.requesty.ai",
        mode: DIALOG_MODES.ADD,
        isDetected: false,
        draft: createEmptyAccountDialogDraft(),
        credentialScope: null,
        form,
        onboarding: {
          tryPrepareForStart: () => ({
            clearCreatedCredential: false,
            preparation: { run: (work) => work(vi.fn()) },
          }),
          abandonForOtherAutoDetect: () => ({ clearCreatedCredential: false }),
        },
      })
    return { form, run }
  }

  it("tells the user when a stored manage key was reused instead of creating one", async () => {
    onboardRequestyAccount.mockResolvedValueOnce({
      success: true,
      message: "accountDialog:form.credentials.requesty.reusedManageKey",
      data: {
        siteType: "requesty",
        accessToken: "stored-manage-key",
        checkIn: createEmptyAccountDialogDraft().checkIn,
      },
    })
    const { run } = setup()
    await act(run)
    expect(notifyInfo).toHaveBeenCalledExactlyOnceWith(
      "accountDialog:form.credentials.requesty.reusedManageKey",
    )
  })

  it("stays quiet when the onboarding did create a key", async () => {
    onboardRequestyAccount.mockResolvedValueOnce({
      success: true,
      message: "accountDialog:messages.autoDetectSuccess",
      data: {
        siteType: "requesty",
        accessToken: "created-manage-key",
        checkIn: createEmptyAccountDialogDraft().checkIn,
      },
    })
    const { run } = setup()
    await act(run)
    expect(notifyInfo).not.toHaveBeenCalled()
  })
})
