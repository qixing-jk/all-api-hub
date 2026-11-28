import {
  OPTIONS_PAGE_PATH,
  POPUP_PAGE_PATH,
  SIDEPANEL_PAGE_PATH,
} from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { SPONSOR_REMOTE_CATALOG_V5_URL } from "~/features/AccountManagement/sponsors/constants"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  getStoredUserPreferences,
} from "~~/e2e/utils/extensionState"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import sponsorCatalog from "~~/public/sponsor-catalog.v5.json" with { type: "json" }
import { atIndex } from "~~/tests/test-utils/indexedAccess"

test.use({ locale: "ru-RU" })

test("detects Russian and persists language selection across extension views", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await stubLlmMetadataIndex(context)
  await context.route(SPONSOR_REMOTE_CATALOG_V5_URL, (route) =>
    route.fulfill({ json: sponsorCatalog }),
  )
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, { language: "", themeMode: "light" })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.BASIC}`,
  )
  await expect(page.locator("html")).toHaveAttribute("lang", "ru")

  const languageCard = page.locator(`#${SETTINGS_ANCHORS.APPEARANCE_LANGUAGE}`)
  await languageCard.getByRole("combobox").click()
  await page.getByRole("option", { name: "Английский", exact: true }).click()
  await expect(page.locator("html")).toHaveAttribute("lang", "en")
  await expect
    .poll(async () => (await getStoredUserPreferences(worker)).language)
    .toBe("en")
  await languageCard.getByRole("combobox").click()
  await page.getByRole("option", { name: "Russian", exact: true }).click()
  await expect(languageCard.getByRole("combobox")).toHaveAccessibleName(
    "Текущий язык интерфейса: Русский",
  )
  await expect
    .poll(async () => (await getStoredUserPreferences(worker)).language)
    .toBe("ru")

  await page.reload()
  await expect(page.locator("html")).toHaveAttribute("lang", "ru")
  await languageCard.getByRole("combobox").click()
  await expect(
    page.getByRole("option", { name: "Русский", exact: true }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: page.getByRole("listbox"),
    id: "russian-settings",
    extensionDir,
  })
  await page.keyboard.press("Escape")

  const { name: sponsorName, tagline } = atIndex(sponsorCatalog.items, 0)
    .locales.ru
  for (const [name, pathname] of [
    ["popup", POPUP_PAGE_PATH],
    ["sidepanel", SIDEPANEL_PAGE_PATH],
  ] as const) {
    const view = await context.newPage()
    try {
      await view.setViewportSize({ width: 390, height: 844 })
      await view.emulateMedia({ reducedMotion: "reduce" })
      await view.goto(`chrome-extension://${extensionId}/${pathname}`)
      await expect(view.locator("html")).toHaveAttribute("lang", "ru")
      const addAccount = view.getByRole("button", {
        name: "Добавьте свой первый аккаунт",
        exact: true,
      })
      await expect(addAccount).toBeVisible()
      await expect(
        view
          .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.sponsorRecommendationCard)
          .filter({ has: view.getByText(sponsorName, { exact: true }) }),
      ).toContainText(tagline)
      await expect
        .poll(() =>
          view.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true)
      await captureVisualViews({
        page: view,
        ready: addAccount,
        id: `russian-${name}`,
        extensionDir,
      })
    } finally {
      await view.close()
    }
  }
})
