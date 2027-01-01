import type { Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { SiteAnnouncementsMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { SITE_ANNOUNCEMENTS_ALARM_NAME } from "~/services/siteAnnouncements/constants"
import {
  ANNOUNCEMENT_SOURCE_SCOPES,
  SITE_ANNOUNCEMENT_STATUS,
  type SiteAnnouncementStoreState,
} from "~/types/siteAnnouncements"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedSiteAnnouncementsStore,
  seedStoredAccounts,
  seedUserPreferences,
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

const SITE_ANNOUNCEMENTS_URL = (extensionId: string) =>
  `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.SITE_ANNOUNCEMENTS}`
const POLLING_ACCOUNT_ID = "announcement-polling-account"
const POLLING_SITE_NAME = "Announcement Polling Hub"
const POLLING_SITE_URL = "https://announcement-polling.example.com"
const POLLING_SITE_KEY = `site:new-api:${POLLING_SITE_URL}`
const POLLING_NOTICE_TEXT =
  "Background polling notice. Scheduler fetched this through the MV3 alarm path."
const POLLING_INTERVAL_MINUTES = 15

/**
 * The overview card and the search row must both span the content column, and
 * opening the site selector must not reflow the page.
 */
async function assertOverviewAndSearchAreFullWidth(page: Page) {
  const overviewCard = page.locator('[data-slot="card"]').first()
  const searchInput = page.getByPlaceholder(
    "Search announcement title or body...",
  )
  const contentWidth = (await page
    .locator("[data-options-page-content]")
    .boundingBox())!.width
  const cardBox = (await overviewCard.boundingBox())!
  const searchBox = (await searchInput.boundingBox())!

  expect(cardBox.width).toBeGreaterThan(contentWidth * 0.95)
  expect(searchBox.width).toBeGreaterThan(contentWidth * 0.95)

  // The site options render in a portal layer, so opening the popover must
  // leave every layout box on the page exactly where it was.
  await page.getByRole("combobox", { name: "Site", exact: true }).click()
  await expect(
    page.getByRole("option", { name: "Announcement Hub A" }),
  ).toBeVisible()
  expect(await overviewCard.boundingBox()).toEqual(cardBox)
  expect(await searchInput.boundingBox()).toEqual(searchBox)

  await page.keyboard.press("Escape")
  await expect(page.getByRole("option")).toHaveCount(0)
}

async function readSiteAnnouncementsStore(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
): Promise<SiteAnnouncementStoreState | null> {
  const raw = await getPlasmoStorageRawValue<unknown>(
    serviceWorker,
    STORAGE_KEYS.SITE_ANNOUNCEMENTS_STORE,
  )

  if (typeof raw !== "string") return null

  return JSON.parse(raw) as SiteAnnouncementStoreState
}

async function getSiteAnnouncementAlarm(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
): Promise<{
  name: string
  scheduledTime?: number
  periodInMinutes?: number
} | null> {
  return await getAlarm(serviceWorker, SITE_ANNOUNCEMENTS_ALARM_NAME)
}

async function getAlarm(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
  alarmName: string,
): Promise<{
  name: string
  scheduledTime?: number
  periodInMinutes?: number
} | null> {
  return await serviceWorker.evaluate(async (alarmName) => {
    const chromeApi = (globalThis as any).chrome
    const alarm = await chromeApi.alarms.get(alarmName)
    return alarm
      ? {
          name: alarm.name,
          scheduledTime: alarm.scheduledTime,
          periodInMinutes: alarm.periodInMinutes,
        }
      : null
  }, alarmName)
}

async function scheduleSiteAnnouncementAlarmSoon(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
) {
  await scheduleAlarmSoon(serviceWorker, SITE_ANNOUNCEMENTS_ALARM_NAME)
}

async function scheduleAlarmSoon(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
  alarmName: string,
) {
  await serviceWorker.evaluate(async (alarmName) => {
    const chromeApi = (globalThis as any).chrome
    await chromeApi.alarms.create(alarmName, {
      when: Date.now() + 1_000,
    })
  }, alarmName)
}

async function clearSiteAnnouncementAlarm(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
) {
  await serviceWorker.evaluate(async (alarmName) => {
    const chromeApi = (globalThis as any).chrome
    await chromeApi.alarms.clear(alarmName)
  }, SITE_ANNOUNCEMENTS_ALARM_NAME)
}

async function seedPollingAnnouncementScenario(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
) {
  await seedUserPreferences(serviceWorker, {
    siteAnnouncementNotifications: {
      enabled: true,
      notificationEnabled: false,
      intervalMinutes: POLLING_INTERVAL_MINUTES,
    },
  })
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: POLLING_ACCOUNT_ID,
      site_name: POLLING_SITE_NAME,
      site_url: POLLING_SITE_URL,
      site_type: SITE_TYPES.NEW_API,
      account_info: {
        id: "42",
        username: "announcement-polling-user",
        access_token: "announcement-polling-token",
      },
    }),
  ])
}

