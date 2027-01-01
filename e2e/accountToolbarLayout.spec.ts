import {
  OPTIONS_PAGE_PATH,
  POPUP_PAGE_PATH,
  SIDEPANEL_PAGE_PATH,
} from "~/constants/extensionPages"
import { THEME_ATTRIBUTES } from "~/constants/theme"
import { ACCOUNT_MANAGEMENT_TEST_IDS as ids } from "~/features/AccountManagement/testIds"
import { STAR_PROMOTION_CARD_TEST_IDS } from "~/features/StarPromotion/StarPromotionCardView"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { createDefaultStarPromotionState } from "~/services/starPromotion/contracts"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedTagStore,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { checkSelectionDock } from "~~/e2e/utils/selectionDock"
import { expectTooltipUnobstructed } from "~~/e2e/utils/tooltipVisibility"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.beforeEach(async ({ page, context }) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, { themeMode: "light" })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "toolbar-account",
      site_name: "Toolbar account",
      tagIds: ["tag-99"],
    }),
  ])
})

test("keeps bulk selection review and actions usable across widths and themes", async ({
  page,
  context,
  extensionDir,
  extensionId,
}, testInfo) => {
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [
    createStoredAccount({ id: "bulk-alpha", site_name: "Alpha account" }),
    createStoredAccount({ id: "bulk-beta", site_name: "Beta account" }),
    createStoredAccount({
      id: "bulk-disabled",
      site_name: "Disabled account",
      disabled: true,
    }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
  await page.getByTestId(ids.accountListBulkManageButton).click()
  const toolbar = page.getByTestId(ids.accountListBulkToolbar)
  await checkSelectionDock(toolbar, extensionDir, "account-empty")
  await toolbar
    .getByRole("button", { name: "Select all in this list", exact: true })
    .click()
  await expect(toolbar.getByRole("button", { name: "Disable 2" })).toBeVisible()
  await page
    .getByPlaceholder("Enter site information or account information to search")
    .fill("Beta")
  await expect(toolbar).toContainText("2 hidden accounts also included.")
  const hiddenAccountsHint = toolbar.locator(
    '[data-slot="selection-dock-hint"]',
  )
  await expect(hiddenAccountsHint).toHaveAttribute("role", "status")
  await expect
    .poll(() =>
      hiddenAccountsHint.evaluate(
        (node) =>
          node.getBoundingClientRect().width <
          node.parentElement!.getBoundingClientRect().width,
      ),
    )
    .toBe(true)
  await checkSelectionDock(toolbar, extensionDir, "account-hidden")
  for (const theme of ["light", "dark"]) {
    await page.evaluate(
      (dark) => document.documentElement.classList.toggle("dark", dark),
      theme === "dark",
    )
    for (const width of [1280, 960, 480, 320]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(toolbar).toBeVisible()
      await page.mouse.move(0, 0)
      const directCopy = toolbar.getByRole("button", {
        name: "Copy invite links",
        exact: true,
      })
      const directCopySiteUrls = toolbar.getByRole("button", {
        name: "Copy site URLs",
        exact: true,
      })
      const directSelect = toolbar.getByRole("button", {
        name: "Select all in this list",
        exact: true,
      })
      await expect(directCopy).toBeVisible()
      await expect(directCopySiteUrls).toBeVisible()
      await expect(
        toolbar.getByRole("button", { name: "Delete selected 3" }),
      ).toBeVisible()
      await expect(
        toolbar.getByRole("button", { name: "More", exact: true }),
      ).toHaveCount(0)
      await expect(
        toolbar.getByRole("button", { name: "Review selection" }),
      ).toBeVisible()
      await expect(
        toolbar.getByRole("button", { name: "Clear selection" }),
      ).toBeVisible()
      if (width >= 960) {
        await expect(directSelect).toBeVisible()
        await expect(
          toolbar.getByRole("button", { name: "Selection", exact: true }),
        ).toBeHidden()
      } else if (width === 320) {
        await expect(directSelect).toBeHidden()
      }
      expect(
        await toolbar.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true)
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true)
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        await toolbar.screenshot({
          path: testInfo.outputPath(`bulk-${theme}-${width}.png`),
        })
    }
  }
  await toolbar.getByRole("button", { name: "Selection", exact: true }).click()
  await expect(
    page.getByRole("menuitem", { name: "Deselect all in this list" }),
  ).toBeEnabled()
  await page.keyboard.press("Escape")
  await toolbar.getByRole("button", { name: "Review selection" }).click()
  const review = page.getByRole("dialog", { name: "Review selection" })
  await expect(review.getByText("Alpha account", { exact: true })).toBeVisible()
  await review.getByRole("checkbox", { name: "Select Alpha account" }).click()
  await expect(review.getByText("Alpha account", { exact: true })).toHaveCount(
    0,
  )
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await review.screenshot({
      path: testInfo.outputPath("bulk-review-dark-320.png"),
    })
  await page.keyboard.press("Escape")
  await expect(
    toolbar.getByRole("button", { name: "Review selection" }),
  ).toBeFocused()
  await expect(toolbar).toContainText("2 selected")
  await expect(toolbar.getByRole("button", { name: "Disable 1" })).toBeVisible()
  await expect(
    toolbar.getByRole("button", { name: "Delete selected 2" }),
  ).toBeVisible()
  await toolbar.getByRole("button", { name: "Review selection" }).click()
  await review.getByRole("button", { name: "Clear selection" }).click()
  await expect(
    review.getByRole("button", { name: "Close", exact: true }),
  ).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(review).toBeHidden()
  await expect(
    toolbar.getByRole("button", { name: "Exit", exact: true }),
  ).toBeFocused()
  await expect(
    toolbar.getByRole("button", { name: "Disable 0" }),
  ).toBeDisabled()
  await expect(
    page.getByPlaceholder(
      "Enter site information or account information to search",
    ),
  ).toHaveValue("Beta")
  await forceExtensionLanguage(page, "zh-CN")
  await page.reload()
  await waitForExtensionRoot(page)
  await page.getByTestId(ids.accountListBulkManageButton).click()
  await page.setViewportSize({ width: 1280, height: 900 })
  await toolbar
    .getByRole("button", { name: "全选当前列表", exact: true })
    .click()
  await checkSelectionDock(toolbar, extensionDir, "account-zh")
  for (const width of [1280, 960, 480, 320]) {
    await page.setViewportSize({ width, height: 900 })
    if (width >= 960) {
      await expect(
        toolbar.getByRole("button", { name: "复制邀请链接", exact: true }),
      ).toBeVisible()
      await expect(
        toolbar.getByRole("button", { name: "复制站点地址", exact: true }),
      ).toBeVisible()
      await expect(
        toolbar.getByRole("button", { name: "全选当前列表", exact: true }),
      ).toBeVisible()
    }
    await page.mouse.move(0, 0)
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      await page
        .getByTestId(ids.accountListView)
        .screenshot({ path: testInfo.outputPath(`bulk-zh-${width}.png`) })
  }
})

test("bounds tag shortcuts across sizes and keeps hidden selections accessible", async ({
  page,
  context,
  extensionId,
}) => {
  const worker = await getServiceWorker(context)
  await seedTagStore(
    worker,
    Array.from({ length: 100 }, (_, index) => ({
      id: `tag-${index}`,
      name: `Team ${String(index).padStart(2, "0")} with a long label`,
    })),
  )
  await page.setViewportSize({ width: 1536, height: 960 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
  const list = page.getByTestId(ids.accountListView)
  const tags = list.locator('[data-slot="compact-tag-filter"]')
  for (const width of [1536, 1280, 960, 480, 320]) {
    await page.setViewportSize({ width, height: 960 })
    await expect(tags).toBeVisible()
    await expect
      .poll(async () => {
        const row = await tags.boundingBox()
        const buttons = await tags.getByRole("button").evaluateAll((nodes) =>
          nodes.map((node) => {
            const r = node.getBoundingClientRect()
            return {
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
            }
          }),
        )
        return Boolean(
          row &&
          row.height <= 40 &&
          buttons.every(
            (r) =>
              r.left >= row.x &&
              r.right <= row.x + row.width &&
              r.top >= row.y &&
              r.bottom <= row.y + row.height,
          ),
        )
      })
      .toBe(true)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true)
  }
  await tags.getByRole("button", { name: "All tags 100" }).click()
  const panel = page.getByRole("dialog", { name: "All tags" })
  await panel.getByRole("textbox", { name: "Search tags" }).fill("Team 99")
  await panel.getByRole("checkbox").check()
  await panel.getByRole("button", { name: "Close", exact: true }).click()
  await expect(tags.getByRole("button", { name: "Selected 1" })).toBeVisible()
  await expect(list.getByText("Toolbar account", { exact: true })).toBeVisible()
  await tags.getByRole("button", { name: "Selected 1" }).click()
  await expect(panel.getByRole("textbox", { name: "Search tags" })).toHaveValue(
    "",
  )
  await panel
    .getByRole("textbox", { name: "Search tags" })
    .fill("does not exist")
  await expect(panel.getByText("No matching tags")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(tags.getByRole("button", { name: "Selected 1" })).toBeFocused()
})

test("retains status filters when collapsed and when moving between mobile and desktop", async ({
  page,
  extensionId,
  extensionDir,
}) => {
  await page.setViewportSize({ width: 480, height: 960 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
  const list = page.getByTestId(ids.accountListView)
  const status = page.getByTestId("account-filter-disabled")
  const toggle = list.getByRole("button", { name: /^Filters/ })
  await expect(status).toBeHidden()
  await toggle.click()
  await captureVisualViews({
    page,
    ready: status,
    id: "account-status-filters",
    extensionDir,
    views: [
      { id: "mobile", width: 480, height: 960, theme: "light" },
      { id: "desktop", width: 1536, height: 960, theme: "light" },
    ],
  })
  await status.click()
  await page.getByRole("option", { name: /Disabled/ }).click()
  await toggle.click()
  await expect(status).toBeHidden()
  await expect(toggle).toHaveText(/1/)
  await expect(list).toContainText("No matching accounts")
  await page.setViewportSize({ width: 1536, height: 960 })
  await expect(status).toBeVisible()
  await expect(status).toContainText("Disabled")
  await expect(toggle).toBeHidden()
  await expect(list.locator('[data-slot="compact-tag-filter"]')).toHaveCount(0)
})

test("keeps sorting compact on the left and clears it without opening a menu", async ({
  page,
  context,
  extensionId,
}, testInfo) => {
  await seedTagStore(await getServiceWorker(context), [
    { id: "tag-99", name: "Personal" },
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
  const header = page.getByTestId(ids.accountListHeader)
  const menu = page.getByTestId(ids.accountListSortMenuButton)
  const clear = page.getByTestId(ids.accountListClearSortButton)
  await menu.click()
  await expect(
    page
      .getByRole("menuitemradio", { name: "Check-in Requirement", exact: true })
      .locator("svg.lucide-calendar-check-2"),
  ).toBeVisible()
  await page
    .getByRole("menuitemradio", { name: "Balance", exact: true })
    .click()
  await expect(clear).toBeVisible()
  for (const width of [1536, 480, 360, 320]) {
    await page.setViewportSize({ width, height: 960 })
    await expect
      .poll(async () => {
        const box = await header.boundingBox()
        return box?.height ?? Infinity
      })
      .toBeLessThanOrEqual(42)
    const box = await header.boundingBox()
    const sortBox = await menu.boundingBox()
    expect(sortBox!.x - box!.x).toBeLessThan(120)
    expect(
      await header.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true)
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      await header.screenshot({
        path: testInfo.outputPath(`sorting-${width}.png`),
      })
  }
  await menu.click()
  const sortMenu = page.getByRole("menu")
  await expect(sortMenu).toBeVisible()
  await expect(
    page.getByRole("menuitemradio", { name: "Balance", exact: true }),
  ).toBeChecked()
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await page.screenshot({
      path: testInfo.outputPath("sorting-menu-narrow.png"),
      animations: "disabled",
    })
  await page.keyboard.press("Escape")
  await expect(menu).toBeFocused()
  await clear.click()
  await expect(clear).toBeHidden()
  await expect(
    page.getByTestId(ids.accountListSortDirectionButton),
  ).toBeDisabled()
})

const ACCOUNT_DOCK_SURFACES = {
  popup: POPUP_PAGE_PATH,
  sidepanel: SIDEPANEL_PAGE_PATH,
} as const

for (const [surface, path] of Object.entries(ACCOUNT_DOCK_SURFACES)) {
  test(`keeps bulk actions reachable in the ${surface}`, async ({
    page,
    extensionId,
    extensionDir,
    context,
  }) => {
    await seedStoredAccounts(
      await getServiceWorker(context),
      Array.from({ length: 16 }, (_, i) =>
        createStoredAccount({ id: `account-${i}`, site_name: `Demo ${i}` }),
      ),
    )
    await page.setViewportSize({ width: 400, height: 600 })
    await page.goto(`chrome-extension://${extensionId}/${path}`)
    await page.getByTestId(ids.accountListBulkManageButton).click()
    const toolbar = page.getByTestId(ids.accountListBulkToolbar)
    await page
      .getByRole("checkbox", { name: /Select Demo/ })
      .first()
      .click()
    await expect(
      toolbar.getByRole("button", { name: "Disable 1" }),
    ).toBeVisible()
    const selected = page.getByRole("checkbox", {
      name: /Select Demo/,
      checked: true,
    })
    await checkSelectionDock(toolbar, extensionDir, surface, selected)
    const summary = toolbar.getByRole("status")
    await expect
      .poll(() =>
        summary.evaluate((node) => node.scrollWidth <= node.clientWidth),
      )
      .toBe(true)
    await page.mouse.move(100, 300)
    await page.mouse.wheel(0, 5000)
    await expect(selected).not.toBeInViewport()
    await expect(toolbar).toBeInViewport({ ratio: 1 })
    await toolbar.getByRole("button", { name: "Exit", exact: true }).click()
    await expect(toolbar).toBeHidden()
  })
}

for (const [count, textSize] of [
  [16, "default"],
  [123, "default"],
  [123, "extra-large"],
] as const) {
  const scenario =
    textSize === "default" ? String(count) : `${count}-${textSize}`
  test(`keeps ${count} selected accounts readable and reachable beside the star prompt with ${textSize} text`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, {
      themeMode: "light",
      appearance: { textSize },
    })
    await seedStoredAccounts(
      worker,
      Array.from({ length: count }, (_, index) =>
        createStoredAccount({
          id: `demo-${index}`,
          site_name: `Demo ${index}`,
          disabled: index === 1,
        }),
      ),
    )
    await setPlasmoStorageValue(
      worker,
      STORAGE_KEYS.STAR_PROMOTION_STATE,
      createDefaultStarPromotionState(),
    )
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1280, height: 740 })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
    )
    const card = page.getByTestId(ids.accountListView)
    const prompt = page.getByTestId(STAR_PROMOTION_CARD_TEST_IDS.card)
    const toolbar = page.getByTestId(ids.accountListBulkToolbar)
    await expect(prompt).toBeVisible()
    await expect(page.locator("html")).toHaveAttribute(
      THEME_ATTRIBUTES.TEXT_SIZE,
      textSize,
    )
    await page.getByTestId(ids.accountListBulkManageButton).click()
    await toolbar
      .getByRole("button", { name: "Select all in this list", exact: true })
      .click()
    const summary = toolbar.getByRole("status")
    await expect(summary).toContainText(`${count} selected`)
    // Resizing the viewport can return before the dock's ResizeObserver runs.
    // Read both insets in one layout, excluding the stable scrollbar gutter.
    const expectPageInset = (width: number) =>
      expect
        .configure({ soft: true })
        .poll(
          () =>
            toolbar.evaluate((node) => {
              const bounds = node.getBoundingClientRect()
              const right =
                document.documentElement.getBoundingClientRect().right
              return Math.min(bounds.left, right - bounds.right)
            }),
          { message: `Toolbar page inset at ${width}px` },
        )
        .toBeGreaterThanOrEqual(4)
    for (const text of [
      "Clear selection",
      "Copy invite links",
      "Copy site URLs",
    ]) {
      await expect(toolbar.getByText(text, { exact: true })).toBeVisible()
    }
    await captureVisualViews({
      page,
      extensionDir,
      ready: toolbar,
      id: `bulk-${scenario}`,
      views: [1280, 768, 480, 460, 450, 440, 400, 380, 360, 341, 340, 320].map(
        (width) => ({
          id: String(width),
          width,
          height: 740,
          theme: width <= 400 ? "dark" : "light",
        }),
      ),
      assertView: async () => {
        const width = page.viewportSize()!.width
        if (width < 768) await expectPageInset(width)
        const bounds = (await toolbar.boundingBox())!
        const star = (await prompt.boundingBox())!
        expect
          .soft(star.y + star.height, `Star at ${width}`)
          .toBeLessThanOrEqual(bounds.y)
        if (width >= 768) {
          const list = (await card.boundingBox())!
          expect
            .soft(bounds.x, `left edge at ${width}`)
            .toBeGreaterThanOrEqual(list.x)
          expect
            .soft(bounds.x + bounds.width, `right edge at ${width}`)
            .toBeLessThanOrEqual(list.x + list.width)
        }
        const missedActions = await toolbar
          .getByRole("button")
          .evaluateAll((buttons) =>
            buttons.flatMap((button) => {
              const { x, y, width, height } = button.getBoundingClientRect()
              const hit = document.elementFromPoint(
                x + width / 2,
                y + height / 2,
              )
              return width >= 28 && button.contains(hit)
                ? []
                : [button.getAttribute("aria-label")]
            }),
          )
        expect.soft(missedActions, `hit targets at ${width}`).toEqual([])
        expect
          .soft(
            await summary.evaluate(
              (node) => node.scrollWidth <= node.clientWidth,
            ),
            `count at ${width}`,
          )
          .toBe(true)
        expect
          .soft(
            await toolbar.evaluate(
              (node) => node.scrollWidth <= node.clientWidth,
            ),
            `actions at ${width}`,
          )
          .toBe(true)
      },
    })
    if (textSize === "extra-large") {
      // Exercise wider system digits even on hosts with narrow default fonts.
      const spacing = await page.addStyleTag({
        content:
          '[data-slot="selection-dock"] .tabular-nums { letter-spacing: 1.5px }',
      })
      // Even a one-pixel shrink from 341 can briefly leave only 3.5px per side.
      for (const width of [450, 440, 341, 340, 320]) {
        await page.setViewportSize({ width, height: 740 })
        await expectPageInset(width)
      }
      await spacing.evaluate((node) => node.parentNode?.removeChild(node))
    }
    await page.setViewportSize({ width: 360, height: 740 })
    const scope = toolbar.getByRole("button", {
      name: "Selection",
      exact: true,
    })
    await scope.hover()
    const tooltip = page.getByRole("tooltip")
    await expect(tooltip).toHaveText("Selection")
    await expectTooltipUnobstructed(tooltip)
    await captureVisualViews({
      page,
      ready: scope,
      extensionDir,
      preserveHover: true,
      id: `scope-tooltip-${scenario}`,
    })
    await scope.click()
    const deselect = page.getByRole("menuitem", {
      name: "Deselect all in this list",
    })
    await expect(deselect).toBeVisible()
    await captureVisualViews({
      page,
      ready: deselect,
      extensionDir,
      id: `scope-menu-${scenario}`,
    })
    await deselect.click()
    await expect(summary).toContainText("0 selected")
    await toolbar.getByRole("button", { name: "Exit", exact: true }).click()
    await expect(toolbar).toBeHidden()
    await expect(prompt).toBeVisible()
    const restored = (await prompt.boundingBox())!
    expect(restored.y + restored.height).toBeGreaterThan(
      page.viewportSize()!.height - 32,
    )
  })
}
