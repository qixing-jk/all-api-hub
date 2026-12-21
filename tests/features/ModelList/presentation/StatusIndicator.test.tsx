import { render as rtlRender, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactElement } from "react"
import { I18nextProvider } from "react-i18next"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { openAccountLoginSettings } from "~/features/AccountManagement/credentialRecovery/accountLoginSettings"
import { MODEL_MANAGEMENT_SOURCE_KINDS } from "~/features/ModelList/catalog/modelManagementSources"
import {
  StatusIndicator,
  UnsupportedSourceActions,
} from "~/features/ModelList/presentation/StatusIndicator"
import toast from "~/lib/notify"
import { testI18n } from "~~/tests/test-utils/i18n"

const { openSiteSupportRequestPageMock } = vi.hoisted(() => ({
  openSiteSupportRequestPageMock: vi.fn(),
}))

vi.mock(
  "~/features/AccountManagement/credentialRecovery/accountLoginSettings",
  () => ({
    openAccountLoginSettings: vi.fn(),
  }),
)

vi.mock("~/utils/navigation/feedbackPages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/navigation/feedbackPages")>()

  return {
    ...actual,
    openSiteSupportRequestPage: openSiteSupportRequestPageMock,
  }
})

const ACCOUNT = {
  id: "account-1",
  name: "VoAPI v2 Demo",
  baseUrl: "https://example.invalid",
  siteType: SITE_TYPES.VO_API_V2,
} as any

const ACCOUNT_SOURCE = {
  kind: MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT,
  value: "account:account-1",
  account: ACCOUNT,
  capabilities: {
    supportsPricing: false,
    supportsGroupFiltering: false,
    supportsAccountSummary: false,
    supportsTokenCompatibility: true,
    supportsCredentialVerification: true,
    supportsBatchCredentialVerification: true,
    supportsCliVerification: true,
  },
} as any

function render(ui: ReactElement) {
  return rtlRender(ui, {
    wrapper: ({ children }) => (
      <I18nextProvider i18n={testI18n}>{children}</I18nextProvider>
    ),
  })
}

