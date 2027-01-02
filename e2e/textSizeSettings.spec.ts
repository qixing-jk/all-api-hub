import type { Locator, Page } from "@playwright/test"

import {
  OPTIONS_PAGE_PATH,
  POPUP_PAGE_PATH,
  SIDEPANEL_PAGE_PATH,
} from "~/constants/extensionPages"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { THEME_ATTRIBUTES } from "~/constants/theme"
import { CONTENT_UI_HOST_TAG } from "~/entrypoints/content/shared/contentUi"
import { getAccountManagementListItemTestId } from "~/features/AccountManagement/testIds"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { WEB_AI_API_CHECK_TEST_IDS } from "~/features/WebAiApiCheck/content/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  closeExtensionViews,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { parallelizeShardableSpec } from "~~/e2e/utils/parallelizeShardableSpec"
import { showVerificationSettings } from "~~/e2e/utils/verificationWorkspace"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

test.use({ actionTimeout: 10_000 })
// Each viewport/host-root scenario owns its browser and preference storage.
parallelizeShardableSpec({ preserveSharedProfileOrder: true })

/** Fixed input heights must fit their line box; wrapping actions must fit all lines. */
async function expectControlsToFit(scope: Locator) {
  const clipped = await scope
    .locator(
      'input, [data-slot="button"]:not([data-size^="icon"]), [data-slot="select-trigger"]',
    )
    .evaluateAll((elements) =>
      elements.flatMap((element) => {
        const rect = element.getBoundingClientRect()
        if (!rect.width || !rect.height) return []
        const style = getComputedStyle(element)
        const isInput = element instanceof HTMLInputElement
        if (
          isInput &&
          ["hidden", "radio", "checkbox", "range", "color"].includes(
            element.type,
          )
        )
          return []
        if (!isInput && !(element as HTMLElement).innerText.trim()) return []
        const contentHeight =
          rect.height -
          parseFloat(style.paddingTop) -
          parseFloat(style.paddingBottom) -
          parseFloat(style.borderTopWidth) -
          parseFloat(style.borderBottomWidth)
        const lineHeight = parseFloat(style.lineHeight)
        return (
          isInput
            ? !Number.isFinite(lineHeight) || contentHeight + 1 < lineHeight
            : element.scrollHeight > element.clientHeight + 1
        )
          ? [
              {
                label:
                  element.getAttribute("aria-label") ||
                  element.textContent?.trim(),
                contentHeight,
                lineHeight,
                height: rect.height,
                className: element.className,
              },
            ]
          : []
      }),
    )
  expect(clipped).toEqual([])
}

