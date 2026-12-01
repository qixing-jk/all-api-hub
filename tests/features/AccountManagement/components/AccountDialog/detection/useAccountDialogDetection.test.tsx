import { act, renderHook } from "@testing-library/react"
import { I18nextProvider } from "react-i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DIALOG_MODES } from "~/constants/dialogModes"
import { SITE_TYPES } from "~/constants/siteType"
import { useAccountDialogDetection } from "~/features/AccountManagement/components/AccountDialog/detection/useAccountDialogDetection"
import toast from "~/lib/notify"
import { AuthTypeEnum } from "~/types"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { testI18n } from "~~/tests/test-utils/i18n"

vi.mock("~/lib/notify", () => ({
  default: Object.assign(vi.fn(), {
    success: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
  }),
}))

describe("useAccountDialogDetection", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("rejects site migration when the saved and detected identities are both empty", async () => {
    const setDraft = vi.fn()
    const data = {
      authType: AuthTypeEnum.AccessToken,
      userId: "",
      siteType: SITE_TYPES.NEW_API,
      checkIn: buildCheckInConfig(),
    }
    const { result } = renderHook(
      () =>
        useAccountDialogDetection({
          context: {
            mode: DIALOG_MODES.EDIT,
            url: "https://api.example.com",
            draft: {
              siteType: SITE_TYPES.UNKNOWN,
              authType: AuthTypeEnum.AccessToken,
              checkIn: buildCheckInConfig(),
              cookieAuthSessionCookie: "",
            } as never,
            formSource: "manual" as never,
            isDetected: false,
            savedAccount: { siteType: SITE_TYPES.UNKNOWN, userId: "" },
          },
          evidence: {
            credentialEvidence: {
              read: () => ({ scope: null, hasAccessToken: false }),
              rememberScope: vi.fn(),
            } as never,
            automaticExecutionPreferenceChangedRef: { current: false },
            checkInDiscoveryBaseSelectionRef: { current: null },
            selectedSiteTypeRef: { current: SITE_TYPES.UNKNOWN },
            hasExplicitAuthTypeRef: { current: false },
          },
          form: {
            setDraft,
            updateDraft: vi.fn(),
            setSiteType: vi.fn(),
            setAccessToken: vi.fn(),
            setAuthType: vi.fn(),
            updateAccessToken: vi.fn(),
            enterForm: vi.fn(),
          },
          autoDetection: {
            clearDetectionError: vi.fn(),
            run: async ({ form }: any) => {
              await form.applyDetected(data, () => true)
            },
          } as never,
          sub2ApiSession: {} as never,
          cookieSession: {} as never,
          currentTab: { rememberCookieStore: vi.fn() } as never,
          onboarding: {} as never,
          duplicateConfirmation: {} as never,
        }),
      {
        wrapper: ({ children }) => (
          <I18nextProvider i18n={testI18n}>{children}</I18nextProvider>
        ),
      },
    )

    await act(async () => {
      await result.current.handleAutoDetect()
    })

    expect(toast.error).not.toHaveBeenCalled()
    expect(result.current.feedback).toMatchObject({
      kind: "saved_identity_missing",
      detectedUserId: "",
    })
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("previews a same-user site migration before changing the draft and supports undo", async () => {
    const originalDraft = {
      siteType: SITE_TYPES.ONE_API,
      authType: AuthTypeEnum.AccessToken,
      accessToken: "old-token",
      checkIn: buildCheckInConfig(),
      cookieAuthSessionCookie: "",
    } as never
    const setDraft = vi.fn()
    const detected = {
      authType: AuthTypeEnum.AccessToken,
      userId: "42",
      siteType: SITE_TYPES.NEW_API,
      accessToken: "new-token",
      checkIn: buildCheckInConfig(),
    }
    const { result } = renderHook(
      () =>
        useAccountDialogDetection({
          context: {
            mode: DIALOG_MODES.EDIT,
            url: "https://api.example.com",
            draft: originalDraft,
            formSource: "manual" as never,
            isDetected: false,
            savedAccount: { siteType: SITE_TYPES.ONE_API, userId: "42" },
          },
          evidence: {
            credentialEvidence: {
              read: () => ({ scope: null, hasAccessToken: false }),
              rememberScope: vi.fn(),
            } as never,
            automaticExecutionPreferenceChangedRef: { current: false },
            checkInDiscoveryBaseSelectionRef: { current: null },
            selectedSiteTypeRef: { current: SITE_TYPES.ONE_API },
            hasExplicitAuthTypeRef: { current: false },
          },
          form: {
            setDraft,
            updateDraft: vi.fn(),
            setSiteType: vi.fn(),
            setAccessToken: vi.fn(),
            setAuthType: vi.fn(),
            updateAccessToken: vi.fn(),
            enterForm: vi.fn(),
          },
          autoDetection: {
            clearDetectionError: vi.fn(),
            run: async ({ form }: any) => {
              await form.applyDetected(detected, () => true)
            },
          } as never,
          sub2ApiSession: {} as never,
          cookieSession: {} as never,
          currentTab: { rememberCookieStore: vi.fn() } as never,
          onboarding: {} as never,
          duplicateConfirmation: {} as never,
        }),
      {
        wrapper: ({ children }) => (
          <I18nextProvider i18n={testI18n}>{children}</I18nextProvider>
        ),
      },
    )

    await act(async () => result.current.handleAutoDetect())
    expect(result.current.feedback).toMatchObject({
      kind: "pending_migration",
      fromSiteType: SITE_TYPES.ONE_API,
      toSiteType: SITE_TYPES.NEW_API,
    })
    expect(setDraft).not.toHaveBeenCalled()

    await act(async () => result.current.confirmMigration())
    expect(result.current.feedback?.kind).toBe("staged_migration")
    expect(setDraft).toHaveBeenCalled()

    act(() => result.current.undoMigration())
    expect(setDraft).toHaveBeenLastCalledWith(originalDraft)
    expect(result.current.feedback).toBeNull()
  })

  it("does not apply a migration after its detection attempt becomes stale", async () => {
    const setDraft = vi.fn()
    const attempt = { current: true }
    const detected = {
      authType: AuthTypeEnum.AccessToken,
      userId: "42",
      siteType: SITE_TYPES.NEW_API,
      accessToken: "new-token",
      checkIn: buildCheckInConfig(),
    }
    const { result } = renderHook(
      () =>
        useAccountDialogDetection({
          context: {
            mode: DIALOG_MODES.EDIT,
            url: "https://api.example.com",
            draft: {
              siteType: SITE_TYPES.ONE_API,
              authType: AuthTypeEnum.AccessToken,
              accessToken: "old-token",
              checkIn: buildCheckInConfig(),
              cookieAuthSessionCookie: "",
            } as never,
            formSource: "manual" as never,
            isDetected: false,
            savedAccount: { siteType: SITE_TYPES.ONE_API, userId: "42" },
          },
          evidence: {
            credentialEvidence: {
              read: () => ({ scope: null, hasAccessToken: false }),
              rememberScope: vi.fn(),
            } as never,
            automaticExecutionPreferenceChangedRef: { current: false },
            checkInDiscoveryBaseSelectionRef: { current: null },
            selectedSiteTypeRef: { current: SITE_TYPES.ONE_API },
            hasExplicitAuthTypeRef: { current: false },
          },
          form: {
            setDraft,
            updateDraft: vi.fn(),
            setSiteType: vi.fn(),
            setAccessToken: vi.fn(),
            setAuthType: vi.fn(),
            updateAccessToken: vi.fn(),
            enterForm: vi.fn(),
          },
          autoDetection: {
            clearDetectionError: vi.fn(),
            run: async ({ form }: any) => {
              await form.applyDetected(detected, () => attempt.current)
            },
          } as never,
          sub2ApiSession: {} as never,
          cookieSession: {} as never,
          currentTab: { rememberCookieStore: vi.fn() } as never,
          onboarding: {} as never,
          duplicateConfirmation: {} as never,
        }),
      {
        wrapper: ({ children }) => (
          <I18nextProvider i18n={testI18n}>{children}</I18nextProvider>
        ),
      },
    )

    await act(async () => result.current.handleAutoDetect())
    expect(result.current.feedback?.kind).toBe("pending_migration")

    attempt.current = false
    await act(async () => result.current.confirmMigration())

    expect(setDraft).not.toHaveBeenCalled()
    expect(result.current.feedback?.kind).toBe("pending_migration")
  })
})
