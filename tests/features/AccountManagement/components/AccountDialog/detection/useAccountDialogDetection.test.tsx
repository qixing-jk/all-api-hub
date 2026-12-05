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

function renderDetectionForSavedAccount(input: {
  detectedUserId?: string
  detectedSiteType?: (typeof SITE_TYPES)[keyof typeof SITE_TYPES]
  detectedAuthType?: AuthTypeEnum
  cookieImportSucceeds?: boolean
  omitDetectedAuthType?: boolean
  importCookieAutomatically?: () => Promise<boolean>
  cookieImportSucceeds?: boolean
  recoveryAuthType?: AuthTypeEnum
  omitRecoveryAuthType?: boolean
  draftAuthType?: AuthTypeEnum
  verificationRequired?: boolean
  savedUserId: string
  recovery?: boolean
  omitCurrent?: boolean
  isCurrent?: () => boolean
}) {
  const setDraft = vi.fn()
  const setSiteType = vi.fn()
  const setAccessToken = vi.fn()
  const setAuthType = vi.fn()
  const updateDraft = vi.fn((update: (previous: any) => unknown) =>
    update({
      siteType: SITE_TYPES.ANYROUTER,
      authType: input.draftAuthType ?? AuthTypeEnum.AccessToken,
      accessToken: "saved-token",
      aimlApiKey: "",
      checkIn: buildCheckInConfig(),
      cookieAuthSessionCookie: "",
      exchangeRate: "",
      username: "",
      userId: input.savedUserId,
      sub2apiUseRefreshToken: false,
      sub2apiRefreshToken: "",
      sub2apiTokenExpiresAt: null,
    }),
  )
  const detected = {
    ...(input.omitDetectedAuthType
      ? {}
      : { authType: input.detectedAuthType ?? AuthTypeEnum.AccessToken }),
    userId: input.detectedUserId,
    siteType: input.detectedSiteType ?? SITE_TYPES.NEW_API,
    accessToken: "verified-token",
    checkIn: buildCheckInConfig(),
  }
  const { result } = renderHook(
    () =>
      useAccountDialogDetection({
        context: {
          mode: DIALOG_MODES.EDIT,
          url: "https://api.example.com",
          draft: {
            siteType: SITE_TYPES.ANYROUTER,
            authType: input.draftAuthType ?? AuthTypeEnum.AccessToken,
            accessToken: "saved-token",
            checkIn: buildCheckInConfig(),
            cookieAuthSessionCookie: "",
          } as never,
          formSource: "manual" as never,
          isDetected: false,
          savedAccount: {
            siteType: SITE_TYPES.ANYROUTER,
            userId: input.savedUserId,
          },
        },
        evidence: {
          credentialEvidence: {
            read: () => ({ scope: null, hasAccessToken: false }),
            rememberScope: vi.fn(),
          } as never,
          automaticExecutionPreferenceChangedRef: { current: false },
          checkInDiscoveryBaseSelectionRef: { current: null },
          selectedSiteTypeRef: { current: SITE_TYPES.ANYROUTER },
          hasExplicitAuthTypeRef: { current: false },
        },
        form: {
          setDraft,
          updateDraft,
          setSiteType,
          setAccessToken,
          setAuthType,
          updateAccessToken: vi.fn(),
          enterForm: vi.fn(),
        },
        autoDetection: {
          clearDetectionError: vi.fn(),
          run: async ({ form }: any) => {
            if (input.recovery) {
              const recoveryData = {
                ...(input.omitRecoveryAuthType
                  ? {}
                  : {
                      authType:
                        input.recoveryAuthType ?? AuthTypeEnum.AccessToken,
                    }),
                userId: input.detectedUserId,
                siteType: input.detectedSiteType ?? SITE_TYPES.NEW_API,
                accessToken: "recovered-token",
              }
              if (input.omitCurrent) {
                form.applyRecovery(
                  recoveryData,
                  input.detectedSiteType ?? SITE_TYPES.NEW_API,
                  true,
                )
              } else {
                form.applyRecovery(
                  recoveryData,
                  input.detectedSiteType ?? SITE_TYPES.NEW_API,
                  input.verificationRequired ?? true,
                  input.isCurrent ?? (() => true),
                )
              }
            } else {
              await form.applyDetected(detected, () => true)
            }
          },
        } as never,
        sub2ApiSession: { hasUserChangedRefreshMode: () => false } as never,
        cookieSession: {
          importAutomatically:
            input.importCookieAutomatically ??
            (async () => input.cookieImportSucceeds ?? true),
        } as never,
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

  return {
    result,
    setDraft,
    setSiteType,
    setAccessToken,
    setAuthType,
    updateDraft,
  }
}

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

  it("keeps the saved account draft when detection cannot provide its identity", async () => {
    const { result, setDraft } = renderDetectionForSavedAccount({
      savedUserId: "42",
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "detected_identity_missing",
      suggestedSiteType: SITE_TYPES.NEW_API,
    })
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("rejects migration when detection identifies another saved identity", async () => {
    const { result, setDraft } = renderDetectionForSavedAccount({
      detectedUserId: "43",
      savedUserId: "42",
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "identity_mismatch",
      detectedUserId: "43",
      suggestedSiteType: SITE_TYPES.NEW_API,
    })
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("confirms verified recovery migration and clears a token that needs re-verification", async () => {
    const { result, setSiteType, setAccessToken, setAuthType, updateDraft } =
      renderDetectionForSavedAccount({
        detectedUserId: "42",
        savedUserId: "42",
        recovery: true,
      })

    await act(async () => result.current.handleAutoDetect())
    expect(result.current.feedback?.kind).toBe("pending_migration")

    await act(async () => result.current.confirmMigration())

    expect(setSiteType).toHaveBeenCalledWith(SITE_TYPES.NEW_API)
    expect(setAccessToken).toHaveBeenCalledWith("")
    expect(setAuthType).toHaveBeenCalledWith(AuthTypeEnum.AccessToken)
    expect(updateDraft).toHaveBeenCalledOnce()
    expect(result.current.feedback?.kind).toBe("staged_migration")

    act(() => result.current.undoMigration())

    expect(result.current.feedback).toBeNull()
  })

  it("defaults recovery migration attempts to current", async () => {
    const { result, setSiteType } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      savedUserId: "42",
      recovery: true,
      omitCurrent: true,
    })

    await act(async () => result.current.handleAutoDetect())
    await act(async () => result.current.confirmMigration())

    expect(setSiteType).toHaveBeenCalledWith(SITE_TYPES.NEW_API)
    expect(result.current.feedback?.kind).toBe("staged_migration")
  })

  it("does nothing when migration confirmation has no pending change", async () => {
    const { result, setDraft, setSiteType } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      savedUserId: "42",
    })

    await act(async () => result.current.confirmMigration())

    expect(result.current.feedback).toBeNull()
    expect(setDraft).not.toHaveBeenCalled()
    expect(setSiteType).not.toHaveBeenCalled()
  })

  it("does not restore a migration snapshot when undo is used before staging", async () => {
    const { result, setDraft } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      savedUserId: "42",
    })

    act(() => result.current.undoMigration())

    expect(result.current.feedback).toBeNull()
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("uses detected auth type when staging a cookie-to-token detection migration", async () => {
    const { result } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      detectedAuthType: AuthTypeEnum.AccessToken,
      draftAuthType: AuthTypeEnum.Cookie,
      savedUserId: "42",
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "pending_migration",
      fromAuthType: AuthTypeEnum.Cookie,
      toAuthType: AuthTypeEnum.AccessToken,
      clearsCookie: true,
    })
  })

  it("keeps a pending migration when automatic cookie import fails", async () => {
    const { result, setDraft } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      detectedAuthType: AuthTypeEnum.Cookie,
      detectedSiteType: SITE_TYPES.NEW_API,
      cookieImportSucceeds: false,
      savedUserId: "42",
    })

    await act(async () => result.current.handleAutoDetect())
    expect(result.current.feedback?.kind).toBe("pending_migration")

    await act(async () => result.current.confirmMigration())

    expect(result.current.feedback?.kind).toBe("pending_migration")
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("does not apply a migration after the user keeps the current setup during cookie import", async () => {
    let resolveCookieImport!: (succeeded: boolean) => void
    const cookieImport = new Promise<boolean>((resolve) => {
      resolveCookieImport = resolve
    })
    const { result, setDraft } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      detectedAuthType: AuthTypeEnum.Cookie,
      detectedSiteType: SITE_TYPES.NEW_API,
      importCookieAutomatically: () => cookieImport,
      savedUserId: "42",
    })

    await act(async () => result.current.handleAutoDetect())
    let confirmation!: Promise<void>
    act(() => {
      confirmation = result.current.confirmMigration()
    })
    act(() => result.current.keepCurrentSetup())
    resolveCookieImport(true)
    await act(async () => confirmation)

    expect(setDraft).not.toHaveBeenCalled()
    expect(result.current.feedback).toBeNull()
  })

  it("keeps the draft auth type when detection omits its auth type", async () => {
    const { result } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      draftAuthType: AuthTypeEnum.Cookie,
      omitDetectedAuthType: true,
      savedUserId: "42",
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "pending_migration",
      fromAuthType: AuthTypeEnum.Cookie,
      toAuthType: AuthTypeEnum.Cookie,
      clearsCookie: false,
    })
  })

  it("keeps a cookie-to-token change visible until the user confirms migration", async () => {
    const { result, setAuthType } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      savedUserId: "42",
      recovery: true,
      draftAuthType: AuthTypeEnum.Cookie,
      recoveryAuthType: AuthTypeEnum.AccessToken,
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "pending_migration",
      fromAuthType: AuthTypeEnum.Cookie,
      toAuthType: AuthTypeEnum.AccessToken,
      clearsCookie: true,
    })
    expect(setAuthType).not.toHaveBeenCalled()

    await act(async () => result.current.confirmMigration())

    expect(setAuthType).toHaveBeenCalledWith(AuthTypeEnum.AccessToken)
  })

  it("uses the saved auth type when recovery does not report one", async () => {
    const { result } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      savedUserId: "42",
      recovery: true,
      draftAuthType: AuthTypeEnum.Cookie,
      omitRecoveryAuthType: true,
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "pending_migration",
      fromAuthType: AuthTypeEnum.Cookie,
      toAuthType: AuthTypeEnum.Cookie,
      clearsCookie: false,
    })
  })

  it("preserves a valid token when recovery does not require verification", async () => {
    const { result, setAccessToken, setAuthType } =
      renderDetectionForSavedAccount({
        detectedUserId: "42",
        savedUserId: "42",
        recovery: true,
        verificationRequired: false,
      })

    await act(async () => result.current.handleAutoDetect())
    await act(async () => result.current.confirmMigration())

    expect(setAccessToken).not.toHaveBeenCalled()
    expect(setAuthType).not.toHaveBeenCalled()
    expect(result.current.feedback?.kind).toBe("staged_migration")
  })

  it("clears a pending recovery migration when the user keeps the current setup", async () => {
    const { result, setDraft } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      savedUserId: "42",
      recovery: true,
    })

    await act(async () => result.current.handleAutoDetect())
    expect(result.current.feedback?.kind).toBe("pending_migration")

    act(() => result.current.keepCurrentSetup())

    expect(result.current.feedback).toBeNull()
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("does not label an identity mismatch as a site migration when the site type is unchanged", async () => {
    const { result, setDraft } = renderDetectionForSavedAccount({
      detectedUserId: "43",
      detectedSiteType: SITE_TYPES.ANYROUTER,
      savedUserId: "42",
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "identity_mismatch",
      detectedUserId: "43",
    })
    expect(result.current.feedback).not.toHaveProperty("suggestedSiteType")
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("applies same-site recovery without treating it as a site migration", async () => {
    const { result, setDraft, setSiteType, updateDraft } =
      renderDetectionForSavedAccount({
        detectedUserId: "42",
        detectedSiteType: SITE_TYPES.ANYROUTER,
        savedUserId: "42",
        recovery: true,
      })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toBeNull()
    expect(setSiteType).not.toHaveBeenCalled()
    expect(updateDraft).toHaveBeenCalledOnce()
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("does not continue recovery when its detection attempt is already stale", async () => {
    const { result, setDraft, setSiteType } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      savedUserId: "42",
      recovery: true,
      isCurrent: () => false,
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toBeNull()
    expect(setSiteType).not.toHaveBeenCalled()
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("keeps a recovery migration pending when its detection attempt becomes stale", async () => {
    const isCurrent = vi
      .fn()
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(true)
      .mockReturnValue(false)
    const { result, setDraft } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      savedUserId: "42",
      recovery: true,
      isCurrent,
    })

    await act(async () => result.current.handleAutoDetect())
    expect(result.current.feedback?.kind).toBe("pending_migration")

    await act(async () => result.current.confirmMigration())

    expect(setDraft).not.toHaveBeenCalled()
    expect(result.current.feedback?.kind).toBe("pending_migration")
    expect(isCurrent).toHaveBeenCalledTimes(3)
  })

  it("does not stage recovery when the saved account has no comparable identity", async () => {
    const { result, setDraft } = renderDetectionForSavedAccount({
      detectedUserId: "42",
      savedUserId: "",
      recovery: true,
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "saved_identity_missing",
      detectedUserId: "42",
      suggestedSiteType: SITE_TYPES.NEW_API,
    })
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("keeps the identity missing feedback explicit when neither saved nor detected ID exists", async () => {
    const { result, setDraft } = renderDetectionForSavedAccount({
      savedUserId: "",
      recovery: true,
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "saved_identity_missing",
      detectedUserId: "",
      suggestedSiteType: SITE_TYPES.NEW_API,
    })
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("rejects recovery that identifies a different saved account", async () => {
    const { result, setDraft } = renderDetectionForSavedAccount({
      detectedUserId: "43",
      savedUserId: "42",
      recovery: true,
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "identity_mismatch",
      detectedUserId: "43",
      suggestedSiteType: SITE_TYPES.NEW_API,
    })
    expect(setDraft).not.toHaveBeenCalled()
  })

  it("asks for identity confirmation when recovery cannot verify the saved account", async () => {
    const { result, setDraft } = renderDetectionForSavedAccount({
      savedUserId: "42",
      recovery: true,
    })

    await act(async () => result.current.handleAutoDetect())

    expect(result.current.feedback).toMatchObject({
      kind: "detected_identity_missing",
      suggestedSiteType: SITE_TYPES.NEW_API,
    })
    expect(setDraft).not.toHaveBeenCalled()
  })
})
