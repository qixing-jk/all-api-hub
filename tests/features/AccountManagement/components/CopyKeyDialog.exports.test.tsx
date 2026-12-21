import type { AccountKeyCreationResult } from "~/services/accounts/keys/accountKeyCreation"
import { createAccountKeyResourceCreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import {
  buildKeyRevealPermissionError,
  buildNewApiKeyCreationResult,
} from "~~/tests/test-utils/accountKeyFixtures"

import "./copyKeyDialogMocks"

import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import CopyKeyDialog from "~/features/AccountManagement/components/CopyKeyDialog"
import { TOKEN_PROVISIONING_TEST_IDS } from "~/features/TokenProvisioning/testIds"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { AuthTypeEnum } from "~/types"
import { act, render, screen, waitFor } from "~~/tests/test-utils/render"

import {
  captureApiCredentialProfileMock,
  ccSwitchDialogMock,
  claudeCodeRouterDialogMock,
  completeProductAnalyticsActionMock,
  createApiCredentialProfileMock,
  fetchAccountTokensMock,
  kelivoExportDialogMock,
  kiloCodeExportDialogMock,
  kiloCodeProfileExportDialogMock,
  loggerErrorMock,
  openInCherryStudioMock,
  openWithAccountMock,
  resolveApiTokenKeyMock,
  startProductAnalyticsActionMock,
  toastErrorMock,
  toastSuccessMock,
  userPreferencesContextMock,
} from "./copyKeyDialogMocks"
import {
  ACCOUNT,
  AIHUBMIX_ACCOUNT,
  createDeferred,
  renderExpandedServiceCredentialDialog,
  selectExportAction,
  setupCopyKeyDialogTestDefaults,
  TOKEN,
} from "./copyKeyDialogTestSupport"

async function renderExpandedDetails(account = ACCOUNT) {
  const user = userEvent.setup()

  render(<CopyKeyDialog isOpen={true} onClose={() => {}} account={account} />)

  await user.click(
    await screen.findByRole("button", {
      name: "keyManagement:actions.detailsFor",
    }),
  )

  return user
}

const { manualCreation } = vi.hoisted(() => ({
  manualCreation: { current: null as AccountKeyCreationResult | null },
}))
vi.mock("~/features/TokenProvisioning/creation/AddTokenDialog", () => ({
  default: ({
    isOpen,
    onSuccess,
  }: {
    isOpen: boolean
    onSuccess: (result: AccountKeyCreationResult) => void
  }) =>
    isOpen ? (
      <button onClick={() => onSuccess(manualCreation.current!)}>
        Submit native key
      </button>
    ) : null,
}))

describe("CopyKeyDialog exports and service credentials", () => {
  beforeEach(() => {
    setupCopyKeyDialogTestDefaults()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("does not copy a secret resolved after AccountList clears the dialog account", async () => {
    const pending = createDeferred<string>()
    fetchAccountTokensMock.mockResolvedValueOnce([
      { ...TOKEN, key: "sk-masked********" },
    ])
    resolveApiTokenKeyMock.mockReturnValueOnce(pending.promise)
    const user = userEvent.setup()
    const { rerender } = render(
      <CopyKeyDialog isOpen onClose={() => {}} account={ACCOUNT} />,
    )
    await user.click(
      await screen.findByRole(
        "button",
        { name: "keyManagement:actions.detailsFor" },
        { timeout: 10_000 },
      ),
    )
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    )
    await waitFor(() => expect(resolveApiTokenKeyMock).toHaveBeenCalled())
    rerender(<CopyKeyDialog isOpen={false} onClose={() => {}} account={null} />)
    await act(async () => {
      pending.resolve("sk-late-secret")
    })
    expect(writeText).not.toHaveBeenCalled()
  })

  it("copies the resolved full key when inventory is masked", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      {
        ...TOKEN,
        key: "sk-abcd************wxyz",
      },
    ])
    resolveApiTokenKeyMock.mockResolvedValueOnce("sk-full-secret")

    const user = await renderExpandedDetails()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    )

    await waitFor(() => {
      expect(resolveApiTokenKeyMock).toHaveBeenCalled()
      expect(writeText).toHaveBeenCalledWith("sk-full-secret")
      expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.CopyApiKey,
        surfaceId:
          PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      })
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
      )
    })
  })

  it("tracks Cherry Studio export for a copied account token", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])
    resolveApiTokenKeyMock.mockResolvedValueOnce("sk-full-secret")

    const user = await renderExpandedDetails()

    await selectExportAction(user, "keyManagement:actions.useInCherry")

    await waitFor(() => {
      expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportAccountTokenToCherryStudio,
        surfaceId:
          PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      })
      expect(openInCherryStudioMock).toHaveBeenCalledWith(
        expect.objectContaining({
          providerId: "acc-1",
          apiKey: "sk-full-secret",
        }),
      )
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
      )
    })
  })

  it.each([
    { account: ACCOUNT, baseUrl: "https://example.com" },
    {
      account: { ...ACCOUNT, baseUrl: "https://example.com/v1" },
      baseUrl: "https://example.com/v1",
    },
    {
      account: {
        ...ACCOUNT,
        name: "NofxOne",
        siteType: SITE_TYPES.NOFXONE,
        baseUrl: "https://nofxone.com",
        authType: AuthTypeEnum.Cookie,
      },
      baseUrl: "https://global.nofx.one",
    },
  ])(
    "opens an editable Kelivo export dialog with endpoint $baseUrl",
    async ({ account, baseUrl }) => {
      fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])
      resolveApiTokenKeyMock.mockResolvedValueOnce("sk-full-secret")
      const user = await renderExpandedDetails(account)

      await selectExportAction(
        user,
        "keyManagement:actions.copyKelivoImportCode",
      )

      await waitFor(() => {
        expect(kelivoExportDialogMock).toHaveBeenCalledWith(
          expect.objectContaining({
            isOpen: true,
            initialValue: {
              apiType: API_TYPES.OPENAI_COMPATIBLE,
              name: `${account.name} - default`,
              baseUrl,
              apiKey: "sk-full-secret",
            },
          }),
        )
      })
      expect(startProductAnalyticsActionMock).not.toHaveBeenCalled()
    },
  )

  it("reports Cherry Studio export failures without leaving the action pending", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])
    openInCherryStudioMock.mockImplementationOnce(() => {
      throw new Error("Cherry Studio is unavailable")
    })
    const user = await renderExpandedDetails()

    await selectExportAction(user, "keyManagement:actions.useInCherry")

    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
      )
      expect(toastErrorMock).toHaveBeenCalledWith(
        "messages:errors.operation.failed",
      )
    })
  })

  it("tracks managed-site single token import when the copied token flow opens", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])
    openWithAccountMock.mockImplementationOnce(
      async (_account, _token, onResult) => {
        onResult({ success: false, message: "managed import failed" })
        return { opened: true }
      },
    )

    const user = await renderExpandedDetails()

    await selectExportAction(user, "keyManagement:actions.importToManagedSite")

    await waitFor(() => {
      expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteChannels,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.ImportManagedSiteSingleToken,
        surfaceId:
          PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      })
      expect(openWithAccountMock).toHaveBeenCalledWith(
        expect.objectContaining({ id: "acc-1" }),
        expect.objectContaining({
          source: "account_key_resource",
          legacyTokenId: 1,
        }),
        expect.any(Function),
      )
      expect(toastErrorMock).toHaveBeenCalledWith("managed import failed")
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
      )
    })
  })

  it("tracks managed-site import failure when opening the flow rejects", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])
    openWithAccountMock.mockRejectedValueOnce(
      new Error("managed import unavailable"),
    )

    const user = await renderExpandedDetails()

    await selectExportAction(user, "keyManagement:actions.importToManagedSite")

    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        },
      )
      expect(toastErrorMock).toHaveBeenCalledWith(
        "messages:errors.operation.failed",
      )
    })
  })

  it("marks successful managed-site onboarding even when no flow opens", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])
    userPreferencesContextMock.markGatewayGuidanceOnboardingCompleted.mockReset()
    openWithAccountMock.mockImplementationOnce(
      async (_account, _token, onResult) => {
        onResult({ success: true })
        return { opened: false, deferred: false }
      },
    )
    const user = await renderExpandedDetails()

    await selectExportAction(user, "keyManagement:actions.importToManagedSite")

    await waitFor(() => {
      expect(
        userPreferencesContextMock.markGatewayGuidanceOnboardingCompleted,
      ).toHaveBeenCalledTimes(1)
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Skipped,
      )
    })
  })

  it("handles rejected guidance writes after a successful managed-site import", async () => {
    const guidanceWriteError = new Error("guidance storage unavailable")
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])
    userPreferencesContextMock.markGatewayGuidanceOnboardingCompleted.mockRejectedValueOnce(
      guidanceWriteError,
    )
    openWithAccountMock.mockImplementationOnce(
      async (_account, _token, onResult) => {
        onResult({ success: true })
        return { opened: false, deferred: false }
      },
    )
    const user = await renderExpandedDetails()

    await selectExportAction(user, "keyManagement:actions.importToManagedSite")

    await waitFor(() => {
      expect(loggerErrorMock).toHaveBeenCalledWith(
        "Failed to mark gateway guidance onboarding complete",
        guidanceWriteError,
      )
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Skipped,
      )
    })
  })

  it("explains missing external-tool configuration before opening imports", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])

    userPreferencesContextMock.claudeCodeRouterBaseUrl = ""
    const user = await renderExpandedDetails()

    await selectExportAction(
      user,
      "keyManagement:actions.importToClaudeCodeRouter",
    )

    expect(toastErrorMock).toHaveBeenCalledWith(
      "exportTools:claudeCodeRouter.messages.configMissing",
    )

    expect(claudeCodeRouterDialogMock).not.toHaveBeenCalled()
  })

  it("resets copied state after showing the copied action label", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])

    // Fake timers must be active before the copy click so the dialog's 2s
    // reset timeout is created as a fake timer we can advance deterministically.
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({
      advanceTimers: vi.advanceTimersByTime,
    })
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)

    render(<CopyKeyDialog isOpen={true} onClose={() => {}} account={ACCOUNT} />)

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:actions.detailsFor",
      }),
    )
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    )

    expect(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.copied",
      }),
    ).toBeInTheDocument()
    expect(writeText).toHaveBeenCalledWith("sk-test")

    // The dialog resets its copied label via a 2s timeout; advance fake
    // timers instead of waiting on real time.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })

    expect(
      screen.queryByRole("button", {
        name: "keyManagement:copyKeyDialog.copied",
      }),
    ).not.toBeInTheDocument()
  })

  it("renders service credential details without token-only quota or expiry metadata", async () => {
    await renderExpandedServiceCredentialDialog()

    expect(
      screen.getByRole("button", { name: "keyManagement:copyKeyDialog.copy" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "common:actions.export" }),
    ).toBeInTheDocument()
    expect(screen.getByText("sk-s••••••cret")).toBeInTheDocument()
    expect(
      screen.queryByText("sk-service-credential-secret"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("keyManagement:copyKeyDialog.expireTime"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("keyManagement:copyKeyDialog.usedQuota"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("keyManagement:copyKeyDialog.remainingQuota"),
    ).not.toBeInTheDocument()
    expect(screen.queryByText("-1")).not.toBeInTheDocument()
  })

  it("exports service credentials with the credential API base URL", async () => {
    openWithAccountMock.mockImplementationOnce(
      async (_account, _runtimeKey, onResult) => {
        onResult({ success: true, message: "credential import queued" })
        return { deferred: true }
      },
    )
    const user = await renderExpandedServiceCredentialDialog()

    await selectExportAction(user, "keyManagement:actions.useInCherry")

    await waitFor(() => {
      expect(openInCherryStudioMock).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: "https://api.example.invalid",
          providerName: "SharedChat - Codex service key",
          apiKey: "sk-service-credential-secret",
        }),
      )
    })

    await selectExportAction(user, "keyManagement:actions.exportToCCSwitch")
    await waitFor(() => {
      expect(ccSwitchDialogMock).toHaveBeenCalledWith(
        expect.objectContaining({
          source: expect.objectContaining({
            baseUrl: "https://api.example.invalid",
            providerName: "SharedChat - Codex service key",
            resolveApiKey: expect.any(Function),
          }),
        }),
      )
    })
    await expect(
      ccSwitchDialogMock.mock.lastCall?.[0].source.resolveApiKey(),
    ).resolves.toBe("sk-service-credential-secret")

    await selectExportAction(
      user,
      "keyManagement:actions.importToClaudeCodeRouter",
    )
    await waitFor(() => {
      expect(claudeCodeRouterDialogMock).toHaveBeenCalledWith(
        expect.objectContaining({
          source: expect.objectContaining({
            baseUrl: "https://api.example.invalid",
            providerName: "SharedChat - Codex service key",
            resolveApiKey: expect.any(Function),
          }),
          routerApiKey: "ccr-management-key",
          routerBaseUrl: "https://router.example.invalid",
        }),
      )
    })
    act(() => {
      claudeCodeRouterDialogMock.mock.calls[0]?.[0].onClose()
    })

    await selectExportAction(user, "keyManagement:actions.importToManagedSite")
    await waitFor(() => {
      expect(openWithAccountMock).toHaveBeenCalledWith(
        expect.objectContaining({ name: "SharedChat" }),
        expect.objectContaining({
          source: "service_credential",
          label: "Codex service key",
          baseUrl: "https://api.example.invalid/v1",
          secret: "sk-service-credential-secret",
        }),
        expect.any(Function),
      )
      expect(toastSuccessMock).toHaveBeenCalledWith("credential import queued")
    })
  }, 30_000)

  it("opens Kilo Code profile export for service credentials", async () => {
    const user = await renderExpandedServiceCredentialDialog()

    await selectExportAction(user, "keyManagement:actions.exportToKiloCode")

    await waitFor(() => {
      expect(kiloCodeProfileExportDialogMock).toHaveBeenCalledWith(
        expect.objectContaining({
          isOpen: true,
          profile: expect.objectContaining({
            baseUrl: "https://api.example.invalid/v1",
            apiKey: "sk-service-credential-secret",
            name: "SharedChat - Codex service key",
          }),
        }),
      )
    })
    act(() => {
      kiloCodeProfileExportDialogMock.mock.calls[0]?.[0].onClose()
    })
    expect(kiloCodeExportDialogMock).not.toHaveBeenCalled()
  })

  it("offers localized manual copy after clipboard denial and allows retry", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])
    const user = await renderExpandedDetails()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))
      .mockResolvedValueOnce(undefined)
    const copy = await screen.findByRole("button", {
      name: "keyManagement:copyKeyDialog.copy",
    })
    await user.click(copy)
    expect(toastErrorMock).toHaveBeenCalledExactlyOnceWith(
      "keyManagement:copyKeyDialog.copyFailedManual",
    )
    await user.click(copy)
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.copied",
      }),
    ).toBeVisible()
  })

  it("explains why a masked key cannot be copied when reveal permission is missing", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      { ...TOKEN, key: "sk-abcd************wxyz" },
    ])
    resolveApiTokenKeyMock.mockRejectedValueOnce(
      buildKeyRevealPermissionError(),
    )
    const user = await renderExpandedDetails()
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    )
    expect(toastErrorMock).toHaveBeenCalledWith(
      "keyManagement:messages.keyRevealPermission",
    )
  })

  it("keeps masked-key copy failures localized to the action and shows the error message", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      {
        ...TOKEN,
        key: "sk-abcd************wxyz",
      },
    ])
    resolveApiTokenKeyMock.mockRejectedValueOnce(
      new Error("masked fetch failed"),
    )

    const user = await renderExpandedDetails()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    )

    await waitFor(() => {
      expect(resolveApiTokenKeyMock).toHaveBeenCalled()
      expect(writeText).not.toHaveBeenCalled()
      expect(toastErrorMock).toHaveBeenCalledWith("masked fetch failed")
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        },
      )
    })
  })

  it("shows the resolver error message when a saved masked key cannot be copied", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      {
        ...TOKEN,
        key: "sk-abcd************wxyz",
      },
    ])
    resolveApiTokenKeyMock.mockRejectedValueOnce(
      new ApiError(
        "messages:errors.tokenSecretUnavailable",
        undefined,
        undefined,
        API_ERROR_CODES.TOKEN_SECRET_UNAVAILABLE,
      ),
    )

    const user = await renderExpandedDetails()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    )

    await waitFor(() => {
      expect(resolveApiTokenKeyMock).toHaveBeenCalled()
      expect(writeText).not.toHaveBeenCalled()
      expect(toastErrorMock).toHaveBeenCalledWith(
        "messages:errors.tokenSecretUnavailable",
      )
    })
  })

  it("exports account token credentials with deferred secret resolution", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])

    const user = await renderExpandedDetails()

    await selectExportAction(user, "keyManagement:actions.exportToCCSwitch")
    expect(ccSwitchDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: expect.objectContaining({
          id: "account_key_resource:acc-1:new-api:account:1",
          providerId: "acc-1",
          resolveApiKey: expect.any(Function),
        }),
      }),
    )
    expect(resolveApiTokenKeyMock).not.toHaveBeenCalled()
    await expect(
      ccSwitchDialogMock.mock.lastCall?.[0].source.resolveApiKey(),
    ).resolves.toBe("sk-test")
    expect(resolveApiTokenKeyMock).toHaveBeenCalledTimes(1)

    await selectExportAction(user, "keyManagement:actions.exportToKiloCode")
    await act(async () => vi.dynamicImportSettled())
    await waitFor(() => {
      expect(kiloCodeExportDialogMock).toHaveBeenCalledWith(
        expect.objectContaining({
          isOpen: true,
          initialSelectedSiteIds: ["acc-1"],
          initialSelectedTokenIdsBySite: {
            "acc-1": ["1"],
          },
        }),
      )
    })
    act(() => {
      kiloCodeExportDialogMock.mock.calls[0]?.[0].onClose()
    })

    await selectExportAction(
      user,
      "keyManagement:actions.importToClaudeCodeRouter",
    )
    expect(claudeCodeRouterDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        source: expect.objectContaining({
          id: "account_key_resource:acc-1:new-api:account:1",
          providerId: "acc-1",
          resolveApiKey: expect.any(Function),
        }),
        routerApiKey: "ccr-management-key",
        routerBaseUrl: "https://router.example.invalid",
      }),
    )
    act(() => {
      claudeCodeRouterDialogMock.mock.calls[0]?.[0].onClose()
    })
  }, 30_000)

  it("saves a custom AIHubMix one-time key to an API credential profile without closing the dialog", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([])
    const creation = buildNewApiKeyCreationResult(AIHUBMIX_ACCOUNT, {
      ...TOKEN,
      id: 10,
      name: "My Key",
    })
    manualCreation.current = {
      ...creation,
      createdSecret: createAccountKeyResourceCreatedRuntimeSecret({
        ref: creation.ref!,
        displayName: "My Key",
        secret: "sk-custom-full-secret",
        credential: {
          accountName: AIHUBMIX_ACCOUNT.name,
          baseUrl: AIHUBMIX_ACCOUNT.baseUrl,
          siteType: AIHUBMIX_ACCOUNT.siteType,
          apiType: API_TYPES.OPENAI_COMPATIBLE,
          tagIds: AIHUBMIX_ACCOUNT.tagIds ?? [],
        },
      }),
    }
    createApiCredentialProfileMock.mockResolvedValueOnce({
      id: "profile-1",
      name: "AIHubMix - My Key",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: AIHUBMIX_ACCOUNT.baseUrl,
      apiKey: "sk-custom-full-secret",
      tagIds: AIHUBMIX_ACCOUNT.tagIds,
      notes: "",
      createdAt: 1,
      updatedAt: 1,
    })
    const onClose = vi.fn()

    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined)

    render(
      <CopyKeyDialog
        isOpen={true}
        onClose={onClose}
        account={AIHUBMIX_ACCOUNT}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.createCustomKey",
      }),
    )
    await user.click(
      await screen.findByRole("button", { name: "Submit native key" }),
    )
    await user.click(
      await screen.findByTestId(
        TOKEN_PROVISIONING_TEST_IDS.oneTimeKeySaveButton,
      ),
    )

    await waitFor(() => {
      expect(createApiCredentialProfileMock).toHaveBeenCalledWith({
        name: "AIHubMix - My Key",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: AIHUBMIX_ACCOUNT.baseUrl,
        apiKey: "sk-custom-full-secret",
        tagIds: AIHUBMIX_ACCOUNT.tagIds,
      })
    })
    expect(captureApiCredentialProfileMock).toHaveBeenCalledWith(
      expect.objectContaining({
        locator: { source: "account_key_resource", ref: creation.ref },
        linkedBy: "creation-response",
      }),
    )
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "keyManagement:messages.savedToApiProfiles",
    )
    expect(onClose).not.toHaveBeenCalled()
    expect(
      screen.getByLabelText("keyManagement:oneTimeKey.keyLabel"),
    ).toHaveValue("sk-custom-full-secret")
  })
})
