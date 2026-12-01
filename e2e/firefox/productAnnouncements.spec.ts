import assert from "node:assert/strict"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { PRODUCT_ANNOUNCEMENT_TEST_IDS } from "~/features/ProductAnnouncements/testIds"
import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { ProductAnnouncementsMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import browserTargetingFeed from "~~/tests/services/productAnnouncements/fixtures/browser-targeting-feed.json" with { type: "json" }

import { expect, test } from "./extensionTest"

test("Firefox synchronizes unread revisions between mounted options and popup", async ({
  firefoxExtension: popup,
}, testInfo) => {
  const options = popup.page(OPTIONS_PAGE_PATH)
  await options.openInTab(`#${MENU_ITEM_IDS.OVERVIEW}`)
  await options.evaluateAsync(
    `browser.runtime.sendMessage({ id: 1, timestamp: Date.now(), type: ${JSON.stringify(ProductAnnouncementsMessageTypes.Refresh)} })`,
  )
  const info = browserTargetingFeed.announcements[0]
  assert(info)
  const state = {
    schemaVersion: 1,
    lastFetchedAt: Date.now(),
    dismissed: {},
    seenAt: {},
    lastShownAt: {},
    cachedFeed: {
      schemaVersion: 1,
      defaultLocale: "en",
      announcements: [
        {
          ...info,
          severity: "info",
          revision: 1,
          affectedVersions: "*",
          startsAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    },
  }
  const storageKey = JSON.stringify(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE)
  const storageLock = JSON.stringify(STORAGE_LOCKS.PRODUCT_ANNOUNCEMENTS)
  await options.evaluateAsync(
    `navigator.locks.request(${storageLock}, () => browser.storage.local.set({ [${storageKey}]: ${JSON.stringify(JSON.stringify(state))} }))`,
  )
  const hasDot = `Boolean(document.querySelector('[data-testid="${PRODUCT_ANNOUNCEMENT_TEST_IDS.unreadDot}"]'))`
  const hasButton = `Boolean(document.querySelector('[data-testid="${PRODUCT_ANNOUNCEMENT_TEST_IDS.button}"]'))`
  await expect.poll(() => options.evaluate(hasDot)).toBe(true)
  await popup.openPopup()
  await expect.poll(() => popup.evaluate(hasDot)).toBe(true)
  await options.click(PRODUCT_ANNOUNCEMENT_TEST_IDS.button)
  await expect.poll(() => options.evaluate(hasDot)).toBe(false)
  await expect.poll(() => popup.evaluate(hasButton)).toBe(false)
  await options.click(PRODUCT_ANNOUNCEMENT_TEST_IDS.closeButton)

  await options.evaluateAsync(`navigator.locks.request(${storageLock}, async () => {
    const raw = (await browser.storage.local.get(${storageKey}))[${storageKey}]
    const state = typeof raw === 'string' ? JSON.parse(raw) : raw
    state.cachedFeed.announcements[0].revision = 2
    await browser.storage.local.set({ [${storageKey}]: JSON.stringify(state) })
  })`)
  await expect.poll(() => options.evaluate(hasDot)).toBe(true)
  await expect.poll(() => popup.evaluate(hasDot)).toBe(true)
  await popup.screenshot(testInfo.outputPath("firefox-revision-two-unread.png"))
  await popup.click(PRODUCT_ANNOUNCEMENT_TEST_IDS.button)
  await expect.poll(() => options.evaluate(hasDot)).toBe(false)
  await expect.poll(() => popup.evaluate(hasDot)).toBe(false)
  const seenRevision =
    await options.evaluateAsync(`browser.storage.local.get(${storageKey}).then(values => {
    const raw = values[${storageKey}]
    return (typeof raw === 'string' ? JSON.parse(raw) : raw).seenRevision[${JSON.stringify(info.id)}]
  })`)
  expect(seenRevision).toBe(2)
  await popup.click(PRODUCT_ANNOUNCEMENT_TEST_IDS.closeButton)
  await expect.poll(() => popup.evaluate(hasButton)).toBe(false)
  await popup.screenshot(testInfo.outputPath("firefox-revision-two-read.png"))
})

test("Firefox shows the targeted risk and the general announcement across extension surfaces", async ({
  firefoxExtension: popup,
}, testInfo) => {
  const options = popup.page(OPTIONS_PAGE_PATH)
  const overview = `#${MENU_ITEM_IDS.OVERVIEW}`
  await options.openInTab(overview)
  // Join startup refresh before writing the fixture to the isolated profile.
  await options.evaluateAsync(`browser.runtime.sendMessage({
    id: 1, timestamp: Date.now(), type: ${JSON.stringify(ProductAnnouncementsMessageTypes.Refresh)}
  })`)
  const cachedFeed = {
    ...browserTargetingFeed,
    announcements: browserTargetingFeed.announcements.map((notice) => ({
      ...notice,
      startsAt: "2026-01-01T00:00:00.000Z",
    })),
    targetedAnnouncements: browserTargetingFeed.targetedAnnouncements.map(
      (notice) => ({
        ...notice,
        affectedVersions: "*",
        startsAt: "2026-01-01T00:00:00.000Z",
      }),
    ),
  }
  const state = {
    schemaVersion: 1,
    cachedFeed,
    lastFetchedAt: Date.now(),
    dismissed: {},
    seenAt: {},
    lastShownAt: {},
  }
  await options.evaluateAsync(`navigator.locks.request(
    ${JSON.stringify(STORAGE_LOCKS.PRODUCT_ANNOUNCEMENTS)},
    () => browser.storage.local.set({
      [${JSON.stringify(STORAGE_KEYS.PRODUCT_ANNOUNCEMENTS_STATE)}]: ${JSON.stringify(JSON.stringify(state))}
    })
  )`)

  const [firefoxOnly, otherBrowsers] = cachedFeed.targetedAnnouncements
  const general = cachedFeed.announcements[0]
  assert(firefoxOnly && otherBrowsers && general)
  const badge = `document.querySelector('[data-testid="${PRODUCT_ANNOUNCEMENT_TEST_IDS.badge}"]')?.textContent ?? ''`
  await expect.poll(() => options.evaluate(badge)).toBe("1")
  await expect
    .poll(() => options.evaluate("document.body.innerText"))
    .toContain(firefoxOnly.content.en.title)
  await options.screenshot(testInfo.outputPath("firefox-overview.png"))
  await options.click(PRODUCT_ANNOUNCEMENT_TEST_IDS.button)
  const activeList = `document.querySelector('[data-testid="${PRODUCT_ANNOUNCEMENT_TEST_IDS.activeList}"]')?.textContent ?? ''`
  await expect
    .poll(() => options.evaluate(activeList))
    .toContain(general.content.en.title)
  const listText = await options.evaluate(activeList)
  expect(listText).toContain(firefoxOnly.content.en.title)
  expect(listText).not.toContain(otherBrowsers.content.en.title)
  const stablePanel = `(() => {
    const panel = document.querySelector('[data-testid="${PRODUCT_ANNOUNCEMENT_TEST_IDS.popover}"], [data-testid="${PRODUCT_ANNOUNCEMENT_TEST_IDS.sheet}"]')
    return panel?.getAnimations({ subtree: true }).every(animation => animation.playState !== "running") ?? false
  })()`
  await expect.poll(() => options.evaluate(stablePanel)).toBe(true)
  await options.screenshot(testInfo.outputPath("firefox-announcements.png"))

  await popup.openPopup()
  await expect.poll(() => popup.evaluate(badge)).toBe("1")
  await popup.click(PRODUCT_ANNOUNCEMENT_TEST_IDS.button)
  await expect
    .poll(() => popup.evaluate(activeList))
    .toContain(general.content.en.title)
  expect(await popup.evaluate(activeList)).toContain(
    firefoxOnly.content.en.title,
  )
  expect(await popup.evaluate(activeList)).not.toContain(
    otherBrowsers.content.en.title,
  )
  await expect.poll(() => popup.evaluate(stablePanel)).toBe(true)
  await popup.screenshot(testInfo.outputPath("firefox-popup-announcements.png"))
})
