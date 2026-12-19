import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import UsageAnalytics from "~/features/UsageAnalytics"
import { createUsageAnalyticsPreview } from "~/features/UsageAnalytics/data/createUsageAnalyticsPreview"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { usageHistoryStorage } from "~/services/history/usageHistory/storage"
import { render, screen, within } from "~~/tests/test-utils/render"

vi.mock("~/components/charts/EChart", () => ({ EChart: () => null }))
describe("Usage report", () => {
  it("overlays requests, switches periods and resets a focused account", async () => {
    const { store, accounts } = createUsageAnalyticsPreview("mixed")
    for (const row of Object.values(store.accounts))
      row.status = { state: "success", lastSuccessAt: Date.now() }
    vi.spyOn(accountQueries, "getAllAccountsOrThrow").mockResolvedValue(
      accounts,
    )
    vi.spyOn(usageHistoryStorage, "getStore").mockResolvedValue(store)
    render(<UsageAnalytics />)
    const user = userEvent.setup()
    const overlay = await screen.findByRole("button", {
      name: "usageAnalytics:dashboard.overlay",
    })
    await user.click(overlay)
    expect(overlay).toHaveAttribute("aria-pressed", "true")
    await user.click(screen.getByText("usageAnalytics:dashboard.week"))
    await user.click(screen.getByText("usageAnalytics:dashboard.cost"))
    expect(
      screen.getByRole("combobox", {
        name: "usageAnalytics:charts.common.costUnit",
      }),
    ).toBeVisible()
    await user.click(screen.getByText("≈ P95 (s)"))
    expect(screen.queryByRole("combobox")).toBeNull()
    const account = screen.getByRole("button", { name: /Aster API/ })
    await user.click(account)
    const requests = screen.getByRole("button", {
      name: "usageAnalytics:summary.requests",
    })
    expect(requests).toHaveAccessibleDescription("7")
    await user.click(
      screen.getByRole("button", { name: "balanceHistory:actions.reset" }),
    )
    expect(requests).toHaveAccessibleDescription("28")
    await user.click(
      screen.getByRole("button", {
        name: "usageAnalytics:syncTab.actions.viewStatus",
      }),
    )
    expect(await screen.findByRole("dialog")).toBeVisible()
  })

  it("presents all sections together, switches metrics and supports removable model focus", async () => {
    const { store, accounts } = createUsageAnalyticsPreview("mixed")
    accounts[0]!.disabled = true
    for (const row of Object.values(store.accounts))
      row.status = { state: "success", lastSuccessAt: Date.now() }
    vi.spyOn(accountQueries, "getAllAccountsOrThrow").mockResolvedValue(
      accounts,
    )
    vi.spyOn(usageHistoryStorage, "getStore").mockResolvedValue(store)
    render(<UsageAnalytics />)
    const user = userEvent.setup()
    const requests = await screen.findByRole("button", {
      name: "usageAnalytics:summary.requests",
    })
    expect(requests).toHaveAccessibleDescription("21")
    await user.click(requests)
    expect(requests).toHaveAttribute("aria-pressed", "true")
    expect(screen.queryByRole("tab")).toBeNull()
    expect(
      screen.getByText("usageAnalytics:charts.slowModels.title"),
    ).toBeVisible()
    expect(screen.queryByText("Aster API")).toBeNull()
    const models = within(
      screen
        .getByText("usageAnalytics:charts.modelDistribution.title")
        .closest('[data-slot="card"]') as HTMLElement,
    )
    await user.click(models.getByRole("button", { name: /gpt-4.1-mini/ }))
    expect(requests).toHaveTextContent("9")
    expect(
      screen.getByRole("heading", { name: /summary.requests.*gpt-4.1-mini/ }),
    ).toBeVisible()
    await user.click(screen.getByRole("button", { name: "gpt-4.1-mini" }))
    expect(requests).toHaveTextContent("21")
  })
})