for (const hostRootSize of [10, 16, 20]) {
  for (const width of [390, 320]) {
    test(`large injected text stays inside the extension scope at ${width}px with ${hostRootSize}px host root`, async ({
      context,
      page,
      extensionId,
      extensionDir,
    }) => {
      await forceExtensionLanguage(page, "en")
      await page.setViewportSize({ width, height: 900 })
      const worker = await getServiceWorker(context)
      await seedUserPreferences(worker, {
        language: "en",
        themeMode: "light",
        appearance: { density: "compact" },
        webAiApiCheck: {
          enabled: true,
          contextMenu: { enabled: true },
          autoDetect: { enabled: false },
        },
      })
      const url = "https://text-size.example.test/console"
      await context.route(url, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="en" style="font-size:${hostRootSize}px"><body style="font-size:19px;line-height:1.8"><p id="host-text">Host page text stays unchanged</p></body></html>`,
        }),
      )
      await page.goto(url)
      const hostBefore = await page
        .locator("#host-text")
        .evaluate((element) => ({
          font: getComputedStyle(element).fontSize,
          line: getComputedStyle(element).lineHeight,
          html: getComputedStyle(document.documentElement).fontSize,
          body: getComputedStyle(document.body).fontSize,
        }))
      await expect
        .poll(() =>
          worker.evaluate(
            async ({ url, action }) => {
              const tabs = await chrome.tabs.query({})
              const tab = tabs.find((entry) => entry.url === url)
              if (tab?.id == null) return false
              return new Promise<boolean>((resolve) =>
                chrome.tabs.sendMessage(
                  tab.id!,
                  {
                    action,
                    pageUrl: url,
                    selectionText:
                      "base_url=https://api.example.test\napi_key=sk-text-size-fixture",
                  },
                  () => {
                    const error = chrome.runtime.lastError?.message
                    resolve(!error || error.includes("message port closed"))
                  },
                ),
              )
            },
            { url, action: RuntimeActionIds.ApiCheckContextMenuTrigger },
          ),
        )
        .toBe(true)
      const contentHost = page.locator(CONTENT_UI_HOST_TAG)
      const modal = contentHost.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modal)
      await expect(modal).toBeVisible()
      await showVerificationSettings(page)
      const options = await context.newPage()
      await forceExtensionLanguage(options, "en")
      await options.goto(
        `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#basic`,
      )
      for (const indexedEntry of [
        ["Large", "large", "18px"],
        ["Extra large", "extra-large", "20px"],
      ]) {
        const label = atIndex(indexedEntry, 0)
        const textSize = atIndex(indexedEntry, 1)
        const font = atIndex(indexedEntry, 2)
        await options
          .locator(`#${SETTINGS_ANCHORS.APPEARANCE_TEXT_SIZE}`)
          .getByRole("radio", { name: label, exact: true })
          .locator("..")
          .click()
        await expect(
          contentHost.locator(`[${THEME_ATTRIBUTES.TEXT_SIZE}]`),
        ).toHaveAttribute(THEME_ATTRIBUTES.TEXT_SIZE, textSize)
        await expect(
          modal.getByRole("textbox", { name: "Base URL", exact: true }),
        ).toHaveCSS("font-size", font)
        await page.bringToFront()
        await expectControlsToFit(modal)
        expect(
          await page.locator("#host-text").evaluate((element) => ({
            font: getComputedStyle(element).fontSize,
            line: getComputedStyle(element).lineHeight,
            html: getComputedStyle(document.documentElement).fontSize,
            body: getComputedStyle(document.body).fontSize,
          })),
        ).toEqual(hostBefore)
        expect(
          await page.evaluate(
            (attribute) => [
              document.documentElement.hasAttribute(attribute),
              document.body.hasAttribute(attribute),
            ],
            THEME_ATTRIBUTES.TEXT_SIZE,
          ),
        ).toEqual([false, false])
      }
      const bounds = await modal.boundingBox()
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
      await captureVisualViews({
        page,
        ready: modal,
        id: `content-extra-large-${width}-host-${hostRootSize}`,
        extensionDir,
      })
      await options
        .locator(`#${SETTINGS_ANCHORS.APPEARANCE_TEXT_SIZE}`)
        .getByRole("button", { name: "Reset text size", exact: true })
        .click()
      await expect(
        modal.getByRole("textbox", { name: "Base URL", exact: true }),
      ).toHaveCSS("font-size", "16px")
      await modal.getByTestId(WEB_AI_API_CHECK_TEST_IDS.closeButton).click()
      await expect(modal).toBeHidden()
      await closeExtensionViews(context, page)
    })
  }
}

async function expectPageToFit(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
  await expectControlsToFit(page.locator("body"))
}

