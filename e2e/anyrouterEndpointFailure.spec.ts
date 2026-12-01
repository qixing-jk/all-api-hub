import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import enFeedback from "~/locales/en/accountDialog.json" with { type: "json" }
import enCommon from "~/locales/en/common.json" with { type: "json" }
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

for (const entrypoint of ["Run now", "Quick Check-in"] as const) {
  test(`AnyRouter ${entrypoint} reports endpoint failure without retrying or switching methods`, async ({
    context,
    page,
    extensionId,
  }, testInfo) => {
    const siteUrl = "https://anyrouter-checkin.example.invalid"
    const requests: string[] = []
    await stubLlmMetadataIndex(context)
    await context.route(`${siteUrl}/**`, async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      requests.push(`${request.method()} ${path}`)
      if (request.isNavigationRequest())
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><html><head><title>AnyRouter fixture</title></head><body>AnyRouter fixture</body></html>",
        })
      if (path === "/api/user/sign_in")
        return route.fulfill({
          status: 404,
          json: { success: false, message: "Not found" },
        })
      return route.fulfill({
        json: {
          success: true,
          data: { id: 1, username: "fixture-user", quota: 0 },
        },
      })
    })
    const worker = await getServiceWorker(context)
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id: "anyrouter-endpoint",
        site_name: "AnyRouter endpoint fixture",
        site_url: siteUrl,
        site_type: SITE_TYPES.ANYROUTER,
        checkIn: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.ANYROUTER,
          supported: true,
          automaticExecutionEnabled: true,
        }),
      }),
    ])
    await seedUserPreferences(worker, {
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        globalEnabled: false,
        pretriggerDailyOnUiOpen: false,
      },
    })
    await expect
      .poll(() => getPlasmoStorageJsonValue(worker, "autoCheckin_status"))
      .toBeTruthy()
    await forceExtensionLanguage(page, "en")
    installExtensionPageGuards(page)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto(
      `chrome-extension://${extensionId}/options.html#${entrypoint === "Run now" ? "autoCheckin" : "account"}`,
    )
    await waitForExtensionRoot(page)
    if (entrypoint === "Run now") {
      await page.getByRole("button", { name: "Run now", exact: true }).click()
    } else {
      const account = page.getByTestId(
        getAccountManagementListItemTestId("anyrouter-endpoint"),
      )
      await account.hover()
      await account
        .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowMoreActionsButton)
        .click()
      await page
        .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowQuickCheckinMenuItem)
        .click()
      const toast = page
        .getByRole("status")
        .filter({ hasText: "AnyRouter endpoint fixture:" })
      await expect(toast).toContainText(
        "A request made during check-in reached an unavailable or unsupported endpoint.",
      )
      await expect(toast).not.toContainText("Site Type")
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        await toast.screenshot({
          path: testInfo.outputPath("anyrouter-quick-checkin-toast.png"),
          animations: "disabled",
        })
      await page.getByRole("button", { name: "Close", exact: true }).click()
      await page.evaluate(() => {
        window.location.hash = "autoCheckin"
      })
      await waitForExtensionRoot(page)
    }
    await expect
      .poll(async () => {
        const status = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
          worker,
          "autoCheckin_status",
        )
        return status?.perAccount?.["anyrouter-endpoint"]
      })
      .toMatchObject({
        status: "failed",
        reasonCode: "endpoint_unavailable",
        retryable: false,
        methodId: "anyrouter:daily-checkin",
        requestFailure: { httpStatus: 404, stage: "claim" },
      })
    const row = page
      .getByRole("row")
      .filter({ hasText: "AnyRouter endpoint fixture" })
    await expect(row).toContainText(
      "A request made during check-in reached an unavailable or unsupported endpoint.",
    )
    await expect(row).not.toContainText("Site Type")
    expect(requests.filter((request) => request.startsWith("POST "))).toEqual([
      "POST /api/user/sign_in",
    ])
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      await row.screenshot({
        path: testInfo.outputPath("anyrouter-executed-endpoint-failure.png"),
        animations: "disabled",
      })
    await row
      .getByRole("button", { name: enCommon.actions.more, exact: true })
      .click()
    const feedback = enFeedback.checkInFeedback
    await page
      .getByRole("menuitem", { name: feedback.feedback, exact: true })
      .click()
    const dialog = page.getByRole("dialog", {
      name: feedback.title,
      exact: true,
    })
    await expect(dialog.getByLabel(feedback.notes)).toBeVisible()
    await expect(
      dialog.getByText(feedback.scanning, { exact: true }),
    ).not.toBeVisible()
    await dialog.getByText(feedback.preview, { exact: true }).click()
    const report = await dialog.getByLabel(feedback.fullReport).inputValue()
    expect(report).toContain("endpoint_unavailable")
    expect(report).toContain("execution http status</th><td>404</td>")
    expect(report).toContain("execution request stage</th><td>claim</td>")
    expect(report).not.toContain("no_provider")
    expect(requests.filter((request) => request.startsWith("POST "))).toEqual([
      "POST /api/user/sign_in",
    ])
  })
}
