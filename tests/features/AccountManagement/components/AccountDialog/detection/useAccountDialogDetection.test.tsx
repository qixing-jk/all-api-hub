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

    expect(toast.error).toHaveBeenCalledWith(
      "accountDialog:messages.autoDetectIdentityMismatch",
    )
    expect(setDraft).not.toHaveBeenCalled()
  })
})