function createAnnouncementStore(): SiteAnnouncementStoreState["sites"] {
  const now = Date.now()
  const newApiSiteKey = "site:new-api:https://announcements-a.example.com"
  const sub2apiSiteKey =
    "account:sub2api:announcement-account-b:https://announcements-b.example.com"

  return {
    [newApiSiteKey]: {
      siteKey: newApiSiteKey,
      siteName: "Announcement Hub A",
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://announcements-a.example.com",
      accountId: "announcement-account-a",
      sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Site,
      status: SITE_ANNOUNCEMENT_STATUS.Success,
      lastCheckedAt: now,
      lastSuccessAt: now,
      records: [
        {
          id: "announcement-record-a",
          siteKey: newApiSiteKey,
          siteName: "Announcement Hub A",
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://announcements-a.example.com",
          accountId: "announcement-account-a",
          sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Site,
          title: "Scheduled maintenance window",
          content: `# Maintenance details

The provider will rotate billing infrastructure tonight.

- Service resumes tomorrow

<p style="font-size:10px;line-height:10px" class="text-xs">Styled announcement text</p>
<font size="1">Legacy announcement text</font>

\`announcement-code\``,
          fingerprint: "announcement-record-a-fp",
          firstSeenAt: now - 60_000,
          lastSeenAt: now,
          createdAt: now - 60_000,
          notifiedAt: now - 30_000,
          read: false,
        },
      ],
    },
    [sub2apiSiteKey]: {
      siteKey: sub2apiSiteKey,
      siteName: "Announcement Hub B",
      siteType: SITE_TYPES.SUB2API,
      baseUrl: "https://announcements-b.example.com",
      accountId: "announcement-account-b",
      sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Account,
      status: SITE_ANNOUNCEMENT_STATUS.Success,
      lastCheckedAt: now,
      lastSuccessAt: now,
      records: [
        {
          id: "announcement-record-b",
          siteKey: sub2apiSiteKey,
          siteName: "Announcement Hub B",
          siteType: SITE_TYPES.SUB2API,
          baseUrl: "https://announcements-b.example.com",
          accountId: "announcement-account-b",
          sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Account,
          title: "Model quota restored",
          content: "Sub2API quota has been restored for the public endpoint.",
          fingerprint: "announcement-record-b-fp",
          firstSeenAt: now - 120_000,
          lastSeenAt: now,
          createdAt: now - 120_000,
          read: true,
          readAt: now - 90_000,
        },
      ],
    },
  }
}

test.beforeEach(async ({ context, page }) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
})

test("presents recent and older announcement timestamps", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const now = new Date("2026-11-28T06:30:00Z").getTime()
  await page.clock.setFixedTime(now)
  await page.emulateMedia({ reducedMotion: "reduce" })
  const sites = createAnnouncementStore()
  const records = Object.values(sites).flatMap((site) => site.records)
  records[0]!.createdAt = now - 300_000
  records[1]!.createdAt = now - 14 * 86_400_000
  await seedSiteAnnouncementsStore(await getServiceWorker(context), sites)
  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  const ready = page.getByText("Model quota restored", { exact: true })
  await expect(ready).toBeVisible()
  await expect(
    page.getByText("Scheduled maintenance window", { exact: true }),
  ).toBeVisible()
  const recent = page.getByRole("time").filter({ hasText: "5 minutes ago" })
  await expect(recent).toBeVisible()
  await expect(
    page.getByRole("time").filter({ hasText: /^11\/14 \d{2}:30$/ }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: page.getByRole("heading", { name: "Site Announcements" }),
    captureTarget: page.locator("[data-options-page-content]"),
    id: "announcement-times",
    extensionDir,
  })
  await recent.click()
  await expect(page.getByRole("tooltip")).toContainText("2026")
  await expect(
    page.getByRole("button", { name: /Scheduled maintenance window/ }).first(),
  ).toHaveAttribute("aria-expanded", "false")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("tooltip")).toHaveCount(0)
})

