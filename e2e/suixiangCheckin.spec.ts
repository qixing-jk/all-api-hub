import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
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
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  type AutoCheckinStatus,
} from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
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

// Keep the canonical origin for routing, while preventing the browser from
// contacting the real site even if a new tab navigates before interception.
const offlineTest = test.extend({
  contextOptions: { proxy: { server: "http://127.0.0.1:1" } },
})

offlineTest(
  "Suixiang verification timeout offers the dashboard without promising a retry",
  async ({ context, extensionId, extensionDir, page }) => {
    const worker = await getServiceWorker(context)
    const account = createStoredAccount({
      id: "suixiang-test",
      site_name: "随想测试账号",
      site_url: origin,
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: {
                outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
                evidence: {
                  source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
                  observedAt: Date.now(),
                },
              },
            },
          },
        },
      },
    })
    await stubLlmMetadataIndex(context)
    await seedUserPreferences(worker, manualRunPreferences)
    await seedStoredAccounts(worker, [account])
    await seedAutoCheckinStatus(worker, {
      perAccount: {
        [account.id]: {
          accountId: account.id,
          accountName: account.site_name,
          timestamp: Date.now(),
          methodId,
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
          retryable: false,
          // Pin the historical key so this also covers records saved by older builds.
          messageKey:
            "autoCheckin:providerFallback.nativePageVerificationRequired",
          messageParams: { checkInUrl: dashboard },
        },
      },
      accountsSnapshot: [],
    })
    await forceExtensionLanguage(page, "zh-CN")
    await page.setViewportSize({ width: 1450, height: 960 })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
    )
    const row = page.getByRole("row").filter({ hasText: account.site_name })
    const open = row.getByRole("button", { name: "打开网页继续签到" })
    await expect(open).toBeEnabled()
    await expect(row).toContainText(dashboard)
    await expect(row).not.toContainText(/重试|重新尝试/)
    await expect(row).toContainText(/等待时间内.*人机验证/)
    await expect(row).toContainText(/确认今日.*签到/)
    await expect(row.getByRole("button", { name: "重新尝试" })).toHaveCount(0)
    await row.getByRole("button", { name: "更多" }).click()
    const manual = page.getByRole("menuitem", { name: "手动签到" })
    await expect(manual).toBeVisible()
    await expect(page.getByRole("menuitem", { name: "重新尝试" })).toHaveCount(
      0,
    )
    await captureVisualViews({
      page,
      ready: manual,
      extensionDir,
      id: "suixiang-timeout",
      useConfiguredViews: false,
    })
    await page.keyboard.press("Escape")
    await expect(manual).toBeHidden()
    const existing = await worker.evaluate(async () =>
      (await chrome.tabs.query({})).map((tab) => tab.id),
    )
    await open.click()
    await expect
      .poll(() =>
        worker.evaluate(
          async (ids) =>
            (await chrome.tabs.query({}))
              .filter((tab) => !ids.includes(tab.id))
              .map((tab) => tab.url),
          existing,
        ),
      )
      .toEqual([dashboard])
  },
)
