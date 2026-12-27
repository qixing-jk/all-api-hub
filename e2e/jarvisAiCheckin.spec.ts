import type { BrowserContext, Locator, Page } from "@playwright/test"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedAutoCheckinStatus,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageRawValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

/** Keep translated words intact and clear of the sticky actions column. */
function measureLocalizedLayout(result: Locator) {
  return result.evaluate((tr) => {
    const table = tr.closest("table")!
    const badge = tr.querySelector("td:nth-child(2) span")!
    const header = table.querySelector("th:last-child")!
    const actions = tr.lastElementChild!.getBoundingClientRect()
    const time = tr.querySelector("time")!.getBoundingClientRect()
    const message = tr
      .querySelector("td:nth-child(3) p")!
      .getBoundingClientRect()
    const bounds = badge.getBoundingClientRect()
    // Multi-word labels may wrap between words, never within one.
    const splitsWord = (element: Element) => {
      const text = element.lastChild!
      const range = document.createRange()
      return Array.from(text.textContent!.matchAll(/\S+/g)).some((match) => {
        range.setStart(text, match.index)
        range.setEnd(text, match.index + match[0].length)
        return range.getClientRects().length > 1
      })
    }
    return {
      timeRight: time.right,
      actionsLeft: actions.left,
      badgeRight: bounds.right,
      messageLeft: message.left,
      width: innerWidth,
      splitStatus: splitsWord(badge),
      splitActions: splitsWord(header),
      badgeHeight: bounds.height,
      headerOverflow: header.scrollWidth > header.clientWidth,
      obscured:
        Math.max(bounds.right, time.right) > actions.left ||
        (time.width > 0 && bounds.right > message.left),
    }
  })
}

async function checkLocalizedLayout(result: Locator, language: string) {
  const layout = await measureLocalizedLayout(result)
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    console.info(JSON.stringify({ language, ...layout }))
  expect.soft(layout, language + " " + layout.width).toMatchObject({
    splitStatus: false,
    splitActions: false,
    headerOverflow: false,
    obscured: false,
  })
}

async function checkReadinessLayout(row: Locator, language: string) {
  const layout = await row.evaluate((tr) => {
    const cell = tr.querySelector("td:nth-child(2)")!
    const badge = cell.querySelector("span")!
    const text = document.createRange()
    text.selectNodeContents(badge)
    const table = tr.closest("table")!
    return {
      width: innerWidth,
      column: cell.getBoundingClientRect().width,
      badge: badge.textContent,
      lines: text.getClientRects().length,
      header: table.querySelector("th:nth-child(3)")!.textContent,
      overflow: table.scrollWidth - table.parentElement!.clientWidth,
    }
  })
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    console.info(JSON.stringify({ language, ...layout }))
  expect.soft(layout.lines, language).toBe(1)
  expect.soft(layout.overflow, language).toBeLessThanOrEqual(0)
}

const SCENARIOS = {
  Discovery: "discovery",
  Ordinary: "ordinary",
  Capped: "capped",
  Already: "already",
  Banned: "banned",
  Lost: "lost",
  Offline: "offline",
  Invalid: "invalid",
  OriginRejected: "origin-rejected",
} as const
type Scenario = (typeof SCENARIOS)[keyof typeof SCENARIOS]

const origin = "https://jarvisai.to"
const statusRequest = "GET /perks/api/status"
const claimRequest = "POST /perks/api/checkin"

