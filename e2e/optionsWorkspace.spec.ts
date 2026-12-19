import type { Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { THEME_ATTRIBUTES, THEME_TEXT_SIZE } from "~/constants/theme"
import { ACCOUNT_MANAGEMENT_TEST_IDS as accountIds } from "~/features/AccountManagement/testIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import accountCopy from "~/locales/en/account.json" with { type: "json" }
import { THEME_TEXT_SIZES, type AppearancePreferences } from "~/types/theme"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { readVisualThemeRoleColor } from "~~/e2e/utils/visualTheme"

function workspaceUrl(extensionId: string, route: string) {
  return `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${route}`
}

function setHeaderTextSize(
  page: Page,
  size: AppearancePreferences["textSize"],
) {
  return page.evaluate(
    ({ attribute, value }) =>
      document.documentElement.setAttribute(attribute, value),
    { attribute: THEME_ATTRIBUTES.TEXT_SIZE, value: size },
  )
}

test("navigation follows light and dark surface roles across theme switches", async ({
  page,
  context,
  extensionId,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await page.setViewportSize({ width: 1440, height: 960 })
  for (const preset of ["default", "anthropic"] as const) {
    for (const themeMode of ["light", "dark"] as const) {
      await seedUserPreferences(worker, { themeMode, appearance: { preset } })
      await page.goto(workspaceUrl(extensionId, MENU_ITEM_IDS.BASIC))
      await page.reload()
      await expect(
        page.getByRole("main").getByRole("heading").first(),
      ).toBeVisible()
      const navigationSurface = page.getByRole("navigation").locator("..")
      const navigationColor = await navigationSurface.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      )
      const workspaceColor = await page
        .getByRole("main")
        .evaluate((element) => {
          for (
            let node: Element | null = element;
            node;
            node = node.parentElement
          ) {
            const color = getComputedStyle(node).backgroundColor
            if (color !== "rgba(0, 0, 0, 0)") return color
          }
          return "transparent"
        })
      if (themeMode === "dark") {
        expect(navigationColor).not.toBe(workspaceColor)
      } else {
        expect(navigationColor).toBe(workspaceColor)
      }
      expect(navigationColor).toBe(
        await readVisualThemeRoleColor(page, "--sidebar"),
      )
    }
  }
})

for (const width of [1024, 1440, 390, 320]) {
  test(`page headers align the title, description and actions at ${width}px`, async ({
    page,
    context,
    extensionId,
  }, testInfo) => {
    await forceExtensionLanguage(page, "en")
    await stubLlmMetadataIndex(context)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width, height: 960 })
    await page.goto(workspaceUrl(extensionId, MENU_ITEM_IDS.ACCOUNT))
    const main = page.getByRole("main")
    const header = main.locator("header")
    const heading = header.getByRole("heading", {
      name: accountCopy.title,
      exact: true,
    })
    const description = header.getByText(accountCopy.description, {
      exact: true,
    })
    const icon = header.locator("svg").first()
    const settings = header.getByRole("button", {
      name: "Settings",
      exact: true,
    })
    const actions = page.getByTestId(accountIds.headerActions)
    await expect(description).toBeAttached()
    await expect(settings).toBeInViewport()
    await expect(async () => {
      const titleBox = (await heading.boundingBox())!
      const settingsBox = (await settings.boundingBox())!
      expect(settingsBox.width).toBe(settingsBox.height)
      expect(settingsBox.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width)
      const actionsBox = (await actions.boundingBox())!
      const descriptionBox = (await description.boundingBox())!
      if (width < 640) {
        await expect(icon).toBeHidden()
        expect(descriptionBox.width).toBeLessThanOrEqual(1)
        expect(actionsBox.y).toBeGreaterThanOrEqual(
          titleBox.y + titleBox.height,
        )
        const buttons = await actions.getByRole("button").all()
        let previousTop = -Infinity
        for (const button of buttons) {
          const box = (await button.boundingBox())!
          if (box.y > previousTop + 1) {
            expect(Math.abs(box.x - titleBox.x)).toBeLessThanOrEqual(1)
          }
          previousTop = box.y
        }
      } else {
        const iconBox = (await icon.boundingBox())!
        expect(iconBox.width).toBe(40)
        expect(iconBox.height).toBe(40)
        expect(titleBox.x).toBeGreaterThan(iconBox.x + iconBox.width)
        expect(descriptionBox.x).toBe(titleBox.x)
        expect(descriptionBox.y).toBeGreaterThanOrEqual(
          titleBox.y + titleBox.height,
        )
        expect(descriptionBox.width).toBeGreaterThanOrEqual(titleBox.width)
        expect(
          actionsBox.x >= descriptionBox.x + descriptionBox.width ||
            actionsBox.y >= descriptionBox.y + descriptionBox.height,
        ).toBe(true)
      }
    }).toPass({ timeout: 3000 })
    if (width === 320) {
      await setHeaderTextSize(page, THEME_TEXT_SIZE.EXTRA_LARGE)
      const lastLine = await heading.evaluate((element) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        return Array.from(range.getClientRects()).at(-1)!.right
      })
      const button = (await settings.boundingBox())!
      expect(button.width).toBeCloseTo(button.height)
      expect(button.x - lastLine).toBeGreaterThanOrEqual(0)
      expect(button.x - lastLine).toBeLessThanOrEqual(12)
    }
    await page.screenshot({
      path: testInfo.outputPath(`description-${width}.png`),
      animations: "disabled",
    })
  })
}

