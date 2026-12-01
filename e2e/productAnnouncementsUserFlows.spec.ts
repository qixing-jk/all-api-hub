import assert from "node:assert/strict"

import { OPTIONS_PAGE_PATH, POPUP_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import {
  getProductAnnouncementDismissButtonTestId,
  getProductAnnouncementRestoreButtonTestId,
  PRODUCT_ANNOUNCEMENT_TEST_IDS,
} from "~/features/ProductAnnouncements/testIds"
import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { PRODUCT_ANNOUNCEMENT_REMOTE_URL } from "~/services/productAnnouncements/remoteFeed"
import type { ProductAnnouncementRuntimeState } from "~/services/productAnnouncements/service"
import type {
  ProductAnnouncementState,
  RawProductAnnouncementFeed,
} from "~/services/productAnnouncements/types"
import { ProductAnnouncementsMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  forceExtensionLanguage,
  installExtensionPageGuards,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getPlasmoStorageRawValue,
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { sendTypedRuntimeMessageFromPage } from "~~/e2e/utils/runtimeMessaging"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import browserTargetingFeed from "~~/tests/services/productAnnouncements/fixtures/browser-targeting-feed.json" with { type: "json" }

const RISK_ANNOUNCEMENT_ID = "e2e-critical-product-risk"
const INFO_ANNOUNCEMENT_ID = "e2e-info-product-update"
const RISK_ANNOUNCEMENT_TITLE = "Critical extension compatibility notice"
const INFO_ANNOUNCEMENT_TITLE = "New dashboard overview available"
const firefoxOnlyAnnouncement = browserTargetingFeed.targetedAnnouncements[0]
assert(firefoxOnlyAnnouncement)

const PRODUCT_ANNOUNCEMENT_FEED = {
  schemaVersion: 1,
  defaultLocale: "en",
  targetedAnnouncements: [
    {
      ...firefoxOnlyAnnouncement,
      severity: "critical",
      priority: 200,
      affectedVersions: "*",
      startsAt: "2026-01-01T00:00:00.000Z",
    },
  ],
  announcements: [
    {
      id: RISK_ANNOUNCEMENT_ID,
      revision: 2,
      severity: "critical",
      priority: 100,
      affectedVersions: "*",
      startsAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2099-01-01T00:00:00.000Z",
      content: {
        en: {
          title: RISK_ANNOUNCEMENT_TITLE,
          message:
            "Open this notice from the header before updating managed sites.",
          cta: {
            label: "Read compatibility notes",
            url: "https://example.invalid/product-announcements/risk",
          },
        },
      },
    },
    {
      id: INFO_ANNOUNCEMENT_ID,
      revision: 1,
      severity: "info",
      priority: 10,
      affectedVersions: "*",
      startsAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2099-01-01T00:00:00.000Z",
      content: {
        en: {
          title: INFO_ANNOUNCEMENT_TITLE,
          message: "The options overview now summarizes setup and automation.",
        },
      },
    },
  ],
} satisfies RawProductAnnouncementFeed

function createProductAnnouncementState(): ProductAnnouncementState {
  return {
    schemaVersion: 1,
    cachedFeed: PRODUCT_ANNOUNCEMENT_FEED,
    lastFetchedAt: Date.now(),
    dismissed: {},
    seenAt: {},
    lastShownAt: {},
  }
}

async function seedProductAnnouncementState(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
  state = createProductAnnouncementState(),
) {
  await setPlasmoStorageValue(
    serviceWorker,
    STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE,
    state,
    { lock: STORAGE_LOCKS.PRODUCT_ANNOUNCEMENTS },
  )
}

async function readProductAnnouncementState(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
): Promise<ProductAnnouncementState | null> {
  const raw = await getPlasmoStorageRawValue<unknown>(
    serviceWorker,
    STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE,
  )

  if (typeof raw === "string") {
    return JSON.parse(raw) as ProductAnnouncementState
  }

  return raw && typeof raw === "object"
    ? (raw as ProductAnnouncementState)
    : null
}

async function waitForBackgroundProductAnnouncementRefresh(
  page: Parameters<typeof forceExtensionLanguage>[0],
) {
  const response = await sendTypedRuntimeMessageFromPage<{
    success: boolean
    data?: boolean
  }>(page, ProductAnnouncementsMessageTypes.Refresh)

  expect(response).toMatchObject({ success: true })
}

test.beforeEach(async ({ context, page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await context.route(PRODUCT_ANNOUNCEMENT_REMOTE_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(PRODUCT_ANNOUNCEMENT_FEED),
    }),
  )
})

for (const surface of ["options", "popup"] as const) {
  test(`clears unread info in the ${surface} header after opening the list`, async ({
    context,
    extensionId,
    extensionDir,
    page,
  }) => {
    const popup = surface === "popup"
    await page.setViewportSize({ width: popup ? 360 : 1280, height: 720 })
    const url = `chrome-extension://${extensionId}/${popup ? POPUP_PAGE_PATH : OPTIONS_PAGE_PATH}`
    await page.goto(url)
    await waitForBackgroundProductAnnouncementRefresh(page)
    const serviceWorker = await getServiceWorker(context)
    const state = createProductAnnouncementState()
    state.cachedFeed = {
      ...PRODUCT_ANNOUNCEMENT_FEED,
      announcements: PRODUCT_ANNOUNCEMENT_FEED.announcements?.filter(
        (notice) => notice.id === INFO_ANNOUNCEMENT_ID,
      ),
    }
    await seedProductAnnouncementState(serviceWorker, state)
    await page.reload()
    await waitForExtensionRoot(page)
    await expectPermissionOnboardingHidden(page)

    const button = page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.button)
    const panel = page.getByTestId(
      popup
        ? PRODUCT_ANNOUNCEMENT_TEST_IDS.sheet
        : PRODUCT_ANNOUNCEMENT_TEST_IDS.popover,
    )
    const header = page.locator("header").first()
    await expect(button).toHaveAccessibleName(
      "Product announcements, unread announcements",
    )
    const dot = page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.unreadDot)
    await expect(dot).toBeVisible()
    await expect(
      page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.badge),
    ).toHaveCount(0)
    await expect
      .poll(() =>
        header.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      )
      .toBe(true)
    await captureVisualViews({
      page,
      ready: header,
      captureTarget: header,
      id: `${surface}-info-unread-header`,
      extensionDir,
    })

    await button.click()
    await expect(panel).toContainText(INFO_ANNOUNCEMENT_TITLE)
    await expect
      .poll(
        async () =>
          typeof (await readProductAnnouncementState(serviceWorker))?.seenAt[
            INFO_ANNOUNCEMENT_ID
          ],
      )
      .toBe("number")
    await expect(dot).toHaveCount(0)
    await expect(panel).toBeVisible()
    await page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.activeTab).focus()
    await page.mouse.move(0, 0)
    await expect(page.getByRole("tooltip")).toHaveCount(0)
    await captureVisualViews({
      page,
      ready: panel,
      captureTarget: panel,
      id: `${surface}-info-read-list`,
      extensionDir,
    })
    await page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.closeButton).click()
    await expect(panel).toHaveCount(0)
    if (popup) {
      await expect(button).toHaveCount(0)
    } else {
      await expect(button).toHaveAccessibleName("Product announcements")
    }
    await captureVisualViews({
      page,
      ready: header,
      captureTarget: header,
      id: `${surface}-info-read-header`,
      extensionDir,
    })

    await page.reload()
    await waitForExtensionRoot(page)
    await expect(dot).toHaveCount(0)
    if (popup) {
      await expect(button).toHaveCount(0)
      await page.goto(`chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`)
      await waitForExtensionRoot(page)
    }
    await page
      .getByRole("button", { name: "Product announcements", exact: true })
      .click()
    await expect(
      page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.activeList),
    ).toContainText(INFO_ANNOUNCEMENT_TITLE)
  })
}