// Controlled native /perks/ fixtures. No deployment traffic or real credits.
async function mockPerks(context: BrowserContext, scenario: Scenario) {
  const calls: string[] = []
  let checked = scenario === SCENARIOS.Already
  await context.route(origin + "/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (
      scenario === SCENARIOS.Offline &&
      checked &&
      !path.startsWith("/perks/api/")
    )
      return route.abort("internetdisconnected")
    if (path.startsWith("/perks/api/")) {
      calls.push(request.method() + " " + path)
      expect(request.headers().authorization).toBe("Bearer e2e-token")
    }
    if (path === "/perks/api/status") {
      if (scenario === SCENARIOS.Offline && checked)
        return route.abort("internetdisconnected")
      return route.fulfill({
        json: {
          user: { id: 1, banned: scenario === SCENARIOS.Banned },
          checkin: {
            done: scenario === SCENARIOS.Invalid ? "false" : checked,
            today: formatLocalDayKey(new Date()).replaceAll("-", ""),
            amount: 340,
            streak: 2,
          },
        },
      })
    }
    if (path === "/perks/api/checkin" && request.method() === "POST") {
      expect(request.postData()).toBeNull()
      if (
        scenario === SCENARIOS.OriginRejected ||
        (await request.headerValue("origin")) !== origin
      )
        return route.fulfill({ status: 403, json: { error: "bad origin" } })
      checked = true
      if (scenario === SCENARIOS.Lost) return route.abort("failed")
      return route.fulfill({
        json:
          scenario === SCENARIOS.Ordinary || scenario === SCENARIOS.Offline
            ? { amount: 340, streak: 3 }
            : {
                amount: scenario === SCENARIOS.Capped ? 0 : 17.25,
                full: 340,
                capped: true,
                streak: 3,
              },
      })
    }
    if (request.isNavigationRequest())
      return route.fulfill({
        contentType: "text/html",
        body: "<main>JarvisAI</main>",
      })
    return route.fulfill({ status: 404, body: "404 page not found" })
  })

  return { calls, isChecked: () => checked }
}