test("multiline page headers keep the icon and actions near the title", async ({
  page,
  context,
  extensionId,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  for (const [route, width] of [
    [MENU_ITEM_IDS.KEYS, 1440],
    [MENU_ITEM_IDS.SITE_ANNOUNCEMENTS, 1024],
  ] as const) {
    await page.setViewportSize({ width, height: 960 })
    await page.goto(workspaceUrl(extensionId, route))
    const header = page.getByRole("main").locator("header")
    await expect(header.getByRole("heading")).toBeVisible()
    const description = await header.locator("p").evaluate((element) => {
      const { y, height } = element.getBoundingClientRect()
      return {
        y,
        height,
        lineHeight: parseFloat(getComputedStyle(element).lineHeight),
      }
    })
    const icon = (await header.locator("svg").first().boundingBox())!
    const action = (await header.getByRole("button").last().boundingBox())!
    expect.soft(icon.y + icon.height / 2).toBeLessThan(description.y)
    expect.soft(description.height).toBeLessThan(description.lineHeight * 3)
    expect
      .soft(
        action.y + action.height / 2 < description.y ||
          action.y >= description.y + description.height,
      )
      .toBe(true)
  }
})

test("narrow page headers outrank section headings at every text size", async ({
  page,
  context,
  extensionId,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.setViewportSize({ width: 320, height: 960 })
  await page.goto(workspaceUrl(extensionId, MENU_ITEM_IDS.BASIC))
  const main = page.getByRole("main")
  const title = main.locator("header").getByRole("heading")
  const section = main.locator("#general-display").getByRole("heading").first()
  await expect(section).toBeVisible()
  for (const size of THEME_TEXT_SIZES) {
    await setHeaderTextSize(page, size)
    const font = (element: Element) =>
      parseFloat(getComputedStyle(element).fontSize)
    expect
      .soft(await title.evaluate(font), size)
      .toBeGreaterThan(await section.evaluate(font))
  }
})

test("check-in page header pairs settings and risk help in keyboard order", async ({
  page,
  context,
  extensionId,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(workspaceUrl(extensionId, MENU_ITEM_IDS.AUTO_CHECKIN))
  const header = page.getByRole("main").locator("header")
  const settings = header.getByRole("button", { name: "Settings", exact: true })
  const risk = header.getByRole("button", {
    name: "Automatic check-in risk notice",
  })
  await settings.focus()
  await settings.press("Tab")
  await expect(risk).toBeFocused()
  await expect(risk).toHaveAccessibleDescription(/Follow each site/)
  const size = (await settings.boundingBox())!.width
  expect(await risk.boundingBox()).toMatchObject({ width: size, height: size })
  await expect(risk).toHaveCSS("border-top-width", "1px")
})

test("the narrow announcement header keeps the polling settings link usable", async ({
  page,
  context,
  extensionId,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(workspaceUrl(extensionId, MENU_ITEM_IDS.SITE_ANNOUNCEMENTS))
  const link = page.getByRole("main").locator("header").getByRole("button", {
    name: "Configure automatic polling",
  })
  await expect(link).toBeInViewport()
  await link.click()
  await expect(
    page.locator(
      `#${SETTINGS_ANCHORS.SITE_ANNOUNCEMENT_NOTIFICATIONS_ENABLED}`,
    ),
  ).toBeVisible()
})

for (const width of [1440, 390, 320]) {
  test(`workspace actions and settings remain usable at ${width}px`, async ({
    page,
    context,
    extensionId,
  }, testInfo) => {
    await forceExtensionLanguage(page, "en")
    await stubLlmMetadataIndex(context)
    await stubNewApiSiteRoutes(context, {
      models: ["gpt-4o", "claude-sonnet-4"],
    })
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, { themeMode: "light" })
    await seedStoredAccounts(worker, [
      createStoredAccount({ id: "workspace-alpha", site_name: "Alpha API" }),
      createStoredAccount({ id: "workspace-beta", site_name: "Beta API" }),
    ])
    await page.setViewportSize({ width, height: 960 })
    await page.goto(workspaceUrl(extensionId, MENU_ITEM_IDS.ACCOUNT))
    const main = page.getByRole("main")
    await expect(
      main.getByRole("heading", { name: "Account Management", exact: true }),
    ).toBeVisible()
    const header = page.getByRole("banner")
    const language = header.getByRole("button", {
      name: /^Interface language selector:/,
    })
    await expect(language).toBeInViewport()
    await language.click()
    await expect(
      page.getByRole("menuitemradio", { name: "English", exact: true }),
    ).toBeVisible()
    await expect(page.getByRole("menu")).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(language).toBeFocused()
    await expect(
      header.getByRole("button", { name: "More", exact: true }),
    ).toHaveCount(0)

    const actions = page.getByTestId(accountIds.headerActions)
    const add = page.getByTestId(accountIds.addAccountButton)
    await expect(add).toBeInViewport()
    await expect(
      actions.getByRole("button", { name: "More", exact: true }),
    ).toHaveCount(0)
    for (const button of await actions.getByRole("button").all()) {
      await expect(button).toBeInViewport()
    }
    const importButton = page.getByTestId(accountIds.bookmarkImportButton)
    await importButton.click()
    const dialog = page.getByTestId(accountIds.bookmarkImportDialog)
    await expect(dialog).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog).not.toBeVisible()
    await expect(importButton).toBeFocused()

    for (const route of [
      MENU_ITEM_IDS.ACCOUNT,
      MENU_ITEM_IDS.KEYS,
      `${MENU_ITEM_IDS.MODELS}?accountId=workspace-alpha`,
      MENU_ITEM_IDS.BASIC,
    ]) {
      await page.goto(workspaceUrl(extensionId, route))
      await expect(main.getByRole("heading").first()).toBeVisible()
      if (route === MENU_ITEM_IDS.KEYS) {
        const keyActions = main.getByRole("group").first()
        await expect(
          keyActions.getByRole("button", { name: "More", exact: true }),
        ).toHaveCount(0)
        expect(await keyActions.getByRole("button").count()).toBeGreaterThan(1)
        for (const button of await keyActions.getByRole("button").all()) {
          await expect(button).toBeInViewport()
        }
      }
      if (route.startsWith(MENU_ITEM_IDS.MODELS)) {
        await expect(
          page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay),
        ).toBeVisible()
      }
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true)
      await page.screenshot({
        path: testInfo.outputPath(`${route.split("?")[0]}-${width}.png`),
        animations: "disabled",
      })
    }

    if (width === 1440) {
      const section = page.locator("#general-display")
      const heading = section.getByRole("heading").first()
      const card = section.locator('[data-slot="card"]').first()
      // Settings sections stay cards: the title sits above its own bordered
      // surface instead of the section splitting into a title rail.
      await expect
        .poll(async () => {
          const [headingBox, cardBox] = await Promise.all([
            heading.boundingBox(),
            card.boundingBox(),
          ])
          return headingBox!.y + headingBox!.height - cardBox!.y
        })
        .toBeLessThanOrEqual(0)
      const surface = await card.evaluate((element) => {
        const style = getComputedStyle(element)
        return { borderTopWidth: style.borderTopWidth }
      })
      expect(surface.borderTopWidth).not.toBe("0px")
      // The card spans its section, so no block of dead space trails it.
      await expect
        .poll(async () => {
          const [sectionBox, cardBox] = await Promise.all([
            section.boundingBox(),
            card.boundingBox(),
          ])
          return (
            sectionBox!.x + sectionBox!.width - (cardBox!.x + cardBox!.width)
          )
        })
        .toBeLessThanOrEqual(1)
    }
    await seedUserPreferences(worker, {
      themeMode: "dark",
      appearance: { density: "compact", textSize: "extra-large" },
    })
    await page.reload()
    await expect(page.locator("html")).toHaveClass(/dark/)
    await expect(main.getByRole("heading").first()).toBeVisible()
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true)
    await page.screenshot({
      path: testInfo.outputPath(`basic-${width}-dark-large.png`),
      animations: "disabled",
    })
  })
}
