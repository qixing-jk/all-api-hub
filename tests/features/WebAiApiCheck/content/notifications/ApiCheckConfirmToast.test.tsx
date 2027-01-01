import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ApiCheckConfirmToast } from "~/features/WebAiApiCheck/content/notifications/ApiCheckConfirmToast"
import { API_CHECK_CONFIRM_TOAST_ACTIONS } from "~/features/WebAiApiCheck/content/notifications/confirmToastActions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { EMPTY_DEV_IDENTITY } from "~/utils/core/devIdentity"
import {
  buildDevIdentity,
  DEV_IDENTITY_FIXTURE_PATH_TAIL,
} from "~~/tests/test-utils/devIdentityFixtures"

const { trackStartedMock, getDevIdentityMock } = vi.hoisted(() => ({
  trackStartedMock: vi.fn(),
  getDevIdentityMock: vi.fn(),
}))

vi.mock("~/utils/browser/extensionIdentity", () => ({
  getDevIdentity: (...args: unknown[]) => getDevIdentityMock(...args),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  trackProductAnalyticsActionStarted: trackStartedMock,
}))

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>()

  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string) => {
        const map: Record<string, string> = {
          "webAiApiCheck:confirmToast.title": "AI API URL and API Key Detected",
          "webAiApiCheck:confirmToast.body":
            "Do you want to open the AI API test Panel to check and test the AI API's availability?",
          "webAiApiCheck:confirmToast.open": "Open",
          "webAiApiCheck:confirmToast.settings": "Settings",
          "webAiApiCheck:confirmToast.feedback": "Report issue",
          "webAiApiCheck:confirmToast.enhancedInfo":
            "Triggered by enhanced auto-detect. If this looks wrong, report it or turn off enhanced auto-detect in settings.",
          "common:actions.cancel": "Cancel",
        }
        return map[key] ?? key
      },
    }),
  }
})

