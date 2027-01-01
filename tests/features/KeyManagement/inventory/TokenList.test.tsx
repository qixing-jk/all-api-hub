import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { TokenList } from "~/features/KeyManagement/inventory/TokenList"
import { buildServiceCredentialKeyManagementEntry } from "~/features/KeyManagement/utils"
import {
  ACCOUNT_KEY_DISPLAY_FACT_KINDS,
  ACCOUNT_KEY_PERMISSION_ROLES,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { nativeRowFromSeed } from "~~/tests/test-utils/keyManagement/TokenListHarness"
import { render, screen, waitFor } from "~~/tests/test-utils/render"
import {
  createAccount,
  createToken,
} from "~~/tests/utils/keyManagementFactories"

vi.mock("~/contexts/FeatureGuidanceContext", () => ({
  useFeatureGuidanceContext: () => ({
    markGatewayGuidanceOnboardingCompleted: vi.fn(),
  }),
}))

const account = createAccount({
  id: "account-1",
  name: "Account One",
})

const createRow = (name: string) =>
  nativeRowFromSeed(account, createToken({ name, accountId: account.id }))

it("reveals matching all-account rows when the search changes", async () => {
  const row = createRow("Production key")
  const props = {
    isLoading: false,
    entries: [],
    filteredEntries: [],
    nativeRows: [row],
    nativeUnfilteredRows: [row],
    displayData: [account],
    selectedAccount: "all",
    handleAddToken: vi.fn(),
  }
  const { rerender } = render(<TokenList {...props} searchTerm="" />)
  await screen.findByRole("button", { expanded: false, name: /Account One/ })
  expect(screen.queryByText("Production key")).not.toBeInTheDocument()

  rerender(<TokenList {...props} searchTerm="Production" />)

  expect(await screen.findByText("Production key")).toBeVisible()
  expect(
    screen.getByRole("button", { name: /Account One/, expanded: true }),
  ).toBeVisible()
})

it("expands matching groups when switching to all accounts with an active search", async () => {
  const secondAccount = createAccount({ id: "account-2", name: "Account Two" })
  const firstRow = createRow("Production key one")
  const secondRow = nativeRowFromSeed(
    secondAccount,
    createToken({ name: "Production key two", accountId: secondAccount.id }),
  )
  const props = {
    isLoading: false,
    entries: [],
    filteredEntries: [],
    nativeRows: [firstRow],
    nativeUnfilteredRows: [firstRow],
    displayData: [account],
    handleAddToken: vi.fn(),
  }
  const { rerender } = render(
    <TokenList
      {...props}
      selectedAccount={account.id}
      searchTerm="Production"
    />,
  )

  rerender(
    <TokenList
      {...props}
      nativeRows={[firstRow, secondRow]}
      nativeUnfilteredRows={[firstRow, secondRow]}
      displayData={[account, secondAccount]}
      selectedAccount="all"
      searchTerm="Production"
    />,
  )

  expect(await screen.findByText("Production key one")).toBeVisible()
  expect(await screen.findByText("Production key two")).toBeVisible()
  expect(
    screen.getByRole("button", { name: /Account One/, expanded: true }),
  ).toBeVisible()
  expect(
    screen.getByRole("button", { name: /Account Two/, expanded: true }),
  ).toBeVisible()
})

describe("TokenList secondary reloading state", () => {
  it("keeps a single-account service credential visible while inventory reloads", async () => {
    const entry = buildServiceCredentialKeyManagementEntry({
      account,
      serviceCredential: {
        status: "loaded",
        credential: {
          kind: "singleton_service_key",
          service: "codex",
          label: "Codex API Key",
          key: "sk-test",
          isAuthenticated: true,
          baseUrl: "https://example.invalid/v1",
        },
      },
      canRotate: false,
    })!
    render(
      <TokenList
        isLoading={false}
        nativeLoading={true}
        entries={[entry]}
        filteredEntries={[entry]}
        handleAddToken={vi.fn()}
        onAddAccount={vi.fn()}
        onRequestAccountSelection={vi.fn()}
        selectedAccount={account.id}
        displayData={[account]}
        onCopyServiceCredential={vi.fn()}
      />,
    )
    expect(await screen.findByText("Codex API Key")).toBeVisible()
    expect(screen.getByText("common:status.refreshing")).toBeVisible()
  })

  it.each([false, true])(
    "shows reset only when the service credential supports rotation (%s)",
    async (canRotate) => {
      const entry = buildServiceCredentialKeyManagementEntry({
        account,
        serviceCredential: {
          status: "loaded",
          credential: {
            kind: "singleton_service_key",
            service: "codex",
            label: "Codex API Key",
            key: "sk-test",
            isAuthenticated: true,
            baseUrl: "https://example.invalid/v1",
          },
        },
        canRotate,
      })!
      render(
        <TokenList
          isLoading={false}
          nativeLoading={false}
          entries={[entry]}
          filteredEntries={[entry]}
          handleAddToken={vi.fn()}
          onAddAccount={vi.fn()}
          onRequestAccountSelection={vi.fn()}
          selectedAccount={account.id}
          displayData={[account]}
          onCopyServiceCredential={vi.fn()}
          onRotateServiceCredential={vi.fn()}
        />,
      )
      expect(await screen.findByText("Codex API Key")).toBeVisible()
      const button = screen.queryByRole("button", {
        name: "keyManagement:serviceCredential.rotate",
      })
      if (canRotate) expect(button).toBeVisible()
      else expect(button).not.toBeInTheDocument()
    },
  )

  it("renders a secondary reloading indicator and dimmed container when rows exist and nativeLoading is true", async () => {
    const row = createRow("Key 1")
    const { container } = render(
      <TokenList
        isLoading={false}
        nativeLoading={true}
        entries={[]}
        filteredEntries={[]}
        handleAddToken={vi.fn()}
        canCreateTokens={true}
        onAddAccount={vi.fn()}
        onRequestAccountSelection={vi.fn()}
        selectedAccount={account.id}
        displayData={[account]}
        nativeRows={[row]}
      />,
    )

    // The refreshing status banner should be displayed
    const statusBanner = await screen.findByText("common:status.refreshing")
    expect(statusBanner).toBeInTheDocument()

    // The container wrapping rows should have the reloading opacity class
    const reloadingContainer = container.querySelector(".opacity-60")
    expect(reloadingContainer).not.toBeNull()
    expect(reloadingContainer).toHaveClass("pointer-events-none")
    expect(reloadingContainer).toHaveAttribute("inert")
  })

  it("does not render the reloading banner or dimmed container when not loading", () => {
    const row = createRow("Key 1")
    const { container } = render(
      <TokenList
        isLoading={false}
        nativeLoading={false}
        entries={[]}
        filteredEntries={[]}
        handleAddToken={vi.fn()}
        canCreateTokens={true}
        onAddAccount={vi.fn()}
        onRequestAccountSelection={vi.fn()}
        selectedAccount={account.id}
        displayData={[account]}
        nativeRows={[row]}
      />,
    )

    expect(screen.queryByText("common:status.refreshing")).toBeNull()
    const reloadingContainer = container.querySelector(".opacity-60")
    expect(reloadingContainer).toBeNull()
    expect(container.querySelector("[inert]")).toBeNull()
  })

  it("renders loading skeleton instead when rows are empty and loading is true", () => {
    render(
      <TokenList
        isLoading={true}
        nativeLoading={false}
        entries={[]}
        filteredEntries={[]}
        handleAddToken={vi.fn()}
        canCreateTokens={true}
        onAddAccount={vi.fn()}
        onRequestAccountSelection={vi.fn()}
        selectedAccount={account.id}
        displayData={[account]}
        nativeRows={[]}
      />,
    )

    // Skeleton cards are rendered with animate-pulse
    expect(screen.queryByRole("status")).toBeNull()
  })
})

it("explains mixed batch eligibility on demand while keeping selection usable", async () => {
  const user = userEvent.setup()
  const eligible = createRow("Inference key")
  const managementAccount = createAccount({
    id: "requesty-account",
    name: "Requesty",
    siteType: "requesty",
  })
  const ineligible = nativeRowFromSeed(
    managementAccount,
    createToken({ name: "Management key", accountId: managementAccount.id }),
  )
  ineligible.rowKey = "management-key"
  ineligible.facts = {
    ...ineligible.facts,
    displayFacts: [
      {
        fieldId: "permissions",
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Permission,
        role: ACCOUNT_KEY_PERMISSION_ROLES.Manage,
        granted: true,
      },
    ],
  }
  render(
    <TokenList
      isLoading={false}
      entries={[]}
      filteredEntries={[]}
      nativeRows={[eligible, ineligible]}
      displayData={[account, managementAccount]}
      selectedAccount="all"
      handleAddToken={vi.fn()}
    />,
  )
  const selectVisible = await screen.findByRole("checkbox", {
    name: "keyManagement:batchSelection.selectCurrentEligibleResults (1)",
  })
  expect(
    screen.queryByText("keyManagement:batchSelection.eligibilityNotice"),
  ).not.toBeInTheDocument()
  const help = screen.getByRole("button", {
    name: "keyManagement:batchSelection.helpLabel",
  })
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  await user.hover(help)
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "keyManagement:batchSelection.eligibilityHint",
  )
  await user.unhover(help)
  await waitFor(() =>
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument(),
  )
  await user.tab()
  await user.tab()
  expect(help).toHaveFocus()
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "keyManagement:batchSelection.eligibilityHint",
  )
  await user.click(selectVisible)
  expect(selectVisible).toBeChecked()
  expect(
    screen.getByRole("button", {
      name: "keyManagement:batchApiCredentialProfiles.actions.open",
    }),
  ).toBeEnabled()
})

it("omits batch eligibility help when all visible keys can be selected", async () => {
  const user = userEvent.setup()
  render(
    <TokenList
      isLoading={false}
      entries={[]}
      filteredEntries={[]}
      nativeRows={[createRow("Inference key")]}
      displayData={[account]}
      selectedAccount={account.id}
      handleAddToken={vi.fn()}
    />,
  )
  expect(
    await screen.findByRole("checkbox", {
      name: "keyManagement:batchSelection.selectCurrentResults (1)",
    }),
  ).toBeVisible()
  expect(
    screen.queryByRole("button", {
      name: "keyManagement:batchSelection.helpLabel",
    }),
  ).not.toBeInTheDocument()
  await user.click(
    screen.getByText("keyManagement:batchSelection.selectCurrentResults (1)"),
  )
  expect(
    screen.getByRole("checkbox", {
      name: "keyManagement:batchSelection.selectCurrentResults (1)",
    }),
  ).toBeChecked()
})
