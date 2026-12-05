import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import type { BrowserContext, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import {
  getAccountManagementListItemTestId,
  ACCOUNT_MANAGEMENT_TEST_IDS as ids,
} from "~/features/AccountManagement/testIds"
import { OPTIONS_OVERVIEW_TEST_IDS } from "~/features/OptionsOverview/testIds"
import {
  SITE_TYPE_OBSERVATION_STORAGE_KEYS,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import {
  AUTO_CHECKIN_RUN_RESULT,
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  type AutoCheckinSkipReason,
} from "~/types/autoCheckin"
import { test as base, expect } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedAutoCheckinStatus,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

const ACCOUNT_ID = "site-type-mismatch-account"
const SITE_URL = "https://site-type-mismatch.example.invalid"
const CHECK_IN_FEEDBACK_ID = "#account-check-in-feedback"
const ACCOUNT_REDETECT_LABEL = "Re-detect"
const CHECK_IN_REDETECT_LABEL = "Detect method"

const test = base.extend<{ brandedSiteUrl: string }>({
  brandedSiteUrl: async ({ extensionId }, runFixture) => {
    void extensionId
    // Extension-created inspection pages and worker fetches can bypass routes.
    // Serve the re-detection fixture to both through the same loopback origin.
    const server = createServer((request, response) => {
      const path = new URL(request.url ?? "/", "http://localhost").pathname
      if (path === "/") {
        response.setHeader("Content-Type", "text/html")
        response.end("<title>New API</title><body>Veloera</body>")
        return
      }
      response.setHeader("Content-Type", "application/json")
      if (path === "/api/status") {
        response.end(JSON.stringify(brandedSiteStatus(SITE_TYPES.VELOERA)))
      } else if (path === "/api/user/self") {
        response.end(
          JSON.stringify({
            success: true,
            data: { id: 1, username: "e2e-user", quota: 1000 },
          }),
        )
      } else {
        response.writeHead(404)
        response.end(JSON.stringify({ success: false }))
      }
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    try {
      await runFixture(
        `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      )
    } finally {
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    }
  },
})

function brandedSiteStatus(brand: string) {
  return {
    success: true,
    message: "",
    data: { system_name: brand, checkin_enabled: true },
  }
}

/**
 * Serves a site that brands itself through the public status name while its shell
 * title stays the stock one, and answers check-in with the flat body this
 * deployment family returns. The generic New API method cannot confirm itself
 * against that body, so both the site type and the check-in method stay open to
 * interpretation.
 */
async function stubBrandedSite(context: BrowserContext, brand: string) {
  await stubNewApiSiteRoutes(context, {
    baseUrl: SITE_URL,
    title: "New API",
    systemName: brand,
  })
  // Registered after the shared helper: the newest handler wins for these paths.
  await context.route(`${SITE_URL}/api/status`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(brandedSiteStatus(brand)),
    }),
  )
  await context.route(`${SITE_URL}/api/user/checkin*`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        message: "",
        data: { enabled: true, checked_in: false },
      }),
    }),
  )
}

/** Seeds the account state an older detection would have stored for this site. */
async function seedStaleTypeAccount(
  context: BrowserContext,
  siteUrl = SITE_URL,
  omitAccessToken = false,
) {
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: ACCOUNT_ID,
      site_name: "Branded site",
      site_url: siteUrl,
      site_type: SITE_TYPES.NEW_API,
      ...(omitAccessToken ? { account_info: { access_token: undefined } } : {}),
    }),
  ])
}

/** Seeds one observation the way a check-in run or the dialog records it. */
async function seedSiteTypeObservation(
  context: BrowserContext,
  observation: {
    storedSiteType: AccountSiteType
    suggestedSiteType: AccountSiteType
  },
) {
  await setPlasmoStorageValue(
    await getServiceWorker(context),
    SITE_TYPE_OBSERVATION_STORAGE_KEYS.OBSERVATIONS,
    { [ACCOUNT_ID]: { ...observation, at: Date.now() } },
    { lock: STORAGE_LOCKS.SITE_TYPE_OBSERVATIONS },
  )
}

/** Seeds one skipped run result whose reason a wrong site type explains. */
async function seedSiteTypeSkippedRun(
  context: BrowserContext,
  reasonCode: AutoCheckinSkipReason = AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
) {
  await seedAutoCheckinStatus(await getServiceWorker(context), {
    lastRunAt: new Date().toISOString(),
    lastRunResult: AUTO_CHECKIN_RUN_RESULT.PARTIAL,
    perAccount: {
      [ACCOUNT_ID]: {
        accountId: ACCOUNT_ID,
        accountName: "Branded site",
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode,
        timestamp: Date.now(),
      },
    },
  })
}

/** Opens the seeded account in the edit dialog and waits for the form. */
async function openStoredAccountDialog(
  page: Page,
  extensionId: string,
): Promise<ReturnType<Page["getByRole"]>> {
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId(ACCOUNT_ID))
  await row.hover()
  await row.getByTestId(ids.rowEditButton).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByTestId(ids.siteTypeTrigger)).toBeVisible()
  return dialog
}

test("names the site type the site itself resolves to when no method is found", async ({
  context,
  extensionId,
  page,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await stubBrandedSite(context, SITE_TYPES.VELOERA)
  await seedStaleTypeAccount(context)

  const dialog = await openStoredAccountDialog(page, extensionId)
  // The stored type is what the site was saved as, so the notice has to explain it.
  await expect(dialog.getByTestId(ids.siteTypeTrigger)).toHaveAttribute(
    "data-site-type",
    SITE_TYPES.NEW_API,
  )

  await dialog
    .getByRole("button", { name: CHECK_IN_REDETECT_LABEL, exact: true })
    .click()

  await expect(
    dialog.getByText(
      /This site matches Veloera, which differs from the selected Site Type new-api\./,
    ),
  ).toBeVisible()
})

test("stays silent when the site resolves to the stored type", async ({
  context,
  extensionId,
  page,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await stubBrandedSite(context, SITE_TYPES.NEW_API)
  await seedStaleTypeAccount(context)

  const dialog = await openStoredAccountDialog(page, extensionId)
  const feedback = dialog.locator(CHECK_IN_FEEDBACK_ID)
  await dialog
    .getByRole("button", { name: CHECK_IN_REDETECT_LABEL, exact: true })
    .click()

  // Wait for the redetection notice itself, then pin the missing suggestion.
  await expect(feedback).not.toBeEmpty()
  await expect(
    dialog.getByText(/differs from the selected Site Type/),
  ).toHaveCount(0)
})

test("repairs a stale stored type through the account re-detect action", async ({
  brandedSiteUrl,
  context,
  extensionId,
  page,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await seedStaleTypeAccount(context, brandedSiteUrl)

  const dialog = await openStoredAccountDialog(page, extensionId)
  const siteTypeTrigger = dialog.getByTestId(ids.siteTypeTrigger)
  await expect(siteTypeTrigger).toHaveAttribute(
    "data-site-type",
    SITE_TYPES.NEW_API,
  )

  await dialog
    .getByRole("button", { name: ACCOUNT_REDETECT_LABEL, exact: true })
    .click()

  const transition = page.getByTestId("account-dialog-protocol-transition")
  await expect(transition).toContainText("Review the site protocol change")
  await transition
    .getByRole("button", { name: "Apply migration setup" })
    .click()

  await expect(siteTypeTrigger).toHaveAttribute(
    "data-site-type",
    SITE_TYPES.VELOERA,
  )
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
  await expect(page.getByTestId("account-dialog-redetect-button")).toBeFocused()
})

test("keeps focus in the token field while typing after migration", async ({
  brandedSiteUrl,
  context,
  extensionId,
  page,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await seedStaleTypeAccount(context, brandedSiteUrl, true)

  const dialog = await openStoredAccountDialog(page, extensionId)
  await dialog
    .getByRole("button", { name: ACCOUNT_REDETECT_LABEL, exact: true })
    .click()

  const transition = page.getByTestId("account-dialog-protocol-transition")
  await expect(transition).toContainText("Review the site protocol change")
  await transition
    .getByRole("button", { name: "Apply migration setup" })
    .click()

  const accessToken = page.getByTestId("account-management-access-token-input")
  await expect(accessToken).toBeFocused()
  await accessToken.pressSequentially("new-token-value")
  await expect(accessToken).toHaveValue("new-token-value")
  await expect(accessToken).toBeFocused()
})

test("shows the recorded observation on the options overview", async ({
  context,
  extensionId,
  page,
}, testInfo) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await seedStaleTypeAccount(context)
  await seedSiteTypeObservation(context, {
    storedSiteType: SITE_TYPES.NEW_API,
    suggestedSiteType: SITE_TYPES.VELOERA,
  })

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#overview`,
  )
  const attention = page.getByTestId(OPTIONS_OVERVIEW_TEST_IDS.needsAttention)

  await expect(
    attention.getByText(/may have the wrong site type/),
  ).toBeVisible()
  await expect(
    attention.getByText(
      /This site matches Veloera, but the account is set to new-api\./,
    ),
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("site-type-overview-item.png"),
    animations: "disabled",
  })
})

test("names the recorded site type on a run result a wrong type explains", async ({
  context,
  extensionId,
  page,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await seedStaleTypeAccount(context)
  await seedSiteTypeSkippedRun(context)
  await seedSiteTypeObservation(context, {
    storedSiteType: SITE_TYPES.NEW_API,
    suggestedSiteType: SITE_TYPES.VELOERA,
  })

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
  )
  await waitForExtensionRoot(page)

  await expect(
    page.getByText(
      /This site matches Veloera, which differs from the selected Site Type new-api\./,
    ),
  ).toBeVisible()
})

test("keeps a run result generic once the account left the recorded type", async ({
  context,
  extensionId,
  page,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await seedStaleTypeAccount(context)
  await seedSiteTypeSkippedRun(
    context,
    AUTO_CHECKIN_SKIP_REASON.METHOD_UNSUPPORTED,
  )
  // Recorded for a type this account no longer carries, so naming it would point
  // the user at a type they already moved away from.
  await seedSiteTypeObservation(context, {
    storedSiteType: SITE_TYPES.VELOERA,
    suggestedSiteType: SITE_TYPES.ONE_API,
  })

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
  )
  await waitForExtensionRoot(page)

  await expect(
    page.getByText(/confirm the site type matches the real site/),
  ).toBeVisible()
  await expect(
    page.getByText(/differs from the selected Site Type/),
  ).toHaveCount(0)
})
