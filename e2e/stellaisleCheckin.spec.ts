import type { BrowserContext, Page, Worker } from "@playwright/test"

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
  ACCOUNT_LOGIN_SECTION_ID,
  ACCOUNT_MANAGEMENT_ROUTE_ACTIONS,
} from "~/features/AccountManagement/routeParams"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  AUTO_CHECKIN_SKIP_REASON,
  type AutoCheckinSkipReason,
  type AutoCheckinStatus,
} from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const origin = "https://token.stellaisle.com"
const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
const manualSelection = { mode: CHECK_IN_SELECTION_MODES.Manual, methodId }
const calendarRoute = origin + "/api/user/checkin*"
const turnstileScriptUrl =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

function nativePageHtml(
  options: { userId?: number; autoToken?: boolean } = {},
) {
  const userId = options.userId ?? 1
  const autoToken = options.autoToken === true
  return `<!doctype html><html><head><title>Daily check-in</title></head><body>
<script>
  localStorage.setItem('user', JSON.stringify({id: ${userId}, username: 'fixture'}))
  localStorage.setItem('uid', '${userId}')
</script>
<section id="checkin"><header><h2>每日签到</h2><div><button id="claim" disabled>签到</button></div></header>
<button id="verify" type="button">Verify</button></section>
<script src="${turnstileScriptUrl}"></script>
<script>
  let token = ${autoToken ? "'fixture-token'" : "''"}
  window.turnstile = { getResponse: () => token || null }
  const claim = document.getElementById('claim')
  const setToken = (value) => { token = value; claim.disabled = !value }
  if (${autoToken ? "true" : "false"}) setToken('fixture-token')
  document.getElementById('verify').addEventListener('click', () => setToken('fixture-token'))
  claim.addEventListener('click', async () => {
    await fetch('/api/user/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Turnstile-Token': token },
      body: '{}',
    })
  })
</script>
</body></html>`
}

async function stubStellaisleNativePage(
  context: BrowserContext,
  options: { userId?: number; autoToken?: boolean } = {},
) {
  await context.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({ contentType: "application/javascript", body: "" }),
  )
  await context.route(origin + "/api/user/self", (route) =>
    route.fulfill({
      json: {
        success: true,
        message: "",
        data: { id: options.userId ?? 1, username: "fixture" },
      },
    }),
  )
  await context.route(origin + "/start", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: nativePageHtml(options),
    }),
  )
}

async function prepareStellaisle(context: BrowserContext) {
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", (route) => route.fulfill({ status: 404 }))
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: {
      globalEnabled: false,
      pretriggerDailyOnUiOpen: false,
      continueWhenVerificationRequired: true,
    },
  })
  return worker
}

async function prepareView(page: Page) {
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 960 })
}

async function readResults(worker: Worker) {
  const status = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
    worker,
    AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
  )
  return status?.perAccount
}