for (const width of [1280, 390, 320]) {
  test(`independent text sizes fit compact layouts and sync across ${width}px views`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    test.setTimeout(180_000)
    await forceExtensionLanguage(page, "en")
    await page.setViewportSize({ width, height: 900 })
    await stubLlmMetadataIndex(context)
    await stubNewApiSiteRoutes(context, {
      models: ["gpt-4o", "claude-sonnet-4"],
      initialTokens: [
        {
          id: 1,
          user_id: 1,
          key: "sk-text-size-example",
          status: 1,
          name: "Everyday development key",
          created_time: 1770000000,
          accessed_time: 1770000000,
          expired_time: -1,
          remain_quota: 0,
          unlimited_quota: true,
          model_limits_enabled: false,
          model_limits: "",
          allow_ips: "",
          used_quota: 0,
          group: "default",
        },
      ],
    })
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, { themeMode: "light" })
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id: "text-size-account",
        site_name: "Everyday development account",
      }),
    ])
    const base = `chrome-extension://${extensionId}/`
    await page.goto(`${base}${OPTIONS_PAGE_PATH}#basic`)
    const popup = await context.newPage()
    const sidepanel = await context.newPage()
    for (const [view, path] of [
      [popup, POPUP_PAGE_PATH],
      [sidepanel, SIDEPANEL_PAGE_PATH],
    ] as const) {
      await view.setViewportSize({ width: Math.min(width, 390), height: 900 })
      await view.goto(`${base}${path}`)
    }
    await page.bringToFront()
    const density = page.locator(`#${SETTINGS_ANCHORS.APPEARANCE_DENSITY}`)
    const textSize = page.locator(`#${SETTINGS_ANCHORS.APPEARANCE_TEXT_SIZE}`)
    // The removed appearance preview used to supply these samples. The
    // appearance section title (`text-xl`), a choice label (`text-xs`), the
    // section card (`--density-*` padding) and a real control carry the same
    // tokens, so the preference stays checkable on rendered UI.
    const primaryText = page.locator(`#${SETTINGS_ANCHORS.APPEARANCE} h3`)
    const supportingText = page
      .locator(
        `#${SETTINGS_ANCHORS.APPEARANCE_PRESET} label:has(input[value="default"]) span.text-xs`,
      )
      .first()
    const densitySample = page
      .locator(`#${SETTINGS_ANCHORS.APPEARANCE_RADIUS}`)
      .locator("xpath=ancestor::*[@data-slot='card'][1]")
    const controlSample = page
      .locator(`#${SETTINGS_ANCHORS.APPEARANCE_LANGUAGE}`)
      .getByRole("combobox")
    await expect(primaryText).toHaveCSS("font-size", "20px")
    await expect(primaryText).toHaveCSS("line-height", "28px")
    await expect(supportingText).toHaveCSS("font-size", "12px")
    const rootFont = await page
      .locator("html")
      .evaluate((element) => getComputedStyle(element).fontSize)
    await density
      .getByRole("radio", { name: "Compact", exact: true })
      .locator("..")
      .click()
    await expect(page.locator("html")).toHaveAttribute(
      THEME_ATTRIBUTES.DENSITY,
      "compact",
    )
    const samplePadding = await densitySample.evaluate(
      (element) => getComputedStyle(element).paddingTop,
    )
    for (const indexedEntry of [
      ["Large", "large", "22px", "32px", "14px"],
      ["Extra large", "extra-large", "24px", "36px", "16px"],
    ]) {
      const label = atIndex(indexedEntry, 0)
      const value = atIndex(indexedEntry, 1)
      const font = atIndex(indexedEntry, 2)
      const line = atIndex(indexedEntry, 3)
      const supportingFont = atIndex(indexedEntry, 4)
      await textSize
        .getByRole("radio", { name: label, exact: true })
        .locator("..")
        .click()
      for (const view of [page, popup, sidepanel]) {
        await expect(view.locator("html")).toHaveAttribute(
          THEME_ATTRIBUTES.TEXT_SIZE,
          value,
        )
        await expect(view.locator("html")).toHaveAttribute(
          THEME_ATTRIBUTES.DENSITY,
          "compact",
        )
        await expect(view.locator("body")).toHaveCSS(
          "font-size",
          supportingFont,
        )
        await expect(view.locator("html")).toHaveCSS("font-size", rootFont)
      }
      await expect(primaryText).toHaveCSS("font-size", font)
      await expect(primaryText).toHaveCSS("line-height", line)
      await expect(supportingText).toHaveCSS("font-size", supportingFont)
      await expect(densitySample).toHaveCSS("padding-top", samplePadding)
      await expectPageToFit(page)
    }
    await expect
      .poll(async () => (await controlSample.boundingBox())!.height)
      .toBeGreaterThan(32)
    for (const [id, target] of [
      [
        "compact-extra-large-choices",
        page.locator(`#${SETTINGS_ANCHORS.APPEARANCE_PRESET}`),
      ],
      ["text-size-reset", textSize],
      [
        "theme-mode-reset",
        page.locator(`#${SETTINGS_ANCHORS.APPEARANCE_THEME_MODE}`),
      ],
    ] as const) {
      await captureVisualViews({
        page,
        ready: target,
        captureTarget: target,
        id: `${id}-${width}`,
        extensionDir,
      })
    }
    await page.reload()
    await expect(
      textSize.getByRole("radio", { name: "Extra large", exact: true }),
    ).toBeChecked()
    await page
      .locator(`#${SETTINGS_ANCHORS.APPEARANCE_PRESET}`)
      .getByRole("radio", { name: "Anthropic", exact: true })
      .locator("..")
      .click()
    await expect(
      textSize.getByRole("radio", { name: "Extra large", exact: true }),
    ).toBeChecked()

    // A portaled drawer inherits the same typography, supports keyboard selection,
    // and keeps its title clear of its close action on narrow screens.
    // The mobile header replaces its actions with search while scrolled down.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }))
    await page
      .getByRole("button", { name: "Appearance settings", exact: true })
      .click()
    const drawer = page.getByRole("dialog", {
      name: "Appearance settings",
      exact: true,
    })
    const drawerTextSize = drawer.getByRole("group", {
      name: "Text size",
      exact: true,
    })
    await drawerTextSize
      .getByRole("radio", { name: "Extra large", exact: true })
      .focus()
    await page.keyboard.press("ArrowLeft")
    await expect(
      drawerTextSize.getByRole("radio", { name: "Large", exact: true }),
    ).toBeChecked()
    await page.keyboard.press("ArrowRight")
    await expect(
      drawerTextSize.getByRole("radio", { name: "Extra large", exact: true }),
    ).toBeChecked()
    await drawer
      .getByRole("radio", { name: "Dark", exact: true })
      .locator("..")
      .click()
    await expect(page.locator("html")).toHaveClass(/dark/)
    const title = await drawer
      .locator('[data-slot="sheet-title"]')
      .boundingBox()
    const close = await drawer
      .getByRole("button", { name: "Close", exact: true })
      .boundingBox()
    expect(title!.x + title!.width).toBeLessThanOrEqual(close!.x)
    await expectControlsToFit(drawer)
    await drawer
      .getByRole("button", { name: "Reset density", exact: true })
      .click()
    await expect(popup.locator("html")).toHaveAttribute(
      THEME_ATTRIBUTES.TEXT_SIZE,
      "extra-large",
    )
    await expect(popup.locator("html")).toHaveAttribute(
      THEME_ATTRIBUTES.DENSITY,
      "default",
    )
    await drawer
      .getByRole("group", { name: "Interface density", exact: true })
      .getByRole("radio", { name: "Compact", exact: true })
      .locator("..")
      .click()
    await drawer.getByRole("button", { name: "Close", exact: true }).click()
    await expect(drawer).toBeHidden()

    // Exercise real lists, fields and menus, beyond the settings preview.
    for (const view of [page, popup, sidepanel]) {
      if (view === page) await view.goto(`${base}${OPTIONS_PAGE_PATH}#account`)
      await view.bringToFront()
      await expect(
        view.getByTestId(
          getAccountManagementListItemTestId("text-size-account"),
        ),
      ).toBeVisible()
      // The compact financial metric must follow the shared text size preference.
      await expect(
        view
          .getByTestId(getAccountManagementListItemTestId("text-size-account"))
          .getByRole("group", {
            name: /Today's consumption/i,
          }),
      ).toHaveCSS("font-size", "16px")
      await expectPageToFit(view)
      await captureVisualViews({
        page: view,
        ready: view.getByTestId(
          getAccountManagementListItemTestId("text-size-account"),
        ),
        id: `compact-extra-large-${view === page ? "options" : view === popup ? "popup" : "sidepanel"}-${width}`,
        extensionDir,
      })
    }
    await page.bringToFront()
    for (const route of [
      "models?accountId=text-size-account",
      "keys?accountId=text-size-account",
    ]) {
      await page.goto(`${base}${OPTIONS_PAGE_PATH}#${route}`)
      const row = route.startsWith("models")
        ? page
            .getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
            .locator('[data-slot="card"]')
            .first()
        : page.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow).first()
      await expect(row).toBeVisible()
      await expectPageToFit(page)
      await captureVisualViews({
        page,
        ready: row,
        id: `compact-extra-large-${route.startsWith("models") ? "models" : "keys"}-${width}`,
        extensionDir,
      })
    }

    // The toast pauses its dismissal while hovered. Move out of it before
    // waiting for the settings trigger underneath to be reachable.
    await page.mouse.move(0, 0)
    await expect(
      page
        .locator("#_rht_toaster")
        .getByText("Model data loaded successfully", { exact: true }),
    ).toBeHidden()
    await page
      .getByRole("button", { name: "Open settings search", exact: true })
      .click()
    const search = page.getByRole("dialog", {
      name: "Search settings",
      exact: true,
    })
    await search.getByRole("combobox").fill("font size")
    await search
      .getByRole("option")
      .filter({ has: page.getByText("Text size", { exact: true }) })
      .click()
    await expect(page).toHaveURL(/appearance-text-size/)
    await expect(textSize).toBeVisible()
    await textSize
      .getByRole("button", { name: "Reset text size", exact: true })
      .click()
    for (const view of [page, popup, sidepanel]) {
      await expect(view.locator("html")).toHaveAttribute(
        THEME_ATTRIBUTES.TEXT_SIZE,
        "default",
      )
      await expect(view.locator("html")).toHaveAttribute(
        THEME_ATTRIBUTES.DENSITY,
        "compact",
      )
    }
    // Resetting text size alone restores the default type scale.
    await expect(primaryText).toHaveCSS("font-size", "20px")
    await expect(primaryText).toHaveCSS("line-height", "28px")
    // The appearance section resets from its header like every other section.
    await page
      .locator(`#${SETTINGS_ANCHORS.APPEARANCE}`)
      .getByRole("button", { name: "Reset", exact: true })
      .click()
    await expect(page.locator("html")).toHaveAttribute(
      THEME_ATTRIBUTES.DENSITY,
      "default",
    )
    await expect(page.locator("html")).toHaveAttribute(
      THEME_ATTRIBUTES.TEXT_SIZE,
      "default",
    )
    // Unload the synchronized extension documents before browser shutdown.
    // Chrome 114 can otherwise leave a renderer alive after Browser.close.
    for (const view of [page, popup, sidepanel]) await view.goto("about:blank")
    await closeExtensionViews(context, page)
  })
}
