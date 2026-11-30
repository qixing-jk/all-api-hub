/* global chrome */
import assert from "node:assert/strict"
import { expect } from "@playwright/test"

import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "../../../src/features/AccountManagement/testIds.ts"
import { dismissModals, openExtensionPage } from "../../cdp/ui-driver.mjs"

const ROUTERPARK_METHOD_ID = "routerpark:daily-checkin"

/**
 * Check-in discovery and status through the account dialog, then the daily
 * grant through the run-owned account's quick check-in action.
 *
 * The claim itself is gated by a per-render page token and an image captcha the
 * extension reads from the site's own SVG. A claim is irreversible, so it only
 * runs with --execute and only when the console reports that today is still
 * open.
 */
export async function runRouterParkCheckIn({
  config,
  context,
  extensionId,
  serviceWorker,
  accountId,
  site,
  capture,
}) {
  const rows = {}
  const consoleStatus = async () =>
    site.evaluate(async () => {
      const response = await fetch("/api/user/check-in", {
        credentials: "include",
        cache: "no-store",
      })
      const body = response.ok ? await response.json().catch(() => null) : null
      const data = body?.data
      if (
        body?.success !== true ||
        typeof data?.hasCheckedInToday !== "boolean" ||
        !Number.isSafeInteger(data.totalCheckIns) ||
        data.totalCheckIns < 0
      )
        throw new Error("Invalid Router Park check-in status")
      return data
    })
  const status = await consoleStatus()

  // 1. Discovery: the console's own gate is matched read-only.
  const page = await openExtensionPage({
    context,
    extensionId,
    route: "options.html#account",
    language: "en",
    viewport: { width: 1440, height: 1000 },
    dismissUpdateLog: true,
  })
  let dialog
  try {
    await page.reload()
    await dismissModals(page)
    const card = page.getByTestId(getAccountManagementListItemTestId(accountId))
    await card.waitFor({ state: "visible", timeout: 60000 })
    await card.hover()
    await card.getByTestId(accounts.rowEditButton).click()
    dialog = page.getByTestId(accounts.accountDialog)
    await dialog.waitFor({ state: "visible", timeout: 30000 })
    const section = dialog.getByTestId(accounts.accountFormSectionCheckIn)
    await section.scrollIntoViewIfNeeded()
    await section.waitFor({ state: "visible", timeout: 30000 })
    const detect = section
      .getByRole("button")
      .filter({
        hasText:
          /([Rr]e-)?[Dd]etect check-in method|重新检测签到方式|重新偵測簽到方式/,
      })
      .first()
    await detect.click()
    await detect.waitFor({ state: "visible", timeout: 120_000 })
    await dialog.getByTestId(accounts.confirmAddButton).click()
    await dialog.waitFor({ state: "hidden" })
    await dismissModals(page)

    const stored = async () => {
      const raw = await serviceWorker.evaluate(async () => {
        const result = await chrome.storage.local.get("site_accounts")
        return result.site_accounts
      })
      const envelope = typeof raw === "string" ? JSON.parse(raw) : raw
      return envelope.accounts.find((account) => account.id === accountId)
    }
    const account = await stored()
    const method =
      account?.checkIn?.methodKnowledge?.methods?.[ROUTERPARK_METHOD_ID]
    assert.equal(account?.checkIn?.selection?.methodId, ROUTERPARK_METHOD_ID)
    assert.equal(method?.detection?.outcome, "matched")
    assert.equal(method?.status?.outcome, "known")
    assert.equal(method?.status?.availability, "enabled")
    // The claim is unattended now; the status must not claim a human gate.
    assert.notEqual(method?.status?.requiresManualVerification, true)
    assert.equal(
      method?.status?.today,
      status.hasCheckedInToday ? "checked" : "not_checked",
      "method status must follow the console's own answer",
    )
    rows["checkin.discovery"] = "passed"
    rows["checkin.status"] = "passed"

    // The section reports the matched method without a manual-verification badge.
    await card.hover()
    await card.getByTestId(accounts.rowEditButton).click()
    await dialog.waitFor({ state: "visible", timeout: 30000 })
    await section.scrollIntoViewIfNeeded()
    await section.waitFor({ state: "visible", timeout: 30000 })
    if (capture) await capture("checkin-status", dialog)
    await page.keyboard.press("Escape")
    await dialog.waitFor({ state: "hidden" })
  } finally {
    await page.close().catch(() => {})
  }

  // 2. Execution through the maintained Auto Check-in action.
  const before = await consoleStatus()
  if (before.hasCheckedInToday) return { ...rows, noGrant: true }
  if (!config.execute)
    return {
      ...rows,
      blocked: "Pass --execute to claim the irreversible daily grant",
    }

  const checkinPage = await openExtensionPage({
    context,
    extensionId,
    route: "options.html#account",
    language: "en",
    viewport: { width: 1440, height: 1000 },
    dismissUpdateLog: true,
  })
  try {
    await dismissModals(checkinPage)
    const card = checkinPage.getByTestId(
      getAccountManagementListItemTestId(accountId),
    )
    await card.hover()
    await card.getByTestId(accounts.rowMoreActionsButton).click()
    const readResult = () =>
      serviceWorker.evaluate(async (id) => {
        const stored = (await chrome.storage.local.get("autoCheckin_status"))
          .autoCheckin_status
        const status = typeof stored === "string" ? JSON.parse(stored) : stored
        return status?.perAccount?.[id] ?? null
      }, accountId)
    const previous = await readResult()
    await checkinPage.getByTestId(accounts.rowQuickCheckinMenuItem).click()
    let result
    await expect
      .poll(
        async () => {
          result = await readResult()
          return Boolean(
            result && result.timestamp > (previous?.timestamp ?? 0),
          )
        },
        { timeout: 180_000 },
      )
      .toBe(true)
    if (capture) await capture("checkin-run", checkinPage)
    assert.equal(result.status, "success", "the claim must succeed")
    // 500 cents is the site's own award for one claim.
    const award = result.awards?.find(({ id }) => id === "reward")
    assert.deepEqual(award?.asset, { kind: "currency", code: "USD" })
    assert.equal(award.amount.status, "known")
    assert.equal(award.amount.value, "5")
    const after = await consoleStatus()
    assert.equal(after.hasCheckedInToday, true)
    assert.equal(after.totalCheckIns, before.totalCheckIns + 1)
    rows["checkin.grant"] = "passed"
    rows["checkin.grant.reward"] = "passed"
    rows["checkin.grant.readback"] = "passed"
  } finally {
    await checkinPage.close().catch(() => {})
  }
  return rows
}
