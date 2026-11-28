import type { Locator, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "~/features/KeyManagement/testIds"
import { TOKEN_PROVISIONING_TEST_IDS as provisioning } from "~/features/TokenProvisioning/testIds"
import { PMPLAN_WEB_ORIGIN as origin } from "~/services/accountSiteDefinitions/identifiers"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { openNativeKeyEditor } from "~~/scripts/flows/native-key-editor.mjs"

/** Traverse actual tab stops; never force focus through the editor's overlay. */
async function tabTo(page: Page, control: Locator) {
  for (let index = 0; index < 60; index += 1) {
    await page.keyboard.press("Tab")
    if (await control.evaluate((element) => element === document.activeElement))
      return
  }
  await expect(control).toBeFocused()
}

async function searchAccountSettings(page: Page) {
  await page.keyboard.press("Control+k")
  await page
    .getByPlaceholder("Search settings...", { exact: true })
    .fill("Account Management")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
}

for (const target of [
  "account selector",
  "settings search",
  "refresh",
] as const) {
  test(`PM-Plan preserves accepted creation through attempted ${target} navigation`, async ({
    context,
    extensionId,
    page,
  }, testInfo) => {
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1440, height: 1000 })
    // Exercise explicit acknowledgement even when automatic clipboard delivery fails.
    await page.addInitScript(() => {
      navigator.clipboard.writeText = async () => {
        throw new Error("Synthetic clipboard refusal")
      }
    })
    await stubLlmMetadataIndex(context)
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, {
      autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    })
    await seedStoredAccounts(
      worker,
      ["source", "other"].map((id) =>
        createStoredAccount({
          id,
          site_name: `PM-Plan ${id}`,
          site_url: origin,
          site_type: SITE_TYPES.PMPLAN,
          authType: AuthTypeEnum.Cookie,
          cookieAuth: { sessionCookie: `pmplan_session=${id}` },
          account_info: {
            id: "661",
            username: id,
            access_token: "",
            quota: undefined,
          },
        }),
      ),
    )
    let release!: () => void
    const readbackGate = new Promise<void>((resolve) => {
      release = resolve
    })
    let writes = 0
    let readbacks = 0
    await context.route(`${origin}/**`, async (route) => {
      const request = route.request()
      const pathname = new URL(request.url()).pathname
      if (pathname === "/api/me")
        return route.fulfill({
          json: { user: { id: 661, username: "source" } },
        })
      if (pathname === "/api/models")
        return route.fulfill({ json: { models: [] } })
      if (pathname === "/api/keys" && request.method() === "POST") {
        writes += 1
        return route.fulfill({
          json: { id: 17, key: "sk-pm-navigation-synthetic" },
        })
      }
      if (pathname === "/api/keys") {
        if (writes) {
          readbacks += 1
          await readbackGate
        }
        return route.fulfill({ json: { keys: [] } })
      }
      return route.fulfill({
        status: 404,
        json: { error: "Unexpected fixture route" },
      })
    })
    try {
      await page.goto(
        `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#keys?accountId=source`,
      )
      await waitForExtensionRoot(page)
      await openNativeKeyEditor(page, {
        trigger: page.getByTestId(keys.addTokenButton),
        readyField: page.locator("#resource-editor-expiry"),
      })
      await page.getByTestId(keys.nativeEditorSubmitButton).click()
      await expect.poll(() => readbacks).toBe(1)
      await expect(
        page.getByTestId(keys.nativeEditorSubmitButton),
      ).toBeDisabled()
      if (target === "account selector") {
        // Save disabling blurs to BODY. The baseline needed 37 normal Tabs.
        await tabTo(page, page.getByTestId(keys.accountScopeSelect))
        await page.keyboard.press("Enter")
        await expect(
          page.getByRole("option", { name: "PM-Plan other", exact: true }),
        ).toBeVisible()
        await page.keyboard.type("PM-Plan other")
        await page.keyboard.press("ArrowDown")
        await page.keyboard.press("Enter")
      } else if (target === "settings search") {
        await searchAccountSettings(page)
      } else {
        await tabTo(
          page,
          page.getByRole("button", { name: "Refresh Key List", exact: true }),
        )
        await page.keyboard.press("Enter")
      }
      await expect(page.getByTestId(keys.accountScopeSelect)).toHaveText(
        "PM-Plan source",
      )
      await expect(page.getByTestId(keys.nativeEditor)).toBeVisible()
      await expect(
        page.getByText("Processing...", { exact: true }),
      ).toBeVisible()
      await expect(page).toHaveURL(/accountId=source.*#keys/)
      await page.screenshot({
        path: testInfo.outputPath("blocked-pending-navigation.png"),
        animations: "disabled",
      })
      release()
      await expect(page.getByTestId(provisioning.oneTimeKeyInput)).toHaveValue(
        "sk-pm-navigation-synthetic",
      )
      // Global search must also respect the unacknowledged delivered secret.
      await tabTo(page, page.getByTestId(provisioning.oneTimeKeyCloseButton))
      await searchAccountSettings(page)
      await expect(
        page.getByText("Save the full key now", { exact: true }),
      ).toHaveCount(2)
      await expect(page.getByTestId(provisioning.oneTimeKeyInput)).toHaveValue(
        "sk-pm-navigation-synthetic",
      )
      await expect(page).toHaveURL(/accountId=source.*#keys/)
      await page.screenshot({
        path: testInfo.outputPath("delivered-secret.png"),
        animations: "disabled",
      })
      await page.getByTestId(provisioning.oneTimeKeyCloseButton).click()
      await page.getByTestId(provisioning.oneTimeKeyConfirmCloseButton).click()
      await expect(page.getByTestId(provisioning.oneTimeKeyInput)).toHaveCount(
        0,
      )
      await searchAccountSettings(page)
      await expect(page).toHaveURL(/tab=accountManagement#basic/)
      expect(writes).toBe(1)
    } finally {
      release()
    }
  })
}