test("filters cached site announcements and marks unread items as read", async ({
  context,
  extensionId,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const serviceWorker = await getServiceWorker(context)
  await seedSiteAnnouncementsStore(serviceWorker, createAnnouncementStore())

  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  await expect(
    page.getByRole("heading", { name: "Site Announcements" }),
  ).toBeVisible()
  await expect(page.getByText("Scheduled maintenance window")).toBeVisible()
  await expect(page.getByText("Model quota restored")).toBeVisible()
  await expect(page.getByText("2 results")).toBeVisible()

  // The overview card and the search row both span the full content column,
  // and the site popover floats over the page instead of reserving width.
  await assertOverviewAndSearchAreFullWidth(page)

  // Both counters double as the read-state filter; the unread one is second.
  await page.getByRole("button", { name: /^Unread/ }).click()

  await expect(page.getByText("Scheduled maintenance window")).toBeVisible()
  await expect(page.getByText("Model quota restored")).toHaveCount(0)
  await expect(page.getByText("1 result")).toBeVisible()

  // Search stacks on top of the read-state filter. Skipped announcements stay
  // hidden by the filter even when they match the query.
  const searchInput = page.getByPlaceholder(
    "Search announcement title or body...",
  )
  await searchInput.fill("quota")
  await expect(
    page.getByText("No announcements match the current filters"),
  ).toBeVisible()

  await searchInput.fill("maintenance")
  await expect(page.getByText("Scheduled maintenance window")).toBeVisible()
  await expect(page.getByText("1 result")).toBeVisible()

  await searchInput.fill("")

  await page.getByText("Scheduled maintenance window").click()
  await expect(
    page.getByText("The provider will rotate billing infrastructure tonight."),
  ).toBeVisible()

  const announcementBody = page.getByText(
    "The provider will rotate billing infrastructure tonight.",
    { exact: true },
  )
  for (const [textSize, font] of [
    ["default", "14px"],
    ["large", "16px"],
    ["extra-large", "18px"],
  ] as const) {
    await seedUserPreferences(serviceWorker, { appearance: { textSize } })
    await expect(announcementBody).toHaveCSS("font-size", font)
    const markdown = page
      .locator(".app-markdown")
      .filter({ has: announcementBody })
    await expect(markdown.getByText("Styled announcement text")).toHaveCSS(
      "font-size",
      font,
    )
    await expect(markdown).toContainText("Legacy announcement text")
    await expect(markdown.locator("font, [style], .text-xs")).toHaveCount(0)
    await expect(markdown.locator("ul")).toHaveCSS("list-style-type", "disc")
    const heading = markdown.getByRole("heading", {
      name: "Maintenance details",
    })
    await expect(heading).toHaveCSS("font-weight", "600")
    expect(
      await heading.evaluate((element) =>
        parseFloat(getComputedStyle(element).fontSize),
      ),
    ).toBeGreaterThan(parseFloat(font))
    await expect(markdown.locator("code")).toBeVisible()
    await markdown.screenshot({
      path: test.info().outputPath(`announcement-markdown-${textSize}.png`),
      animations: "disabled",
    })
  }

  await page.getByRole("button", { name: "Mark read" }).click()

  await expect
    .poll(async () => {
      const store = await readSiteAnnouncementsStore(serviceWorker)
      return store?.sites[
        "site:new-api:https://announcements-a.example.com"
      ]?.records.find((record) => record.id === "announcement-record-a")
    })
    .toMatchObject({ read: true })

  await expect(
    page.getByText("No announcements match the current filters"),
  ).toBeVisible()
})

test("migrates legacy Sub2API read history when marking a cached announcement read", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedUserPreferences(serviceWorker, {
    siteAnnouncementNotifications: {
      enabled: false,
      notificationEnabled: false,
    },
  })
  const oldKey = "sub2api:legacy-account:https://legacy.example.com"
  const newKey = "account:sub2api:legacy-account:https://legacy.example.com"
  const site = {
    siteKey: oldKey,
    siteName: "Legacy announcement hub",
    siteType: "sub2api",
    baseUrl: "https://legacy.example.com",
    accountId: "legacy-account",
    providerId: "sub2api",
    status: "success",
    lastCheckedAt: 200,
  }
  await setPlasmoStorageValue(
    serviceWorker,
    STORAGE_KEYS.SITE_ANNOUNCEMENTS_STORE,
    {
      schemaVersion: 2,
      sites: {
        [oldKey]: {
          ...site,
          records: [
            {
              ...site,
              id: "legacy-read",
              title: "Previously read notice",
              content: "Read history",
              fingerprint: "legacy-read",
              firstSeenAt: 100,
              lastSeenAt: 200,
              read: true,
              readAt: 150,
              notifiedAt: 160,
            },
            {
              ...site,
              id: "legacy-unread",
              title: "Legacy unread notice",
              content: "Pending message",
              fingerprint: "legacy-unread",
              firstSeenAt: 110,
              lastSeenAt: 200,
              read: false,
            },
          ],
        },
      },
      identityLedger: {},
    },
    { lock: STORAGE_LOCKS.SITE_ANNOUNCEMENTS },
  )

  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expect(
    page.getByRole("heading", { name: "Previously read notice" }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "Legacy unread notice" }),
  ).toBeVisible()
  await page.getByRole("button", { name: "Mark read", exact: true }).click()
  await expect
    .poll(async () => {
      const store = await readSiteAnnouncementsStore(serviceWorker)
      return store?.sites[newKey]?.records.every((record) => record.read)
    })
    .toBe(true)
  const store = (await readSiteAnnouncementsStore(serviceWorker))!
  expect(store.schemaVersion).toBe(3)
  expect(store.sites[oldKey]).toBeUndefined()
  expect(store.sites[newKey]?.sourceScope).toBe("account")
  expect(
    store.sites[newKey]?.records.find((record) => record.id === "legacy-read"),
  ).toMatchObject({ read: true, readAt: 150, notifiedAt: 160 })
  expect(JSON.stringify(store)).not.toContain('"providerId"')
  await page.reload()
  await expect(
    page.getByRole("heading", { name: "Previously read notice" }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "Legacy unread notice" }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Mark read", exact: true }),
  ).toHaveCount(0)
})

