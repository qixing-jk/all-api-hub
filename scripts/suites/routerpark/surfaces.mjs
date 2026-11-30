import assert from "node:assert/strict"
import { expect } from "@playwright/test"

import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "../../../src/features/AccountManagement/testIds.ts"
import { getAccounts } from "../../cdp/sandbox.mjs"
import { dismissModals, openExtensionPage } from "../../cdp/ui-driver.mjs"

/**
 * Balance, today's usage and lifetime totals, invitation link, announcements
 * and the model catalog. Observe the invite copy inside the owned page.
 */
export async function runRouterParkAccountSurfaces({
  context,
  extensionId,
  serviceWorker,
  accountId,
  identity,
  origin,
  site,
  capture,
}) {
  const rows = {}
  const stored = async () =>
    (await getAccounts(serviceWorker)).find(
      (account) => account.id === accountId,
    )
  const consoleRead = async (endpoint) =>
    site.evaluate(async (endpoint) => {
      const response = await fetch(endpoint, {
        credentials: "include",
        cache: "no-store",
      })
      const text = await response.text()
      return { status: response.status, body: JSON.parse(text) }
    }, endpoint)

  // 1. Balance and today's usage follow the console's own counters.
  const stats = await consoleRead("/api/user/stats")
  const balanceUsd = Number(stats.body.data.balance.amount_usd)
  const dailySpendUsd = Number(stats.body.data.usage.daily_spend_usd)
  const page = await openExtensionPage({
    context,
    extensionId,
    route: "options.html#account",
    language: "en",
    viewport: { width: 1440, height: 1000 },
    dismissUpdateLog: true,
  })
  try {
    // The list memoizes the pre-refresh snapshot; a reload re-projects storage.
    await page.reload()
    await dismissModals(page)
    const card = page.getByTestId(getAccountManagementListItemTestId(accountId))
    await card.waitFor({ state: "visible", timeout: 60000 })
    await expect(card).toContainText(`$${balanceUsd.toFixed(2)}`)
    const account = await stored()
    assert.equal(
      account.account_info.balance?.positions.find(
        (position) => position.id === "balance",
      )?.amount.value,
      String(balanceUsd),
      "balance preserves native USD",
    )
    assert.equal(
      account.account_info.usageObservations?.find(
        (usage) => usage.scope === "site_today",
      )?.cost.amount.value,
      String(dailySpendUsd),
    )
    for (const metric of ["consumption", "requests", "tokens"])
      assert.equal(
        account.account_info.todayStatsAvailability?.[metric]?.reason,
        "wrong_period",
        `today's ${metric} comes from the console's own daily counter`,
      )
    assert.equal(
      account.account_info.todayStatsAvailability?.income?.status,
      "unavailable",
      "the site publishes no per-day award total",
    )
    assert.equal(account.account_info.usage?.scope, "lifetime")
    rows["balance.display"] = "passed"
    rows["usage.today"] = "passed"
    rows["usage.lifetime"] = "passed"
    if (capture) await capture("account-balance")

    // 2. Invitation link: the console's own code, copied to the clipboard.
    const invite = await consoleRead(
      `/api/user/invite-stats?userId=${encodeURIComponent(identity)}`,
    )
    const copied = []
    await page.exposeFunction("recordRouterParkInviteCopy", (text) =>
      copied.push(text),
    )
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => {
        await window.recordRouterParkInviteCopy(text)
      }
    })
    await card.hover()
    await card.getByTestId(accounts.rowMoreActionsButton).click()
    await page.getByRole("menuitem", { name: "Share", exact: true }).hover()
    await page.getByTestId(accounts.rowCopyInviteLinkMenuItem).click()
    await expect
      .poll(() => copied.at(-1), {
        timeout: 60000,
      })
      .toBe(`${origin}/login?aff=${invite.body.inviteCode}`)
    rows["invite.copy"] = "passed"
    if (capture) await capture("account-invite")

    // 3. Announcements: the public forum list renders its real titles.
    const announcementsPage = await openExtensionPage({
      context,
      extensionId,
      route: "options.html#siteAnnouncements",
      language: "en",
      viewport: { width: 1440, height: 1000 },
      dismissUpdateLog: true,
    })
    try {
      const posts = await consoleRead("/api/posts?type=announcement")
      const title = String(posts.body.data[0]?.name ?? "").trim()
      assert(title, "the deployment publishes at least one announcement")
      await expect(
        announcementsPage.getByText(title, { exact: false }).first(),
      ).toBeVisible({ timeout: 60000 })
      rows["announcements.render"] = "passed"
      if (capture) await capture("announcements", announcementsPage)
    } finally {
      await announcementsPage.close().catch(() => {})
    }

    // 4. Model catalog: the gateway's public list, priced as unavailable.
    const modelsPage = await openExtensionPage({
      context,
      extensionId,
      route: `options.html#models?accountId=${encodeURIComponent(accountId)}`,
      language: "en",
      viewport: { width: 1440, height: 1000 },
      dismissUpdateLog: true,
    })
    try {
      const gateway = await consoleRead("/v1/models")
      const ids = gateway.body.data.map((model) => model.id)
      for (const id of ids)
        await expect(modelsPage.getByRole("heading", { name: id })).toBeVisible(
          {
            timeout: 60000,
          },
        )
      const text = await modelsPage
        .locator('[data-testid="model-list-display"]')
        .innerText()
      assert(
        !/[$¥￥]\s*\d/.test(text),
        "the deployment publishes no price, so no price may be rendered",
      )
      rows["models.catalog"] = "passed"
      rows["models.pricing-unavailable"] = "passed"
      if (capture) await capture("models", modelsPage)
    } finally {
      await modelsPage.close().catch(() => {})
    }
  } finally {
    await page.close().catch(() => {})
  }
  return rows
}
