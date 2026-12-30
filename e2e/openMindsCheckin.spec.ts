import type { BrowserContext } from "@playwright/test"

import { CHECK_IN_SELECTION_MODES } from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  CHECKIN_RESULT_STATUS,
  type AutoCheckinStatus,
} from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedTodayDailyRunTarget,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const SCENARIO = {
  Award: "award",
  Already: "already",
  Full: "full",
  Lost: "lost",
  StillFull: "still-full",
  Spent: "spent",
  NextDay: "next-day",
  Draft: "draft",
  Disabled: "disabled",
  Expired: "expired",
} as const

const CHECK_IN_PANEL = "#account-check-in-config"
const CHECK_IN_METHOD = "#account-check-in-method"
const TOP_UP_REQUESTS = [
  "GET /claim/api/status",
  "POST /claim/api/daily",
  "GET /claim/api/status",
]

for (const scenario of Object.values(SCENARIO)) {
  test(`OpenMinds detection and execution: ${scenario}`, async ({
    context,
    page,
    extensionDir,
    extensionId,
  }) => {
    const origin = "https://openminds.one"
    const id = "openminds-e2e"
    const worker = await getServiceWorker(context)
    const calls: string[] = []
    let claimed = scenario === SCENARIO.Already
    const revisit = scenario === SCENARIO.Spent || scenario === SCENARIO.NextDay
    const staysFull = scenario === SCENARIO.StillFull || revisit
    const disabled = scenario === SCENARIO.Disabled
    const expired = scenario === SCENARIO.Expired
    let signedOut = expired
    let full =
      scenario === SCENARIO.Full || staysFull || scenario === SCENARIO.Draft
    await stubLlmMetadataIndex(context)
    await context.route(`${origin}/**`, async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (path.startsWith("/claim/")) {
        calls.push(`${request.method()} ${path}`)
        expect(request.headers().authorization).toBe("Bearer e2e-token")
        if (path === "/claim/api/status")
          return route.fulfill({
            json: {
              enabled: !disabled,
              claimed_today: claimed,
              target_usd: 100,
              available: claimed || full ? 0 : 3.25,
            },
          })
        if (path === "/claim/api/daily") {
          expect(request.postData()).toBeNull()
          if (signedOut)
            return route.fulfill({ status: 401, json: { error: "请先登录" } })
          claimed = true
          if (scenario === SCENARIO.Lost) return route.abort("failed")
          return route.fulfill({ json: { amount: 3.25 } })
        }
      }
      if (path === "/api/v1/settings/public")
        return route.fulfill({
          json: {
            code: 0,
            message: "",
            data: { api_base_url: origin + "/v1" },
          },
        })
      return route.fulfill({
        status: 404,
        contentType: "text/plain",
        body: "404 page not found",
      })
    })
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: {
        globalEnabled: staysFull || disabled,
        pretriggerDailyOnUiOpen: false,
      },
    })
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id,
        site_url: origin,
        site_name: "OpenMinds",
        site_type: SITE_TYPES.SUB2API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: CHECK_IN_SELECTION_MODES.Automatic },
          methodKnowledge: { methods: {} },
        },
      }),
    ])
    installExtensionPageGuards(page, {
      ignoreConsoleError: (message) =>
        message.location().url.startsWith(origin) &&
        /status of (404|401)/.test(message.text()),
    })
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1440, height: 1050 })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.ACCOUNT}`,
    )
    await waitForExtensionRoot(page)
    // Keep the random daily alarm out of the no-probe check when only the UI advances.
    if (scenario === SCENARIO.NextDay) await seedTodayDailyRunTarget(page)
    const row = page.getByTestId(getAccountManagementListItemTestId(id))
    const edit = async () => {
      await row.hover()
      await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    }
    await edit()
    const dialog = page.getByRole("dialog")
    const detect = dialog.getByRole("button", {
      name: "Detect method",
      exact: true,
    })
    await detect.click()
    await expect(detect).toBeEnabled()
    const method = dialog.locator(CHECK_IN_METHOD)
    await expect(method).toContainText(
      "Automatic selection: OpenMinds daily check-in",
    )
    if (full) {
      await expect(dialog.getByText(/Your daily balance is full/)).toHaveCount(
        1,
      )
      await expect(
        dialog.getByText(/when the site enables check-in/),
      ).toHaveCount(0)
    }
    if (scenario === SCENARIO.Award || scenario === SCENARIO.Full)
      await captureVisualViews({
        page,
        ready: method,
        captureTarget: dialog.locator(CHECK_IN_PANEL),
        id: full ? "openminds-full" : "openminds-method",
        extensionDir,
      })
    expect(calls).toEqual(["GET /claim/api/status"])
    if (scenario === SCENARIO.Draft) {
      await page.clock.setFixedTime(Date.now() + 24 * 60 * 60 * 1000)
      await dialog.locator("#account-check-in-automatic-execution").click()
      const panel = dialog.locator(CHECK_IN_PANEL)
      await expect(panel).toContainText(
        "Save changes to apply this detection result.",
      )
      await captureVisualViews({
        page,
        ready: method,
        captureTarget: panel,
        id: "openminds-next-day-draft",
        extensionDir,
      })
      await expect(panel).not.toContainText("Your daily balance is full")
      await expect(panel).toContainText(
        "An available check-in method was detected.",
      )
      expect(calls).toEqual(["GET /claim/api/status"])
      return
    }
    const save = dialog.getByRole("button", {
      name: "Save Changes",
      exact: true,
    })
    await save.click()
    await expect(dialog).toBeHidden()
    await edit()
    await expect(method).toContainText(
      "Automatic selection: OpenMinds daily check-in",
    )
    if (full)
      await expect(dialog.getByText(/Your daily balance is full/)).toBeVisible()
    if (scenario === SCENARIO.Full) full = false // Credit spent after detection.
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    if ((staysFull && !revisit) || disabled) {
      await captureVisualViews({
        page,
        ready: row,
        captureTarget: row,
        id: "openminds-" + scenario + "-account",
        extensionDir,
      })
      await expect(
        row.getByRole("button", {
          name: disabled
            ? /site has check-in disabled/
            : /Not checked in today/,
        }),
      ).toBeVisible()
    }
    await page.evaluate((hash) => {
      location.hash = hash
    }, MENU_ITEM_IDS.AUTO_CHECKIN)
    const readResult = async () => {
      const status = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
        worker,
        AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
      )
      return status?.perAccount?.[id]
    }
    // A reused profile may already contain a skipped result for this account.
    const previousTimestamp = (await readResult())?.timestamp
    await page.getByRole("button", { name: "Run now", exact: true }).click()
    await expect
      .poll(
        async () => {
          const current = await readResult()
          return current?.timestamp !== previousTimestamp
            ? current?.status
            : undefined
        },
        { timeout: 15000 },
      )
      .toBe(
        expired
          ? CHECKIN_RESULT_STATUS.FAILED
          : scenario === SCENARIO.Already || staysFull || disabled
            ? CHECKIN_RESULT_STATUS.SKIPPED
            : CHECKIN_RESULT_STATUS.SUCCESS,
      )
    const result = page.getByRole("row").filter({ hasText: "OpenMinds" })
    await expect(result).toBeVisible()
    await test.info().attach("OpenMinds claim requests", {
      body: JSON.stringify({ extensionId, scenario, calls }),
      contentType: "application/json",
    })
    if (expired || staysFull || disabled) {
      const capture = (id: string) =>
        captureVisualViews({
          page,
          ready: result,
          captureTarget: result,
          id: "openminds-" + scenario + "-" + id,
          extensionDir,
        })
      if (!revisit) await capture("result")
      const expected = disabled
        ? "This site currently has check-in turned off"
        : expired
          ? "Sign in to this site with this account"
          : "The daily balance was full at check-in."
      await expect(result).toContainText(expected)
      expect(calls.filter((call) => call.startsWith("POST"))).toHaveLength(
        expired ? 1 : 0,
      )
      if (expired) {
        signedOut = false
        await expect(result.getByText("Configure login recovery")).toBeVisible()
        await expect(
          result.getByRole("button", { name: "Retry", exact: true }),
        ).toHaveCount(0)
        await page.getByRole("button", { name: "Run now", exact: true }).click()
        await expect(result).toContainText("Check-in successful")
        await expect(result).toContainText("3.25")
        await capture("recovered")
        expect(calls.slice(-3)).toEqual(TOP_UP_REQUESTS)
        expect(calls.filter((call) => call.startsWith("POST"))).toHaveLength(2)
        return
      }
      expect(
        calls.filter((call) => call === "GET /claim/api/status").length,
      ).toBeGreaterThan(1)
      const readiness = page.getByRole("tab", { name: /Account readiness/ })
      await readiness.click()
      await expect(result).toBeVisible()
      if (!revisit) await capture("readiness")
      await expect(result).toContainText(
        disabled ? expected : "Use some and claim again later today.",
      )
      await expect(result).toContainText(
        disabled ? "Disabled" : "Temporarily unavailable",
      )
      if (disabled) return
      if (revisit) {
        const previousCalls = calls.length
        if (scenario === SCENARIO.Spent) {
          full = false
          const redetect = result.getByRole("button", {
            name: "Detect check-in method",
          })
          await redetect.click()
          await expect.poll(() => calls.length).toBe(previousCalls + 1)
          await expect(redetect).toBeEnabled()
          expect(calls.slice(previousCalls)).toEqual(["GET /claim/api/status"])
        } else {
          // Only advance the options page. Reopen the saved account without a new probe.
          await page.clock.setFixedTime(Date.now() + 24 * 60 * 60 * 1000)
          await page.evaluate((hash) => {
            location.hash = hash
          }, MENU_ITEM_IDS.ACCOUNT)
          await edit()
          await expect(method).toContainText(
            "Automatic selection: OpenMinds daily check-in",
          )
          const panel = dialog.locator(CHECK_IN_PANEL)
          await captureVisualViews({
            page,
            ready: method,
            captureTarget: panel,
            id: "openminds-next-day-editor",
            extensionDir,
            views: [
              { id: "desktop", width: 1440, height: 1050, theme: "light" },
              { id: "narrow", width: 390, height: 844, theme: "dark" },
            ],
          })
          await expect
            .soft(panel)
            .not.toContainText("Your daily balance is full")
          await page.keyboard.press("Escape")
          await expect(dialog).toBeHidden()
          await page.evaluate((hash) => {
            location.hash = hash
          }, MENU_ITEM_IDS.AUTO_CHECKIN)
          await readiness.click()
          expect(calls).toHaveLength(previousCalls)
        }
        await expect(result).toContainText(expected)
        await expect(result).not.toContainText(
          "Use some and claim again later today.",
        )
        await expect.soft(result).toContainText("Ready to run")
        const panel = page.getByRole("tabpanel", { name: /Account readiness/ })
        const captureReadiness = (suffix: string) =>
          captureVisualViews({
            page,
            ready: panel,
            captureTarget: panel,
            id: "openminds-" + scenario + "-" + suffix,
            extensionDir,
          })
        await captureReadiness("unfiltered")
        await panel
          .getByRole("combobox", { name: "Filter by execution readiness" })
          .click()
        await page.getByRole("option", { name: "Ready to run" }).click()
        await captureReadiness("filtered")
        await expect(result).toContainText(expected)
        await test.info().attach("OpenMinds after full skip", {
          body: JSON.stringify({ scenario, calls }),
          contentType: "application/json",
        })
        return
      }
      await verifyLocalizedFullBalance(context, extensionId, extensionDir, id)
      return
    }
    if (scenario === SCENARIO.Already) {
      expect(calls.every((c) => c === "GET /claim/api/status")).toBe(true)
      await expect(result).toContainText("Already checked today")
      await captureVisualViews({
        page,
        ready: result,
        captureTarget: result,
        id: "openminds-already",
        extensionDir,
      })
      return
    }
    await expect(result).toContainText("Check-in successful")
    if (scenario === SCENARIO.Lost)
      await expect(result).not.toContainText("3.25")
    else await expect(result).toContainText("3.25")
    if (scenario === SCENARIO.Award || scenario === SCENARIO.Lost)
      await captureVisualViews({
        page,
        ready: result,
        captureTarget: result,
        id: scenario === SCENARIO.Lost ? "openminds-lost" : "openminds-result",
        extensionDir,
      })
    expect(calls.slice(-3)).toEqual(TOP_UP_REQUESTS)
    expect(calls.filter((call) => call.startsWith("POST"))).toHaveLength(1)
  })
}

/** Reopen the same saved status in each locale, including a narrow dark viewport. */
async function verifyLocalizedFullBalance(
  context: BrowserContext,
  extensionId: string,
  extensionDir: string,
  id: string,
) {
  for (const [language, copy] of [
    ["zh-CN", "每日额度已满"],
    ["de", "Ihr Tagesguthaben"],
  ] as const) {
    const localized = await context.newPage()
    await forceExtensionLanguage(localized, language)
    await localized.emulateMedia({ reducedMotion: "reduce" })
    await localized.setViewportSize({ width: 1440, height: 1050 })
    const options =
      "chrome-extension://" + extensionId + "/" + OPTIONS_PAGE_PATH
    await localized.goto(options + "#" + MENU_ITEM_IDS.ACCOUNT)
    await waitForExtensionRoot(localized)
    const localRow = localized.getByTestId(
      getAccountManagementListItemTestId(id),
    )
    await localRow.hover()
    await localRow
      .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton)
      .click()
    const panel = localized.locator(CHECK_IN_PANEL)
    await captureVisualViews({
      page: localized,
      ready: panel.locator(CHECK_IN_METHOD),
      captureTarget: panel,
      id: "openminds-full-" + language,
      extensionDir,
    })
    await expect(panel).toContainText(copy)
    if (language === "de") {
      const detectAgain = panel.getByRole("button", {
        name: "Methode erkennen",
        exact: true,
      })
      await detectAgain.click()
      await expect(detectAgain).toBeEnabled()
      await captureVisualViews({
        page: localized,
        ready: detectAgain,
        captureTarget: panel,
        id: "openminds-full-detect-de",
        extensionDir,
      })
      await expect(panel).toContainText(copy)
    }
    if (language === "zh-CN") {
      await captureVisualViews({
        page: localized,
        ready: panel.locator(CHECK_IN_METHOD),
        captureTarget: panel,
        id: "openminds-full-zh",
        extensionDir,
        views: [{ id: "narrow", width: 390, height: 844, theme: "dark" }],
        assertView: async () => {
          expect(
            await panel.evaluate((el) => el.scrollWidth - el.clientWidth),
          ).toBeLessThanOrEqual(1)
        },
      })
      await localized.keyboard.press("Escape")
      await localized.goto(options + "#" + MENU_ITEM_IDS.AUTO_CHECKIN)
      const localResult = localized
        .getByRole("row")
        .filter({ hasText: "OpenMinds" })
      await captureVisualViews({
        page: localized,
        ready: localResult,
        captureTarget: localResult,
        id: "openminds-full-result-zh",
        extensionDir,
      })
      await expect(localResult).toContainText("签到时每日额度已满。")
    }
    await localized.close()
  }
}