test("refuses the announcement fixture dev message outside development mode", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)

  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  const seedResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
    error?: string
  }>(page, SiteAnnouncementsMessageTypes.DebugSeedFixtures, {
    announcementCount: 5,
  })

  // The response names the dev guard, which also proves the background
  // registered a handler for the dev-only message type.
  expect(seedResponse).toEqual({
    success: false,
    error: "Debug action unavailable",
  })

  const clearResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
    error?: string
  }>(page, SiteAnnouncementsMessageTypes.DebugClearFixtures)

  expect(clearResponse).toEqual({
    success: false,
    error: "Debug action unavailable",
  })
  expect(await readSiteAnnouncementsStore(serviceWorker)).toBeNull()
})

test("virtualizes long cached announcement histories while keeping the last announcement reachable", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const archiveSiteKey = "site:new-api:https://announcement-archive.example.com"
  const archiveSiteName = "Announcement Archive"
  const archiveSiteUrl = "https://announcement-archive.example.com"
  const archiveAccountId = "announcement-archive-account"
  const announcementCount = 80
  const now = Date.now()

  await seedSiteAnnouncementsStore(serviceWorker, {
    [archiveSiteKey]: {
      siteKey: archiveSiteKey,
      siteName: archiveSiteName,
      siteType: SITE_TYPES.NEW_API,
      baseUrl: archiveSiteUrl,
      accountId: archiveAccountId,
      sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Site,
      status: SITE_ANNOUNCEMENT_STATUS.Success,
      lastCheckedAt: now,
      lastSuccessAt: now,
      records: Array.from({ length: announcementCount }, (_, index) => ({
        id: `archived-announcement-${index}`,
        siteKey: archiveSiteKey,
        siteName: archiveSiteName,
        siteType: SITE_TYPES.NEW_API,
        baseUrl: archiveSiteUrl,
        accountId: archiveAccountId,
        sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Site,
        title: `Archived announcement ${String(index).padStart(2, "0")}`,
        content: `Archived body ${index}`,
        fingerprint: `archived-announcement-${index}-fp`,
        firstSeenAt: now,
        lastSeenAt: now,
        read: true,
      })),
    },
  })

  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  const renderedCards = page.getByRole("heading", { level: 3 })
  await expect.poll(() => renderedCards.count()).toBeGreaterThan(0)
  expect(await renderedCards.count()).toBeLessThan(announcementCount)

  const lastCard = page.getByRole("heading", {
    level: 3,
    name: `Archived announcement ${announcementCount - 1}`,
  })
  await expect
    .poll(async () => {
      await page.evaluate(() =>
        window.scrollTo({ top: document.body.scrollHeight }),
      )
      return lastCard.isVisible()
    })
    .toBe(true)
})

