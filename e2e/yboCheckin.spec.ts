import { CHECK_IN_SELECTION_MODES } from "~/constants/checkIn"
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
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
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
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

// Existing Sub2API account as in #2049 / #2057. All site traffic is intercepted.
// Field names and amounts follow YBO's CheckinView-FfuRo8vi.js, not a live award.
for (const scenario of [
  "grant",
  "lost",
  "already",
  "incomplete",
  "unclaimed",
] as const) {
  const pending = scenario === "incomplete" || scenario === "unclaimed"
  test(`YBO detects, saves and runs check-in (${scenario})`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    const origin = "https://ybo50.cloud"
    const worker = await getServiceWorker(context)
    const calls: string[] = []
    const claimDays: string[] = []
    let checked = scenario === "already"
    await stubLlmMetadataIndex(context)
    await context.route(origin + "/**", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.pathname !== "/api/v1/checkin")
        return route.fulfill({
          status: 404,
          contentType: "text/plain",
          body: "404 page not found",
        })
      expect(request.headers().authorization).toBeTruthy()
      calls.push(request.method())
      const server_date = getDayKeyFromUnixSeconds(
        Date.now() / 1000,
        "Asia/Shanghai",
      )
      const record = { biz_date: server_date, reward_cents: 137 }
      if (request.method() === "POST") {
        claimDays.push(server_date)
        expect(request.postData()).toBe("{}")
        checked = scenario !== "unclaimed"
        if (scenario === "lost" || pending) return route.abort("failed")
        return route.fulfill({
          json: {
            code: 0,
            message: "success",
            data: { server_date, record, replayed: false },
          },
        })
      }
      expect(url.searchParams.get("timezone")).toBeTruthy()
      return route.fulfill({
        json: {
          code: 0,
          message: "success",
          data: {
            enabled: true,
            eligible: !checked,
            claimed_today: checked,
            server_date,
            today: checked && scenario !== "incomplete" ? record : null,
          },
        },
      })
    })
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        globalEnabled: false,
        pretriggerDailyOnUiOpen: false,
      },
    })
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id: "ybo",
        site_name: "YBO",
        site_type: SITE_TYPES.SUB2API,
        site_url: origin,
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
        /404|ERR_FAILED/.test(message.text()),
    })
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1280, height: 940 })
    const options = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`
    await page.goto(options + "#account")
    await waitForExtensionRoot(page)
    const row = page.getByTestId(getAccountManagementListItemTestId("ybo"))
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    const dialog = page.getByRole("dialog")
    const detect = dialog.getByRole("button", {
      name: "Detect method",
      exact: true,
    })
    await detect.click()
    await expect(detect).toBeEnabled()
    const method = dialog.locator("#account-check-in-method")
    if (scenario === "grant")
      await captureVisualViews({
        page,
        ready: method,
        captureTarget: dialog,
        id: "ybo-detect",
        extensionDir,
      })
    await expect(method).toContainText(
      "Automatic selection: YBO daily check-in",
    )
    expect(calls).toEqual(["GET"])
    if (scenario === "lost") {
      await method.click()
      await page
        .getByRole("option", { name: "YBO daily check-in", exact: true })
        .click()
      await expect(method).toHaveText("YBO daily check-in")
    }
    await dialog
      .getByRole("button", { name: "Save Changes", exact: true })
      .click()
    await expect(dialog).toBeHidden()
    await expect
      .poll(
        async () => (await readStoredAccounts(worker))[0]?.checkIn.selection,
      )
      .toEqual({
        mode: scenario === "lost" ? "manual" : "automatic",
        methodId: "ybo:daily-checkin",
      })
    await page.goto(options + "#" + MENU_ITEM_IDS.AUTO_CHECKIN)
    const runNow = page.getByRole("button", { name: "Run now", exact: true })
    const readRun = async () => {
      const raw = await getPlasmoStorageRawValue<unknown>(
        worker,
        AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
      )
      return typeof raw === "string"
        ? (JSON.parse(raw) as AutoCheckinStatus)
        : null
    }
    await runNow.click()
    await expect
      .poll(
        async () => {
          const run = await readRun()
          return run?.lastRunAt && run.perAccount?.ybo?.status
        },
        {
          timeout: 15000,
        },
      )
      .toBe(
        scenario === "already" ? "skipped" : pending ? "uncertain" : "success",
      )
    expect(calls.filter((method) => method === "POST")).toHaveLength(
      scenario === "already" ? 0 : 1,
    )
    if (scenario === "lost" || pending) expect(calls.at(-1)).toBe("GET")
    const result = page.getByRole("row").filter({ hasText: "YBO" })
    await expect(result).toContainText(
      scenario === "already"
        ? /Already checked/i
        : pending
          ? /Pending confirmation/i
          : "Checked in this run",
    )
    if (scenario === "grant") await expect(result).toContainText("+$1.37")
    else await expect(result).not.toContainText("$1.37")
    await captureVisualViews({
      page,
      ready: result,
      id: `ybo-${scenario}`,
      extensionDir,
    })
    if (scenario === "unclaimed") {
      const callsBeforeVerification = calls.length
      await result.getByRole("button", { name: "Verify status" }).click()
      await expect(
        page.getByText("The selected check-in status was verified."),
      ).toBeVisible()
      await expect(
        result.getByRole("button", { name: "Verify status" }),
      ).toBeEnabled()
      await captureVisualViews({
        page,
        ready: result,
        id: "ybo-verified-unclaimed",
        extensionDir,
      })
      expect(calls.slice(callsBeforeVerification)).toEqual(["GET"])
      await expect(result).toContainText("Pending confirmation")
      const previous = await readRun()
      await runNow.click()
      await expect
        .poll(async () => (await readRun())?.lastRunAt)
        .not.toBe(previous?.lastRunAt)
      const repeated = (await readRun())?.perAccount?.ybo
      // A Beijing midnight between commands permits one new claim for the new day.
      if (
        getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai") !==
          claimDays[0] &&
        claimDays.length === 2
      ) {
        expect(claimDays[1]).not.toBe(claimDays[0])
        expect(repeated).toMatchObject({
          status: "uncertain",
          siteDay: claimDays[1],
        })
        expect(calls.slice(callsBeforeVerification)).toEqual([
          "GET",
          "GET",
          "POST",
          "GET",
        ])
      } else {
        expect(repeated).toEqual(previous?.perAccount?.ybo)
        expect(calls.slice(callsBeforeVerification)).toEqual(["GET", "GET"])
      }
      await expect(result).toContainText("Pending confirmation")
      await captureVisualViews({
        page,
        ready: result,
        id: "ybo-repeat-unclaimed",
        extensionDir,
      })
    }
    console.log({ extensionId, scenario, calls })
  })
}
