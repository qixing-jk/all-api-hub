import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import UsageAnalytics from "~/entrypoints/options/pages/UsageAnalytics"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { createEmptyUsageHistoryAccountStore } from "~/services/history/usageHistory/core"
import { usageHistoryStorage } from "~/services/history/usageHistory/storage"
import { render, screen, within } from "~~/tests/test-utils/render"

vi.mock("~/components/charts/echarts", async () => {
  const instance = {
    setOption: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  }

  return {
    echarts: {
      init: vi.fn(() => instance),
      use: vi.fn(),
    },
  }
})

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAllAccountsOrThrow: vi.fn() },
}))

vi.mock("~/services/history/usageHistory/storage", () => ({
  usageHistoryStorage: { getStore: vi.fn() },
}))

describe("UsageAnalytics filters", () => {
  it("disambiguates duplicate account names in the account popover", async () => {
    vi.mocked(accountQueries.getAllAccountsOrThrow).mockResolvedValue([
      {
        id: "a1",
        site_name: "Site A",
        site_url: "https://one.example.com",
        exchange_rate: 7.2,
        account_info: { username: "alice" },
      },
      {
        id: "a2",
        site_name: "site   a",
        site_url: "https://two.example.com",
        exchange_rate: 7.2,
        account_info: { username: "bob" },
      },
    ] as any)

    const a1 = createEmptyUsageHistoryAccountStore()
    a1.daily["2026-01-01"] = {
      requests: 1,
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
      referenceCostUsd: 0.000006,
    }
    a1.dailyByToken["1"] = {
      "2026-01-01": { ...a1.daily["2026-01-01"] },
    }
    a1.tokenNamesById["1"] = "Token A"

    const a2 = createEmptyUsageHistoryAccountStore()
    a2.daily["2026-01-01"] = {
      requests: 1,
      promptTokens: 4,
      completionTokens: 2,
      totalTokens: 6,
      referenceCostUsd: 0.000002,
    }
    a2.dailyByToken["2"] = {
      "2026-01-01": { ...a2.daily["2026-01-01"] },
    }
    a2.tokenNamesById["2"] = "Token B"

    vi.mocked(usageHistoryStorage.getStore).mockResolvedValue({
      schemaVersion: 2,
      accounts: { a1, a2 },
    } as any)

    render(<UsageAnalytics />)

    await screen.findByText("usageAnalytics:filters.accounts")

    await userEvent.click(
      screen.getByRole("button", { name: "usageAnalytics:filters.accounts" }),
    )
    const dialog = within(await screen.findByRole("dialog"))
    await dialog.findByRole("button", { name: /site a · bob/i })
    await userEvent.click(
      dialog.getByRole("button", { name: /Site A · alice/ }),
    )
    await userEvent.keyboard("{Escape}")
    await userEvent.click(
      screen.getByRole("button", { name: "usageAnalytics:filters.tokens" }),
    )
    expect(await screen.findByRole("button", { name: /Token A/ })).toBeVisible()
    expect(screen.queryByRole("button", { name: /Token B/ })).toBeNull()
  })
})