describe("StatusIndicator", () => {
  afterEach(() => vi.restoreAllMocks())

  it.each([false, true])(
    "anchors retained data to its successful load time (proof: %s)",
    (isBrowserProofError) => {
      const props = {
        selectedSource: ACCOUNT_SOURCE,
        currentAccount: ACCOUNT,
        isLoading: false,
        dataFormatError: false,
        loadErrorMessage: "Refresh failed",
        isBrowserProofError,
        loadPricingData: vi.fn(),
        accountFallback: null,
        unsupportedSource: false,
        retainedData: true,
        dataUpdatedAt: Date.UTC(2026, 11, 4, 9, 30),
      }
      const { rerender } = render(<StatusIndicator {...props} />)
      expect(screen.getByRole("time")).toHaveAttribute(
        "datetime",
        "2026-12-04T09:30:00.000Z",
      )
      expect(screen.getByRole("time")).toHaveTextContent("2026")
      rerender(<StatusIndicator {...props} isLoading />)
      expect(screen.getByRole("time")).toHaveAttribute(
        "datetime",
        "2026-12-04T09:30:00.000Z",
      )
    },
  )

  it("keeps proof recovery focused on login configuration, retry and text feedback", async () => {
    render(
      <StatusIndicator
        selectedSource={ACCOUNT_SOURCE}
        currentAccount={ACCOUNT}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="Proof rejected"
        isBrowserProofError
        loadPricingData={vi.fn()}
        accountFallback={null}
        unsupportedSource={false}
      />,
    )
    expect(
      screen.queryByRole("button", {
        name: "modelList:status.browserProofOpenSite",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "modelList:status.browserProofConfigureLogin",
      }),
    ).toBeVisible()
    const feedback = screen.getByRole("button", {
      name: "modelList:status.browserProofFeedback",
    })
    expect(feedback).toHaveAttribute("data-variant", "link")
    await userEvent.setup().click(feedback)
    expect(openSiteSupportRequestPageMock).toHaveBeenCalledWith(
      expect.objectContaining({ errorType: "model_list_proof_rejected" }),
    )
  })

  it("reports failed proof recovery links without exposing their errors", async () => {
    const user = userEvent.setup()
    const notify = vi.spyOn(toast, "error").mockReturnValue("error")
    vi.mocked(openAccountLoginSettings).mockRejectedValueOnce(
      new Error("settings unavailable"),
    )
    openSiteSupportRequestPageMock.mockRejectedValueOnce(
      new Error("feedback unavailable"),
    )
    render(
      <StatusIndicator
        selectedSource={ACCOUNT_SOURCE}
        currentAccount={ACCOUNT}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage={null}
        isBrowserProofError
        retainedData
        loadPricingData={vi.fn()}
        accountFallback={null}
        unsupportedSource={false}
      />,
    )
    for (const action of [
      "browserProofConfigureLogin",
      "browserProofFeedback",
    ]) {
      await user.click(
        screen.getByRole("button", { name: `modelList:status.${action}` }),
      )
      expect(notify).toHaveBeenLastCalledWith(
        "messages:toast.error.operationFailedGeneric",
      )
    }
    expect(notify).toHaveBeenCalledTimes(2)
  })

  it.each([
    [SITE_TYPES.SUB2API, "modelList:status.fallback.description"],
    [SITE_TYPES.NEW_API, "modelList:status.genericLoadFailedTitle"],
  ] as const)(
    "explains a failed %s catalog when key recovery is unavailable",
    (siteType, message) => {
      const account = { ...ACCOUNT, siteType }
      render(
        <StatusIndicator
          selectedSource={{ ...ACCOUNT_SOURCE, account }}
          currentAccount={account}
          isLoading={false}
          dataFormatError={false}
          loadErrorMessage="Unavailable"
          loadPricingData={vi.fn()}
          accountFallback={null}
          unsupportedSource={false}
        />,
      )
      expect(screen.getByRole("alert")).toHaveTextContent(message)
    },
  )

  it("keeps the initial catalog loading status visible", () => {
    render(
      <StatusIndicator
        selectedSource={ACCOUNT_SOURCE}
        isLoading={true}
        dataFormatError={false}
        loadErrorMessage={null}
        currentAccount={ACCOUNT}
        loadPricingData={vi.fn()}
        accountFallback={null}
        unsupportedSource={false}
      />,
    )

    expect(screen.getByText("modelList:status.loading")).toBeVisible()
  })

  it("explains that a failed refresh leaves previously loaded data visible", () => {
    render(
      <StatusIndicator
        selectedSource={ACCOUNT_SOURCE}
        isLoading={false}
        dataFormatError={false}
        loadErrorMessage="modelList:status.failureReasons.network"
        currentAccount={ACCOUNT}
        loadPricingData={vi.fn()}
        accountFallback={null}
        unsupportedSource={false}
        retainedData
      />,
    )

    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent(
      "modelList:status.refreshFailedRetainedTitle",
    )
    expect(alert).toHaveTextContent("modelList:status.failureReasons.network")
    expect(alert).toHaveTextContent(
      "modelList:status.refreshFailedRetainedDescription",
    )
    expect(
      screen.getByRole("button", { name: "modelList:status.retryLoad" }),
    ).toBeVisible()
  })

  it.each([true, false])(
    "opens the known account pricing page for an incompatible format (retained: %s)",
    async (retainedData) => {
      const user = userEvent.setup()
      const open = vi.spyOn(window, "open").mockReturnValue(null)
      const account = {
        ...ACCOUNT,
        siteType: SITE_TYPES.NEW_API,
        baseUrl: "https://example.invalid/subpath",
      }
      const retry = vi.fn()
      render(
        <StatusIndicator
          selectedSource={{ ...ACCOUNT_SOURCE, account }}
          currentAccount={account}
          isLoading={false}
          dataFormatError
          retainedData={retainedData}
          loadErrorMessage={null}
          loadPricingData={retry}
          accountFallback={null}
          unsupportedSource={false}
        />,
      )
      await user.click(
        screen.getByRole("button", {
          name: "modelList:status.goToSitePricing",
        }),
      )
      expect(open).toHaveBeenCalledWith(
        "https://example.invalid/subpath/pricing",
        "_blank",
        "noopener,noreferrer",
      )
      expect(retry).not.toHaveBeenCalled()
    },
  )
  beforeEach(() => {
    openSiteSupportRequestPageMock.mockReset()
    openSiteSupportRequestPageMock.mockResolvedValue(undefined)
  })

  it("keeps the unsupported site action available if opening feedback fails", async () => {
    openSiteSupportRequestPageMock.mockRejectedValueOnce(
      new Error("feedback unavailable"),
    )
    render(<UnsupportedSourceActions currentAccount={ACCOUNT} />)
    const action = screen.getByRole("button", {
      name: "modelList:status.requestSiteSupport",
    })
    const user = userEvent.setup()
    await user.click(action)
    await user.click(action)
    expect(openSiteSupportRequestPageMock).toHaveBeenCalledTimes(2)
  })

  it("shows an unsupported model-list state with a site-support request action", async () => {
    const user = userEvent.setup()

    render(
      <>
        <UnsupportedSourceActions currentAccount={ACCOUNT} />
        <StatusIndicator
          selectedSource={ACCOUNT_SOURCE}
          isLoading={false}
          dataFormatError={false}
          loadErrorMessage={null}
          currentAccount={ACCOUNT}
          loadPricingData={vi.fn()}
          accountFallback={null}
          unsupportedSource={true}
        />
      </>,
    )

    expect(screen.getByRole("status")).toHaveTextContent(
      "modelList:status.unsupportedSourceTitle",
    )
    expect(
      screen.getByText("modelList:status.unsupportedSourceDescription"),
    ).toBeVisible()

    expect(screen.getByRole("status")).not.toContainElement(
      screen.getByRole("button", {
        name: "modelList:status.requestSiteSupport",
      }),
    )
    expect(
      screen.queryByRole("button", {
        name: "modelList:status.openApiKeyConsole",
      }),
    ).toBeNull()
    await user.click(
      screen.getByRole("button", {
        name: "modelList:status.requestSiteSupport",
      }),
    )

    expect(openSiteSupportRequestPageMock).toHaveBeenCalledWith({
      siteUrl: "https://example.invalid",
      errorType: "model_list_unsupported",
      errorMessage:
        "modelList:status.unsupportedSourceSupportRequestErrorMessage",
    })
  })

  it("guides users to the native API-key console when model data is unavailable", async () => {
    const user = userEvent.setup()
    const open = vi.spyOn(window, "open").mockReturnValue(null)
    const account = {
      ...ACCOUNT,
      siteType: SITE_TYPES.NOFXONE,
      baseUrl: "https://nofxone.com",
    }

    render(
      <>
        <UnsupportedSourceActions currentAccount={account} />
        <StatusIndicator
          selectedSource={{ ...ACCOUNT_SOURCE, account }}
          currentAccount={account}
          isLoading={false}
          dataFormatError={false}
          loadErrorMessage={null}
          loadPricingData={vi.fn()}
          accountFallback={null}
          unsupportedSource
        />
      </>,
    )

    expect(within(screen.getByRole("status")).queryByRole("button")).toBeNull()
    await user.click(
      screen.getByRole("button", {
        name: "modelList:status.requestSiteSupport",
      }),
    )
    expect(openSiteSupportRequestPageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        siteUrl: account.baseUrl,
        errorType: "model_list_unsupported",
      }),
    )
    expect(
      screen.getByText(
        "modelList:status.keyManagementUnsupportedSourceDescription",
      ),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: "modelList:status.openApiKeyConsole",
      }),
    )

    const { default: messages } = await import("~/locales/en/modelList.json")
    expect(messages.status.keyManagementUnsupportedSourceDescription).toMatch(
      /view and copy existing keys in Key Management.*console to create, edit or delete/i,
    )
    expect(open).toHaveBeenCalledWith(
      "https://nofxone.com/en/api-keys",
      "_blank",
      "noopener,noreferrer",
    )
  })
})