test("Stellaisle keeps website claims and saved credential failures separate", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const calls: string[] = []
  const claimPosts: Array<{
    frame: string
    token: string | undefined
    authorization: string | undefined
  }> = []
  let checked = false
  let eligibleReads = 0
  const worker = await prepareStellaisle(context)
  await stubStellaisleNativePage(context, { autoToken: true })
  await context.route(calendarRoute, (route) => {
    const request = route.request()
    if (request.method() === "POST") {
      claimPosts.push({
        frame: request.frame().url(),
        token: request.headers()["x-turnstile-token"],
        authorization: request.headers().authorization,
      })
      checked = true
      return route.fulfill({
        json: {
          success: true,
          message: "",
          data: { month: { today: "2026-12-27" }, cents: 100, milestones: [] },
        },
      })
    }
    calls.push(request.method())
    const authorization = request.headers().authorization
    if (authorization === "Bearer expired")
      return route.fulfill({
        status: 401,
        json: { success: false, message: "Unauthorized" },
      })
    expect(authorization).toBe("Bearer eligible")
    eligibleReads += 1
    return route.fulfill({
      json: {
        success: true,
        message: "",
        data: {
          enabled: true,
          checked_today: checked,
          recharge_required: false,
          recharged: false,
        },
      },
    })
  })
  await seedStoredAccounts(
    worker,
    ["eligible", "expired", "missing"].map((id, index) =>
      createStoredAccount({
        id,
        site_name: `Star ${id}`,
        site_url: origin,
        account_info: {
          id: String(index + 1),
          access_token: id === "missing" ? "" : id,
        },
        checkIn: {
          automaticExecutionEnabled: true,
          selection: manualSelection,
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
      }),
    ),
  )
  await prepareView(page)
  const options = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`
  await page.goto(`${options}#${MENU_ITEM_IDS.AUTO_CHECKIN}`)
  await waitForExtensionRoot(page)
  const run = page.getByRole("button", { name: "Run now", exact: true })
  await run.click()
  const row = (id: string) =>
    page.getByRole("row").filter({ hasText: `Star ${id}` })
  for (const id of ["eligible", "expired", "missing"])
    await expect(row(id)).toBeVisible()
  await expect(run).toBeEnabled()
  await expect
    .poll(async () => (await readResults(worker))?.eligible?.status, {
      timeout: 20000,
    })
    .toBe("success")
  await expect(row("expired")).toContainText(
    "Your sign-in has expired or is missing",
  )
  await expect(row("missing")).toContainText("Sign-in credentials are missing")
  await captureVisualViews({
    page,
    ready: run,
    extensionDir,
    id: "handoff-auth",
  })
  const results = await readResults(worker)
  expect(results?.eligible).toMatchObject({ status: "success" })
  expect(results?.eligible?.reasonCode).toBeUndefined()
  expect(results?.expired?.reasonCode).toBe("authentication_required")
  expect(results?.missing?.reasonCode).toBe("credentials_missing")
  expect(eligibleReads).toBeGreaterThanOrEqual(2)
  expect(calls.every((method) => method === "GET")).toBe(true)
  expect(claimPosts).toEqual([
    {
      frame: origin + "/start",
      token: "fixture-token",
      authorization: "Bearer eligible",
    },
  ])
  for (const id of ["expired", "missing"]) {
    await expect(
      row(id).getByRole("button", { name: "Set up login" }),
    ).toHaveCount(0)
    await expect(row(id)).not.toContainText(
      "Set up or check how this account signs in",
    )
  }
  const params = new URLSearchParams({
    action: ACCOUNT_MANAGEMENT_ROUTE_ACTIONS.Edit,
    accountId: "expired",
    focusSection: ACCOUNT_LOGIN_SECTION_ID,
  })
  await page.goto(`${options}?${params}#${MENU_ITEM_IDS.ACCOUNT}`)
  const dialog = page.getByRole("dialog")
  await expect(dialog).toBeVisible()
  const active = dialog.locator('[aria-current="location"]:visible')
  await expect(active).toHaveText("Account Authentication")
  await expect(
    dialog.getByRole("heading", { name: "Account Authentication" }),
  ).toBeInViewport()
  await captureVisualViews({
    page,
    ready: active,
    extensionDir,
    id: "legacy-login-link",
  })
})