test("checks only the selected LaoZhang site with an empty announcement cache", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const laozhangUrl = "https://laozhang-announcements.example.com"
  const sub2apiUrl = "https://sub2api-announcements.example.com"
  const laozhangKey = `site:laozhang:${laozhangUrl}`
  const sub2apiKey = `account:sub2api:sub-account:${sub2apiUrl}`
  let sub2apiRequests = 0
  await context.route(`${laozhangUrl}/api/status`, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: { announcements_enabled: true, announcements: [] },
      },
    }),
  )
  await context.route(`${laozhangUrl}/api/notice`, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          content: "LaoZhang selected notice",
          version: "",
          audience: "mainland",
        },
      },
    }),
  )
  await context.route(`${laozhangUrl}/api/user/messages**`, (route) =>
    route.fulfill({
      json: { success: true, data: { messages: [], total: 0 } },
    }),
  )
  await context.route(`${sub2apiUrl}/api/v1/announcements**`, (route) => {
    sub2apiRequests += 1
    return route.fulfill({ json: { data: [] } })
  })
  await seedUserPreferences(serviceWorker, {
    siteAnnouncementNotifications: {
      enabled: false,
      notificationEnabled: false,
    },
  })
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "lz-account",
      site_name: "LaoZhang Filter Hub",
      site_url: laozhangUrl,
      site_type: SITE_TYPES.LAOZHANG,
    }),
    createStoredAccount({
      id: "sub-account",
      site_name: "Sub2API Filter Hub",
      site_url: sub2apiUrl,
      site_type: SITE_TYPES.SUB2API,
    }),
  ])
  await seedSiteAnnouncementsStore(serviceWorker, {
    [laozhangKey]: {
      siteKey: laozhangKey,
      siteName: "LaoZhang Filter Hub",
      siteType: SITE_TYPES.LAOZHANG,
      baseUrl: laozhangUrl,
      accountId: "lz-account",
      sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Site,
      status: SITE_ANNOUNCEMENT_STATUS.Never,
      records: [],
    },
    [sub2apiKey]: {
      siteKey: sub2apiKey,
      siteName: "Sub2API Filter Hub",
      siteType: SITE_TYPES.SUB2API,
      baseUrl: sub2apiUrl,
      accountId: "sub-account",
      sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Account,
      status: SITE_ANNOUNCEMENT_STATUS.Never,
      records: [],
    },
  })
  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expect(
    page.getByRole("heading", { name: "Site Announcements", exact: true }),
  ).toBeVisible()
  await page.getByRole("combobox", { name: "Site", exact: true }).click()
  await page
    .getByRole("option", { name: /^LaoZhang Filter Hub · .* · Unchecked$/ })
    .click()
  await page
    .getByRole("button", { name: "Check now", exact: true })
    .first()
    .click()
  await expect(
    page.getByRole("heading", {
      name: "LaoZhang selected notice",
      exact: true,
    }),
  ).toBeVisible()
  const store = await readSiteAnnouncementsStore(serviceWorker)
  expect(store?.sites[laozhangKey]).toMatchObject({
    status: SITE_ANNOUNCEMENT_STATUS.Success,
  })
  expect(store?.sites[sub2apiKey]).toMatchObject({
    status: SITE_ANNOUNCEMENT_STATUS.Never,
    records: [],
  })
  expect(store?.sites[sub2apiKey]?.lastCheckedAt).toBeUndefined()
  expect(sub2apiRequests).toBe(0)
})

