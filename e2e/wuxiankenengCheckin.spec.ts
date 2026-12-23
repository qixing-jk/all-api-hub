import type { Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageRawValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import {
  captureVisualViews,
  lightAndDarkViews,
} from "~~/e2e/utils/visualCapture"

const origin = "https://api.wuxiankeneng.top"
const endpoint = "/api/v1/user/daily-checkin"
const id = "wxk"
const beforeMidnight = Date.parse("2026-12-17T23:59:59+08:00")
const lateDispatch = Date.parse("2026-12-18T00:00:00.500+08:00")
const afterMidnight = Date.parse("2026-12-18T00:00:01+08:00")
type MidnightReadback = "available" | "claimed" | "completed" | "missed"

// Detection in the options page and execution in the worker share one timeline.
async function setCampaignTime(
  page: Page,
  timestamp: number,
  delayPost = false,
) {
  await page.clock.setFixedTime(timestamp)
  const worker = await getServiceWorker(page.context())
  await worker.evaluate(
    ({ timestamp, postUrl, dispatchAt }) => {
      let time = timestamp
      // Only POST uses the bare endpoint. Advance while the transport prepares
      // its URL, before onDispatch. A route handler would already be too late.
      if (postUrl) {
        globalThis.URL = new Proxy(URL, {
          construct(target, args) {
            const url = Reflect.construct(target, args) as URL
            if (url.href === postUrl) {
              time = dispatchAt
              globalThis.URL = target
            }
            return url
          },
        })
      }
      Date.now = () => time
      // Batch history uses new Date(), while account observations use Date.now().
      globalThis.Date = new Proxy(Date, {
        construct: (target, args) =>
          Reflect.construct(target, args.length ? args : [time]),
      })
    },
    {
      timestamp,
      postUrl: delayPost ? origin + endpoint : undefined,
      dispatchAt: lateDispatch,
    },
  )
}

// Public DailyCheckinView-88b3cd27.js contract. Intercept the entire origin,
// including unrelated probes, before the saved account can make requests.
async function prepareCampaign(
  page: Page,
  extensionId: string,
  {
    language = "en",
    globalEnabled = false,
    loseReceipt = false,
  }: { language?: string; globalEnabled?: boolean; loseReceipt?: boolean } = {},
) {
  const context = page.context()
  const calls: string[] = []
  let claimed = false
  const campaign: {
    end?: "missed" | "completed"
    midnightReadback?: MidnightReadback
    delayPost?: boolean
    sameDayDuplicate?: boolean
  } = {}
  await stubLlmMetadataIndex(context)
  await context.route(`${origin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.pathname !== endpoint)
      return route.fulfill({ status: 404, body: "404 page not found" })
    calls.push(request.method())
    expect(request.headers().authorization?.startsWith("Bearer ")).toBe(true)
    if (request.method() === "POST") {
      expect(request.postDataJSON()).toEqual({})
      if (campaign.sameDayDuplicate) {
        claimed = true
        return route.fulfill({ json: { state: "claimed", credited: false } })
      }
      if (campaign.midnightReadback) {
        expect(await worker.evaluate(() => Date.now())).toBe(
          campaign.delayPost ? lateDispatch : beforeMidnight,
        )
        await setCampaignTime(page, afterMidnight)
        if (
          campaign.midnightReadback === "completed" ||
          campaign.midnightReadback === "missed"
        ) {
          campaign.end = campaign.midnightReadback
          return route.abort("failed")
        }
        claimed = campaign.midnightReadback === "claimed"
        return route.fulfill({ json: { state: "claimed", credited: false } })
      }
      claimed = true
      if (loseReceipt) {
        campaign.end = "completed"
        return route.abort("failed")
      }
    } else {
      expect(url.searchParams.get("timezone")).toBeTruthy()
    }
    const data = {
      state: campaign.end ?? (claimed ? "claimed" : "available"),
      days_claimed:
        campaign.end === "completed"
          ? 7
          : loseReceipt || campaign.midnightReadback === "completed"
            ? 6
            : claimed
              ? 2
              : 1,
      amount_cents: claimed ? 37 : 50,
      credited: request.method() === "POST",
      reward_day: new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Shanghai",
      }).format(
        campaign.midnightReadback
          ? calls.includes("POST")
            ? afterMidnight
            : beforeMidnight
          : new Date(),
      ),
    }
    // The native interceptor also passes through responses without an envelope.
    return route.fulfill({
      json:
        campaign.end === "missed"
          ? data
          : { code: 0, message: "success", data },
    })
  })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: { globalEnabled, pretriggerDailyOnUiOpen: false },
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id,
      site_url: origin,
      site_name: "无限可能",
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: "automatic" },
        methodKnowledge: { methods: {} },
      },
    }),
  ])
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      message.location().url.startsWith(origin) &&
      message.text().includes("status of 404"),
  })
  await forceExtensionLanguage(page, language)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  await waitForExtensionRoot(page)
  return { calls, campaign, worker }
}

async function openAccountEditor(page: Page) {
  const row = page.getByTestId(getAccountManagementListItemTestId(id))
  await row.hover()
  await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  return dialog
}

async function openLocalizedPage(page: Page, language: string) {
  const localized = await page.context().newPage()
  await forceExtensionLanguage(localized, language)
  await localized.setViewportSize({ width: 1280, height: 900 })
  await localized.emulateMedia({ reducedMotion: "reduce" })
  await localized.goto(page.url())
  await waitForExtensionRoot(localized)
  return localized
}

test("Wuxiankeneng keeps a saved campaign end in the current UI language", async ({
  extensionId,
  extensionDir,
  page,
}) => {
  const { calls, campaign, worker } = await prepareCampaign(page, extensionId, {
    language: "zh-CN",
    globalEnabled: true,
  })
  campaign.end = "completed"
  const dialog = await openAccountEditor(page)
  await dialog.locator("#account-check-in-redetect").click()
  await expect(
    dialog.getByRole("status", { name: "已领完 7 天的签到奖励。" }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: dialog.getByRole("status", { name: "已领完 7 天的签到奖励。" }),
    captureTarget: dialog,
    id: "wxk-saved-zh",
    extensionDir,
  })
  await dialog.getByRole("button", { name: "保存更改", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(
      async () =>
        (await readStoredAccounts(worker))[0]?.checkIn.selection.methodId,
    )
    .toBe("wuxiankeneng:daily-checkin")
  const english = await openLocalizedPage(page, "en")
  const reopened = await openAccountEditor(english)
  const note = reopened.locator("#check-in-method-status")
  await expect(note).toBeVisible()
  await captureVisualViews({
    page: english,
    ready: note,
    captureTarget: reopened,
    id: "wxk-reopen-en",
    extensionDir,
  })
  await expect(note).toContainText("All 7 daily rewards have been claimed.")
  const japanese = await openLocalizedPage(page, "ja")
  const japaneseDialog = await openAccountEditor(japanese)
  await expect(
    japaneseDialog.locator("#account-check-in-method"),
  ).toContainText("無限可能")
  await expect(japaneseDialog.locator("#check-in-method-status")).toContainText(
    "7日分",
  )
  await captureVisualViews({
    page: japanese,
    ready: japaneseDialog.locator("#check-in-method-status"),
    captureTarget: japaneseDialog,
    id: "wxk-ja",
    extensionDir,
  })
  await japanese.close()
  await reopened.getByRole("button", { name: "Cancel", exact: true }).click()
  await english.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  await english.getByRole("button", { name: "Run now", exact: true }).click()
  const result = english.getByRole("row").filter({ hasText: "无限可能" })
  await expect(result).toContainText("Not executed")
  await captureVisualViews({
    page: english,
    ready: result,
    captureTarget: result,
    id: "wxk-skip",
    extensionDir,
  })
  await expect(result).toContainText("All 7 daily rewards have been claimed.")
  await english.getByRole("tab", { name: /Account readiness/ }).click()
  await expect(result).toBeVisible()
  await captureVisualViews({
    page: english,
    ready: result,
    captureTarget: result,
    id: "wxk-readiness",
    extensionDir,
  })
  expect(calls).toEqual(["GET"])
  await expect(result).toContainText("All 7 daily rewards have been claimed.")
  await english.close()
})

test("Wuxiankeneng reports an undated same-day duplicate", async ({
  extensionId,
  extensionDir,
  page,
}) => {
  const { calls, campaign } = await prepareCampaign(page, extensionId)
  campaign.sameDayDuplicate = true
  await setCampaignTime(page, afterMidnight)
  const result = await detectAndRunCampaign(page)
  await expect(result).toContainText("Already checked in")
  await captureVisualViews({
    page,
    ready: result,
    captureTarget: result,
    id: "wxk-same-day-duplicate",
    extensionDir,
  })
  expect(calls).toEqual(["GET", "GET", "POST"])
  await expect(result).toContainText(
    "Attempted on 2026-12-18. The site reported an existing check-in.",
  )
  await expect(result.locator("details")).toHaveCount(0)
})

for (const [readback, message, delayPost = false] of [
  [
    "available",
    "Attempted on 2026-12-17. The site reported an existing check-in.",
  ],
  [
    "claimed",
    "Attempted on 2026-12-18. The site reported an existing check-in.",
    true,
  ],
  [
    "completed",
    "All 7 daily rewards have been claimed. Today's check-in could not be confirmed.",
    true,
  ],
  [
    "missed",
    "A missed day ended this check-in campaign. Today's check-in could not be confirmed.",
    true,
  ],
  [
    "completed",
    "All 7 daily rewards have been claimed. The check-in for 2026-12-17 could not be confirmed.",
  ],
  [
    "missed",
    "A missed day ended this check-in campaign. The check-in for 2026-12-17 could not be confirmed.",
  ],
] as const) {
  test(`Wuxiankeneng reads ${readback} after Beijing midnight with POST ${delayPost ? "after" : "before"} midnight`, async ({
    extensionId,
    extensionDir,
    page,
  }) => {
    const { calls, campaign, worker } = await prepareCampaign(page, extensionId)
    campaign.midnightReadback = readback
    campaign.delayPost = delayPost
    await setCampaignTime(page, beforeMidnight, delayPost)
    const result = await detectAndRunCampaign(page)
    const duplicate = readback === "available" || readback === "claimed"
    await expect(result).toContainText(
      duplicate ? "Already checked in" : "Pending confirmation",
    )
    await captureVisualViews({
      page,
      ready: result,
      captureTarget: result,
      beforeCapture: () =>
        expect(
          page.getByText(
            "Some check-ins are pending confirmation. See the results for details.",
            { exact: true },
          ),
        ).toBeHidden(),
      id: (delayPost ? "wxk-late-post-" : "wxk-midnight-") + readback,
      extensionDir,
    })
    expect(calls).toEqual(["GET", "GET", "POST", "GET"])
    await expect(result).toContainText(message)
    await expect(
      result.getByRole("button", { name: "Retry", exact: true }),
    ).toHaveCount(0)
    await expect(result.locator("details")).toHaveCount(0)
    const raw = await getPlasmoStorageRawValue<string>(
      worker,
      AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
    )
    const history = JSON.parse(raw) as AutoCheckinStatus
    expect(history.lastRunAt).toBe(new Date(afterMidnight).toISOString())
    expect(history.perAccount?.[id]).toMatchObject({
      siteDay: delayPost ? "2026-12-18" : "2026-12-17",
      resetTimeZone: "Asia/Shanghai",
      timestamp: afterMidnight,
    })
    expect(history.pendingRetry).toBeFalsy()
    const status = (await readStoredAccounts(worker))[0]?.checkIn
      .methodKnowledge.methods["wuxiankeneng:daily-checkin"]?.status
    expect(status).toMatchObject({ evidence: { observedAt: afterMidnight } })
    if (duplicate) {
      expect(status).toMatchObject({
        today: readback === "claimed" ? "checked" : "not_checked",
      })
    } else {
      await expect(
        result.getByRole("button", { name: "Check on site", exact: true }),
      ).toBeVisible()
      expect(status).toMatchObject({
        availability: "disabled",
        campaignEnd: readback,
      })
      expect(status).not.toHaveProperty("today")
    }
  })
}

async function detectAndRunCampaign(page: Page) {
  const dialog = await openAccountEditor(page)
  await dialog.locator("#account-check-in-redetect").click()
  await expect(dialog.locator("#account-check-in-method")).toContainText(
    "Wuxiankeneng daily check-in",
  )
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  await page.getByRole("button", { name: "Run now", exact: true }).click()
  return page.getByRole("row").filter({ hasText: "无限可能" })
}

test("Wuxiankeneng reports a lost final receipt without retrying", async ({
  extensionId,
  extensionDir,
  page,
}) => {
  const { calls, worker } = await prepareCampaign(page, extensionId, {
    loseReceipt: true,
  })
  const result = await detectAndRunCampaign(page)
  await expect(result).toBeVisible()
  await captureVisualViews({
    page,
    ready: result,
    captureTarget: result,
    id: "wxk-uncertain",
    extensionDir,
  })
  expect(calls).toEqual(["GET", "GET", "POST", "GET"])
  await expect(result).toContainText("Pending confirmation")
  await expect(result).toContainText("All 7 daily rewards have been claimed.")
  await expect(result).toContainText("Today's check-in could not be confirmed.")
  await expect(
    result.getByRole("button", { name: "Retry", exact: true }),
  ).toHaveCount(0)
  await expect(result.locator("details")).toHaveCount(0)
  const saved = (await readStoredAccounts(worker))[0]?.checkIn
  expect(saved?.automaticExecutionEnabled).toBe(true)
  const status =
    saved?.methodKnowledge.methods["wuxiankeneng:daily-checkin"]?.status
  expect(status).toMatchObject({
    availability: "disabled",
    campaignEnd: "completed",
  })
  expect(status).not.toHaveProperty("today")
  expect(status).not.toHaveProperty("availabilityMessage")
})

test("Wuxiankeneng discovers and runs the seven-day check-in", async ({
  extensionId,
  extensionDir,
  page,
}) => {
  const { calls, campaign, worker } = await prepareCampaign(page, extensionId)
  const row = page.getByTestId(getAccountManagementListItemTestId(id))
  const dialog = await openAccountEditor(page)
  const detect = dialog.getByRole("button", {
    name: "Detect method",
    exact: true,
  })
  await detect.click()
  await expect(detect).toBeEnabled()
  const method = dialog.locator("#account-check-in-method")
  await expect(method).toContainText(
    "Automatic selection: Wuxiankeneng daily check-in",
  )
  await expect(
    dialog.getByText(/The first check-in starts a 7-day campaign/),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: method,
    captureTarget: dialog,
    id: "wxk-detection",
    extensionDir,
  })
  await expect(dialog.locator("#check-in-method-helper")).toContainText(
    "once per account",
  )
  expect(calls).toEqual(["GET"])
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(async () => (await readStoredAccounts(worker))[0]?.checkIn.selection)
    .toEqual({ mode: "automatic", methodId: "wuxiankeneng:daily-checkin" })
  await openAccountEditor(page)
  await expect(method).toContainText(
    "Automatic selection: Wuxiankeneng daily check-in",
  )
  await method.click()
  await page
    .getByRole("option", { name: "Wuxiankeneng daily check-in", exact: true })
    .click()
  await expect(method).toHaveText("Wuxiankeneng daily check-in")
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  const run = page.getByRole("button", { name: "Run now", exact: true })
  await run.click()
  const result = page.getByRole("row").filter({ hasText: "无限可能" })
  await expect(result).toContainText("+0.37", { timeout: 15000 })
  await result.locator("summary").filter({ hasText: "Award details" }).click()
  expect(calls.filter((method) => method === "POST")).toHaveLength(1)
  await captureVisualViews({
    page,
    ready: result,
    captureTarget: result,
    beforeCapture: () =>
      expect(
        page.getByText("Auto check-in completed.", { exact: true }),
      ).toBeHidden(),
    id: "wxk-grant",
    views: lightAndDarkViews(1280, 900),
    extensionDir,
  })
  await expect(result).toContainText("Cannot be withdrawn")
  await expect(result).toContainText("+0.37 CNY credit")
  await expect(result.locator("details").first()).toContainText(
    "0.37 Wuxiankeneng credit (CNY)",
  )
  await result.locator("summary").filter({ hasText: "Award details" }).click()
  const german = await openLocalizedPage(page, "de")
  const savedGrant = german.getByRole("row").filter({ hasText: "无限可能" })
  await expect(savedGrant).toContainText("+0,37")
  await savedGrant.locator("summary").first().click()
  await captureVisualViews({
    page: german,
    ready: savedGrant,
    captureTarget: savedGrant,
    id: "wxk-de",
    views: [
      { id: "desktop", width: 1280, height: 900, theme: "light" },
      { id: "wide", width: 1600, height: 900, theme: "light" },
    ],
    extensionDir,
  })
  await expect(savedGrant).toContainText("+0,37 CNY-Guthaben")
  await expect(savedGrant.locator("details").first()).toContainText(
    "0.37 Wuxiankeneng-Guthaben (CNY)",
  )
  await german.close()
  await run.click()
  await expect(result).toContainText("Already checked today")
  expect(calls.filter((method) => method === "POST")).toHaveLength(1)
  await captureVisualViews({
    page,
    ready: result,
    captureTarget: result,
    id: "wxk-repeat",
    extensionDir,
  })

  await expect(result).toContainText("+0.37 CNY credit")
  await page.evaluate(() => {
    location.hash = "account"
  })
  await openAccountEditor(page)
  const before = calls.length
  await detect.click()
  await expect(detect).toBeEnabled()
  expect(calls.slice(before)).toEqual(["GET"])
  await expect(method).toContainText(
    "Automatic selection: Wuxiankeneng daily check-in",
  )
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(
      async () =>
        (await readStoredAccounts(worker))[0]?.checkIn.methodKnowledge.methods[
          "wuxiankeneng:daily-checkin"
        ]?.status,
    )
    .toMatchObject({ outcome: "known", today: "checked" })
  await captureVisualViews({
    page,
    ready: row,
    captureTarget: row,
    id: "wxk-readback",
    extensionDir,
  })
  // Replay each terminal status as a new detection, without saving either draft.
  for (const [state, message] of [
    ["completed", "All 7 daily rewards have been claimed."],
    ["missed", "A missed day ended this check-in campaign."],
  ] as const) {
    campaign.end = state
    await openAccountEditor(page)
    const start = calls.length
    await detect.click()
    await expect(dialog.getByRole("status", { name: message })).toBeVisible()
    await expect(
      dialog.locator("#account-check-in-automatic-execution"),
    ).toBeChecked()
    await expect(
      dialog.getByText(/will resume when the site enables check-in/),
    ).toHaveCount(0)
    expect(calls.slice(start)).toEqual(["GET"])
    await captureVisualViews({
      page,
      ready: method,
      captureTarget: dialog,
      beforeCapture: () =>
        expect(
          page.getByText("Account updated successfully", { exact: true }),
        ).toBeHidden(),
      id: "wxk-" + state,
      assertView: async () => {
        // Reflowing the scrollable form can move this section below the fold.
        await detect.evaluate((button) =>
          button.scrollIntoView({ block: "center", inline: "nearest" }),
        )
        // The transparent positioner can extend into the scrollbar gutter.
        const panel = dialog.getByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog,
        )
        await expect(panel).toBeInViewport({ ratio: 0.99 })
        expect(
          await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1)
        for (const control of [
          method,
          detect,
          dialog.getByRole("status", { name: message }),
          dialog.locator("#account-check-in-automatic-execution"),
          dialog.getByRole("button", { name: "Save Changes", exact: true }),
        ]) {
          await expect(control).toBeInViewport({ ratio: 1 })
        }
      },
      views: [
        ...lightAndDarkViews(1280, 900),
        { id: "narrow", width: 375, height: 812, theme: "light" },
      ],
      extensionDir,
    })
    await expect(dialog.getByText(message, { exact: true })).toHaveCount(1)
    await expect(dialog).toContainText(
      "This campaign has ended. Automatic check-in will not run for this account.",
    )
    await expect(dialog.locator("#check-in-method-helper")).toHaveCount(0)
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
    await expect(dialog).toBeHidden()
  }
})