test("filtered info never triggers an unread indicator or popup entry", async ({
  context,
  extensionId,
  page,
  extensionDir,
}) => {
  await page.goto(`chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`)
  await waitForBackgroundProductAnnouncementRefresh(page)
  const serviceWorker = await getServiceWorker(context)
  const info = PRODUCT_ANNOUNCEMENT_FEED.announcements?.find(
    (notice) => notice.id === INFO_ANNOUNCEMENT_ID,
  )
  assert(info)
  const state = createProductAnnouncementState()
  state.cachedFeed = {
    schemaVersion: 1,
    defaultLocale: "en",
    announcements: [
      { ...info, id: "dismissed-info" },
      { ...info, id: "expired-info", expiresAt: "2020-01-01T00:00:00.000Z" },
      { ...info, id: "future-info", startsAt: "2098-01-01T00:00:00.000Z" },
      { ...info, id: "version-mismatch-info", affectedVersions: ">=99.0.0" },
    ],
    targetedAnnouncements: [
      { ...info, id: "firefox-info", browsers: ["firefox"] },
    ],
  }
  state.dismissed = { "dismissed-info": 1 }
  await seedProductAnnouncementState(serviceWorker, state)
  await page.reload()
  await waitForExtensionRoot(page)

  const response = await sendTypedRuntimeMessageFromPage<{
    success: boolean
    data: ProductAnnouncementRuntimeState
  }>(page, ProductAnnouncementsMessageTypes.GetState, { locale: "en" })
  expect(response.success).toBe(true)
  expect(response.data.view.activeNotices).toEqual([])
  expect(response.data.view.unseenActiveCount).toBe(0)
  await expect(
    page.getByRole("button", { name: "Product announcements", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.unreadDot),
  ).toHaveCount(0)
  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.badge),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: page.locator("header").first(),
    captureTarget: page.locator("header").first(),
    id: "options-filtered-header",
    extensionDir,
  })
  await page.setViewportSize({ width: 360, height: 720 })
  await page.goto(`chrome-extension://${extensionId}/${POPUP_PAGE_PATH}`)
  await waitForExtensionRoot(page)
  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.button),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: page.locator("header").first(),
    captureTarget: page.locator("header").first(),
    id: "popup-filtered-header",
    extensionDir,
  })
})

