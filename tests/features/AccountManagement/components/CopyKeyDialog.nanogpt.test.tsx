import "./copyKeyDialogMocks"

import userEvent from "@testing-library/user-event"
import { beforeEach, expect, it, vi } from "vitest"

import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_FORM_SECTIONS } from "~/features/AccountManagement/components/AccountDialog/form/accountFormSections"
import CopyKeyDialog from "~/features/AccountManagement/components/CopyKeyDialog"
import {
  ACCOUNT_MANAGEMENT_ROUTE_ACTIONS,
  ACCOUNT_MANAGEMENT_ROUTE_PARAMS,
} from "~/features/AccountManagement/routeParams"
import { AccountKeyResourceError } from "~/services/apiAdapters/contracts/accountKeyResource"
import { act, fireEvent, render, screen } from "~~/tests/test-utils/render"

import {
  fetchServiceCredentialMock,
  listAccountKeyResourcesMock,
  openAccountKeyResourcesMock,
  openTargetedOptionsPageMock,
} from "./copyKeyDialogMocks"
import {
  ACCOUNT,
  OPENROUTER_KEY_FACTS,
  setupCopyKeyDialogTestDefaults,
} from "./copyKeyDialogTestSupport"

beforeEach(setupCopyKeyDialogTestDefaults)

it("discloses a service read failure alongside available native keys", async () => {
  fetchServiceCredentialMock.mockRejectedValue(new Error("service unavailable"))
  listAccountKeyResourcesMock.mockResolvedValue({
    items: [OPENROUTER_KEY_FACTS],
    total: 1,
  })
  render(
    <CopyKeyDialog
      isOpen
      onClose={() => {}}
      account={{ ...ACCOUNT, siteType: SITE_TYPES.NANOGPT }}
    />,
  )
  expect(
    await screen.findByText(OPENROUTER_KEY_FACTS.displayName),
  ).toBeVisible()
  expect(
    screen.getByText("keyManagement:copyKeyDialog.loadFailed"),
  ).toBeVisible()
})

it("keeps the saved NanoGPT inference key usable without a management token", async () => {
  openAccountKeyResourcesMock.mockRejectedValue(
    new AccountKeyResourceError({ code: "configuration_required" }),
  )
  fetchServiceCredentialMock.mockResolvedValue({
    kind: "singleton_service_key",
    service: "nanogpt-inference",
    label: "NanoGPT saved key",
    key: "sk-nano-saved-fixture",
    isAuthenticated: true,
    baseUrl: "https://api.nano-gpt.com/api/v1",
  })
  const user = userEvent.setup()
  render(
    <CopyKeyDialog
      isOpen
      onClose={() => {}}
      account={{ ...ACCOUNT, siteType: SITE_TYPES.NANOGPT }}
    />,
  )
  expect(await screen.findByText("NanoGPT saved key")).toBeVisible()
  expect(
    screen.getByText(
      "keyManagement:copyKeyDialog.managementConfigurationRequired",
    ),
  ).toBeVisible()
  expect(
    screen.queryByText("keyManagement:keyDetails.createResponseOnlySecret"),
  ).not.toBeInTheDocument()
  await user.click(screen.getByText("NanoGPT saved key"))
  // Keep the short-lived copied state observable even on a busy CI runner.
  vi.useFakeTimers()
  try {
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: "keyManagement:copyKeyDialog.copy",
        }),
      )
    })
    expect(
      screen.getByRole("button", {
        name: "keyManagement:copyKeyDialog.copied",
      }),
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "common:actions.export" }),
    ).toBeEnabled()
  } finally {
    await act(async () => vi.runOnlyPendingTimersAsync())
    vi.useRealTimers()
  }
  // The clipboard stub reads its Blob through FileReader, which needs real timers.
  expect(await navigator.clipboard.readText()).toBe("sk-nano-saved-fixture")
})

it("reports when NanoGPT's key page cannot be opened", async () => {
  listAccountKeyResourcesMock.mockResolvedValueOnce({
    items: [
      {
        ...OPENROUTER_KEY_FACTS,
        ref: { ...OPENROUTER_KEY_FACTS.ref, siteType: SITE_TYPES.NANOGPT },
      },
    ],
  })
  vi.spyOn(browser.tabs, "create").mockRejectedValueOnce(
    new Error("Cannot open tab"),
  )
  const user = userEvent.setup()
  render(
    <CopyKeyDialog
      isOpen
      onClose={() => {}}
      account={{ ...ACCOUNT, siteType: SITE_TYPES.NANOGPT }}
    />,
  )

  await user.click(
    await screen.findByRole("button", {
      name: "accountDialog:accessTokenVerification.nanogpt.openPage",
    }),
  )

  expect(
    await screen.findByText(
      "accountDialog:accessTokenVerification.nanogpt.openPageFailed",
    ),
  ).toBeVisible()
})

it("does not claim an empty site inventory when management configuration is missing", async () => {
  openAccountKeyResourcesMock.mockRejectedValue(
    new AccountKeyResourceError({ code: "configuration_required" }),
  )
  fetchServiceCredentialMock.mockResolvedValue({ key: "" })
  render(
    <CopyKeyDialog
      isOpen
      onClose={() => {}}
      account={{ ...ACCOUNT, siteType: SITE_TYPES.NANOGPT }}
    />,
  )
  expect(
    await screen.findByText(
      "keyManagement:copyKeyDialog.managementConfigurationRequired",
    ),
  ).toBeVisible()
  expect(
    screen.queryByText("keyManagement:copyKeyDialog.noKeys"),
  ).not.toBeInTheDocument()
})

it("opens the account editor at credentials when management configuration is missing", async () => {
  openAccountKeyResourcesMock.mockRejectedValue(
    new AccountKeyResourceError({ code: "configuration_required" }),
  )
  fetchServiceCredentialMock.mockResolvedValue({ key: "" })
  const onClose = vi.fn()
  const user = userEvent.setup()

  render(
    <CopyKeyDialog
      isOpen
      onClose={onClose}
      account={{ ...ACCOUNT, siteType: SITE_TYPES.NANOGPT }}
    />,
  )

  await user.click(
    await screen.findByRole("button", { name: "accountDialog:title.edit" }),
  )

  const accountEditSearchParams = {
    [ACCOUNT_MANAGEMENT_ROUTE_PARAMS.Action]:
      ACCOUNT_MANAGEMENT_ROUTE_ACTIONS.Edit,
    [ACCOUNT_MANAGEMENT_ROUTE_PARAMS.AccountId]: ACCOUNT.id,
    [ACCOUNT_MANAGEMENT_ROUTE_PARAMS.FocusSection]: ACCOUNT_FORM_SECTIONS.AUTH,
  }
  expect(onClose).toHaveBeenCalledOnce()
  expect(openTargetedOptionsPageMock).toHaveBeenCalledWith({
    targetHash: `#${MENU_ITEM_IDS.ACCOUNT}`,
    inPageSearchParams: accountEditSearchParams,
    newTabSearchParams: accountEditSearchParams,
  })
})

it("shows a failed inference read when management configuration is also missing", async () => {
  openAccountKeyResourcesMock.mockRejectedValue(
    new AccountKeyResourceError({ code: "configuration_required" }),
  )
  fetchServiceCredentialMock.mockRejectedValue(
    new Error("inference unavailable"),
  )
  render(
    <CopyKeyDialog
      isOpen
      onClose={() => {}}
      account={{ ...ACCOUNT, siteType: SITE_TYPES.NANOGPT }}
    />,
  )
  expect(
    await screen.findByText("keyManagement:copyKeyDialog.loadFailed"),
  ).toBeVisible()
})
