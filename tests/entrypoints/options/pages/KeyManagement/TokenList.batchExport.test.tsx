import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { MANAGED_SITE_TYPES, SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE } from "~/features/KeyManagement/constants"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { KEY_MANAGEMENT_LOAD_STATUSES } from "~/features/KeyManagement/types"
import { buildServiceCredentialRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import type { PreferenceWriteResult } from "~/services/preferences/preferencesStore"
import { userPreferences } from "~/services/preferences/userPreferences"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { TokenListHarness as TokenList } from "~~/tests/test-utils/keyManagement/TokenListHarness"
import {
  act,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"
import {
  createAccount,
  createToken,
} from "~~/tests/utils/keyManagementFactories"

function sharedChatCredential(key: string) {
  return {
    kind: "singleton_service_key",
    service: "codex",
    label: "Codex API Key",
    key,
    baseUrl: "https://sharedchat.example.invalid/v1",
    isAuthenticated: true,
  } as const
}

const {
  mockCompleteProductAnalyticsAction,
  mockTrackProductAnalyticsActionCompleted,
  mockTrackProductAnalyticsActionStarted,
  mockExecuteManagedSiteTokenBatchExport,
  mockPrepareManagedSiteTokenBatchExportPreview,
  mockSaveApiCredentialProfiles,
  mockStartProductAnalyticsAction,
} = vi.hoisted(() => ({
  mockCompleteProductAnalyticsAction: vi.fn(),
  mockTrackProductAnalyticsActionCompleted: vi.fn(),
  mockTrackProductAnalyticsActionStarted: vi.fn(),
  mockExecuteManagedSiteTokenBatchExport: vi.fn(),
  mockPrepareManagedSiteTokenBatchExportPreview: vi.fn(),
  mockSaveApiCredentialProfiles: vi.fn(),
  mockStartProductAnalyticsAction: vi.fn(),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: (...args: unknown[]) =>
    mockStartProductAnalyticsAction(...args),
  trackProductAnalyticsActionCompleted: (...args: unknown[]) =>
    mockTrackProductAnalyticsActionCompleted(...args),
  trackProductAnalyticsActionStarted: (...args: unknown[]) =>
    mockTrackProductAnalyticsActionStarted(...args),
}))

vi.mock(
  "~/features/TokenProvisioning/secretDelivery/apiCredentialProfileSaveAction",
  () => ({
    saveAccountRuntimeKeysToApiCredentialProfiles: (...args: unknown[]) =>
      mockSaveApiCredentialProfiles(...args),
  }),
)

vi.mock(
  "~/features/KeyManagement/resources/AccountKeyResourceListItem",
  () => ({
    AccountKeyResourceListItem: ({
      row,
      isSelected,
      onSelectionChange,
      selectionDisabledReason,
      onOpenDeeplinkExport,
    }: {
      row: { facts: { displayName: string } }
      isSelected?: boolean
      onSelectionChange?: (checked: boolean) => void
      selectionDisabledReason?: string
      onOpenDeeplinkExport?: (target: string) => void
    }) => (
      <div>
        {onSelectionChange || selectionDisabledReason ? (
          <label>
            <input
              type="checkbox"
              checked={isSelected === true}
              disabled={!onSelectionChange}
              onChange={(event) =>
                onSelectionChange?.(event.currentTarget.checked)
              }
            />
            {row.facts.displayName}
          </label>
        ) : (
          <span>{row.facts.displayName}</span>
        )}
        <button
          type="button"
          onClick={() => onOpenDeeplinkExport?.("ccSwitch")}
        >
          Open CC Switch for {row.facts.displayName}
        </button>
      </div>
    ),
  }),
)

vi.mock(
  "~/features/CredentialExport/DeeplinkExportDialog",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/features/CredentialExport/DeeplinkExportDialog")
      >()
    return {
      ...actual,
      DeeplinkExportDialog: ({
        request,
        onClose,
      }: {
        request: { target: string; source: { providerName: string } }
        onClose: () => void
      }) => (
        <div data-testid="deeplink-export-dialog">
          <span>
            {request.target} export for {request.source.providerName}
          </span>
          <button type="button" onClick={onClose}>
            Close deeplink export
          </button>
        </div>
      ),
    }
  },
)

vi.mock(
  "~/services/managedSites/batchImport/tokenBatchImportExecution",
  () => ({
    executeManagedSiteTokenBatchExport: (...args: unknown[]) =>
      mockExecuteManagedSiteTokenBatchExport(...args),
  }),
)

vi.mock("~/services/managedSites/batchImport/tokenBatchImportPreview", () => ({
  prepareManagedSiteTokenBatchExportPreview: (...args: unknown[]) =>
    mockPrepareManagedSiteTokenBatchExportPreview(...args),
}))

const account = createAccount({ id: "acc-1", name: "Account 1" })
const token1 = createToken({
  id: 1,
  name: "Token 1",
  accountId: account.id,
  accountName: account.name,
})
const token2 = createToken({
  id: 2,
  name: "Token 2",
  accountId: account.id,
  accountName: account.name,
})
const accountB = createAccount({ id: "acc-2", name: "Account 2" })
const tokenB = createToken({
  id: 1,
  name: "Token B",
  accountId: accountB.id,
  accountName: accountB.name,
})

const defaultProps = {
  isLoading: false,
  visibleKeys: new Set<string>(),
  resolvingVisibleKeys: new Set<string>(),
  getVisibleTokenKey: (token: { key: string }) => token.key,
  toggleKeyVisibility: vi.fn(),
  copyKey: vi.fn(),
  handleEditToken: vi.fn(),
  handleDeleteToken: vi.fn(),
  handleAddToken: vi.fn(),
  selectedAccount: account.id,
  displayData: [account],
}

const renderTokenList = (props?: Partial<Parameters<typeof TokenList>[0]>) =>
  render(
    <TokenList
      {...defaultProps}
      tokens={[token1, token2]}
      filteredTokens={[token1, token2]}
      {...props}
    />,
    { withFeatureGuidanceProvider: true },
  )

describe("TokenList batch export selection", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSaveApiCredentialProfiles.mockResolvedValue({ savedCount: 2 })
    mockStartProductAnalyticsAction.mockReturnValue({
      complete: mockCompleteProductAnalyticsAction,
    })
    mockPrepareManagedSiteTokenBatchExportPreview.mockImplementation(
      ({ items }) => ({
        intent: {
          source: "manual-selection",
          verification: "complete",
        },
        siteType: "new-api",
        totalCount: items.length,
        readyCount: items.length,
        warningCount: 0,
        skippedCount: 0,
        blockedCount: 0,
        items: items.map(
          ({
            account,
            runtimeKey,
          }: {
            account: { id: string; name: string }
            runtimeKey: { id: string; label: string }
          }) => ({
            id: runtimeKey.id,
            accountId: account.id,
            accountName: account.name,
            runtimeKeyId: runtimeKey.id,
            runtimeKeyName: runtimeKey.label,
            draft: {
              name: runtimeKey.label,
              base_url: "https://example.invalid/v1",
              key: `sk-test-${runtimeKey.id}`,
              models: ["model-a"],
              groups: ["default"],
            },
            status: "ready",
            warningCodes: [],
          }),
        ),
      }),
    )
    mockExecuteManagedSiteTokenBatchExport.mockImplementation(
      ({ selectedItemIds }) => ({
        totalSelected: selectedItemIds.length,
        attemptedCount: selectedItemIds.length,
        createdCount: selectedItemIds.length,
        failedCount: 0,
        skippedCount: 0,
        items: selectedItemIds.map((id: string) => ({
          id,
          accountName: id.split(":")[0],
          tokenName: id.split(":")[1],
          success: true,
          skipped: false,
        })),
      }),
    )
  })

  it.each([account.id, KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE])(
    "shows batch actions only while eligible keys are selected in %s",
    async (selectedAccount) => {
      const user = userEvent.setup()
      renderTokenList({ selectedAccount })

      if (selectedAccount === KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE) {
        await user.click(
          await screen.findByRole("button", {
            name: "keyManagement:actions.expandAll",
          }),
        )
      }

      const visibleSelection = await screen.findByRole("checkbox", {
        name: /^keyManagement:batchSelection\.selectCurrent(?:Eligible)?Results \(\d+\)$/,
      })
      const token1Selection = await screen.findByRole("checkbox", {
        name: "Token 1",
      })
      const token2Selection = await screen.findByRole("checkbox", {
        name: "Token 2",
      })

      const batchSave = () =>
        screen.queryByRole("button", {
          name: "keyManagement:batchApiCredentialProfiles.actions.open",
        })
      expect(batchSave()).not.toBeInTheDocument()
      for (const selection of [token1Selection, token2Selection]) {
        expect(
          visibleSelection.compareDocumentPosition(selection) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
      }

      expect(token1Selection).not.toBeChecked()
      expect(token2Selection).not.toBeChecked()

      await user.click(visibleSelection)
      expect(token1Selection).toBeChecked()
      expect(token2Selection).toBeChecked()
      expect(batchSave()).toBeEnabled()

      await user.click(visibleSelection)
      expect(token1Selection).not.toBeChecked()
      expect(token2Selection).not.toBeChecked()
    },
  )

  it("excludes create-response-only keys from selection in a mixed inventory", async () => {
    const user = userEvent.setup()
    const recoverableAccount = createAccount({
      id: "recoverable-account",
      name: "Recoverable account",
      siteType: SITE_TYPES.NEW_API,
    })
    const createOnlyAccount = createAccount({
      id: "create-only-account",
      name: "Create-only account",
      siteType: SITE_TYPES.AIHUBMIX,
    })
    const recoverableToken = createToken({
      id: 1,
      name: "Recoverable key",
      accountId: recoverableAccount.id,
      accountName: recoverableAccount.name,
    })
    const createOnlyToken = createToken({
      id: 2,
      name: "Create-only key",
      accountId: createOnlyAccount.id,
      accountName: createOnlyAccount.name,
    })

    renderTokenList({
      selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      displayData: [recoverableAccount, createOnlyAccount],
      tokens: [recoverableToken, createOnlyToken],
      filteredTokens: [recoverableToken, createOnlyToken],
    })

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:actions.expandAll",
      }),
    )

    expect(
      await screen.findByRole("checkbox", { name: "Recoverable key" }),
    ).toBeVisible()
    expect(
      screen.getByRole("checkbox", { name: "Create-only key" }),
    ).toBeDisabled()
    const groupSelections = screen.getAllByRole("checkbox", {
      name: "keyManagement:batchManagedSiteExport.selection.accountGroup",
    })
    expect(groupSelections).toHaveLength(2)
    expect(
      groupSelections.filter(
        (selection) => selection.getAttribute("aria-disabled") === "true",
      ),
    ).toHaveLength(1)
    expect(
      screen.getByRole("button", {
        name: "keyManagement:batchSelection.helpLabel",
      }),
    ).toBeVisible()
  })

  it("hides the batch toolbar for an AIHubMix-only inventory", async () => {
    const createOnlyAccount = createAccount({
      id: "create-only-account",
      name: "Create-only account",
      siteType: SITE_TYPES.AIHUBMIX,
    })
    const createOnlyToken = createToken({
      id: 1,
      name: "Create-only key",
      accountId: createOnlyAccount.id,
      accountName: createOnlyAccount.name,
    })

    renderTokenList({
      selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      displayData: [createOnlyAccount],
      tokens: [createOnlyToken],
      filteredTokens: [createOnlyToken],
    })

    const user = userEvent.setup()
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:actions.expandAll",
      }),
    )

    expect(await screen.findByText("Create-only key")).toBeVisible()
    expect(
      screen.getByRole("checkbox", {
        name: "keyManagement:batchManagedSiteExport.selection.accountGroup",
      }),
    ).toHaveAttribute("aria-disabled", "true")
    expect(
      screen.getByRole("checkbox", { name: "Create-only key" }),
    ).toBeDisabled()
    expect(
      screen.queryByRole("checkbox", {
        name: /^keyManagement:batchSelection\.selectCurrent(?:Eligible)?Results \(\d+\)$/,
      }),
    ).toBeNull()
    expect(
      screen.queryByRole("button", {
        name: /keyManagement:batchManagedSiteExport.actions.open/,
      }),
    ).toBeNull()
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:batchSelection.helpLabel",
      }),
    ).toBeNull()
  })

  it("prunes selected tokens that disappear after data refresh", async () => {
    const user = userEvent.setup()
    const { rerender } = renderTokenList()

    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))
    expect(screen.getByRole("checkbox", { name: "Token 1" })).toBeChecked()

    rerender(
      <TokenList
        {...defaultProps}
        tokens={[token2]}
        filteredTokens={[token2]}
      />,
    )

    await waitFor(() => {
      expect(screen.queryByRole("checkbox", { name: "Token 1" })).toBeNull()
      expect(
        screen.getByRole("checkbox", { name: "Token 2" }),
      ).not.toBeChecked()
      expect(
        screen.queryByRole("button", {
          name: /keyManagement:batchManagedSiteExport.actions.open/,
        }),
      ).not.toBeInTheDocument()
    })
  })

  it("clears the current selection from the toolbar", async () => {
    const user = userEvent.setup()
    renderTokenList()

    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))
    await user.click(await screen.findByRole("checkbox", { name: "Token 2" }))
    expect(screen.getByRole("checkbox", { name: "Token 1" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Token 2" })).toBeChecked()

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.clearSelection",
      }),
    )

    expect(screen.getByRole("checkbox", { name: "Token 1" })).not.toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Token 2" })).not.toBeChecked()
    expect(
      screen.queryByRole("button", {
        name: /keyManagement:batchManagedSiteExport.actions.open/,
      }),
    ).not.toBeInTheDocument()
  })

  it("shows the visible-selection checkbox as mixed when only part of the filtered list is selected", async () => {
    const user = userEvent.setup()
    renderTokenList()

    const visibleSelection = await screen.findByRole("checkbox", {
      name: /^keyManagement:batchSelection\.selectCurrent(?:Eligible)?Results \(\d+\)$/,
    })

    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))

    expect(visibleSelection).toHaveAttribute("aria-checked", "mixed")
  })

  it("chooses the default gateway before preview without starting an import", async ({
    onTestFinished,
  }) => {
    const user = userEvent.setup()
    const write = vi
      .spyOn(userPreferences, "updateManagedSiteType")
      .mockResolvedValue({
        ok: true,
        preferences: {
          ...DEFAULT_PREFERENCES,
          managedSiteType: SITE_TYPES.DONE_HUB,
        },
      })
    onTestFinished(() => {
      write.mockRestore()
    })
    renderTokenList()
    await user.click(await screen.findByRole("checkbox", { name: "Token 2" }))
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.target.change",
      }),
    )
    const choices = within(await screen.findByRole("dialog"))
    expect(choices.getAllByRole("button")).toHaveLength(
      MANAGED_SITE_TYPES.length,
    )
    expect(mockPrepareManagedSiteTokenBatchExportPreview).not.toHaveBeenCalled()
    await user.click(
      choices.getByRole("button", { name: /settings:managedSite\.doneHub/ }),
    )
    expect(write).toHaveBeenCalledExactlyOnceWith(SITE_TYPES.DONE_HUB)
    expect(
      await screen.findByText("keyManagement:batchManagedSiteExport.title"),
    ).toBeVisible()
    expect(mockPrepareManagedSiteTokenBatchExportPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [
          expect.objectContaining({
            runtimeKey: expect.objectContaining({ label: "Token 2" }),
          }),
        ],
      }),
    )
    expect(mockExecuteManagedSiteTokenBatchExport).not.toHaveBeenCalled()
  })

  it("previews only selected Kilo providers across accounts and closes on loss of a key", async () => {
    const user = userEvent.setup()
    const props = {
      selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      displayData: [account, accountB],
      tokens: [token1, token2, tokenB],
      filteredTokens: [token1, token2, tokenB],
    }
    const { rerender } = renderTokenList(props)
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:actions.expandAll",
      }),
    )
    for (const name of ["Token 1", "Token B"]) {
      await user.click(await screen.findByRole("checkbox", { name }))
    }
    await user.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:grouping.batchKilo",
      }),
    )
    const dialog = await screen.findByRole("dialog", {
      name: "exportTools:kiloCode.title",
    })
    expect(dialog).toHaveTextContent("Account 1 - Token 1")
    expect(dialog).toHaveTextContent("Account 2 - Token B")
    expect(dialog).not.toHaveTextContent("Token 2")
    expect(dialog).not.toHaveTextContent("sk-test")
    expect(mockSaveApiCredentialProfiles).not.toHaveBeenCalled()
    expect(mockPrepareManagedSiteTokenBatchExportPreview).not.toHaveBeenCalled()
    rerender(
      <TokenList
        {...defaultProps}
        {...props}
        tokens={[token1, token2]}
        filteredTokens={[token1, token2]}
      />,
    )
    expect(dialog).not.toBeInTheDocument()
    expect(screen.getByRole("checkbox", { name: "Token 1" })).toBeChecked()
  })

  it("distinguishes same-name keys in Kilo and keeps both selected after cancel", async () => {
    const user = userEvent.setup()
    const tokens = [token1, { ...token2, name: token1.name, key: "sk-second" }]
    renderTokenList({ tokens, filteredTokens: tokens })
    await user.click(
      await screen.findByRole("checkbox", {
        name: /^keyManagement:batchSelection\.selectCurrent(?:Eligible)?Results \(\d+\)$/,
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:grouping.batchKilo",
      }),
    )
    const dialog = await screen.findByRole("dialog", {
      name: "exportTools:kiloCode.title",
    })
    for (const ordinal of [1, 2]) {
      const name = `Account 1 - Token 1 (example.com) #${ordinal}`
      expect(within(dialog).getByText(name)).toBeVisible()
      expect(
        within(dialog).getByRole("combobox", {
          name: `exportTools:kiloCode.labels.providerProtocol ${name}`,
        }),
      ).toBeVisible()
    }
    await user.click(
      within(dialog).getByRole("button", { name: "common:actions.cancel" }),
    )
    expect(dialog).not.toBeInTheDocument()
    expect(
      screen.getAllByRole("checkbox", { name: "Token 1", checked: true }),
    ).toHaveLength(2)
  })

  const serviceKeyList = (
    key: string,
    onManagedSiteImportSuccess?: () => void,
  ) => {
    const site = createAccount({
      id: "shared",
      name: "SharedChat",
      siteType: SITE_TYPES.SHAREDCHAT,
    })
    return (
      <TokenList
        {...defaultProps}
        selectedAccount={site.id}
        displayData={[site]}
        onManagedSiteImportSuccess={onManagedSiteImportSuccess}
        onCopyServiceCredential={vi.fn()}
        serviceCredentials={{
          [site.id]: {
            status: KEY_MANAGEMENT_LOAD_STATUSES.Loaded,
            credential: sharedChatCredential(key),
          },
        }}
      />
    )
  }

  it("rejects rotated service keys both during gateway selection and in an open preview", async ({
    onTestFinished,
  }) => {
    const user = userEvent.setup()
    const pending = createDeferred<PreferenceWriteResult>()
    const write = vi
      .spyOn(userPreferences, "updateManagedSiteType")
      .mockReturnValue(pending.promise)
    onTestFinished(() => {
      write.mockRestore()
    })
    const { rerender } = render(serviceKeyList("sk-original"), {
      withFeatureGuidanceProvider: true,
    })
    const checkbox = await screen.findByRole("checkbox", {
      name: "Codex API Key",
    })
    await user.click(checkbox)
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.target.change",
      }),
    )
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: /settings:managedSite\.doneHub/,
      }),
    )
    expect(write).toHaveBeenCalledExactlyOnceWith(SITE_TYPES.DONE_HUB)
    rerender(serviceKeyList("sk-current"))
    await act(async () => {
      pending.resolve({
        ok: true,
        preferences: {
          ...DEFAULT_PREFERENCES,
          managedSiteType: SITE_TYPES.DONE_HUB,
        },
      })
      await pending.promise
    })
    expect(mockPrepareManagedSiteTokenBatchExportPreview).not.toHaveBeenCalled()
    expect(checkbox).toBeChecked()
    await user.click(
      screen.getByRole("button", {
        name: /keyManagement:batchManagedSiteExport.actions.open/,
      }),
    )
    const title = await screen.findByText(
      "keyManagement:batchManagedSiteExport.title",
    )
    expect(mockPrepareManagedSiteTokenBatchExportPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [
          expect.objectContaining({
            runtimeKey: expect.objectContaining({ secret: "sk-current" }),
          }),
        ],
      }),
    )
    rerender(serviceKeyList("sk-rotated"))
    expect(title).not.toBeInTheDocument()
    expect(checkbox).toBeChecked()
    expect(mockExecuteManagedSiteTokenBatchExport).not.toHaveBeenCalled()
  })

  it("continues confirmed writes when a key excluded in preview disappears", async () => {
    const user = userEvent.setup()
    const pending = createDeferred<void>()
    const execute =
      mockExecuteManagedSiteTokenBatchExport.getMockImplementation()!
    mockExecuteManagedSiteTokenBatchExport.mockImplementationOnce(
      async (params) => {
        await pending.promise
        return execute(params)
      },
    )
    const onSuccess = vi.fn()
    const { rerender } = renderTokenList({
      onManagedSiteImportSuccess: onSuccess,
    })
    await user.click(
      await screen.findByRole("checkbox", {
        name: /^keyManagement:batchSelection\.selectCurrent(?:Eligible)?Results \(\d+\)$/,
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: /keyManagement:batchManagedSiteExport.actions.open/,
      }),
    )
    await user.click(
      await screen.findByRole("checkbox", { name: "Account 1 / Token 2" }),
    )
    await user.click(
      screen.getByTestId(
        KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportStartButton,
      ),
    )
    const confirm = await screen.findByRole("dialog", {
      name: "keyManagement:batchManagedSiteExport.confirm.title",
    })
    await user.click(
      within(confirm).getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.start",
      }),
    )
    rerender(
      <TokenList
        {...defaultProps}
        tokens={[token1]}
        onManagedSiteImportSuccess={onSuccess}
      />,
    )
    const params = atIndex(
      mockExecuteManagedSiteTokenBatchExport.mock.calls,
      0,
    )[0]
    expect(params.selectedItemIds).toHaveLength(1)
    expect(
      params.runtimeKeySignals.get(params.selectedItemIds[0]).aborted,
    ).toBe(false)
    await act(async () => pending.resolve())
    expect(onSuccess).toHaveBeenCalledOnce()
  })

  it.each(["created", "failed", "uncertain"] as const)(
    "keeps a confirmed %s result when a service key rotates mid-import",
    async (result) => {
      const user = userEvent.setup()
      const onSuccess = vi.fn()
      const pending = createDeferred<void>()
      mockExecuteManagedSiteTokenBatchExport.mockImplementationOnce(
        async ({ selectedItemIds: [id] }) => {
          await pending.promise
          return {
            totalSelected: 1,
            attemptedCount: 1,
            createdCount: Number(result === "created"),
            failedCount: Number(result === "failed"),
            uncertainCount: Number(result === "uncertain"),
            skippedCount: 0,
            items: [
              { id, result, success: result === "created", skipped: false },
            ],
          }
        },
      )
      const { rerender } = render(serviceKeyList("sk-current", onSuccess), {
        withFeatureGuidanceProvider: true,
      })
      await user.click(
        await screen.findByRole("checkbox", { name: "Codex API Key" }),
      )
      await user.click(
        screen.getByRole("button", {
          name: /keyManagement:batchManagedSiteExport.actions.open/,
        }),
      )
      await user.click(
        await screen.findByTestId(
          KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportStartButton,
        ),
      )
      const confirm = await screen.findByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      })
      await user.click(
        within(confirm).getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.actions.start",
        }),
      )
      expect(mockExecuteManagedSiteTokenBatchExport).toHaveBeenCalledOnce()
      rerender(serviceKeyList("sk-rotated", onSuccess))
      if (result === "uncertain") {
        rerender(<TokenList {...defaultProps} isLoading />)
        rerender(<TokenList {...defaultProps} />)
      }
      expect(
        screen.queryByText("keyManagement:batchManagedSiteExport.title"),
      ).toBeVisible()
      const { runtimeKeySignals, selectedItemIds } = atIndex(
        mockExecuteManagedSiteTokenBatchExport.mock.calls,
        0,
      )[0]
      expect(runtimeKeySignals.get(selectedItemIds[0]).aborted).toBe(true)
      await act(async () => pending.resolve())
      if (result === "uncertain") {
        rerender(<TokenList {...defaultProps} inventoryUnavailable />)
      }
      expect(
        await screen.findByText(
          `keyManagement:batchManagedSiteExport.results.status.${result === "created" ? "success" : result}`,
        ),
      ).toBeVisible()
      expect(onSuccess).toHaveBeenCalledTimes(result === "created" ? 1 : 0)
      expect(
        screen.getByTestId(
          KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportTargetSwitcher,
        ),
      ).toBeDisabled()
      expect(
        screen.queryByTestId(
          KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportRetryButton,
        ),
      ).toBeNull()
      await user.click(
        screen.getByTestId(
          KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportCloseButton,
        ),
      )
      if (result !== "uncertain") {
        expect(
          screen.getByRole("checkbox", { name: "Codex API Key" }),
        ).toBeChecked()
      }
    },
  )

  it("discards a Kilo preview on service key rotation without clearing the selection", async () => {
    const user = userEvent.setup()
    const { rerender } = render(serviceKeyList("sk-current"), {
      withFeatureGuidanceProvider: true,
    })
    await user.click(
      await screen.findByRole("checkbox", { name: "Codex API Key" }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:grouping.batchKilo",
      }),
    )
    const dialog = await screen.findByRole("dialog", {
      name: "exportTools:kiloCode.title",
    })
    expect(dialog).toHaveTextContent("https://sharedchat.example.invalid")
    expect(dialog).not.toHaveTextContent("sk-current")
    rerender(serviceKeyList("sk-rotated"))
    expect(dialog).not.toBeInTheDocument()
    expect(
      screen.getByRole("checkbox", { name: "Codex API Key" }),
    ).toBeChecked()
  })

  it("uses the frozen open-time selection for completion mapping", async () => {
    const user = userEvent.setup()
    const onManagedSiteImportSuccess = vi.fn()
    const { rerender } = renderTokenList({ onManagedSiteImportSuccess })
    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))
    await user.click(await screen.findByRole("checkbox", { name: "Token 2" }))
    await user.click(
      screen.getByRole("button", {
        name: /keyManagement:batchManagedSiteExport.actions.open/,
      }),
    )

    expect(
      await screen.findByText("keyManagement:batchManagedSiteExport.title"),
    ).toBeVisible()
    await waitFor(() =>
      expect(
        screen.getByTestId(
          KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportStartButton,
        ),
      ).toBeEnabled(),
    )
    expect(mockPrepareManagedSiteTokenBatchExportPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: {
          source: "manual-selection",
          verification: "complete",
        },
      }),
    )

    rerender(
      <TokenList
        {...defaultProps}
        tokens={[token1, token2]}
        filteredTokens={[token2]}
        onManagedSiteImportSuccess={onManagedSiteImportSuccess}
      />,
    )

    await user.click(
      screen.getByTestId(
        KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportStartButton,
      ),
    )
    const startButtons = await screen.findAllByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.start",
    })
    await user.click(
      startButtons.find(
        (button) =>
          button !==
          screen.getByTestId(
            KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportStartButton,
          ),
      ) as HTMLElement,
    )

    expect(onManagedSiteImportSuccess).toHaveBeenCalledTimes(2)
    expect(onManagedSiteImportSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceRef: expect.objectContaining({ resourceId: String(token1.id) }),
        accountId: account.id,
      }),
    )
  })

  it("closes the batch export dialog without mutating the frozen selection", async () => {
    const user = userEvent.setup()
    renderTokenList()

    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))
    await user.click(
      screen.getByRole("button", {
        name: /keyManagement:batchManagedSiteExport.actions.open/,
      }),
    )

    expect(
      await screen.findByText("keyManagement:batchManagedSiteExport.title"),
    ).toBeVisible()
    expect(
      screen.getByText(
        "keyManagement:batchManagedSiteExport.gatewayDescription",
      ),
    ).toBeVisible()

    await user.click(
      screen.getByRole("button", { name: "common:actions.cancel" }),
    )
    await waitFor(() =>
      expect(
        screen.queryByText("keyManagement:batchManagedSiteExport.title"),
      ).toBeNull(),
    )
    expect(screen.getByRole("checkbox", { name: "Token 1" })).toBeChecked()
  })

  it("closes an open managed-site batch export when eligibility is revoked", async () => {
    const user = userEvent.setup()
    const { rerender } = renderTokenList()

    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))
    await user.click(
      screen.getByRole("button", {
        name: /keyManagement:batchManagedSiteExport.actions.open/,
      }),
    )
    expect(
      await screen.findByText("keyManagement:batchManagedSiteExport.title"),
    ).toBeVisible()
    await waitFor(() =>
      expect(
        screen.getByTestId(
          KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportStartButton,
        ),
      ).toBeEnabled(),
    )
    await user.click(
      screen.getByTestId(
        KEY_MANAGEMENT_TEST_IDS.managedSiteBatchExportStartButton,
      ),
    )
    const confirmation = await screen.findByRole("dialog", {
      name: "keyManagement:batchManagedSiteExport.confirm.title",
    })
    within(confirmation).getByRole("button", {
      name: "keyManagement:batchManagedSiteExport.actions.start",
    })

    const createResponseOnlyAccount = createAccount({
      id: account.id,
      name: account.name,
      siteType: SITE_TYPES.AIHUBMIX,
    })
    rerender(
      <TokenList
        {...defaultProps}
        displayData={[createResponseOnlyAccount]}
        tokens={[token1, token2]}
        filteredTokens={[token1, token2]}
      />,
    )

    expect(
      screen.queryByRole("dialog", {
        name: "keyManagement:batchManagedSiteExport.confirm.title",
      }),
    ).toBeNull()
    await waitFor(() => {
      expect(
        screen.queryByText("keyManagement:batchManagedSiteExport.title"),
      ).toBeNull()
    })
    expect(mockExecuteManagedSiteTokenBatchExport).not.toHaveBeenCalled()
  })

  it("closes an open batch export when a selected token disappears", async () => {
    const user = userEvent.setup()
    const { rerender } = renderTokenList()

    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))
    await user.click(
      screen.getByRole("button", {
        name: /keyManagement:batchManagedSiteExport.actions.open/,
      }),
    )
    expect(
      await screen.findByText("keyManagement:batchManagedSiteExport.title"),
    ).toBeVisible()

    rerender(
      <TokenList
        {...defaultProps}
        tokens={[token2]}
        filteredTokens={[token2]}
      />,
    )

    await waitFor(() => {
      expect(
        screen.queryByText("keyManagement:batchManagedSiteExport.title"),
      ).toBeNull()
    })
  })

  it("supports grouped selection and CC Switch actions", async () => {
    const user = userEvent.setup()
    renderTokenList({
      selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      displayData: [account],
    })

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:actions.expandAll",
      }),
    )
    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))
    expect(screen.getByRole("checkbox", { name: "Token 1" })).toBeChecked()

    await user.click(
      screen.getByRole("button", { name: "Open CC Switch for Token 1" }),
    )
    expect(screen.getByTestId("deeplink-export-dialog")).toHaveTextContent(
      "ccSwitch export for Account 1",
    )

    await user.click(
      screen.getByRole("button", { name: "Close deeplink export" }),
    )
    expect(screen.queryByTestId("deeplink-export-dialog")).toBeNull()
  })

  it("toggles all visible tokens in an account group from the group header", async () => {
    const user = userEvent.setup()
    renderTokenList({
      selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      displayData: [account, accountB],
      tokens: [token1, token2, tokenB],
      filteredTokens: [token1, token2, tokenB],
    })

    const groupSelections = await screen.findAllByRole("checkbox", {
      name: "keyManagement:batchManagedSiteExport.selection.accountGroup",
    })

    await user.click(atIndex(groupSelections, 0))
    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:actions.expandAll",
      }),
    )

    expect(screen.getByRole("checkbox", { name: "Token 1" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Token 2" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Token B" })).not.toBeChecked()

    await user.click(atIndex(groupSelections, 0))

    expect(screen.getByRole("checkbox", { name: "Token 1" })).not.toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Token 2" })).not.toBeChecked()
  })

  it("shows grouped filtered counts when a group is partially visible", async () => {
    const user = userEvent.setup()
    renderTokenList({
      selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      displayData: [account],
      filteredTokens: [token1],
    })

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:actions.expandAll",
      }),
    )

    expect(screen.getByText("keyManagement:showingCount")).toBeInTheDocument()
  })

  it("opens the CC Switch dialog from the flat token list", async () => {
    const user = userEvent.setup()
    renderTokenList()

    await user.click(
      await screen.findByRole("button", {
        name: "Open CC Switch for Token 1",
      }),
    )

    expect(screen.getByTestId("deeplink-export-dialog")).toHaveTextContent(
      "ccSwitch export for Account 1",
    )
  })

  it("closes the CC Switch dialog when the current token becomes non-exportable", async () => {
    const user = userEvent.setup()
    const { rerender } = renderTokenList()

    await user.click(
      await screen.findByRole("button", {
        name: "Open CC Switch for Token 1",
      }),
    )
    expect(screen.getByTestId("deeplink-export-dialog")).toBeInTheDocument()

    const createResponseOnlyAccount = createAccount({
      id: account.id,
      name: account.name,
      siteType: SITE_TYPES.AIHUBMIX,
    })
    const currentToken = createToken({
      ...token1,
      key: "masked-create-response-only",
    })
    rerender(
      <TokenList
        {...defaultProps}
        displayData={[createResponseOnlyAccount]}
        tokens={[currentToken]}
        filteredTokens={[currentToken]}
      />,
    )

    await waitFor(() => {
      expect(screen.queryByTestId("deeplink-export-dialog")).toBeNull()
    })
  })

  it("saves the selected tokens to API credential profiles and clears selection", async () => {
    const user = userEvent.setup()
    renderTokenList()

    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))
    await user.click(await screen.findByRole("checkbox", { name: "Token 2" }))

    const saveButton = screen.getByTestId(
      KEY_MANAGEMENT_TEST_IDS.batchSaveToApiProfilesButton,
    )
    expect(saveButton).toBeEnabled()

    await user.click(saveButton)

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.KeyManagement,
      actionId:
        PRODUCT_ANALYTICS_ACTION_IDS.SaveAccountRuntimeKeysToApiCredentialProfiles,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsKeyManagementPage,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(mockSaveApiCredentialProfiles).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [
          expect.objectContaining({
            id: "account_key_resource:acc-1:new-api:account:1",
            runtimeKey: expect.objectContaining({
              id: "account_key_resource:acc-1:new-api:account:1",
              account: expect.objectContaining({ id: account.id }),
              resourceRef: expect.objectContaining({
                resourceId: String(token1.id),
              }),
            }),
          }),
          expect.objectContaining({
            id: "account_key_resource:acc-1:new-api:account:2",
            runtimeKey: expect.objectContaining({
              id: "account_key_resource:acc-1:new-api:account:2",
              account: expect.objectContaining({ id: account.id }),
              resourceRef: expect.objectContaining({
                resourceId: String(token2.id),
              }),
            }),
          }),
        ],
        source: "TokenListBatchAction",
      }),
    )
    expect(screen.getByRole("checkbox", { name: "Token 1" })).not.toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Token 2" })).not.toBeChecked()
    expect(saveButton).not.toBeInTheDocument()
  })

  it("shows a shared saving state, suppresses duplicate saves, and restores the count label after rejection", async () => {
    const user = userEvent.setup()
    const deferredSave = createDeferred<{ savedCount: number }>()
    mockSaveApiCredentialProfiles.mockReturnValueOnce(deferredSave.promise)
    renderTokenList()

    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))
    await user.click(
      screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.batchSaveToApiProfilesButton),
    )

    const savingButton = screen.getByRole("button", {
      name: "common:status.saving",
    })
    expect(savingButton).toHaveAttribute("aria-busy", "true")
    expect(savingButton).toBeDisabled()

    await user.click(savingButton)
    expect(mockSaveApiCredentialProfiles).toHaveBeenCalledTimes(1)

    deferredSave.reject(new Error("storage failed"))

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: /keyManagement:batchApiCredentialProfiles.actions.open/,
        }),
      ).toBeEnabled()
    })
    expect(
      screen.getByRole("button", {
        name: /keyManagement:batchApiCredentialProfiles.actions.open/,
      }),
    ).not.toHaveAttribute("aria-busy")
  })

  it("includes selected service credentials in API profile and managed-site export actions", async () => {
    const user = userEvent.setup()
    const sharedChatAccount = createAccount({
      id: "sharedchat-account",
      name: "SharedChat",
      siteType: SITE_TYPES.SHAREDCHAT,
      baseUrl: "https://sharedchat.example.invalid",
    })

    const serviceCredentialRuntimeKey = buildServiceCredentialRuntimeKey(
      sharedChatAccount,
      sharedChatCredential("sk-sharedchat"),
      { canRotate: true },
    )
    const serviceCredentialEntry = {
      id: "runtime_key:service_credential:sharedchat-account:codex",
      runtimeKey: serviceCredentialRuntimeKey,
      uiState: {
        isRotating: false,
      },
    }

    renderTokenList({
      selectedAccount: KEY_MANAGEMENT_ALL_ACCOUNTS_VALUE,
      displayData: [sharedChatAccount],
      tokens: [],
      filteredTokens: [],
      entries: [serviceCredentialEntry],
      filteredEntries: [serviceCredentialEntry],
      onCopyServiceCredential: vi.fn(),
      onRotateServiceCredential: vi.fn(),
    })

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:actions.expandAll",
      }),
    )
    await user.click(
      await screen.findByRole("checkbox", { name: "Codex API Key" }),
    )

    const managedSiteExportButton = screen.getByRole("button", {
      name: /keyManagement:batchManagedSiteExport.actions.open/,
    })
    expect(managedSiteExportButton).toBeEnabled()

    await user.click(managedSiteExportButton)

    expect(mockPrepareManagedSiteTokenBatchExportPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [
          expect.objectContaining({
            account: expect.objectContaining({ id: sharedChatAccount.id }),
            runtimeKey: expect.objectContaining({
              id: serviceCredentialRuntimeKey.id,
            }),
          }),
        ],
        resolvedChannelKeysByItemId: {},
      }),
    )
    expect(
      await screen.findByText("keyManagement:batchManagedSiteExport.title"),
    ).toBeVisible()

    await user.click(
      screen.getByRole("button", { name: "common:actions.cancel" }),
    )

    await user.click(
      screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.batchSaveToApiProfilesButton),
    )

    expect(mockSaveApiCredentialProfiles).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [serviceCredentialEntry],
      }),
    )
  })

  it("omits service credential entries when no copy handler can render them", async () => {
    const sharedChatAccount = createAccount({
      id: "sharedchat-account",
      name: "SharedChat",
      siteType: SITE_TYPES.SHAREDCHAT,
      baseUrl: "https://sharedchat.example.invalid",
    })

    renderTokenList({
      selectedAccount: sharedChatAccount.id,
      displayData: [sharedChatAccount],
      tokens: [],
      filteredTokens: [],
      serviceCredentials: {
        [sharedChatAccount.id]: {
          status: KEY_MANAGEMENT_LOAD_STATUSES.Loaded,
          credential: sharedChatCredential("sk-sharedchat"),
        },
      },
    })

    expect(
      await screen.findByTestId(
        KEY_MANAGEMENT_TEST_IDS.emptyStateAddTokenButton,
      ),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: /keyManagement:batchCliProxyApiExport.actions.open/,
      }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText("Codex API Key")).not.toBeInTheDocument()
  })

  it("keeps selected tokens available and tracks failure when API profile batch save fails", async () => {
    const user = userEvent.setup()
    mockSaveApiCredentialProfiles.mockRejectedValueOnce(
      new Error("storage failed"),
    )
    renderTokenList()

    await user.click(await screen.findByRole("checkbox", { name: "Token 1" }))

    const saveButton = screen.getByTestId(
      KEY_MANAGEMENT_TEST_IDS.batchSaveToApiProfilesButton,
    )
    await user.click(saveButton)

    await waitFor(() => {
      expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
        "failure",
        {
          errorCategory: "unknown",
        },
      )
    })
    expect(screen.getByRole("checkbox", { name: "Token 1" })).toBeChecked()
    expect(saveButton).toBeEnabled()
  })

  it("skips rendering flat-list tokens whose account metadata is missing", async () => {
    const orphanToken = createToken({
      id: 9,
      name: "Orphan Token",
      accountId: "missing-account",
      accountName: "Missing Account",
    })

    renderTokenList({
      tokens: [orphanToken],
      filteredTokens: [orphanToken],
    })

    await waitFor(() => {
      expect(
        screen.queryByRole("checkbox", { name: "Orphan Token" }),
      ).toBeNull()
      expect(
        screen.queryByRole("button", {
          name: "Open CC Switch for Orphan Token",
        }),
      ).toBeNull()
    })
  })
})
