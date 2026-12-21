import { createDeferred } from "~~/tests/test-utils/deferred"

import "./accountActionButtonsMocks"

import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, onTestFinished, vi } from "vitest"

import AccountActionButtons from "~/features/AccountManagement/components/AccountActionButtons"
import { buildAccountKeyResourceRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
  PRODUCT_ANALYTICS_TARGET_STATES,
} from "~/services/productAnalytics/contracts"
import { AuthTypeEnum } from "~/types"
import { buildKeyRevealPermissionError } from "~~/tests/test-utils/accountKeyFixtures"
import { buildNewApiToken } from "~~/tests/test-utils/factories"
import { render } from "~~/tests/test-utils/render"

import {
  clipboardWriteTextMock,
  completeProductAnalyticsActionMock,
  fetchAccountTokensMock,
  mockHandleSetAccountDisabled,
  resolveDisplayAccountRuntimeKeySecretMock,
  resolveProductAnalyticsErrorCategoryFromErrorMock,
  startProductAnalyticsActionMock,
  toastErrorMock,
  toastSuccessMock,
} from "./accountActionButtonsMocks"
import {
  buildDisplaySiteData,
  setupAccountActionButtonsTest,
} from "./accountActionButtonsTestSupport"

describe("AccountActionButtons", () => {
  setupAccountActionButtonsTest()

  it("opens the list without a failed copy attempt for a lone unreadable Qulink key", async () => {
    const site = buildDisplaySiteData({
      siteType: "qulink",
      baseUrl: "https://qulink.cyou",
      authType: AuthTypeEnum.Cookie,
      cookieAuthSessionCookie: "session=fixture",
    })
    fetchAccountTokensMock.mockResolvedValueOnce([
      buildAccountKeyResourceRuntimeKey(site, {
        ref: {
          accountId: site.id,
          siteType: site.siteType,
          scopeKey: "account",
          resourceId: "free:1",
        },
        label: "Archive",
        status: "active",
        secret: "",
        secretAvailable: false,
      }),
    ])
    const user = userEvent.setup()
    const onCopyKey = vi.fn()
    render(
      <AccountActionButtons
        site={site}
        onCopyKey={onCopyKey}
        onDeleteAccount={vi.fn()}
      />,
    )
    await user.click(
      screen.getByRole("button", { name: "account:actions.copyKey" }),
    )
    expect(fetchAccountTokensMock).toHaveBeenCalledTimes(1)
    expect(resolveDisplayAccountRuntimeKeySecretMock).not.toHaveBeenCalled()
    expect(onCopyKey).toHaveBeenCalledWith(site)
    expect(toastErrorMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.ActionRequired,
      { insights: { fallbackUsed: true, itemCount: 1 } },
    )
  })

  it("carries the explicit Cookie command through smart copy for a readable Qulink key", async () => {
    const site = buildDisplaySiteData({
      siteType: "qulink",
      baseUrl: "https://qulink.cyou",
      authType: AuthTypeEnum.Cookie,
    })
    const key = buildAccountKeyResourceRuntimeKey(site, {
      ref: {
        accountId: site.id,
        siteType: site.siteType,
        scopeKey: "account",
        resourceId: "free:1",
      },
      label: "Primary",
      status: "active",
      secret: "",
    })
    fetchAccountTokensMock.mockResolvedValueOnce([key])
    resolveDisplayAccountRuntimeKeySecretMock.mockResolvedValueOnce({
      ...key,
      secret: "sk-fixture",
    })
    const user = userEvent.setup()
    render(
      <AccountActionButtons
        site={site}
        onCopyKey={vi.fn()}
        onDeleteAccount={vi.fn()}
      />,
    )
    await user.click(
      screen.getByRole("button", { name: "account:actions.copyKey" }),
    )
    expect(resolveDisplayAccountRuntimeKeySecretMock).toHaveBeenCalledWith(
      site,
      key,
      {
        protectionBypassExecution: expect.objectContaining({
          kind: "user_command",
          command: "manage_api_keys",
        }),
      },
    )
    expect(toastSuccessMock).toHaveBeenCalledWith("account:actions.keyCopied")
  })

  it("copies a single token directly when smart copy finds exactly one key", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      buildNewApiToken({ key: "sk-single" }),
    ])

    const user = userEvent.setup()
    const onCopyKey = vi.fn()

    render(
      <AccountActionButtons
        site={buildDisplaySiteData({
          id: "acc-single-key",
          disabled: false,
          name: "Site",
        })}
        onCopyKey={onCopyKey}
        onDeleteAccount={vi.fn()}
      />,
    )

    await user.click(
      screen.getByRole("button", { name: "account:actions.copyKey" }),
    )

    await waitFor(() => {
      expect(fetchAccountTokensMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "acc-single-key",
        }),
      )
      expect(toastSuccessMock).toHaveBeenCalledWith("account:actions.keyCopied")
    })
    expect(onCopyKey).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      {
        insights: {
          itemCount: 1,
        },
      },
    )
  })

  it.each([
    {
      error: new Error("unavailable"),
      message: "keyManagement:messages.revealFailed",
    },
    {
      error: buildKeyRevealPermissionError(),
      message: "keyManagement:messages.keyRevealPermission",
    },
  ])(
    "reports $message for a secret read failure and opens the list",
    async ({ error, message }) => {
      fetchAccountTokensMock.mockResolvedValueOnce([
        buildNewApiToken({ key: "abc****xyz" }),
      ])
      resolveDisplayAccountRuntimeKeySecretMock.mockRejectedValueOnce(error)
      const user = userEvent.setup()
      const onCopyKey = vi.fn()
      render(
        <AccountActionButtons
          site={buildDisplaySiteData({ id: "masked" })}
          onCopyKey={onCopyKey}
          onDeleteAccount={vi.fn()}
        />,
      )
      await user.click(
        screen.getByRole("button", { name: "account:actions.copyKey" }),
      )
      await waitFor(() => expect(onCopyKey).toHaveBeenCalled())
      expect(toastErrorMock).toHaveBeenCalledWith(message)
      expect(clipboardWriteTextMock).not.toHaveBeenCalled()
    },
  )

  it("distinguishes a clipboard rejection from loading keys and retains inventory recovery", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      buildNewApiToken({ key: "sk-single" }),
    ])
    const user = userEvent.setup()
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"))
    onTestFinished(() => write.mockRestore())
    const onCopyKey = vi.fn()
    render(
      <AccountActionButtons
        site={buildDisplaySiteData({ id: "clipboard-failed" })}
        onCopyKey={onCopyKey}
        onDeleteAccount={vi.fn()}
      />,
    )
    await user.click(
      screen.getByRole("button", { name: "account:actions.copyKey" }),
    )
    await waitFor(() => expect(onCopyKey).toHaveBeenCalled())
    expect(toastErrorMock).toHaveBeenCalledWith("common:feedback.copyFailed")
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      expect.objectContaining({
        insights: { failureStage: "execute", fallbackUsed: true },
      }),
    )
  })

  it("keeps the smart-copy action busy and suppresses duplicate token probes until rejection settles", async () => {
    const deferredTokens = createDeferred<Array<{ key: string }>>()
    fetchAccountTokensMock.mockReturnValueOnce(deferredTokens.promise)
    const user = userEvent.setup()

    render(
      <AccountActionButtons
        site={buildDisplaySiteData({
          id: "acc-pending-copy",
          disabled: false,
          name: "Site",
        })}
        onCopyKey={vi.fn()}
        onDeleteAccount={vi.fn()}
      />,
    )

    const copyButton = screen.getByRole("button", {
      name: "account:actions.copyKey",
    })
    await user.click(copyButton)

    expect(copyButton).toHaveAttribute("aria-busy", "true")
    expect(copyButton).toHaveAttribute("aria-disabled", "true")
    expect(copyButton).not.toBeDisabled()
    expect(copyButton).toHaveFocus()
    await user.click(copyButton)
    await user.keyboard("{Enter}")
    expect(fetchAccountTokensMock).toHaveBeenCalledTimes(1)

    deferredTokens.reject(new Error("token probe failed"))

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "account:actions.copyKey" }),
      ).toBeEnabled()
    })
    expect(
      screen.getByRole("button", { name: "account:actions.copyKey" }),
    ).not.toHaveAttribute("aria-busy")
    expect(copyButton).not.toHaveAttribute("aria-disabled")
  })

  it("reports an inventory failure when the native key list cannot be loaded", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce({ invalid: true } as any)

    const user = userEvent.setup()

    render(
      <AccountActionButtons
        site={buildDisplaySiteData({
          id: "acc-non-array",
          disabled: false,
          name: "Site",
        })}
        onCopyKey={vi.fn()}
        onDeleteAccount={vi.fn()}
      />,
    )

    await user.click(
      screen.getByRole("button", { name: "account:actions.copyKey" }),
    )

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith(
        "account:actions.fetchKeyListFailed",
      )
    })
    expect(clipboardWriteTextMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        insights: { failureStage: "request", fallbackUsed: true },
      },
    )
  })

  it("opens the copy dialog when smart copy finds multiple tokens", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      buildNewApiToken({ id: 1, key: "sk-one" }),
      buildNewApiToken({ id: 2, key: "sk-two" }),
    ])

    const user = userEvent.setup()
    const onCopyKey = vi.fn()

    render(
      <AccountActionButtons
        site={buildDisplaySiteData({
          id: "acc-multiple-keys",
          disabled: false,
          name: "Site",
        })}
        onCopyKey={onCopyKey}
        onDeleteAccount={vi.fn()}
      />,
    )

    await user.click(
      screen.getByRole("button", { name: "account:actions.copyKey" }),
    )

    await waitFor(() => {
      expect(onCopyKey).toHaveBeenCalledWith(
        expect.objectContaining({ id: "acc-multiple-keys" }),
      )
    })
    expect(clipboardWriteTextMock).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.ActionRequired,
      {
        insights: {
          fallbackUsed: true,
          itemCount: 2,
        },
      },
    )
  })

  it("falls back to the copy dialog when the token probe throws", async () => {
    const tokenLoadError = { statusCode: 401, message: "private auth text" }
    fetchAccountTokensMock.mockRejectedValueOnce(tokenLoadError)
    resolveProductAnalyticsErrorCategoryFromErrorMock.mockReturnValueOnce(
      PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
    )

    const user = userEvent.setup()
    const onCopyKey = vi.fn()

    render(
      <AccountActionButtons
        site={buildDisplaySiteData({
          id: "acc-probe-failed",
          disabled: false,
          name: "Site",
        })}
        onCopyKey={onCopyKey}
        onDeleteAccount={vi.fn()}
      />,
    )

    await user.click(
      screen.getByRole("button", { name: "account:actions.copyKey" }),
    )

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith(
        "account:actions.fetchKeyListFailed",
      )
      expect(onCopyKey).toHaveBeenCalledWith(
        expect.objectContaining({ id: "acc-probe-failed" }),
      )
    })
    expect(
      resolveProductAnalyticsErrorCategoryFromErrorMock,
    ).toHaveBeenCalledWith(tokenLoadError)
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
        insights: { failureStage: "request", fallbackUsed: true },
      },
    )
  })

  it("tracks completion when toggling account disabled succeeds", async () => {
    mockHandleSetAccountDisabled.mockResolvedValueOnce(true)

    const user = userEvent.setup()

    render(
      <AccountActionButtons
        site={buildDisplaySiteData({
          id: "acc-disable-success",
          disabled: false,
          name: "Site",
        })}
        onCopyKey={vi.fn()}
        onDeleteAccount={vi.fn()}
      />,
    )

    await user.click(
      screen.getByRole("button", { name: "common:actions.more" }),
    )

    const menu = await screen.findByRole("menu")
    const disableButton = await within(menu).findByRole("menuitem", {
      name: "account:actions.disableAccount",
    })

    await user.click(disableButton)

    await waitFor(() => {
      expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.ToggleAccountDisabled,
        surfaceId:
          PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      })
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Success,
        {
          insights: {
            targetState: PRODUCT_ANALYTICS_TARGET_STATES.Disabled,
          },
        },
      )
    })
  })
})