test("syncs revised announcements and read state across already-open options and popup", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const info = PRODUCT_ANNOUNCEMENT_FEED.announcements.find(
    (notice) => notice.id === INFO_ANNOUNCEMENT_ID,
  )
  assert(info)
  let feed = {
    schemaVersion: 1,
    defaultLocale: "en",
    announcements: [{ ...info, revision: 1 }],
  }
  await context.route(PRODUCT_ANNOUNCEMENT_REMOTE_URL, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(feed),
    }),
  )
  await page.goto(`chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`)
  await waitForBackgroundProductAnnouncementRefresh(page)
  const serviceWorker = await getServiceWorker(context)
  await seedProductAnnouncementState(serviceWorker, {
    ...createProductAnnouncementState(),
    cachedFeed: feed,
    seenAt: { [INFO_ANNOUNCEMENT_ID]: Date.now() - 1000 },
  })
  await page.reload()
  await waitForExtensionRoot(page)
  const popup = await context.newPage()
  installExtensionPageGuards(popup)
  await forceExtensionLanguage(popup, "en")
  await popup.emulateMedia({ reducedMotion: "reduce" })
  await popup.setViewportSize({ width: 360, height: 720 })
  await popup.goto(`chrome-extension://${extensionId}/${POPUP_PAGE_PATH}`)
  await waitForExtensionRoot(popup)
  const optionsButton = page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.button)
  const popupButton = popup.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.button)
  await expect(optionsButton).toHaveAccessibleName("Product announcements")
  await expect(popupButton).toHaveCount(0)

  // Updating the remote feed must preserve the old revision before replacing its cache.
  feed = { ...feed, announcements: [{ ...info, revision: 2 }] }
  await waitForBackgroundProductAnnouncementRefresh(page)
  await expect(optionsButton).toHaveAccessibleName(
    "Product announcements, unread announcements",
  )
  await expect(popupButton).toHaveAccessibleName(
    "Product announcements, unread announcements",
  )
  for (const [surface, target] of [
    ["options", page],
    ["popup", popup],
  ] as const) {
    await expect(
      target.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.unreadDot),
    ).toBeVisible()
    await captureVisualViews({
      page: target,
      ready: target.locator("header").first(),
      captureTarget: target.locator("header").first(),
      id: `${surface}-revision-two-unread`,
      extensionDir,
    })
  }
  expect(
    (await readProductAnnouncementState(serviceWorker))?.seenRevision?.[
      INFO_ANNOUNCEMENT_ID
    ],
  ).toBe(1)
  await popupButton.click()
  await expect(
    popup.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.sheet),
  ).toContainText(INFO_ANNOUNCEMENT_TITLE)
  await expect(optionsButton).toHaveAccessibleName("Product announcements")
  await expect(
    popup.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.unreadDot),
  ).toHaveCount(0)
  await expect
    .poll(
      async () =>
        (await readProductAnnouncementState(serviceWorker))?.seenRevision?.[
          INFO_ANNOUNCEMENT_ID
        ],
    )
    .toBe(2)
  await popup.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.closeButton).click()
  await expect(popupButton).toHaveCount(0)

  // The opposite direction updates the existing popup without reopening either page.
  feed = { ...feed, announcements: [{ ...info, revision: 3 }] }
  await waitForBackgroundProductAnnouncementRefresh(page)
  await expect(popupButton).toHaveAccessibleName(
    "Product announcements, unread announcements",
  )
  await optionsButton.click()
  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.activeList),
  ).toContainText(INFO_ANNOUNCEMENT_TITLE)
  await expect(popupButton).toHaveCount(0)
  await expect
    .poll(
      async () =>
        (await readProductAnnouncementState(serviceWorker))?.seenRevision?.[
          INFO_ANNOUNCEMENT_ID
        ],
    )
    .toBe(3)
  await page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.closeButton).click()
  await page.mouse.move(0, 0)
  for (const [surface, target] of [
    ["options", page],
    ["popup", popup],
  ] as const) {
    await captureVisualViews({
      page: target,
      ready: target.locator("header").first(),
      captureTarget: target.locator("header").first(),
      id: `${surface}-revision-three-read`,
      extensionDir,
    })
  }
  await popup.close()
})

