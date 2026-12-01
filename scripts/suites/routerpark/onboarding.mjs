import assert from "node:assert/strict"
import { expect } from "@playwright/test"

import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "../../../src/features/AccountManagement/testIds.ts"
import { SITE_TYPES } from "../../../src/services/accountSiteDefinitions/identifiers.ts"
import { getAccounts } from "../../cdp/sandbox.mjs"
import { dismissModals, navigateExtensionPage } from "../../cdp/ui-driver.mjs"
import {
  assertAccountDetectionOutcome,
  detectAccountSiteType,
  openAccountAddDialog,
} from "../../flows/auto-detect.mjs"

const siteType = SITE_TYPES.ROUTERPARK

const extensionUrl = (extensionId, hash) =>
  `chrome-extension://${extensionId}/options.html#${hash}`

/**
 * Grant the site-origin Cookie permission when the dialog asks for it, then run
 * detection once. The permission is a browser state the suite owns; it is only
 * requested for the console origin the account belongs to.
 */
async function detectWithPermission(page) {
  const grant = page.getByTestId(accounts.cookiePermissionGrantButton)
  if (await grant.isVisible()) await grant.click()
  return detectAccountSiteType({
    page,
    expectedType: siteType,
    timeoutMs: 60000,
  })
}

/**
 * Automatic onboarding through the ordinary entrypoint: fresh form -> default
 * Cookie auth -> detection -> identity/credential completion -> save -> reopen
 * -> refresh, plus the wrong-origin guard.
 *
 * The signed-out browser state cannot be produced without clearing the
 * operator's console login, so it is covered by the shared detection contract
 * and the provider's own identity-mismatch tests rather than re-authenticating
 * here.
 */
export async function runRouterParkOnboarding({
  page,
  extensionId,
  serviceWorker,
  origin,
  identity,
  accountName,
  readSavedAccount,
  site,
  capture,
  allowAutomaticExecution,
  verifyWithoutTab = true,
}) {
  const rows = {}

  // 1. Wrong-origin rejection is not applicable as a live branch: Router Park's
  // only structural clue is the console session route, and the detection form
  // has no site-type control at all until a type is selected. Probing
  // `https://example.com` therefore proves nothing about this adapter. The
  // provider-level contract is covered by the identity-mismatch tests instead.
  rows["onboarding.reject-other-origin"] = "not_applicable"

  // 2. The ordinary path: default auth stays Cookie, detection fills the UUID.
  const dialog = await openAccountAddDialog({ page, targetUrl: origin })
  await expect(dialog.getByTestId(accounts.authTypeTrigger)).toHaveAttribute(
    "data-auth-type",
    "cookie",
  )
  await detectWithPermission(page)
  await assertAccountDetectionOutcome({
    page,
    expectedType: siteType,
    fields: { userIdInput: identity },
    saveState: "enabled",
    timeoutMs: 60000,
  })
  const automaticExecution = dialog.getByRole("switch", {
    name: "Enable daily automatic check-in",
  })
  await expect(automaticExecution).toBeChecked()
  if (!allowAutomaticExecution) await automaticExecution.uncheck()
  await capture?.("detected")

  await dialog.getByTestId(accounts.siteNameInput).fill(accountName)
  await dialog.getByTestId(accounts.confirmAddButton).click()
  await expect(dialog).toBeHidden({ timeout: 60000 })
  await dismissModals(page)

  await expect
    .poll(async () => (await readSavedAccount())?.id, { timeout: 60000 })
    .toBeTruthy()
  const saved = await readSavedAccount()
  const accountId = saved.id
  assert.equal(saved.authType, "cookie")
  assert.equal(saved.site_url, origin)
  assert.equal(
    saved.checkIn?.automaticExecutionEnabled,
    Boolean(allowAutomaticExecution),
    "the disposable account follows the run's execution authorization",
  )
  rows["onboarding.save"] = "passed"

  // 3. The post-save refresh must carry the console's own cents balance. The
  // read runs on the console origin; the extension page cannot fetch it.
  const expected = await site.evaluate(async () => {
    const response = await fetch("/api/user/stats", {
      credentials: "include",
      cache: "no-store",
    })
    const body = await response.json()
    return body.data.balance.amount
  })
  await expect
    .poll(
      async () =>
        (await getAccounts(serviceWorker))
          .find((a) => a.id === accountId)
          ?.account_info.balance?.positions.find(
            (position) => position.id === "balance",
          )?.amount.value,
      { timeout: 60000 },
    )
    // The console answers integer cents; storage preserves the native USD value.
    .toBe(String(expected / 100))
  await expect
    .poll(
      async () =>
        (await getAccounts(serviceWorker)).find((a) => a.id === accountId)
          ?.health?.status,
      { timeout: 60000 },
    )
    .toBe("healthy")
  rows["onboarding.refresh"] = "passed"

  // 4. Reopen the saved account: every field round-trips through storage.
  await navigateExtensionPage(page, extensionUrl(extensionId, "account"))
  await dismissModals(page)
  const card = page.getByTestId(getAccountManagementListItemTestId(accountId))
  await page.mouse.move(0, 0)
  await card.hover()
  await card.getByTestId(accounts.rowEditButton).click()
  const editDialog = page.getByTestId(accounts.accountDialog)
  await editDialog.waitFor({ state: "visible", timeout: 30000 })
  await expect(editDialog.getByTestId(accounts.userIdInput)).toHaveValue(
    identity,
  )
  await expect(
    editDialog.getByTestId(accounts.authTypeTrigger),
  ).toHaveAttribute("data-auth-type", "cookie")
  await expect(editDialog.getByTestId(accounts.siteUrlInput)).toHaveValue(
    origin,
  )
  await capture?.("reopen")
  await page.keyboard.press("Escape")
  await editDialog.waitFor({ state: "hidden" })
  rows["onboarding.reopen"] = "passed"
  if (!verifyWithoutTab) return { accountId, rows }

  // 5. Refresh with no same-origin console tab open: the account reads through
  // the extension's Cookie transport, not the site's page.
  const consoleTabs = () =>
    page
      .context()
      .pages()
      .filter((tab) => new URL(tab.url()).origin === origin)
  if (consoleTabs().some((tab) => tab !== site)) {
    rows["onboarding.refresh-without-tab"] = "blocked"
    rows.blocked = "The browser already has another Router Park tab open"
    return { accountId, rows }
  }
  const siteUrl = site.url()
  try {
    await site.goto("about:blank")
    assert.equal(consoleTabs().length, 0)
    const lastSync = (await readSavedAccount()).last_sync_time
    await card.hover()
    await card.getByTestId(accounts.rowMoreActionsButton).click()
    await page.getByTestId(accounts.rowRefreshMenuItem).click()
    await expect
      .poll(async () => (await readSavedAccount())?.last_sync_time, {
        timeout: 60000,
      })
      .toBeGreaterThan(lastSync)
    assert.equal(consoleTabs().length, 0)
    rows["onboarding.refresh-without-tab"] = "passed"
  } finally {
    await site.goto(siteUrl, { waitUntil: "domcontentloaded" })
  }

  return { accountId, rows }
}
