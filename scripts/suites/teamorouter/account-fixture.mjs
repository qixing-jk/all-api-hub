/**
 * Saves a disposable TeamoRouter account through the real add-account UI.
 *
 * Key and model suites need a saved account; saving it through detection (not
 * by injecting storage) keeps the identity and credential class the extension
 * actually persisted, and removal uses the shared lock-guarded helper so only
 * the account this helper created can disappear.
 */
import { expect } from "@playwright/test"

import { ACCOUNT_MANAGEMENT_TEST_IDS as accounts } from "../../../src/features/AccountManagement/testIds.ts"
import { withUiCreatedAccount } from "../../cdp/sandbox.mjs"
import {
  assertAccountDetectionOutcome,
  detectAccountSiteType,
  openAccountAddDialog,
} from "../../flows/auto-detect.mjs"
import { TEAMO_ROUTER_ORIGIN } from "./console.mjs"

export async function withDetectedTeamorouterAccount({
  page,
  serviceWorker,
  identity,
  afterDetection,
  work,
}) {
  const dialog = await openAccountAddDialog({
    page,
    targetUrl: TEAMO_ROUTER_ORIGIN,
  })
  await detectAccountSiteType({ page, expectedType: "teamorouter" })
  await assertAccountDetectionOutcome({
    page,
    expectedType: "teamorouter",
    fields: {
      userIdInput: identity.user_id,
      siteNameInput: "TeamoRouter",
    },
    saveState: "enabled",
  })
  await expect
    .poll(
      async () =>
        Boolean(await dialog.getByLabel(/^Console token\*?$/).inputValue()),
      { message: "Detection acquires a console credential" },
    )
    .toBe(true)
  await expect
    .poll(
      async () =>
        (await dialog.getByTestId(accounts.accessTokenInput).inputValue()) ===
        "",
      { message: "Detection leaves the API key field empty" },
    )
    .toBe(true)
  if (afterDetection) await afterDetection()
  // `dismissModals` would close this very dialog: its close button is a
  // role="dialog" descendant, so the draft must not pass through it.
  return await withUiCreatedAccount(
    serviceWorker,
    async (name) => {
      await dialog.getByTestId(accounts.siteNameInput).fill(name)
      await saveTeamorouterAccountDraft(page)
    },
    work,
  )
}

/** Save the current draft once, including the ordinary duplicate confirmation. */
export async function saveTeamorouterAccountDraft(page) {
  const dialog = page.getByTestId(accounts.accountDialog)
  await dialog.getByTestId(accounts.confirmAddButton).click()
  const duplicate = page.getByTestId(accounts.duplicateWarningContinueButton)
  await Promise.any([
    duplicate.waitFor({ state: "visible", timeout: 60_000 }),
    dialog.waitFor({ state: "hidden", timeout: 60_000 }),
  ])
  if (await duplicate.isVisible()) await duplicate.click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })
}
