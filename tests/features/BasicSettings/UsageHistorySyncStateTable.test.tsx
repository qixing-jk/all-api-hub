import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import UsageHistorySyncStateTable from "~/features/UsageAnalytics/sync/UsageHistorySyncStateTable"
import { USAGE_HISTORY_SYNC_STATES } from "~/types/usageHistory"
import { render, screen, within } from "~~/tests/test-utils/render"

const createDeferred = <T,>() => {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })

  return { promise, resolve }
}

describe("UsageHistorySyncStateTable", () => {
  it("disables bulk sync without marking it busy when the selection overlaps a row sync", async () => {
    const user = userEvent.setup()
    const onSyncAccounts = vi.fn().mockResolvedValue(undefined)

    render(
      <UsageHistorySyncStateTable
        rows={[
          {
            id: "account-1",
            accountName: "Example Account 1",
            state: USAGE_HISTORY_SYNC_STATES.Never,
            lastSyncAtMs: null,
          },
          {
            id: "account-2",
            accountName: "Example Account 2",
            state: USAGE_HISTORY_SYNC_STATES.Never,
            lastSyncAtMs: null,
          },
        ]}
        isLoading={false}
        hasAnyAccounts={true}
        isSyncingAll={false}
        syncingAccountIds={new Set(["account-1"])}
        onSyncAccounts={onSyncAccounts}
      />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    const selectAll = screen.getByRole("checkbox", {
      name: "usageAnalytics:syncTab.table.selectAll",
    })
    await user.click(selectAll)
    for (const checkbox of screen.getAllByRole("checkbox")) {
      expect(checkbox).toBeChecked()
    }

    const syncSelectedButton = screen.getByRole("button", {
      name: "usageAnalytics:syncTab.actions.syncSelected",
    })
    expect(syncSelectedButton).toBeDisabled()
    expect(syncSelectedButton).not.toHaveAttribute("aria-busy")

    await user.click(syncSelectedButton)
    expect(onSyncAccounts).not.toHaveBeenCalled()
    expect(
      screen.getByRole("button", {
        name: "usageAnalytics:syncTab.actions.clearSelection",
      }),
    ).toBeEnabled()

    await user.click(selectAll)
    for (const checkbox of screen.getAllByRole("checkbox")) {
      expect(checkbox).not.toBeChecked()
    }
  })

  it("locks selection controls without marking them busy while selected accounts sync", async () => {
    const user = userEvent.setup()
    const deferredSync = createDeferred<void>()
    const onSyncAccounts = vi.fn(() => deferredSync.promise)

    render(
      <UsageHistorySyncStateTable
        rows={[
          {
            id: "account-1",
            accountName: "Example Account 1",
            state: USAGE_HISTORY_SYNC_STATES.Never,
            lastSyncAtMs: null,
          },
          {
            id: "account-2",
            accountName: "Example Account 2",
            state: USAGE_HISTORY_SYNC_STATES.Never,
            lastSyncAtMs: null,
          },
        ]}
        isLoading={false}
        hasAnyAccounts={true}
        isSyncingAll={false}
        syncingAccountIds={new Set()}
        onSyncAccounts={onSyncAccounts}
      />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    const firstAccountRow = screen.getByRole("row", {
      name: /Example Account 1/,
    })

    await user.click(within(firstAccountRow).getByRole("checkbox"))
    const syncSelectedButton = screen.getByRole("button", {
      name: "usageAnalytics:syncTab.actions.syncSelected",
    })
    await user.click(syncSelectedButton)

    expect(onSyncAccounts).toHaveBeenCalledWith(["account-1"])
    expect(syncSelectedButton).toHaveAccessibleName(
      "usageAnalytics:syncTab.actions.syncing",
    )
    expect(syncSelectedButton).toBeDisabled()
    expect(syncSelectedButton).toHaveAttribute("aria-busy", "true")

    await user.click(syncSelectedButton)
    expect(onSyncAccounts).toHaveBeenCalledTimes(1)

    const clearSelectionButton = screen.getByRole("button", {
      name: "usageAnalytics:syncTab.actions.clearSelection",
    })
    expect(clearSelectionButton).toBeDisabled()
    expect(clearSelectionButton).not.toHaveAttribute("aria-busy")

    for (const checkbox of screen.getAllByRole("checkbox")) {
      expect(checkbox).toBeDisabled()
      expect(checkbox).not.toHaveAttribute("aria-busy")
    }

    deferredSync.resolve()

    const restoredSyncSelectedButton = await screen.findByRole("button", {
      name: "usageAnalytics:syncTab.actions.syncSelected",
    })
    expect(restoredSyncSelectedButton).toBeEnabled()
    expect(restoredSyncSelectedButton).not.toHaveAttribute("aria-busy")
    expect(clearSelectionButton).toBeEnabled()

    await user.click(clearSelectionButton)
    expect(restoredSyncSelectedButton).not.toBeInTheDocument()
    for (const checkbox of screen.getAllByRole("checkbox")) {
      expect(checkbox).not.toBeChecked()
    }
    expect(onSyncAccounts).toHaveBeenCalledTimes(1)
  })
})