test("persists product announcement seen, dismiss, and restore state across options and popup headers", async ({
  context,
  extensionId,
  extensionDir,
  page,
}, testInfo) => {
  const serviceWorker = await getServiceWorker(context)
  const optionsUrl = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`

  await page.goto(optionsUrl)
  // Service startup may already be refreshing before this test installs its route.
  // Await that shared refresh promise so it cannot overwrite the seeded state.
  await waitForBackgroundProductAnnouncementRefresh(page)
  await seedProductAnnouncementState(serviceWorker)

  await page.reload()
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  await expect(page.getByText(RISK_ANNOUNCEMENT_TITLE)).toBeVisible()
  await expect(
    page.getByText(
      "Open this notice from the header before updating managed sites.",
    ),
  ).toBeVisible()
  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.badge),
  ).toHaveText("1")
  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.unreadDot),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: page.locator("header").first(),
    captureTarget: page.locator("header").first(),
    id: "options-risk-and-info-header",
    extensionDir,
  })

  await page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.button).click()

  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.popover),
  ).toBeVisible()
  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.activeList),
  ).toContainText(RISK_ANNOUNCEMENT_TITLE)
  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.activeList),
  ).toContainText(INFO_ANNOUNCEMENT_TITLE)
  await expect(
    page.getByText(firefoxOnlyAnnouncement.content.en.title),
  ).toHaveCount(0)

  await page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.popover).screenshot({
    path: testInfo.outputPath("announcement-popover.png"),
    animations: "disabled",
  })

  await expect
    .poll(async () => {
      const state = await readProductAnnouncementState(serviceWorker)
      return {
        infoSeen: typeof state?.seenAt[INFO_ANNOUNCEMENT_ID] === "number",
        riskSeen: typeof state?.seenAt[RISK_ANNOUNCEMENT_ID] === "number",
      }
    })
    .toEqual({ infoSeen: true, riskSeen: true })

  await page
    .getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.activeList)
    .getByTestId(
      getProductAnnouncementDismissButtonTestId(RISK_ANNOUNCEMENT_ID),
    )
    .click()

  await expect
    .poll(async () => {
      const state = await readProductAnnouncementState(serviceWorker)
      return state?.dismissed[RISK_ANNOUNCEMENT_ID]
    })
    .toBe(2)

  await expect(page.getByText(RISK_ANNOUNCEMENT_TITLE)).toHaveCount(0)
  await expect(page.getByText(INFO_ANNOUNCEMENT_TITLE)).toBeVisible()
  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.badge),
  ).toHaveCount(0)

  const popupPage = await context.newPage()
  installExtensionPageGuards(popupPage)
  await forceExtensionLanguage(popupPage, "en")
  await popupPage.goto(`chrome-extension://${extensionId}/${POPUP_PAGE_PATH}`)
  await waitForExtensionRoot(popupPage)

  await expect(
    popupPage.getByTestId("product-announcement-reserved-slot"),
  ).toHaveCount(0)
  await expect(
    popupPage.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.button),
  ).toHaveCount(0)
  await popupPage.setViewportSize({ width: 400, height: 700 })
  await popupPage.screenshot({
    path: testInfo.outputPath("popup-tabs.png"),
    animations: "disabled",
  })
  await popupPage.close()

  await page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.dismissedTab).click()
  await expect(
    page.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.dismissedList),
  ).toContainText(RISK_ANNOUNCEMENT_TITLE)

  await page
    .getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.dismissedList)
    .getByTestId(
      getProductAnnouncementRestoreButtonTestId(RISK_ANNOUNCEMENT_ID),
    )
    .click()

  await expect
    .poll(async () => {
      const state = await readProductAnnouncementState(serviceWorker)
      return state?.dismissed[RISK_ANNOUNCEMENT_ID] ?? null
    })
    .toBeNull()

  const restoredPopupPage = await context.newPage()
  installExtensionPageGuards(restoredPopupPage)
  await forceExtensionLanguage(restoredPopupPage, "en")
  await restoredPopupPage.goto(
    `chrome-extension://${extensionId}/${POPUP_PAGE_PATH}`,
  )
  await waitForExtensionRoot(restoredPopupPage)

  await expect(
    restoredPopupPage.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.button),
  ).toBeVisible()
  await expect(
    restoredPopupPage.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.badge),
  ).toHaveText("1")
  await restoredPopupPage.setViewportSize({ width: 360, height: 720 })
  await restoredPopupPage.emulateMedia({ reducedMotion: "reduce" })
  await expect(
    restoredPopupPage.getByTestId(PRODUCT_ANNOUNCEMENT_TEST_IDS.unreadDot),
  ).toHaveCount(0)
  await captureVisualViews({
    page: restoredPopupPage,
    ready: restoredPopupPage.locator("header"),
    captureTarget: restoredPopupPage.locator("header"),
    id: "popup-risk-header",
    extensionDir,
  })
})
