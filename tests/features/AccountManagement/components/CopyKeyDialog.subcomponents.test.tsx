import { buildNewApiRuntimeKey } from "~~/tests/test-utils/accountKeyFixtures"

import "./copyKeyDialogMocks"

import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DialogFooter } from "~/features/AccountManagement/components/CopyKeyDialog/DialogFooter"
import { KeyInventoryList } from "~/features/AccountManagement/components/CopyKeyDialog/KeyInventoryList"
import { QuickKeyResourceCard } from "~/features/AccountManagement/components/CopyKeyDialog/QuickKeyResourceCard"
import { RuntimeKeyActionControls } from "~/features/AccountManagement/components/CopyKeyDialog/RuntimeKeyActionControls"
import { RuntimeKeyItem } from "~/features/AccountManagement/components/CopyKeyDialog/RuntimeKeyItem"
import type { KeyResourceCardPresentation } from "~/features/KeyManagement/presentation/keyResourceCard"
import { buildServiceCredentialRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { PRODUCT_ANALYTICS_ACTION_IDS } from "~/services/productAnalytics/contracts"
import { buildApiCredentialProfile } from "~~/tests/test-utils/factories"
import { nativeRowFromSeed } from "~~/tests/test-utils/keyManagement/TokenListHarness"
import { render, screen, waitFor } from "~~/tests/test-utils/render"

import {
  cursorPlusExportDialogMock,
  kelivoExportDialogMock,
  resolveApiTokenKeyMock,
  toastErrorMock,
} from "./copyKeyDialogMocks"
import {
  ACCOUNT,
  OPENROUTER_KEY_FACTS,
  selectExportAction,
  setupCopyKeyDialogTestDefaults,
  SHAREDCHAT_ACCOUNT,
  SHAREDCHAT_SERVICE_CREDENTIAL,
  TOKEN,
} from "./copyKeyDialogTestSupport"

describe("CopyKeyDialog subcomponents", () => {
  beforeEach(() => {
    setupCopyKeyDialogTestDefaults()
  })

  it("omits optional empty-state and footer actions when callbacks are unavailable", () => {
    render(
      <>
        <KeyInventoryList
          runtimeKeys={[]}
          expandedRuntimeKeys={new Set()}
          copiedRuntimeKeyId={null}
          onToggleRuntimeKey={() => {}}
          onCopyKey={() => {}}
          account={ACCOUNT}
          supportsApiTokenCreation
        />
        <DialogFooter keyCount={0} onClose={() => {}} />
      </>,
    )

    expect(screen.getByText("keyManagement:copyKeyDialog.noKeys")).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:copyKeyDialog.createKey",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:copyKeyDialog.createCustomKey",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "account:actions.keyManagement" }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "common:actions.close" }),
    ).toBeEnabled()
  })

  it("groups footer actions in a wrapping container", () => {
    render(
      <DialogFooter
        keyCount={2}
        onClose={() => {}}
        onOpenKeyManagement={() => {}}
      />,
    )

    expect(screen.getByRole("group")).toHaveClass("flex-wrap", "justify-end")
  })

  it("renders unknown quick-key status without duplicating its header fact", async () => {
    const onExpandedChange = vi.fn()
    const contextFact = {
      id: "workspace",
      label: "Workspace",
      value: "Example workspace",
    }
    const quickPresentation: KeyResourceCardPresentation = {
      id: "quick-key-example",
      title: "Example quick key",
      accountLabel: "Example account",
      status: "unknown",
      statusLabel: "Unknown",
      secretAvailability: "unavailable",
      contextFact,
      summaryFacts: [contextFact],
      detailFacts: [],
      actions: {
        copySecret: false,
        revealSecret: false,
        verifySecret: false,
        exportSecret: false,
        edit: false,
        delete: false,
        batchSelect: false,
      },
    }

    render(
      <QuickKeyResourceCard
        presentation={quickPresentation}
        isExpanded
        onExpandedChange={onExpandedChange}
      />,
    )

    expect(screen.getByText("Unknown")).toBeVisible()
    expect(screen.getAllByText("Example workspace")).toHaveLength(1)
    expect(
      screen.getByRole("region", {
        name: "keyManagement:actions.detailsFor",
      }),
    ).toHaveClass("dark:border-border-strong")
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "ui:dialog.collapse" }))
    expect(onExpandedChange).toHaveBeenCalledWith(false)
  })

  it("keeps unavailable-secret guidance passive and exposes its recovery action", () => {
    const message = "Visit the site to view this key again."
    render(
      <QuickKeyResourceCard
        presentation={{
          id: "unavailable-secret",
          title: "Managed key",
          accountLabel: "Example account",
          status: "active",
          statusLabel: "Enabled",
          secretAvailability: "website-verification",
          secretAvailabilityMessage: message,
          summaryFacts: [],
          detailFacts: [],
          actions: {
            copySecret: false,
            revealSecret: false,
            verifySecret: false,
            exportSecret: false,
            edit: false,
            delete: false,
            batchSelect: false,
          },
        }}
        isExpanded={false}
        onExpandedChange={() => {}}
        messageAction={<button type="button">Open key page</button>}
      />,
    )

    expect(screen.getByRole("note")).toHaveTextContent(message)
    expect(screen.getByRole("note").parentElement?.parentElement).toHaveClass(
      "flex-col",
      "items-start",
    )
    expect(screen.getByRole("button", { name: "Open key page" })).toBeVisible()
    expect(
      screen.queryByRole("button", { name: message }),
    ).not.toBeInTheDocument()
  })

  it("keeps linked matches in the status counts without reading filtered keys", async () => {
    const user = userEvent.setup()
    const row = nativeRowFromSeed(ACCOUNT, {
      ...TOKEN,
      key: "Demo***123",
      status: 2,
    })
    const other = nativeRowFromSeed(ACCOUNT, {
      ...TOKEN,
      id: 42,
      key: "Demo***123",
      status: 2,
    })
    const profile = buildApiCredentialProfile({ apiKey: "sk-DemoMiddle123" })
    render(
      <KeyInventoryList
        runtimeKeys={[]}
        nativeKeyRows={[row, other]}
        getCredentialProfile={(candidate) =>
          candidate === row ? profile : undefined
        }
        expandedRuntimeKeys={new Set()}
        copiedRuntimeKeyId={null}
        onToggleRuntimeKey={vi.fn()}
        onCopyKey={vi.fn()}
        account={ACCOUNT}
      />,
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:native.status.enabled 0",
      }),
    )
    await user.type(screen.getByRole("textbox"), "Middle")
    expect(
      screen.getByRole("button", {
        name: "keyManagement:native.status.disabled 1",
      }),
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "keyManagement:native.status.all 1" }),
    ).toBeVisible()
    expect(screen.queryByText("keyManagement:searchAllKeys")).toBeNull()
    expect(resolveApiTokenKeyMock).not.toHaveBeenCalled()
  })

  it("uses a compact status select on narrow layouts and omits zero-count chips", () => {
    render(
      <KeyInventoryList
        runtimeKeys={[buildNewApiRuntimeKey(ACCOUNT, TOKEN)]}
        expandedRuntimeKeys={new Set()}
        copiedRuntimeKeyId={null}
        onToggleRuntimeKey={() => {}}
        onCopyKey={() => {}}
        account={ACCOUNT}
      />,
    )

    expect(
      screen.getByRole("combobox", {
        name: "keyManagement:native.statusFilter.label",
      }),
    ).toHaveClass("sm:hidden")
    expect(screen.getByTestId("copy-key-dialog-status-filters")).toHaveClass(
      "hidden",
      "sm:flex",
    )
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:native.status.unknown 0",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByTestId("key-management-inventory-counts"),
    ).not.toBeInTheDocument()
  })

  it("applies the compact status selection to the visible runtime keys", async () => {
    const user = userEvent.setup()
    render(
      <KeyInventoryList
        runtimeKeys={[buildNewApiRuntimeKey(ACCOUNT, { ...TOKEN, status: 2 })]}
        expandedRuntimeKeys={new Set()}
        copiedRuntimeKeyId={null}
        onToggleRuntimeKey={() => {}}
        onCopyKey={() => {}}
        account={ACCOUNT}
      />,
    )

    await user.click(
      screen.getByRole("combobox", {
        name: "keyManagement:native.statusFilter.label",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "keyManagement:native.status.disabled",
      }),
    )

    expect(screen.getByText("default")).toBeVisible()
    expect(
      screen.getByRole("button", { name: "keyManagement:actions.detailsFor" }),
    ).toBeVisible()
  })

  it("clears account-key group and search filters without losing native keys", async () => {
    const user = userEvent.setup()
    const onToggleRuntimeKey = vi.fn()
    const nativeRow = (resourceId: string, group: string | string[]) => ({
      kind: "account-key-resource",
      rowKey: resourceId,
      accountId: ACCOUNT.id,
      accountName: ACCOUNT.name,
      scopeName: "Default workspace",
      facts: {
        ...OPENROUTER_KEY_FACTS,
        ref: { ...OPENROUTER_KEY_FACTS.ref, resourceId },
        displayName: `Native ${resourceId}`,
        displayFacts: [
          {
            fieldId: "group",
            kind: "group",
            value: group,
            emptyValue: "account-group",
          },
        ],
      },
    })

    render(
      <KeyInventoryList
        runtimeKeys={[
          buildNewApiRuntimeKey(ACCOUNT, {
            ...TOKEN,
            id: 2,
            name: "Unknown key",
            status: 0,
          }),
        ]}
        nativeKeyRows={
          [nativeRow("inherited", []), nativeRow("team", "team")] as any
        }
        expandedRuntimeKeys={new Set()}
        copiedRuntimeKeyId={null}
        onToggleRuntimeKey={onToggleRuntimeKey}
        onCopyKey={() => {}}
        account={ACCOUNT}
      />,
    )

    const inheritedGroup = "keyManagement:keyDetails.followsAccountGroup"
    await user.click(screen.getByRole("button", { name: inheritedGroup }))
    expect(screen.getByText("Native inherited")).toBeVisible()
    expect(screen.queryByText("Native team")).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:native.groupFilter.all",
      }),
    )
    await user.type(
      screen.getByRole("textbox", {
        name: "keyManagement:searchPlaceholder",
      }),
      "no matching native key",
    )
    expect(
      await screen.findByText("keyManagement:noMatchingKeys"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "common:actions.clear" }),
    )
    expect(screen.getByText("Native inherited")).toBeVisible()
    await user.type(
      screen.getByRole("textbox", {
        name: "keyManagement:searchPlaceholder",
      }),
      "no matching native key",
    )
    expect(
      await screen.findByText("keyManagement:noMatchingKeys"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "keyManagement:clearSearch" }),
    )

    expect(screen.getByText("Native inherited")).toBeVisible()
    expect(screen.getByText("Native team")).toBeVisible()
    expect(screen.getByText("Unknown key")).toBeVisible()
    await user.click(screen.getByText("Unknown key").closest("button")!)
    expect(onToggleRuntimeKey).toHaveBeenCalledWith(
      "account_key_resource:acc-1:new-api:account:2",
    )
  })

  it("shows an unknown key's model access and notes in expanded details", async () => {
    const onToggle = vi.fn()
    const runtimeKey = {
      ...buildNewApiRuntimeKey(ACCOUNT, { ...TOKEN, status: 0 }),
      modelAccess: {
        groups: ["vip"],
        allowedModelIds: [],
        deniedModelIds: ["restricted-model"],
        suggestedModelIds: [],
      },
      notes: "Only use for scheduled requests",
    }
    render(
      <RuntimeKeyItem
        runtimeKey={runtimeKey}
        isExpanded
        copiedRuntimeKeyId={null}
        onToggle={onToggle}
        onCopyKey={() => {}}
        account={ACCOUNT}
      />,
    )

    expect(
      screen.getByText("keyManagement:native.status.unknown"),
    ).toBeVisible()
    const details = screen.getByRole("region")
    expect(details).toHaveTextContent("vip")
    expect(details).toHaveTextContent("restricted-model")
    expect(details).toHaveTextContent("Only use for scheduled requests")
    await userEvent
      .setup()
      .click(
        screen.getByRole("button", { name: "keyManagement:actions.showKey" }),
      )
    expect(screen.getByText("sk-test")).toBeVisible()
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "ui:dialog.collapse" }))
    expect(onToggle).toHaveBeenCalledOnce()
  })

  it("lets the search field fill the available inventory toolbar width", () => {
    render(
      <KeyInventoryList
        runtimeKeys={[buildNewApiRuntimeKey(ACCOUNT, TOKEN)]}
        expandedRuntimeKeys={new Set()}
        copiedRuntimeKeyId={null}
        onToggleRuntimeKey={() => {}}
        onCopyKey={() => {}}
        account={ACCOUNT}
      />,
    )

    const search = screen.getByRole("textbox", {
      name: "keyManagement:searchPlaceholder",
    })

    expect(search.parentElement).toHaveClass("min-w-0", "flex-1")
    expect(search).not.toHaveClass("flex-1")
  })

  it("keeps copy and export action policies independent", async () => {
    const user = userEvent.setup()
    const runtimeKey = buildNewApiRuntimeKey(ACCOUNT, TOKEN)
    const { rerender } = render(
      <RuntimeKeyActionControls
        runtimeKey={runtimeKey}
        actionPolicy={{ copySecret: true, exportSecret: false }}
        copiedRuntimeKeyId={null}
        onCopyKey={() => {}}
        account={ACCOUNT}
      />,
    )

    expect(
      screen.getByRole("button", { name: "keyManagement:copyKeyDialog.copy" }),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "common:actions.export" }),
    ).not.toBeInTheDocument()

    rerender(
      <RuntimeKeyActionControls
        runtimeKey={runtimeKey}
        actionPolicy={{ copySecret: false, exportSecret: true }}
        copiedRuntimeKeyId={null}
        onCopyKey={() => {}}
        account={ACCOUNT}
      />,
    )

    expect(
      screen.queryByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "common:actions.export" }),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "common:actions.export" }),
    )
    expect(
      screen.getByRole("menuitem", {
        name: "keyManagement:actions.copyKelivoImportCode",
      }),
    ).toBeVisible()
  })

  it("opens Cursor++ export for an exportable runtime key", async () => {
    const runtimeKey = buildNewApiRuntimeKey(ACCOUNT, TOKEN)
    const user = userEvent.setup()

    render(
      <RuntimeKeyActionControls
        runtimeKey={runtimeKey}
        actionPolicy={{ copySecret: false, exportSecret: true }}
        copiedRuntimeKeyId={null}
        onCopyKey={() => {}}
        account={ACCOUNT}
      />,
    )

    await selectExportAction(user, "keyManagement:actions.exportToCursorPlus")

    expect(cursorPlusExportDialogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        isOpen: true,
        source: expect.objectContaining({
          id: runtimeKey.id,
          providerId: ACCOUNT.id,
          resolveApiKey: expect.any(Function),
        }),
      }),
    )
    await user.click(
      screen.getByRole("button", { name: "close Cursor++ export" }),
    )
    expect(
      screen.queryByRole("button", { name: "close Cursor++ export" }),
    ).not.toBeInTheDocument()
  })

  it("redacts credential values from runtime-key Kelivo export errors", async () => {
    const runtimeKey = buildNewApiRuntimeKey(ACCOUNT, TOKEN)
    resolveApiTokenKeyMock.mockRejectedValueOnce(
      new Error("Provider rejected sk-test because the account is suspended"),
    )
    const user = userEvent.setup()

    render(
      <RuntimeKeyActionControls
        runtimeKey={runtimeKey}
        actionPolicy={{ copySecret: false, exportSecret: true }}
        copiedRuntimeKeyId={null}
        onCopyKey={() => {}}
        account={ACCOUNT}
      />,
    )

    await selectExportAction(user, "keyManagement:actions.copyKelivoImportCode")

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith(
        "messages:errors.operation.failed",
      )
    })
    expect(JSON.stringify(toastErrorMock.mock.calls)).not.toContain("sk-test")
  })

  it("falls back to the local unknown error for a blank runtime-key Kelivo failure", async () => {
    const runtimeKey = buildNewApiRuntimeKey(ACCOUNT, TOKEN)
    resolveApiTokenKeyMock.mockRejectedValueOnce(new Error(""))
    const user = userEvent.setup()

    render(
      <RuntimeKeyActionControls
        runtimeKey={runtimeKey}
        actionPolicy={{ copySecret: false, exportSecret: true }}
        copiedRuntimeKeyId={null}
        onCopyKey={() => {}}
        account={ACCOUNT}
      />,
    )

    await selectExportAction(user, "keyManagement:actions.copyKelivoImportCode")

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith(
        "messages:errors.operation.failed",
      )
    })
  })

  it("uses service-credential analytics for its Kelivo export dialog", async () => {
    const runtimeKey = buildServiceCredentialRuntimeKey(
      SHAREDCHAT_ACCOUNT,
      SHAREDCHAT_SERVICE_CREDENTIAL,
    )
    const user = userEvent.setup()

    render(
      <RuntimeKeyActionControls
        runtimeKey={runtimeKey}
        actionPolicy={{ copySecret: false, exportSecret: true }}
        copiedRuntimeKeyId={null}
        onCopyKey={() => {}}
        account={SHAREDCHAT_ACCOUNT}
      />,
    )

    await selectExportAction(user, "keyManagement:actions.copyKelivoImportCode")

    expect(kelivoExportDialogMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        analyticsContext: expect.objectContaining({
          actionId:
            PRODUCT_ANALYTICS_ACTION_IDS.CopyServiceCredentialKelivoImportCode,
        }),
      }),
    )
    await user.click(
      screen.getByRole("button", { name: "close Kelivo export" }),
    )
    expect(
      screen.queryByRole("button", { name: "close Kelivo export" }),
    ).not.toBeInTheDocument()
  })
})
