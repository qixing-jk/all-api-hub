import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { createDefaultAccountStorageConfig } from "~/services/accounts/editing/accountDefaults"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { SiteHealthStatus } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedUserPreferences,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

test("shows disabled site check-in instead of a not-checked icon", async ({
  page,
  context,
  extensionId,
}, testInfo) => {
  await forceExtensionLanguage(page, "en")
  await context.route("https://ioll.pp.ua/**", (route) => route.abort())

  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, { themeMode: "light" })

  const checkIn = createCompatibilityCheckInConfig({
    siteType: SITE_TYPES.NEW_API,
    supported: true,
    automaticExecutionEnabled: false,
  })
  checkIn.methodKnowledge.methods[
    AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
  ]!.status = {
    outcome: "known",
    availability: "disabled",
    today: "not_checked",
    evidence: { source: "probe", observedAt: Date.now() },
  }

  await setPlasmoStorageValue(worker, STORAGE_KEYS.ACCOUNTS, {
    ...createDefaultAccountStorageConfig(),
    accounts: [
      createStoredAccount({
        id: "ioll-disabled-checkin",
        site_name: "ioll.pp.ua",
        site_url: "https://ioll.pp.ua",
        site_type: SITE_TYPES.NEW_API,
        health: { status: SiteHealthStatus.Healthy },
        checkIn,
      }),
    ],
  })

  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)

  const row = page.getByTestId(
    getAccountManagementListItemTestId("ioll-disabled-checkin"),
  )
  await expect(row).toBeVisible()
  await row.screenshot({
    path: testInfo.outputPath("ioll-checkin-status-row.png"),
    animations: "disabled",
  })

  await expect(
    row.getByRole("button", {
      name: "The site has check-in disabled. Click to view the site",
      exact: true,
    }),
  ).toBeVisible()
  await expect(
    row.getByRole("button", {
      name: "Not checked in today, click to go",
      exact: true,
    }),
  ).toHaveCount(0)
  await expect(
    row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteCheckInStatusButton),
  ).toHaveCount(0)
})
