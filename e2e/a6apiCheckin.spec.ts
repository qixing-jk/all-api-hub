import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import {
  getAccountManagementListItemTestId,
  ACCOUNT_MANAGEMENT_TEST_IDS as ids,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.use({ isolatedProfile: true, viewport: { width: 1360, height: 960 } })

for (const scenario of ["locked", "decode", "issued"] as const) {
  test(
    "A6API Free Tokens " + scenario,
    async ({ context, page, extensionDir, extensionId }) => {
      const worker = await getServiceWorker(context)
      const methodId = AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn
      const origin = "https://a6api.cc"
      const account = createStoredAccount({
        id: "a6api",
        site_name: "A6API",
        site_url: origin,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "automatic", methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: Date.now() },
                },
              },
            },
          },
        },
      })
      let claims = 0
      let challenges = 0
      await context.route(/^https?:/, (route) => route.abort())
      await context.route(origin + "/api/free-token/checkin", (route) => {
        if (route.request().method() === "POST") {
          claims++
          return route.fulfill({
            json: {
              success: true,
              data: {
                quota_per_unit: 500000,
                rewards: [{ id: 1, status: "issued", amount_quota: 500000 }],
              },
            },
          })
        }
        return route.fulfill({
          json: {
            success: true,
            data: {
              enabled: true,
              checked_in_today: claims > 0,
              today: getDayKeyFromUnixSeconds(
                Date.now() / 1000,
                "Asia/Shanghai",
              ),
              captcha_required: scenario !== "issued",
              quota_per_unit: 500000,
            },
          },
        })
      })
      await context.route(
        origin + "/api/free-token/checkin/captcha",
        (route) => {
          challenges++
          return route.fulfill({
            json:
              scenario === "locked"
                ? {
                    success: false,
                    code: "captcha_locked",
                    message: "验证失败次数过多，请 10 分钟后再试",
                  }
                : {
                    success: true,
                    data: {
                      captcha_id: "a".repeat(32),
                      background: "data:image/jpeg;base64,AAAA",
                      piece: "data:image/png;base64,AAAA",
                      piece_y: 24,
                      piece_size: 56,
                      width: 320,
                      height: 160,
                      expires_in: 120,
                    },
                  },
          })
        },
      )
      await seedUserPreferences(worker, {
        refreshOnOpen: false,
        autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
      })
      await seedStoredAccounts(worker, [account])
      await forceExtensionLanguage(page, "en")
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.goto(`chrome-extension://${extensionId}/options.html#account`)
      const row = page.getByTestId(
        getAccountManagementListItemTestId(account.id),
      )
      await row.hover()
      if (scenario === "locked") {
        await row.getByTestId(ids.rowEditButton).click()
        const dialog = page.getByRole("dialog")
        const field = dialog.getByLabel("Daily check-in API path (optional)", {
          exact: true,
        })
        await expect(field).toBeEditable()
        await expect(dialog).toContainText(
          "It does not affect A6API Free Tokens daily check-in.",
        )
        await captureVisualViews({
          page,
          extensionDir,
          ready: field,
          captureTarget: dialog,
          id: "a6api-path",
          views: [
            { id: "desktop", width: 1360, height: 960, theme: "light" },
            { id: "narrow", width: 390, height: 844, theme: "dark" },
          ],
          beforeCapture: async () => {
            // Keep the wrapped selection above the path visible in the narrow dialog.
            const anchor =
              (page.viewportSize()?.width ?? 0) < 768
                ? dialog.locator("#account-check-in-automatic-execution")
                : field
            await anchor.evaluate((el) =>
              el.scrollIntoView({ block: "center" }),
            )
            await expect(
              dialog.locator("#account-check-in-method"),
            ).toBeInViewport({ ratio: 1 })
            await expect(field).toBeInViewport({ ratio: 1 })
          },
        })
        await dialog
          .getByRole("button", { name: "Cancel", exact: true })
          .click()
        await expect(dialog).toBeHidden()
        await row.hover()
      }
      await row.getByTestId(ids.rowMoreActionsButton).press("Enter")
      await page.getByTestId(ids.rowQuickCheckinMenuItem).click()
      const expected =
        scenario === "issued"
          ? "Check-in successful"
          : scenario === "locked"
            ? "temporarily limited verification attempts (10 min)"
            : "Complete verification on the check-in page."
      const toast = page
        .getByRole("status")
        .filter({ hasText: expected })
        .first()
      await expect(toast).toBeVisible({ timeout: 15000 })
      if (scenario !== "issued")
        await expect(toast).toContainText("https://a6api.cc/#/free-token")
      await captureVisualViews({
        page,
        extensionDir,
        ready: toast,
        captureTarget: toast.locator(".."),
        id: "a6api-toast-" + scenario,
      })
      const state = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
        worker,
        AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
      )
      const result = state?.perAccount?.[account.id]
      expect(result?.methodId).toBe(methodId)
      expect(claims).toBe(scenario === "issued" ? 1 : 0)
      expect(challenges).toBe(scenario === "issued" ? 0 : 1)
      if (scenario === "issued") {
        expect(result?.status).toBe("success")
        expect(result?.awards).toBeUndefined()
        expect(result?.reward).toBeUndefined()
      } else {
        expect(result?.reasonCode).toBe("manual_verification_required")
      }
      await page.evaluate((hash) => {
        location.hash = hash
      }, MENU_ITEM_IDS.AUTO_CHECKIN)
      const summary = page.getByRole("row").filter({ hasText: "A6API" })
      await expect(summary).toContainText(expected)
      await expect(toast).toBeHidden()
      if (scenario === "issued") await expect(summary).not.toContainText("$1")
      await captureVisualViews({
        page,
        extensionDir,
        ready: summary,
        captureTarget: summary,
        id: "a6api-result-" + scenario,
      })
    },
  )
}