test("Stellaisle preserves the monthly gate and completes eligible check-in by replaying the page-borrowed Turnstile token in X-Turnstile-Token", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const id = "stellaisle"
  const status = {
    enabled: true,
    checked_today: false,
    recharge_required: true,
    recharged: false,
  }
  const calls: string[] = []
  const claimPosts: Array<{
    frame: string
    token: string | undefined
    authorization: string | undefined
  }> = []
  const worker = await prepareStellaisle(context)
  await stubNewApiSiteRoutes(context, {
    baseUrl: origin,
    systemName: "Star API",
    userId: 1,
  })
  await stubStellaisleNativePage(context, { autoToken: false })
  await context.route(origin + "/api/status", (route) =>
    route.fulfill({
      json: {
        success: true,
        message: "",
        data: { system_name: "Star API", turnstile_check: true },
      },
    }),
  )
  await context.route(calendarRoute, (route) => {
    const request = route.request()
    if (request.method() === "POST") {
      claimPosts.push({
        frame: request.frame().url(),
        token: request.headers()["x-turnstile-token"],
        authorization: request.headers().authorization,
      })
      status.checked_today = true
      return route.fulfill({
        json: {
          success: true,
          message: "",
          data: { month: { today: "2026-12-27" }, cents: 100, milestones: [] },
        },
      })
    }
    calls.push("GET")
    expect(request.headers().authorization).toBeTruthy()
    return route.fulfill({
      json: { success: true, message: "", data: status },
    })
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id,
      site_name: "Star API",
      site_type: SITE_TYPES.NEW_API,
      site_url: origin,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: manualSelection,
        methodKnowledge: { methods: {} },
      },
    }),
  ])
  await prepareView(page)
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.ACCOUNT}`,
  )
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId(id))
  const dialog = page.getByRole("dialog")
  const method = dialog.locator("#account-check-in-method")
  const methodStatus = dialog.locator("#check-in-method-status")
  const rechargeHint = "a top-up of any amount this month"
  const open = async () => {
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    await expect(dialog).toBeVisible()
  }
  await open()
  const detect = dialog.getByRole("button", {
    name: "Detect method",
    exact: true,
  })
  const detectMethod = async () => {
    await detect.click()
    await expect(detect).toBeEnabled()
  }
  await detectMethod()
  await method.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await captureVisualViews({
    page,
    ready: method,
    extensionDir,
    id: "restricted",
  })
  await expect(methodStatus).toContainText(rechargeHint)
  expect(calls).toContain("GET")
  const save = async () => {
    await dialog
      .getByRole("button", { name: "Save Changes", exact: true })
      .click()
    await expect(dialog).toBeHidden()
  }
  await expect(
    dialog.getByText("When manual verification is needed", { exact: true }),
  ).toBeVisible()
  await save()
  const saved = async () => (await readStoredAccounts(worker))[0]?.checkIn
  await expect.poll(saved).toMatchObject({
    automaticExecutionEnabled: true,
    selection: { mode: "manual", methodId },
    methodKnowledge: {
      methods: {
        [methodId]: {
          detection: { outcome: "matched" },
          status: { availability: "disabled" },
        },
      },
    },
  })
  await open()
  await expect(methodStatus).toContainText(rechargeHint)
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  const run = page.getByRole("button", { name: "Run now", exact: true })
  const runAndExpect = async (reasonCode: AutoCheckinSkipReason) => {
    const reads = calls.length
    await run.click()
    await expect
      .poll(async () => (await readResults(worker))?.[id], { timeout: 15000 })
      .toMatchObject({ reasonCode })
    await expect(run).toBeEnabled()
    expect(calls.length).toBeGreaterThan(reads)
  }
  await runAndExpect(AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED)
  const lockedMessage = page.getByText(rechargeHint).first()
  await expect(lockedMessage).toBeVisible()
  await captureVisualViews({
    page,
    ready: lockedMessage,
    extensionDir,
    id: "locked-result",
  })
  status.recharged = true
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.ACCOUNT)
  await open()
  await detectMethod()
  const hint = dialog.getByText("Check-in needs your verification")
  await expect(hint).toBeVisible()
  await expect(dialog.getByText("Sign in for webpage check-in")).toHaveCount(0)
  await hint.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await captureVisualViews({ page, ready: hint, extensionDir, id: "eligible" })
  await save()
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  await run.click()
  await expect
    .poll(
      () =>
        context.pages().some((tab) => tab.url().startsWith(origin + "/start")),
      { timeout: 15000 },
    )
    .toBe(true)
  const native = context
    .pages()
    .find((tab) => tab.url().startsWith(origin + "/start"))
  if (!native) throw new Error("Missing native check-in page")
  await expect(native.getByRole("button", { name: "Verify" })).toBeVisible()
  expect(claimPosts).toHaveLength(0)
  await native.getByRole("button", { name: "Verify" }).click()
  await expect
    .poll(async () => (await readResults(worker))?.[id]?.status, {
      timeout: 20000,
    })
    .toBe("success")
  expect(claimPosts).toEqual([
    {
      frame: origin + "/start",
      token: "fixture-token",
      authorization: "Bearer e2e-token",
    },
  ])
  await expect(run).toBeEnabled()
  await captureVisualViews({
    page,
    ready: run,
    extensionDir,
    id: "assisted-result",
  })
  // The replay's claim made the next readback show completion.
  await run.click()
  await expect
    .poll(async () => (await readResults(worker))?.[id], { timeout: 15000 })
    .toMatchObject({
      reasonCode: AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY,
    })
  await expect(run).toBeEnabled()
  await expect(
    page.getByText("Already checked today", { exact: true }).first(),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: run,
    extensionDir,
    id: "checked-result",
  })
  expect(calls.every((method) => method === "GET")).toBe(true)
  expect(claimPosts).toHaveLength(1)
})
