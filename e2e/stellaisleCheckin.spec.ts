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

async function prepareStellaisle(context: BrowserContext) {
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", (route) => route.fulfill({ status: 404 }))
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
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
  let eligibleReads = 0
  const worker = await prepareStellaisle(context)
  await context.route(calendarRoute, (route) => {
    const request = route.request()
    calls.push(request.method())
    const authorization = request.headers().authorization
    if (authorization === "Bearer expired")
      return route.fulfill({
        status: 401,
        json: { success: false, message: "Unauthorized" },
      })
    expect(authorization).toBe("Bearer eligible")
    // A later read sees completion on the website, without an extension claim.
    eligibleReads += 1
    return route.fulfill({
      json: {
        success: true,
        message: "",
        data: {
          enabled: true,
          checked_today: eligibleReads > 1,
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
  await expect(
    row("eligible").getByRole("button", { name: "Open account check-in page" }),
  ).toBeVisible()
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
  expect(results?.eligible).toMatchObject({
    status: "failed",
    reasonCode: "manual_verification_required",
  })
  expect(results?.eligible?.reward).toBeUndefined()
  expect(results?.eligible?.awards).toBeUndefined()
  expect(results?.expired?.reasonCode).toBe("authentication_required")
  expect(results?.missing?.reasonCode).toBe("credentials_missing")
  expect(eligibleReads).toBe(1)
  expect(calls).toEqual(["GET", "GET"])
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

test("Stellaisle preserves manual selection and leaves eligible check-in to the native page", async ({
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
  const worker = await prepareStellaisle(context)
  await stubNewApiSiteRoutes(context, {
    baseUrl: origin,
    systemName: "Star API",
    userId: 1,
  })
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
    calls.push(request.method())
    expect(request.method()).toBe("GET")
    expect(request.headers().authorization).toBeTruthy()
    return route.fulfill({ json: { success: true, message: "", data: status } })
  })
  await context.route(origin + "/start", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Daily check-in</title>",
    }),
  )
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
  ).toHaveCount(0)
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
  await runAndExpect(AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED)
  const manual = page
    .getByRole("button", { name: "Open account check-in page" })
    .first()
  await expect(manual).toBeVisible()
  await captureVisualViews({
    page,
    ready: manual,
    extensionDir,
    id: "manual-result",
  })
  await expect(
    page.getByText(/Complete verification on the check-in page/).first(),
  ).toBeVisible()
  const opened = context.waitForEvent("page")
  await manual.click()
  const native = await opened
  await expect(native).toHaveURL(origin + "/start")
  await native.close()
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
  // Simulate a subsequent status read after the user completed the site flow.
  status.checked_today = true
  await runAndExpect(AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY)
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
})