describe("ApiCheckConfirmToast", () => {
  it("keeps the website action retryable when saving fails", async () => {
    const user = userEvent.setup()
    const onAction = vi
      .fn()
      .mockRejectedValueOnce(new Error("write failed"))
      .mockResolvedValueOnce(undefined)
    render(<ApiCheckConfirmToast onAction={onAction} />)
    const button = screen.getByRole("button", {
      name: "webAiApiCheck:siteControl.disable",
    })
    await user.click(button)
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "webAiApiCheck:siteControl.failed",
    )
    expect(button).toBeEnabled()
    await user.click(button)
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(onAction).toHaveBeenCalledTimes(2)
    expect(onAction).toHaveBeenLastCalledWith(
      API_CHECK_CONFIRM_TOAST_ACTIONS.DISABLE_SITE,
    )
  })

  beforeEach(() => {
    vi.clearAllMocks()
    trackStartedMock.mockResolvedValue(undefined)
    getDevIdentityMock.mockReturnValue(EMPTY_DEV_IDENTITY)
  })

  it("shows the development identity in the confirmation toast", () => {
    getDevIdentityMock.mockReturnValue(buildDevIdentity())

    render(<ApiCheckConfirmToast onAction={vi.fn()} />)

    const badge = screen.getByTestId("dev-identity-badge")
    expect(badge).toHaveTextContent(DEV_IDENTITY_FIXTURE_PATH_TAIL)
    expect(badge.closest('[data-slot="notice-title-group"]')).toContainElement(
      screen.getByRole("heading"),
    )
  })

  it("uses a fallback tooltip when the development identity has no source path", () => {
    getDevIdentityMock.mockReturnValue({
      ...buildDevIdentity(),
      path: null,
    })

    render(<ApiCheckConfirmToast onAction={vi.fn()} />)

    expect(screen.getByTestId("dev-identity-badge")).toHaveAttribute(
      "title",
      "This build baked no source path",
    )
  })

  it("renders the confirmation copy and emits cancel and confirm actions without bubbling clicks", async () => {
    const user = userEvent.setup()
    const onAction = vi.fn()
    const parentClick = vi.fn()

    render(
      <div onClick={parentClick}>
        <ApiCheckConfirmToast onAction={onAction} />
      </div>,
    )

    expect(
      screen.getByText("AI API URL and API Key Detected"),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "Do you want to open the AI API test Panel to check and test the AI API's availability?",
      ),
    ).toBeInTheDocument()
    expect(screen.queryByTestId("dev-identity-badge")).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Open" }).parentElement,
    ).toHaveClass("flex-wrap")

    await user.click(screen.getByRole("button", { name: "Cancel" }))
    await user.click(
      screen.getByRole("button", {
        name: "Open",
      }),
    )

    expect(onAction).toHaveBeenNthCalledWith(
      1,
      API_CHECK_CONFIRM_TOAST_ACTIONS.CANCEL,
    )
    expect(onAction).toHaveBeenNthCalledWith(
      2,
      API_CHECK_CONFIRM_TOAST_ACTIONS.CONFIRM,
    )
    expect(parentClick).not.toHaveBeenCalled()
  })

  it("asks the user to supply a missing URL without claiming a URL was detected", () => {
    render(
      <ApiCheckConfirmToast
        onAction={vi.fn()}
        missingBaseUrl
        usesEnhancedResult
      />,
    )
    expect(
      screen.getByText("webAiApiCheck:confirmToast.keyOnlyTitle"),
    ).toBeVisible()
    expect(
      screen.getByText("webAiApiCheck:confirmToast.keyOnlyBody"),
    ).toBeVisible()
    expect(
      screen.queryByText("AI API URL and API Key Detected"),
    ).not.toBeInTheDocument()
  })

  it("does not show enhanced auto-detect info for standard matches", () => {
    render(<ApiCheckConfirmToast onAction={vi.fn()} />)

    expect(
      screen.queryByText(
        "Triggered by enhanced auto-detect. If this looks wrong, report it or turn off enhanced auto-detect in settings.",
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Report issue" }),
    ).not.toBeInTheDocument()
  })

  it("shows enhanced auto-detect info with feedback and settings shortcuts", async () => {
    const user = userEvent.setup()
    const onAction = vi.fn()

    render(<ApiCheckConfirmToast onAction={onAction} usesEnhancedResult />)

    expect(
      screen.getByText(
        "Triggered by enhanced auto-detect. If this looks wrong, report it or turn off enhanced auto-detect in settings.",
      ),
    ).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Report issue" }))
    await user.click(screen.getByRole("button", { name: "Settings" }))

    expect(onAction).toHaveBeenNthCalledWith(
      1,
      API_CHECK_CONFIRM_TOAST_ACTIONS.FEEDBACK,
    )
    expect(onAction).toHaveBeenNthCalledWith(
      2,
      API_CHECK_CONFIRM_TOAST_ACTIONS.SETTINGS,
    )
  })

  it("emits settings actions without closing the confirmation flow", async () => {
    const user = userEvent.setup()
    const onAction = vi.fn()

    render(<ApiCheckConfirmToast onAction={onAction} usesEnhancedResult />)

    await user.click(screen.getByRole("button", { name: "Settings" }))

    expect(onAction).toHaveBeenCalledExactlyOnceWith(
      API_CHECK_CONFIRM_TOAST_ACTIONS.SETTINGS,
    )
  })

  it("tracks fixed analytics metadata for confirmation actions", async () => {
    const user = userEvent.setup()
    render(<ApiCheckConfirmToast onAction={vi.fn()} />)

    await user.click(screen.getByRole("button", { name: "Cancel" }))
    await user.click(screen.getByRole("button", { name: "Open" }))

    expect(trackStartedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.WebAiApiCheck,
      actionId:
        PRODUCT_ANALYTICS_ACTION_IDS.DetectedApiCredentialCheckDismissed,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.ContentApiCheckConfirmToast,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Content,
    })
    expect(trackStartedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.WebAiApiCheck,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.DetectedApiCredentialReviewStarted,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.ContentApiCheckConfirmToast,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Content,
    })
  })
})