for (const scenario of Object.values(SCENARIOS)) {
  test(`JarvisAI daily check-in ${scenario}`, async ({
    context,
    extensionId,
    extensionDir,
    page,
  }) => {
    await stubLlmMetadataIndex(context)
    const worker = await getServiceWorker(context)
    const id = "jarvis-fixture"
    const { calls, isChecked } = await mockPerks(context, scenario)
    const methodId = AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn
    // Keep scheduling enabled for the banned-account UI, but prevent a
    // random daily run from probing status between detection and reopen.
    if (scenario === SCENARIOS.Banned) {
      await seedAutoCheckinStatus(worker, {
        lastDailyRunDay: formatLocalDayKey(new Date()),
      })
    }
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id,
        site_name: "Jarvis fixture",
        site_url: origin,
        site_type: SITE_TYPES.SUB2API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection:
            scenario === SCENARIOS.Discovery
              ? { mode: CHECK_IN_SELECTION_MODES.Automatic }
              : { mode: CHECK_IN_SELECTION_MODES.Manual, methodId },
        },
      }),
    ])
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        globalEnabled: scenario === SCENARIOS.Banned,
        pretriggerDailyOnUiOpen: false,
        notifyUiOnCompletion: true,
      },
    })
    installExtensionPageGuards(page, {
      ignoreConsoleError: (message) =>
        message.location().url.startsWith(origin + "/") &&
        message.text().includes("404"),
    })
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1280, height: 900 })
    const options = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#`
    const openLocalizedPage = async (language: string, route: string) => {
      const localized = await context.newPage()
      await forceExtensionLanguage(localized, language)
      await localized.emulateMedia({ reducedMotion: "reduce" })
      await localized.setViewportSize({ width: 1280, height: 900 })
      await localized.goto(options + route)
      await waitForExtensionRoot(localized)
      await expect(localized.locator("html")).toHaveAttribute("lang", language)
      return localized
    }
    const disabledMessage = "JarvisAI has disabled this account."
    const disabledChinese = "贾维斯公益站已停用此账号。"
    if (scenario === SCENARIOS.Discovery || scenario === SCENARIOS.Banned) {
      await page.goto(options + MENU_ITEM_IDS.ACCOUNT)
      await waitForExtensionRoot(page)
      const open = async (target: Page) => {
        const account = target.getByTestId(
          getAccountManagementListItemTestId(id),
        )
        await account.hover()
        await account
          .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton)
          .click()
      }
      const checkDisabled = async (
        target: Page,
        checkpoint: string,
        message: string,
      ) => {
        const section = target.getByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
        )
        const status = section.locator("#check-in-method-status")
        await expect(status).toBeVisible()
        await captureVisualViews({
          page: target,
          ready: status,
          captureTarget: section,
          extensionDir,
          id: "jarvis-banned-" + checkpoint,
        })
        if (checkpoint === "detect") {
          // The detection notice also contains the instruction to save the draft.
          await expect(status).toHaveAccessibleName(message)
          await expect(status.getByText(message, { exact: true })).toBeVisible()
        } else {
          await expect(status).toHaveText(message)
        }
        await expect(section).not.toContainText(
          /when the site enables check-in|站点启用签到后将自动恢复/,
        )
      }
      await open(page)
      const dialog = page.getByRole("dialog")
      const detect = dialog.getByRole("button", {
        name: "Detect method",
        exact: true,
      })
      await detect.click()
      await expect(detect).toBeEnabled()
      const selector = dialog.locator("#account-check-in-method")
      const selection =
        scenario === SCENARIOS.Banned
          ? "JarvisAI daily check-in"
          : "Automatic selection: JarvisAI daily check-in"
      await expect(selector).toContainText(selection)
      if (scenario === SCENARIOS.Banned) {
        const notice = dialog
          .getByRole("status")
          .filter({ hasText: "Save changes to apply this detection result." })
        await expect(notice).toBeVisible()
        await checkDisabled(page, "detect", disabledMessage)
        await expect(notice).toContainText(disabledMessage)
      } else {
        await captureVisualViews({
          page,
          ready: selector,
          captureTarget: dialog,
          extensionDir,
          id: "jarvis-method",
        })
      }
      expect(calls).toEqual([statusRequest])
      await dialog
        .getByRole("button", { name: "Save Changes", exact: true })
        .click()
      await expect(dialog).toBeHidden()
      await open(page)
      await expect(selector).toContainText(selection)
      if (scenario === SCENARIOS.Banned) {
        await checkDisabled(page, "reopen", disabledMessage)
        const localized = await openLocalizedPage(
          "zh-CN",
          MENU_ITEM_IDS.ACCOUNT,
        )
        await open(localized)
        await checkDisabled(localized, "reopen-zh-CN", disabledChinese)
        await localized.close()
        expect(calls).toEqual([statusRequest])
      }
      expect(isChecked()).toBe(false)
    }
    await page.goto(options + MENU_ITEM_IDS.AUTO_CHECKIN)
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: "Run now", exact: true }).click()
    const read = async () => {
      const raw = await getPlasmoStorageRawValue<unknown>(
        worker,
        AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
      )
      return (
        typeof raw === "string" ? (JSON.parse(raw) as AutoCheckinStatus) : null
      )?.perAccount?.[id]
    }
    const expected =
      scenario === SCENARIOS.Already ||
      scenario === SCENARIOS.Banned ||
      scenario === SCENARIOS.Invalid
        ? "skipped"
        : scenario === SCENARIOS.OriginRejected
          ? "failed"
          : "success"
    await expect
      .poll(async () => (await read())?.status, { timeout: 15000 })
      .toBe(expected)
    expect(calls[0]).toBe(statusRequest)
    expect(calls.filter((call) => call === claimRequest)).toHaveLength(
      expected === "skipped" ? 0 : 1,
    )
    if (expected === "success") expect(calls.at(-1)).toBe(statusRequest)
    const row = page.getByRole("row").filter({ hasText: "Jarvis fixture" })
    await expect(row).toBeVisible()
    const rejection = "The site rejected the origin of this check-in request."
    if (scenario === SCENARIOS.OriginRejected) {
      expect(calls.slice(-3)).toEqual([
        statusRequest,
        claimRequest,
        statusRequest,
      ])
      await expect(row).toContainText(rejection)
      await expect(row).toContainText("check in manually")
      await expect(row.getByRole("button", { name: "Retry" })).toHaveCount(0)
    }
    if (
      scenario === SCENARIOS.Discovery ||
      scenario === SCENARIOS.Offline ||
      scenario === SCENARIOS.Capped ||
      scenario === SCENARIOS.Ordinary
    ) {
      const value =
        scenario === SCENARIOS.Capped
          ? "0"
          : scenario === SCENARIOS.Discovery
            ? "17.25"
            : "340"
      expect((await read())?.awards).toMatchObject([
        { amount: { value }, asset: { code: "USD" } },
      ])
      await expect(row).toContainText("$" + Number(value).toFixed(2))
      if (scenario === SCENARIOS.Ordinary || scenario === SCENARIOS.Offline)
        await expect(row).toContainText("Check-in successful")
      if (scenario === SCENARIOS.Capped)
        await expect(row).toContainText("credit limit")
    } else expect((await read())?.awards ?? []).toHaveLength(0)
    if (scenario === SCENARIOS.Already)
      await expect(row).toContainText("Already checked today")
    if (scenario === SCENARIOS.Banned) {
      await expect(row).toContainText(disabledMessage)
      expect((await read())?.rawMessage).toBeUndefined()
    }
    if (scenario === SCENARIOS.Capped) {
      await expect(row).toContainText("No credit added")
      await expect(row).not.toContainText("+$0.00")
      await expect(row).not.toContainText("Credited")
    }
    if (scenario === SCENARIOS.Discovery)
      await expect(row).toContainText("partial")
    if (scenario === SCENARIOS.Invalid)
      await expect(row).toContainText("Re-detect it")
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      console.info(
        JSON.stringify({
          extensionId,
          scenario,
          calls,
          status: (await read())?.status,
          day: (await read())?.siteDay,
        }),
      )
    await captureVisualViews({
      page,
      ready: row,
      captureTarget: page.getByRole("table"),
      extensionDir,
      id: "jarvis-" + scenario,
      beforeCapture: async () => {
        await expect(
          page.getByRole("button", { name: "Close", exact: true }),
        ).toHaveCount(0, { timeout: 15000 })
      },
    })
    if (scenario === SCENARIOS.OriginRejected) {
      await page.getByRole("tab", { name: /Account readiness/ }).click()
      await expect(row).toContainText(rejection)
      await captureVisualViews({
        page,
        ready: row,
        captureTarget: page.getByRole("table"),
        extensionDir,
        id: "jarvis-rejection-readiness",
      })
      await checkReadinessLayout(row, "en")
      await expect
        .soft(page.getByRole("columnheader").nth(2))
        .toHaveText("Account readiness")
    }
    if (scenario === SCENARIOS.Banned) {
      const beforeRedetect = calls.length
      await row.getByRole("button", { name: "More", exact: true }).click()
      await page
        .getByRole("menuitem", { name: "Detect check-in method" })
        .click()
      const toast = page
        .locator("#_rht_toaster")
        .getByRole("status")
        .filter({ hasText: disabledMessage })
      await expect(toast).toBeVisible()
      await captureVisualViews({
        page,
        ready: toast,
        captureTarget: toast.locator(".."),
        extensionDir,
        id: "jarvis-banned-redetect",
      })
      expect(calls.slice(beforeRedetect)).toEqual([statusRequest])
      await page.getByRole("tab", { name: /Account readiness/ }).click()
      await expect(row).toContainText(disabledMessage)
      await expect(row).not.toContainText(
        "This site currently has check-in turned off.",
      )
      await captureVisualViews({
        page,
        ready: row,
        captureTarget: page.getByRole("table"),
        extensionDir,
        id: "jarvis-banned-readiness",
      })
    }
    if (scenario === SCENARIOS.Capped || scenario === SCENARIOS.Invalid) {
      if (scenario === SCENARIOS.Capped)
        await row.locator("summary").first().click()
      await captureVisualViews({
        page,
        ready: row,
        captureTarget: page.getByRole("table"),
        extensionDir,
        id: "jarvis-" + scenario + "-views",
        assertView: async () => {
          await row.evaluate((tr) =>
            tr.scrollIntoView({ block: "center", inline: "start" }),
          )
          const message = row.getByRole("cell").nth(2).locator("p").first()
          await expect(message).toBeInViewport({ ratio: 1, timeout: 3000 })
          await expect(
            row.getByRole("button", { name: "More", exact: true }),
          ).toBeVisible()
        },
        views: [
          { id: "wide", width: 1440, height: 900, theme: "light" },
          { id: "narrow", width: 420, height: 900, theme: "dark" },
        ],
      })
    }
    if (
      scenario === SCENARIOS.Banned ||
      scenario === SCENARIOS.OriginRejected ||
      scenario === SCENARIOS.Capped ||
      scenario === SCENARIOS.Discovery
    ) {
      const languages =
        scenario === SCENARIOS.Banned ? ["zh-CN"] : ["de", "es-419"]
      if (process.env.AAH_VISUAL_CAPTURE_DIR && scenario !== SCENARIOS.Banned)
        languages.push("ru", "zh-CN", "zh-TW", "ja", "pt-BR", "vi")
      else if (scenario === SCENARIOS.Discovery) languages.push("ru")
      else if (scenario === SCENARIOS.OriginRejected)
        languages.push("zh-CN", "zh-TW")
      for (const language of languages) {
        const localized = await openLocalizedPage(
          language,
          MENU_ITEM_IDS.AUTO_CHECKIN,
        )
        const result = localized
          .getByRole("row")
          .filter({ hasText: "Jarvis fixture" })
        await expect(result).toBeVisible()
        await localized.evaluate(() =>
          document.fonts.ready.then(() => undefined),
        )
        await captureVisualViews({
          page: localized,
          ready: result,
          captureTarget: localized.getByRole("table"),
          extensionDir,
          id: `jarvis-${scenario}-${language}`,
        })
        if (scenario === SCENARIOS.Banned) {
          await expect(result).toContainText(disabledChinese)
        } else if (scenario === SCENARIOS.OriginRejected) {
          if (language === "de")
            await expect.soft(result).toContainText("Prüfen Sie")
          if (language === "es-419")
            await expect.soft(result).toContainText("solicitud de check-in")
          if (language === "zh-CN")
            await expect.soft(result).toContainText("如未签到")
          if (language === "zh-TW")
            await expect.soft(result).toContainText("如未簽到")
          await localized.getByRole("tab").nth(1).click()
          await expect(localized.getByRole("combobox").first()).toBeVisible()
          await captureVisualViews({
            page: localized,
            ready: result,
            captureTarget: localized.getByRole("table"),
            extensionDir,
            id: `jarvis-readiness-${language}`,
          })
          await checkReadinessLayout(result, language)
        } else {
          const bounds = await measureLocalizedLayout(result)
          expect.soft(bounds.timeRight).toBeLessThanOrEqual(bounds.actionsLeft)
          expect.soft(bounds.badgeRight).toBeLessThanOrEqual(bounds.messageLeft)
          if (
            scenario === SCENARIOS.Discovery &&
            (language === "de" || language === "ru")
          ) {
            await captureVisualViews({
              page: localized,
              ready: result,
              captureTarget: localized.getByRole("table"),
              extensionDir,
              id: `jarvis-layout-${language}`,
              views: [420, 1024, 1080, 1100, 1120, 1160, 1200, 1280].map(
                (width) => ({
                  id: String(width),
                  width,
                  height: 900,
                  theme: width === 420 ? "dark" : "light",
                }),
              ),
              assertView: () => checkLocalizedLayout(result, language),
            })
          }
          if (language === "de")
            await expect(result).toContainText("Ihre Serie")
          if (language === "es-419")
            await expect(result).toContainText("Check-in completado")
          await expect(result).not.toContainText(
            /No credit added|You received partial credit|providerJarvisAi/,
          )
        }
        await localized.close()
      }
    }
    if (scenario === SCENARIOS.Offline) {
      await page.goto(options + MENU_ITEM_IDS.ACCOUNT)
      await waitForExtensionRoot(page)
      const account = page.getByTestId(getAccountManagementListItemTestId(id))
      await expect(account).toBeVisible()
      const indicator = account.getByRole("button", {
        name: /Could not update check-in status.*Last confirmed checked in/s,
      })
      await indicator.hover()
      const tooltip = page
        .getByRole("tooltip")
        .filter({ hasText: "Last confirmed checked in" })
      await expect(tooltip).toBeInViewport({ ratio: 1, timeout: 3000 })
      await captureVisualViews({
        page,
        ready: account,
        captureTarget: account,
        extensionDir,
        id: "jarvis-offline-account",
        preserveHover: true,
      })
      await expect(
        account.getByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.siteCheckInStatusButton,
        ),
      ).toHaveCount(0)
    }
  })
}