test("polls independent account Message centers alongside one shared public source", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const origin = "https://message-center.example.com"
  const accountKey = (id: string) => `account:laozhang:${id}:${origin}`
  const now = Date.now()
  let publicRequests = 0
  const pages: string[] = []
  const readUsers: string[] = []
  await context.route(`${origin}/api/status`, (route) =>
    route.fulfill({ json: { success: true, data: { announcements: [] } } }),
  )
  await context.route(`${origin}/api/notice`, (route) => {
    publicRequests += 1
    return route.fulfill({
      json: { success: true, data: { content: "Shared public notice" } },
    })
  })
  await context.route(`${origin}/api/user/messages**`, (route) => {
    const user = route.request().headers()["new-api-user"]!
    const url = new URL(route.request().url())
    if (url.pathname.endsWith("/read")) {
      readUsers.push(user)
      return route.fulfill({ json: { success: true } })
    }
    const currentPage = url.searchParams.get("page")!
    pages.push(`${user}:${currentPage}`)
    return route.fulfill({
      json: {
        success: true,
        data: {
          total: 2,
          messages:
            currentPage === "1"
              ? [
                  {
                    id: 11,
                    title: "Model available",
                    content: "Ready",
                    created_at: now / 1000,
                    is_read: user === "2",
                  },
                ]
              : [
                  {
                    id: 10,
                    title: "Older maintenance",
                    content: "Maintenance",
                    created_at: (now - 60000) / 1000,
                    is_read: true,
                  },
                ],
        },
      },
    })
  })
  await seedUserPreferences(serviceWorker, {
    siteAnnouncementNotifications: {
      enabled: false,
      notificationEnabled: false,
    },
  })
  await seedStoredAccounts(
    serviceWorker,
    ["a", "b"].map((id, index) =>
      createStoredAccount({
        id,
        site_name: `Account ${id}`,
        site_url: origin,
        site_type: SITE_TYPES.LAOZHANG,
        account_info: { id: String(index + 1) },
      }),
    ),
  )
  await seedSiteAnnouncementsStore(
    serviceWorker,
    Object.fromEntries(
      ["a", "b"].map((id) => [
        accountKey(id),
        {
          siteKey: accountKey(id),
          siteName: `Account ${id}`,
          siteType: SITE_TYPES.LAOZHANG,
          baseUrl: origin,
          accountId: id,
          sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Account,
          status: SITE_ANNOUNCEMENT_STATUS.Success,
          lastSuccessAt: now - 60000,
          records: [],
        },
      ]),
    ),
  )
  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  await page
    .getByRole("button", { name: "Check now", exact: true })
    .first()
    .click()
  await expect(
    page.getByRole("heading", { name: "Model available", exact: true }),
  ).toHaveCount(2)
  expect(publicRequests).toBe(1)
  expect(pages.sort()).toEqual(["1:1", "1:2", "2:1", "2:2"])
  const store = await readSiteAnnouncementsStore(serviceWorker)
  const message = store!.sites[accountKey("a")]!.records.find(
    (record) => record.upstreamId === "11",
  )!
  expect(message.read).toBe(false)
  expect(
    store!.sites[accountKey("b")]!.records.find(
      (record) => record.upstreamId === "11",
    )?.read,
  ).toBe(true)
  // Selecting the site retains records from both account sources and the public source.
  await page.getByRole("combobox", { name: "Site", exact: true }).click()
  const option = page.getByRole("option").filter({ hasText: /Account/ })
  await expect(option).toHaveCount(1)
  await option.click()
  await expect(
    page.getByRole("heading", { name: "Model available", exact: true }),
  ).toHaveCount(2)
  await expect(
    page.getByRole("heading", { name: "Shared public notice", exact: true }),
  ).toBeVisible()
  // Expansion uses the available action projected by the background source.
  const messageHeader = page
    .getByRole("button")
    .filter({
      has: page.getByRole("heading", { name: "Model available", exact: true }),
    })
    .filter({ hasText: "Account a" })
  await expect(messageHeader).toHaveCount(1)
  await messageHeader.click()
  await expect.poll(() => readUsers).toEqual(["1"])
  await expect
    .poll(
      async () =>
        (await readSiteAnnouncementsStore(serviceWorker))!.sites[
          accountKey("a")
        ]!.records.find((record) => record.upstreamId === "11")?.read,
    )
    .toBe(true)
})

test("polls site announcements through the MV3 alarm scheduler and stores fetched records", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  let noticeRequests = 0

  await context.route(`${POLLING_SITE_URL}/api/notice`, async (route) => {
    noticeRequests += 1
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        message: "ok",
        data: POLLING_NOTICE_TEXT,
      }),
    })
  })

  await seedPollingAnnouncementScenario(serviceWorker)

  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  const statusResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
    data?: unknown[]
    error?: string
  }>(page, SiteAnnouncementsMessageTypes.GetStatus)
  expect(statusResponse).toMatchObject({ success: true })
  const settingsResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
    data?: unknown
    error?: string
  }>(page, SiteAnnouncementsMessageTypes.UpdatePreferences, {
    settings: {
      enabled: true,
      notificationEnabled: false,
      intervalMinutes: POLLING_INTERVAL_MINUTES,
    },
  })
  expect(settingsResponse).toMatchObject({ success: true })
  const activeServiceWorker = await getServiceWorker(context)

  await expect
    .poll(() => getSiteAnnouncementAlarm(activeServiceWorker), {
      message: "site announcement scheduler should reconcile an enabled alarm",
    })
    .toMatchObject({
      name: SITE_ANNOUNCEMENTS_ALARM_NAME,
      periodInMinutes: POLLING_INTERVAL_MINUTES,
    })

  await scheduleSiteAnnouncementAlarmSoon(activeServiceWorker)

  await expect
    .poll(
      async () => {
        const store = await readSiteAnnouncementsStore(activeServiceWorker)
        return store?.sites[POLLING_SITE_KEY]?.records[0]
      },
      {
        message: "site announcement alarm should fetch and persist records",
        timeout: 15_000,
      },
    )
    .toMatchObject({
      siteName: POLLING_SITE_NAME,
      siteType: SITE_TYPES.NEW_API,
      baseUrl: POLLING_SITE_URL,
      accountId: POLLING_ACCOUNT_ID,
      sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Site,
      content: POLLING_NOTICE_TEXT,
      read: true,
    })
  expect(noticeRequests).toBeGreaterThanOrEqual(1)

  await page.reload()
  await waitForExtensionRoot(page)

  await expect(
    page.getByRole("heading", { name: "Background polling notice" }),
  ).toBeVisible()
  await expect(page.getByText(POLLING_SITE_NAME)).toBeVisible()
  await expect(page.getByText("1 result")).toBeVisible()
})

