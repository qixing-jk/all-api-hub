import assert from "node:assert/strict"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import {
  getAccountManagementListItemTestId,
  ACCOUNT_MANAGEMENT_TEST_IDS as ids,
} from "../../../src/features/AccountManagement/testIds.ts"
import { configureExtensionPage } from "../../cdp/ui-driver.mjs"
import { settleAccountSaveForCleanup } from "../../flows/auto-detect.mjs"

/** Recover the run-owned account on a fresh page, even after an unsettled save. */
export async function cleanupVcAccount({ dev, page, savedId, readAccount }) {
  let saveSettlementError
  if (!savedId) {
    try {
      assert(
        !page.isClosed(),
        "The original page closed before account save was confirmed",
      )
      await settleAccountSaveForCleanup(page)
    } catch (error) {
      saveSettlementError = error
    }
  }
  const cleanupPage = await dev.context.newPage()
  await runScenarioWithCleanup({
    run: async () => {
      await configureExtensionPage(cleanupPage, {
        language: "en",
        dismissUpdateLog: true,
      })
      await cleanupPage.goto(
        `chrome-extension://${dev.extensionId}/options.html#account`,
        { waitUntil: "domcontentloaded", timeout: 120000 },
      )
      const ownedAccount = await readAccount(true, cleanupPage)
      if (!ownedAccount) {
        if (saveSettlementError)
          throw new Error(
            "Could not verify temporary account cleanup after an unsettled save",
            { cause: saveSettlementError },
          )
        return
      }
      const row = cleanupPage.getByTestId(
        getAccountManagementListItemTestId(ownedAccount.id),
      )
      await row.waitFor({ timeout: 30000 })
      await row.hover()
      await row.getByTestId(ids.rowMoreActionsButton).click()
      await cleanupPage.getByTestId(ids.rowDeleteMenuItem).click()
      await cleanupPage.getByTestId(ids.deleteConfirmButton).click()
      await row.waitFor({ state: "hidden" })
      assert(
        !(await readAccount(true, cleanupPage)),
        "Temporary extension account remains",
      )
    },
    finalizers: [() => cleanupPage.close()],
    cleanupMessage: "VC account cleanup page close failed",
    failureMessage: "VC account and cleanup page cleanup failed",
  })
}
