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
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.use({ isolatedProfile: true })

const origin = "https://sui-xiang.com"
const dashboard = origin + "/dashboard"
const methodId = AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn
const manualRunPreferences = {
  refreshOnOpen: false,
  autoCheckin: {
    ...DEFAULT_PREFERENCES.autoCheckin!,
    globalEnabled: false,
    pretriggerDailyOnUiOpen: false,
    continueWhenVerificationRequired: true,
  },
}

test("Suixiang detects the dashboard and waits for native verification before recording the daily reward", async ({
  page,
  context,
  extensionDir,
  extensionId,
}) => {
  const worker = await getServiceWorker(context)
  const account = createStoredAccount({
    id: "suixiang-fixture",
    site_url: origin,
    site_name: "Suixiang fixture",
    site_type: SITE_TYPES.SUB2API,
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: CHECK_IN_SELECTION_MODES.Automatic },
      methodKnowledge: { methods: {} },
    },
  })
  const calls: string[] = []
  let checked = false
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const ok = (data: unknown) =>
      route.fulfill({ json: { code: 0, message: "success", data } })
    if (url.pathname === "/api/v1/user/check-in/status") {
      calls.push("status")
      expect(request.method()).toBe("GET")
      expect(request.headers().authorization).toBe("Bearer e2e-token")
      return ok({
        eligible: true,
        today_signed: checked,
        today_reward: checked ? 0.38 : 0.5,
      })
    }
    if (url.pathname === "/dashboard") {
      calls.push("page")
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><script>localStorage.setItem('auth_token','fixture-page')</script>
<section><button class="checkin-banner__cta" onclick="document.querySelector('dialog').showModal()">立即签到</button></section>
<dialog role="dialog" class="dash-turnstile-modal"><div class="captcha-wrapper">
<button class="captcha-card" onclick="this.closest('dialog').close();fetch('/api/v1/user/check-in',{method:'POST',body:'{}'})">点击验证</button>
</div></dialog>`,
      })
    }
    if (url.pathname === "/api/v1/auth/me") {
      if (request.headers().authorization === "Bearer fixture-page")
        calls.push("identity")
      return ok({
        id: Number(account.account_info.id),
        username: "fixture",
        balance: 1,
      })
    }
    // Loxo probes GET on the path Suixiang uses for submission.
    if (
      url.pathname === "/api/v1/user/check-in" &&
      request.method() === "POST"
    ) {
      calls.push("claim")
      expect(request.frame().url()).toBe(dashboard)
      checked = true
      return ok({ reward_usd: 0.38 })
    }
    return route.fulfill({ status: 404, body: "404 page not found" })
  })
  await seedUserPreferences(worker, manualRunPreferences)
  await seedStoredAccounts(worker, [account])
  installExtensionPageGuards(page, {
    ignoreConsoleError: (m) =>
      m.location().url.startsWith(origin) && /status of 404/.test(m.text()),
  })
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 900 })
  const options = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`
  await page.goto(options + "#account")
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId(account.id))
  const dialog = page.getByRole("dialog")
  async function edit() {
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    await expect(dialog).toBeVisible()
  }
  await edit()
  const detect = dialog.getByRole("button", {
    name: "Detect method",
    exact: true,
  })
  await detect.click()
  await expect(detect).toBeEnabled({ timeout: 20000 })
  const method = dialog.locator("#account-check-in-method")
  await expect(method).toContainText(
    "Automatic selection: Suixiang daily check-in",
  )
  await captureVisualViews({
    page,
    ready: detect,
    captureTarget: dialog,
    id: "suixiang-detection",
    extensionDir,
  })
  expect(calls).toEqual(["status"])
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(async () => (await readStoredAccounts(worker))[0]?.checkIn.selection)
    .toEqual({
      mode: "automatic",
      methodId,
    })
  await edit()
  await expect(method).toContainText("Suixiang daily check-in")
  await page.goto(options + "?run#" + MENU_ITEM_IDS.AUTO_CHECKIN)
  await waitForExtensionRoot(page)
  const run = page.getByRole("button", { name: "Run now", exact: true })
  const result = async () =>
    (
      await getPlasmoStorageJsonValue<AutoCheckinStatus>(
        worker,
        AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
      )
    )?.perAccount?.[account.id]
  await run.click()
  await expect
    .poll(() => calls.filter((c) => c === "identity").length, {
      timeout: 15000,
    })
    .toBe(2)
  const native = context.pages().find((tab) => tab.url() === dashboard)
  if (!native) throw new Error("Missing dashboard")
  const verify = native.getByRole("button", { name: "点击验证" })
  await expect(verify).toBeVisible()
  expect(calls).not.toContain("claim")
  await verify.click()
  await expect
    .poll(async () => (await result())?.status, { timeout: 20000 })
    .toBe("success")
  expect((await result())?.awards).toMatchObject([
    { amount: { value: "0.38" } },
  ])
  const resultRow = page.getByRole("row").filter({ hasText: account.site_name })
  await expect(resultRow).toContainText("0.38")
  await captureVisualViews({
    page,
    ready: resultRow,
    id: "suixiang-reward",
    extensionDir,
  })
  await run.click()
  await expect.poll(async () => (await result())?.status).toBe("skipped")
  await expect(resultRow).toContainText("Already checked today")
  expect(calls.filter((c) => c === "claim")).toHaveLength(1)
  expect(calls.filter((c) => c === "page")).toHaveLength(1)
})
