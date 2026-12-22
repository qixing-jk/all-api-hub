import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import {
  ACCOUNT_STORAGE_KEYS,
  AUTO_CHECKIN_STORAGE_KEYS,
} from "~/services/core/storageKeys"
import type { AccountStorageConfig } from "~/types"
import {
  CHECKIN_RESULT_STATUS,
  type AutoCheckinStatus,
} from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { expect, test as extensionTest } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const SCENARIOS = {
  Receipt: "receipt",
  Lost: "lost",
  Midnight: "midnight",
} as const

const CALLS = { Status: "status", Claim: "claim" } as const

const utcTest = extensionTest.extend({
  timezoneId: "UTC",
  isolatedProfile: true,
})
// Intercept the whole console. Exercise an existing opted-out account without
// preselecting a method or providing detection evidence.
for (const scenario of Object.values(SCENARIOS)) {
  const test = scenario === SCENARIOS.Midnight ? utcTest : extensionTest
  test(`GuGuGa daily check-in detects and verifies the activity (${scenario})`, async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    const origin = "https://v2.aicode2api.cc"
    const id = "guguga"
    const calls: (typeof CALLS)[keyof typeof CALLS][] = []
    let checked = false
    const worker = await getServiceWorker(context)
    const submitted = Date.parse("2026-12-22T23:59:59.500+08:00")
    let fixedTime: number | undefined
    const setTime = async (time: number) => {
      fixedTime = time
      await page.clock.setFixedTime(time)
      await worker.evaluate((now) => {
        Date.now = () => now
      }, time)
    }
    if (scenario === SCENARIOS.Midnight) {
      // The page clock excludes the isolated MV3 worker. Keep its batch
      // timestamp (new Date()) and the provider clock (Date.now()) in sync.
      await worker.evaluate(() => {
        globalThis.Date = new Proxy(Date, {
          construct(target, args) {
            return args.length
              ? Reflect.construct(target, args)
              : new target(Date.now())
          },
        })
      })
      await setTime(submitted)
    }
    const participation = () => ({
      participation_date: getDayKeyFromUnixSeconds(
        (fixedTime ?? Date.now()) / 1000,
        "Asia/Shanghai",
      ),
      outcome: {
        checkin: { streak_days: 2, expires_at: "2030-01-01T00:00:00+08:00" },
        reward_balance: fixedTime && fixedTime > submitted ? "0.37" : "0.25",
      },
    })
    await stubLlmMetadataIndex(context)
    await context.route(origin + "/**", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      const respond = (data: unknown) =>
        route.fulfill({ json: { code: 0, message: "ok", data } })
      if (url.pathname === "/api/v1/auth/me")
        return respond({ id: 1, username: "e2e-user", balance: 1 })
      if (url.pathname === "/api/v1/activities/checkin") {
        expect(request.method()).toBe("GET")
        expect(url.searchParams.get("timezone")).toBeTruthy()
        expect(request.headers().authorization).toBe("Bearer e2e-token")
        calls.push(CALLS.Status)
        return respond({
          type: "daily_checkin",
          id: 47,
          enabled: true,
          can_participate: !checked,
          server_time: new Date(fixedTime ?? Date.now()).toISOString(),
          configuration_version: 13,
          checkin: { rules: { reward_mode: "spend_tiers" } },
          today_result: checked ? participation() : null,
        })
      }
      if (request.method() === "POST") {
        calls.push(CALLS.Claim)
        expect(url.pathname).toBe("/api/v1/activities/47/participate")
        expect(request.postDataJSON()).toEqual({
          configuration_version: 13,
          request_id: expect.stringMatching(
            /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
          ),
        })
        const receipt = participation()
        if (fixedTime === submitted) {
          await setTime(submitted + 1000)
        } else checked = true
        return scenario === SCENARIOS.Lost
          ? route.abort("failed")
          : respond({ participation: receipt })
      }
      return route.fulfill({ status: 404, body: "404 page not found" })
    })
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    })
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id,
        site_name: "GuGuGa API",
        site_type: SITE_TYPES.SUB2API,
        site_url: origin,
      }),
    ])
    installExtensionPageGuards(page, {
      ignoreConsoleError: (message) =>
        message.location().url.startsWith(origin) &&
        message.text().includes("404"),
    })
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1400, height: 1000 })
    const options = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`
    await page.goto(options + "#" + MENU_ITEM_IDS.ACCOUNT)
    await waitForExtensionRoot(page)
    const row = page.getByTestId(getAccountManagementListItemTestId(id))
    const edit = async () => {
      await row.hover()
      await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    }
    await edit()
    const dialog = page.getByRole("dialog")
    const method = dialog.locator("#account-check-in-method")
    const toggle = dialog.locator("#account-check-in-automatic-execution")
    await dialog
      .getByRole("button", { name: "Detect method", exact: true })
      .click()
    await expect(method).toContainText(
      "Automatic selection: GuGuGa API daily check-in",
    )
    await expect(toggle).not.toBeChecked()
    if (scenario === SCENARIOS.Receipt)
      await captureVisualViews({
        page,
        ready: method,
        captureTarget: dialog.locator("#account-check-in-config"),
        id: "discovery",
        extensionDir,
      })
    expect(calls).toEqual([CALLS.Status])
    await toggle.click()
    await dialog
      .getByRole("button", { name: "Save Changes", exact: true })
      .click()
    await expect(dialog).toBeHidden()
    const savedCheckIn = async () => {
      const saved = await getPlasmoStorageJsonValue<AccountStorageConfig>(
        worker,
        ACCOUNT_STORAGE_KEYS.ACCOUNTS,
      )
      return saved?.accounts[0]?.checkIn
    }
    const history = async () => {
      const stored = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
        worker,
        AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
      )
      return stored?.perAccount?.[id]
    }
    await expect
      .poll(async () => (await savedCheckIn())?.selection)
      .toEqual({ mode: "automatic", methodId: "guguga:daily-checkin" })
    await edit()
    await expect(method).toContainText(
      "Automatic selection: GuGuGa API daily check-in",
    )
    await expect(toggle).toBeChecked()
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await page.evaluate((hash) => {
      location.hash = hash
    }, MENU_ITEM_IDS.AUTO_CHECKIN)
    await waitForExtensionRoot(page)
    const run = page.getByRole("button", { name: "Run now", exact: true })
    const result = page.getByRole("row").filter({ hasText: "GuGuGa API" })
    const runAndCheckHistory = async (
      status:
        | typeof CHECKIN_RESULT_STATUS.SUCCESS
        | typeof CHECKIN_RESULT_STATUS.SKIPPED,
      siteDay?: string,
    ) => {
      calls.length = 0
      await run.click()
      await expect
        .poll(history, { timeout: 15000 })
        .toMatchObject(siteDay ? { status, siteDay } : { status })
    }
    const expectClaims = (count: number) =>
      expect(calls.filter((call) => call === CALLS.Claim)).toHaveLength(count)
    if (scenario === SCENARIOS.Midnight) {
      expect(
        await worker.evaluate(() => new Date(Date.now()).getTimezoneOffset()),
      ).toBe(0)
      await runAndCheckHistory(CHECKIN_RESULT_STATUS.SUCCESS, "2026-12-22")
      await expect(result).toContainText("0.25")
      expectClaims(1)
      await setTime(submitted + 60000)
      await runAndCheckHistory(CHECKIN_RESULT_STATUS.SUCCESS, "2026-12-23")
      await expect(result).toContainText("0.37")
      expectClaims(1)
      await captureVisualViews({
        page,
        ready: result,
        captureTarget: result,
        id: scenario,
        extensionDir,
      })
      return
    }
    for (const outcome of [
      CHECKIN_RESULT_STATUS.SUCCESS,
      CHECKIN_RESULT_STATUS.SKIPPED,
    ]) {
      const claimed = outcome === CHECKIN_RESULT_STATUS.SUCCESS
      await runAndCheckHistory(outcome)
      // The open results page can also refresh the account after completion.
      if (claimed) {
        expect(calls[0]).toBe(CALLS.Status)
        expect(calls.at(-1)).toBe(CALLS.Status)
        await expect
          .poll(
            async () =>
              (await savedCheckIn())?.methodKnowledge.methods[
                AUTO_CHECKIN_METHOD_IDS.GugugaDailyCheckIn
              ]?.status,
          )
          .toMatchObject({ today: "checked" })
      }
      expectClaims(claimed ? 1 : 0)
      await expect(result).toContainText(
        claimed ? /success/i : /already checked/i,
      )
      if (claimed) {
        await expect(result).toContainText("0.25")
        await expect(result).toContainText("Gift credit")
        if (scenario === SCENARIOS.Receipt) {
          await result.getByText("Award details").click()
          await expect(result).toContainText(/20(29|30)/)
        }
      }
      if (scenario === SCENARIOS.Receipt || claimed)
        await captureVisualViews({
          page,
          ready: result,
          captureTarget: result,
          id: scenario === SCENARIOS.Lost ? scenario : outcome,
          extensionDir,
        })
    }
  })
}