test("reconciles, filters, and clears site announcement MV3 alarms", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const unrelatedAlarmName = "siteAnnouncementsUnrelatedE2E"
  let noticeRequests = 0

  await context.route(`${POLLING_SITE_URL}/api/notice`, async (route) => {
    noticeRequests += 1
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        message: "ok",
        data: "Unrelated alarms must not fetch this notice.",
      }),
    })
  })

  await seedPollingAnnouncementScenario(serviceWorker)

  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  const settingsResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
  }>(page, SiteAnnouncementsMessageTypes.UpdatePreferences, {
    settings: {
      enabled: true,
      notificationEnabled: false,
      intervalMinutes: POLLING_INTERVAL_MINUTES,
    },
  })
  expect(settingsResponse).toMatchObject({ success: true })

  const statusResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
  }>(page, SiteAnnouncementsMessageTypes.GetStatus)
  expect(statusResponse).toMatchObject({ success: true })

  await expect
    .poll(() => getSiteAnnouncementAlarm(serviceWorker), {
      message:
        "enabled polling should restore a missing site announcement alarm",
    })
    .toMatchObject({
      name: SITE_ANNOUNCEMENTS_ALARM_NAME,
      periodInMinutes: POLLING_INTERVAL_MINUTES,
    })

  await clearSiteAnnouncementAlarm(serviceWorker)
  await expect
    .poll(() => getSiteAnnouncementAlarm(serviceWorker), {
      message: "test setup should remove the real alarm before reconciliation",
    })
    .toBeNull()

  const reconcileResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
  }>(page, SiteAnnouncementsMessageTypes.GetStatus)
  expect(reconcileResponse).toMatchObject({ success: true })
  await expect
    .poll(() => getSiteAnnouncementAlarm(serviceWorker), {
      message: "status queries should recreate a missing persisted alarm",
    })
    .toMatchObject({
      name: SITE_ANNOUNCEMENTS_ALARM_NAME,
      periodInMinutes: POLLING_INTERVAL_MINUTES,
    })

  await scheduleAlarmSoon(serviceWorker, unrelatedAlarmName)
  await expect
    .poll(() => getAlarm(serviceWorker, unrelatedAlarmName), {
      message: "test setup should create the unrelated one-shot alarm",
    })
    .toMatchObject({
      name: unrelatedAlarmName,
    })
  await expect
    .poll(() => getAlarm(serviceWorker, unrelatedAlarmName), {
      message: "the unrelated one-shot alarm should fire and disappear",
      timeout: 15_000,
    })
    .toBeNull()

  expect(noticeRequests).toBe(0)
  await expect
    .poll(async () => {
      const store = await readSiteAnnouncementsStore(serviceWorker)
      return store?.sites[POLLING_SITE_KEY]?.records.length ?? 0
    })
    .toBe(0)

  const disableResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
  }>(page, SiteAnnouncementsMessageTypes.UpdatePreferences, {
    settings: {
      enabled: false,
      notificationEnabled: false,
      intervalMinutes: POLLING_INTERVAL_MINUTES,
    },
  })
  expect(disableResponse).toMatchObject({ success: true })
  await expect
    .poll(() => getSiteAnnouncementAlarm(serviceWorker), {
      message: "disabling polling should clear the real MV3 alarm",
    })
    .toBeNull()
})

test("preserves matching site announcement alarms across repeated reconciliations", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)

  await seedPollingAnnouncementScenario(serviceWorker)

  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  const settingsResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
  }>(page, SiteAnnouncementsMessageTypes.UpdatePreferences, {
    settings: {
      enabled: true,
      notificationEnabled: false,
      intervalMinutes: POLLING_INTERVAL_MINUTES,
    },
  })
  expect(settingsResponse).toMatchObject({ success: true })

  await expect
    .poll(() => getSiteAnnouncementAlarm(serviceWorker), {
      message: "enabled polling should schedule the site announcement alarm",
    })
    .toMatchObject({
      name: SITE_ANNOUNCEMENTS_ALARM_NAME,
      periodInMinutes: POLLING_INTERVAL_MINUTES,
    })

  const initialAlarm = await getSiteAnnouncementAlarm(serviceWorker)
  expect(initialAlarm?.scheduledTime).toBeTruthy()

  const statusResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
  }>(page, SiteAnnouncementsMessageTypes.GetStatus)
  expect(statusResponse).toMatchObject({ success: true })

  await expect
    .poll(() => getSiteAnnouncementAlarm(serviceWorker), {
      message: "status reconciliation should preserve the matching alarm",
    })
    .toMatchObject({
      name: SITE_ANNOUNCEMENTS_ALARM_NAME,
      scheduledTime: initialAlarm?.scheduledTime,
      periodInMinutes: POLLING_INTERVAL_MINUTES,
    })

  const repeatedSettingsResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
  }>(page, SiteAnnouncementsMessageTypes.UpdatePreferences, {
    settings: {
      enabled: true,
      notificationEnabled: false,
      intervalMinutes: POLLING_INTERVAL_MINUTES,
    },
  })
  expect(repeatedSettingsResponse).toMatchObject({ success: true })

  await expect
    .poll(() => getSiteAnnouncementAlarm(serviceWorker), {
      message: "saving unchanged settings should not drift the alarm schedule",
    })
    .toMatchObject({
      name: SITE_ANNOUNCEMENTS_ALARM_NAME,
      scheduledTime: initialAlarm?.scheduledTime,
      periodInMinutes: POLLING_INTERVAL_MINUTES,
    })
})

test("skips early site announcement alarms while persisted cooldown is active", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const lastCheckedAt = Date.now()
  let noticeRequests = 0

  await context.route(`${POLLING_SITE_URL}/api/notice`, async (route) => {
    noticeRequests += 1
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        message: "ok",
        data: "Early alarms should not bypass persisted cooldown.",
      }),
    })
  })

  await seedPollingAnnouncementScenario(serviceWorker)
  await seedSiteAnnouncementsStore(serviceWorker, {
    [POLLING_SITE_KEY]: {
      siteKey: POLLING_SITE_KEY,
      siteName: POLLING_SITE_NAME,
      siteType: SITE_TYPES.NEW_API,
      baseUrl: POLLING_SITE_URL,
      accountId: POLLING_ACCOUNT_ID,
      sourceScope: ANNOUNCEMENT_SOURCE_SCOPES.Site,
      status: SITE_ANNOUNCEMENT_STATUS.Success,
      lastCheckedAt,
      lastSuccessAt: lastCheckedAt,
      records: [],
    },
  })

  await page.goto(SITE_ANNOUNCEMENTS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  const settingsResponse = await sendTypedRuntimeMessageFromPage<{
    success: boolean
  }>(page, SiteAnnouncementsMessageTypes.UpdatePreferences, {
    settings: {
      enabled: true,
      notificationEnabled: false,
      intervalMinutes: POLLING_INTERVAL_MINUTES,
    },
  })
  expect(settingsResponse).toMatchObject({ success: true })

  await expect
    .poll(() => getSiteAnnouncementAlarm(serviceWorker), {
      message: "cooldown-aware reconciliation should keep a periodic alarm",
    })
    .toMatchObject({
      name: SITE_ANNOUNCEMENTS_ALARM_NAME,
      periodInMinutes: POLLING_INTERVAL_MINUTES,
    })

  await scheduleSiteAnnouncementAlarmSoon(serviceWorker)

  await expect
    .poll(() => getSiteAnnouncementAlarm(serviceWorker), {
      message:
        "an early alarm should fire, skip fetching, and restore the periodic schedule",
      timeout: 15_000,
    })
    .toMatchObject({
      name: SITE_ANNOUNCEMENTS_ALARM_NAME,
      periodInMinutes: POLLING_INTERVAL_MINUTES,
    })

  expect(noticeRequests).toBe(0)
  await expect
    .poll(async () => {
      const store = await readSiteAnnouncementsStore(serviceWorker)
      return store?.sites[POLLING_SITE_KEY]
    })
    .toMatchObject({
      lastCheckedAt,
      records: [],
    })
})
