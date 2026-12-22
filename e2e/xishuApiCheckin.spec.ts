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
import {
  AUTO_CHECKIN_STORAGE_KEYS,
  STORAGE_KEYS,
} from "~/services/core/storageKeys"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import type { LogHistoryEntry } from "~/types/logging"
import { formatLocalDayKey } from "~/utils/core/dayKey"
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

const origin = "https://www.xishuapi.com"
const accountId = "xishu-checkin"
const methodId = AUTO_CHECKIN_METHOD_IDS.XishuApiDailyCheckIn
const site = {
  id: accountId,
  site_url: origin,
  site_name: "熙数API",
  site_type: SITE_TYPES.SUB2API,
}

const preferences = {
  refreshOnOpen: false,
  autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
}

test.beforeEach(async ({ context, page }) => {
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 1024 })
})

// #2052 starts with a saved account, no matched method and automatic execution off.
test("detects Xishu daily check-in without changing the account switch", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const calls: string[] = []
  let checked = false
  let blocked = false
  let unavailable = true
  const status = () => ({
    today: formatLocalDayKey(),
    config: { enabled: true, checkin_enabled: true, lottery_enabled: true },
    checked_in_today: checked,
    participation_blocked: blocked,
    ...(blocked
      ? {
          participation_notice: "Membership required for activities. e2e-token",
        }
      : {}),
  })
  await context.route(`${origin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (path !== "/api/v1/activities/check-in")
      expect(request.method()).toBe("GET")
    const ok = (data: unknown) =>
      route.fulfill({ json: { code: 0, message: "ok", data } })
    if (path === "/api/v1/auth/me")
      return ok({ id: 1, username: "e2e-user", balance: 12 })
    if (path === "/api/v1/usage/stats")
      return ok({ total_requests: 0, total_cost: 0, total_tokens: 0 })
    if (path === "/api/v1/settings/public") return ok({ api_base_url: origin })
    if (path === "/api/v1/activities/check-in") {
      calls.push(request.method())
      expect(request.method()).toBe("POST")
      expect(request.headers().authorization).toBe("Bearer e2e-token")
      expect(request.postDataJSON()).toEqual({
        request_id: expect.stringMatching(
          /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i,
        ),
      })
      checked = true
      return ok({
        status: status(),
        record: { amount: "0.12", bonus_spins_delta: 2 },
      })
    }
    if (path === "/api/v1/activities") {
      calls.push(request.method())
      expect(url.searchParams.get("timezone")).toBeTruthy()
      expect(request.headers().authorization).toBe("Bearer e2e-token")
      if (unavailable)
        return route.fulfill({
          status: 503,
          json: { message: "Service unavailable" },
        })
      return ok(status())
    }
    return route.fulfill({
      status: 404,
      contentType: "text/plain",
      body: "404 page not found",
    })
  })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, preferences)
  await seedStoredAccounts(worker, [
    createStoredAccount({
      ...site,
      checkIn: {
        automaticExecutionEnabled: false,
        selection: { mode: CHECK_IN_SELECTION_MODES.Automatic },
        methodKnowledge: { methods: {} },
      },
    }),
  ])
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      message.location().url.startsWith(origin) &&
      /status of (404|503)/.test(message.text()),
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId(accountId))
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
  const config = dialog.locator("#account-check-in-config")
  const automatic = dialog.locator("#account-check-in-automatic-execution")
  await expect(dialog).toContainText(
    "The target site is temporarily unavailable. Try again later.",
  )
  await expect(automatic).not.toBeChecked()
  await captureVisualViews({
    page,
    ready: method,
    captureTarget: config,
    id: "xishu-detection-unavailable",
    extensionDir,
  })
  expect(calls).toEqual(["GET"])
  unavailable = false
  await detect.click()
  await expect(detect).toBeEnabled()
  await expect(automatic).not.toBeChecked()
  await captureVisualViews({
    page,
    ready: method,
    captureTarget: config,
    id: "xishu-detection",
    extensionDir,
  })
  await expect(method).toContainText(
    "Automatic selection: Xishu API daily check-in",
  )
  expect(calls).toEqual(["GET", "GET"])
  const save = dialog.getByRole("button", { name: "Save Changes", exact: true })
  await save.click()
  await expect(dialog).toBeHidden()
  const savedCheckIn = async () =>
    (await readStoredAccounts(worker)).find(
      (account) => account.id === accountId,
    )?.checkIn
  await expect.poll(savedCheckIn).toMatchObject({
    automaticExecutionEnabled: false,
    selection: { mode: "automatic", methodId: "xishuapi:daily-checkin" },
  })
  // Account refresh reads the selected method even with automatic execution off.
  blocked = true
  await row.hover()
  await row
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowMoreActionsButton)
    .click()
  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowRefreshMenuItem).click()
  await expect.poll(savedCheckIn).toMatchObject({
    automaticExecutionEnabled: false,
    methodKnowledge: {
      methods: {
        "xishuapi:daily-checkin": { status: { availability: "disabled" } },
      },
    },
  })
  await row.hover()
  await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
  await expect(dialog).toContainText(
    "Membership required for activities. [REDACTED]",
  )
  expect(JSON.stringify(await savedCheckIn())).not.toContain("e2e-token")
  await captureVisualViews({
    page,
    ready: method,
    captureTarget: config,
    id: "xishu-blocked",
    extensionDir,
  })
  blocked = false
  await detect.click()
  await expect(detect).toBeEnabled()
  await expect(dialog).not.toContainText("Membership required for activities")
  await expect(method).toContainText(
    "Automatic selection: Xishu API daily check-in",
  )
  await automatic.click()
  await expect(automatic).toBeChecked()
  await save.click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(savedCheckIn)
    .toMatchObject({ automaticExecutionEnabled: true })
  expect(calls).not.toContain("POST")
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  const run = page.getByRole("button", { name: "Run now", exact: true })
  await run.click()
  const result = page.getByRole("row").filter({ hasText: site.site_name })
  await expect(result).toContainText("Checked in this run")
  await expect(result).toContainText("+0.12 credits")
  await expect(result).toContainText("+2 spins")
  await expect.poll(savedCheckIn).toMatchObject({
    methodKnowledge: {
      methods: { "xishuapi:daily-checkin": { status: { today: "checked" } } },
    },
  })
  await captureVisualViews({
    page,
    ready: result,
    captureTarget: result,
    id: "xishu-success",
    extensionDir,
  })
  await result.locator("summary").first().click()
  await result.locator("summary").last().click()
  await captureVisualViews({
    page,
    ready: result,
    captureTarget: result,
    id: "xishu-awards",
    extensionDir,
  })
  const beforeRepeat = calls.length
  await run.click()
  await expect(result).toContainText(/already checked/i)
  expect(calls.slice(beforeRepeat)).toContain("GET")
  expect(calls.filter((method) => method === "POST")).toHaveLength(1)
  await captureVisualViews({
    page,
    ready: result,
    captureTarget: result,
    id: "xishu-repeat",
    extensionDir,
  })
})

for (const scenario of [
  {
    id: "disabled",
    reason: "ACTIVITY_DISABLED",
    message: "Daily check-in closed for maintenance.",
  },
  {
    id: "membership",
    reason: "ACTIVITY_MEMBERSHIP_REQUIRED",
    message: "Only active members can join this event.",
  },
  {
    id: "membership-secret",
    checkLogs: true,
    reason: "ACTIVITY_MEMBERSHIP_REQUIRED",
    message: 'Members only. {"refresh_token":"test-only"}',
    expected: 'Members only. {"refresh_token":"[REDACTED]"}',
  },
  {
    id: "disabled-rotation",
    rotate: true,
    reason: "ACTIVITY_DISABLED",
    status: 200,
    message: "Closed. e2e-token test-only new-access new-refresh",
    expected: "Closed. [REDACTED] [REDACTED] [REDACTED] [REDACTED]",
  },
  {
    id: "membership-rotation",
    rotate: true,
    reason: "ACTIVITY_MEMBERSHIP_REQUIRED",
    message: "Members only. e2e-token test-only new-access new-refresh",
    expected: "Members only. [REDACTED] [REDACTED] [REDACTED] [REDACTED]",
  },
  {
    id: "disabled-blank",
    reason: "ACTIVITY_DISABLED",
    status: 200,
    message: "   ",
    expected: "This site currently has check-in turned off.",
  },
  {
    id: "membership-blank",
    reason: "ACTIVITY_MEMBERSHIP_REQUIRED",
    message: "",
    expected:
      "The site refused the check-in. Sign in to the site again and retry.",
  },
  {
    id: "unavailable",
    status: 503,
    message: "The site is temporarily unavailable. Try again later.",
  },
  {
    id: "network",
    message:
      "The network connection failed and check-in did not finish. Check your connection and retry.",
  },
  {
    id: "timeout",
    status: 504,
    message:
      "The connection timed out before check-in finished. Try again later.",
  },
]) {
  test(`explains Xishu check-in failure: ${scenario.id}`, async ({
    context,
    extensionDir,
    extensionId,
    page,
  }) => {
    const calls: string[] = []
    let recovered = false
    const checkLogs = scenario.rotate || scenario.checkLogs === true
    const credentials = /e2e-token|test-only|new-access|new-refresh/
    await context.route(`${origin}/**`, async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      calls.push(`${request.method()} ${path}`)
      if (scenario.rotate) {
        if (path === "/api/v1/auth/refresh") {
          expect(request.postDataJSON()).toEqual({ refresh_token: "test-only" })
          return route.fulfill({
            json: {
              code: 0,
              message: "ok",
              data: {
                access_token: "new-access",
                refresh_token: "new-refresh",
                expires_in: 3600,
              },
            },
          })
        }
        expect(request.headers().authorization).toBe("Bearer new-access")
        if (path === "/api/v1/auth/me")
          return route.fulfill({
            json: {
              code: 0,
              message: "ok",
              data: { id: 1, username: "e2e-user", balance: 12 },
            },
          })
      }
      if (path === "/api/v1/activities/check-in")
        return route.fulfill({
          status: scenario.status ?? 403,
          json: {
            ...(scenario.status === 200
              ? { code: scenario.reason }
              : { code: 403, reason: scenario.reason }),
            message: scenario.message,
          },
        })
      if (scenario.id === "network" && !recovered)
        return route.abort("internetdisconnected")
      if (!scenario.reason && !recovered)
        return route.fulfill({
          status: scenario.status,
          json: { message: "Service unavailable" },
        })
      return route.fulfill({
        json: {
          code: 0,
          data: {
            today: formatLocalDayKey(),
            config: { enabled: true, checkin_enabled: true },
            checked_in_today: recovered,
          },
        },
      })
    })
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, {
      ...preferences,
      logging: {
        consoleEnabled: checkLogs,
        level: "warn",
      },
    })
    await seedStoredAccounts(worker, [
      createStoredAccount({
        ...site,
        sub2apiAuth: {
          refreshToken: "test-only",
          ...(scenario.rotate ? { tokenExpiresAt: Date.now() - 1000 } : {}),
        },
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
      }),
    ])
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
    )
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: "Run now", exact: true }).click()
    const result = page.getByRole("row").filter({ hasText: site.site_name })
    const expected = scenario.expected ?? scenario.message
    await expect(result).toContainText(expected)
    if (scenario.reason) {
      const stored = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
        worker,
        AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
      )
      const saved = stored?.perAccount?.[accountId]
      expect(saved?.reasonCode).toBe(
        scenario.reason === "ACTIVITY_DISABLED"
          ? "method_disabled"
          : "permission_denied",
      )
      expect(saved?.rawMessage).toBe(
        scenario.message.trim() ? expected : undefined,
      )
      expect(JSON.stringify(stored)).not.toMatch(credentials)
    }
    if (scenario.rotate) {
      expect(await readStoredAccounts(worker)).toMatchObject([
        {
          account_info: { access_token: "new-access" },
          sub2apiAuth: { refreshToken: "new-refresh" },
        },
      ])
    }
    if (checkLogs) {
      await expect
        .poll(async () => {
          const history = await getPlasmoStorageJsonValue<{
            entries: LogHistoryEntry[]
          }>(worker, STORAGE_KEYS.LOG_HISTORY)
          const failure = history?.entries.find(
            (entry) => entry.message === "Check-in failed",
          )
          return JSON.parse(failure?.details ?? "null")?.message
        })
        .toBe(scenario.expected)
      const history = await getPlasmoStorageJsonValue(
        worker,
        STORAGE_KEYS.LOG_HISTORY,
      )
      expect(JSON.stringify(history)).not.toMatch(credentials)
      await expect(page.locator("body")).not.toContainText(credentials)
    }
    await expect(result).not.toContainText("the site did not say why")
    const retry = result.getByRole("button", { name: "Retry" })
    await expect(retry).toHaveCount(scenario.reason ? 0 : 1)
    await captureVisualViews({
      page,
      ready: result,
      captureTarget: result,
      id: `xishu-${scenario.id}`,
      extensionDir,
    })
    expect(calls).toEqual(
      scenario.reason
        ? [
            ...(scenario.rotate
              ? ["POST /api/v1/auth/refresh", "GET /api/v1/auth/me"]
              : []),
            "GET /api/v1/activities",
            "POST /api/v1/activities/check-in",
            "GET /api/v1/activities",
          ]
        : ["GET /api/v1/activities"],
    )
    if (scenario.reason) {
      await result.getByRole("button", { name: "More", exact: true }).click()
      await expect(page.getByRole("menu")).toBeVisible()
      await expect(page.getByRole("menuitem", { name: /retry/i })).toHaveCount(
        0,
      )
    } else {
      recovered = true
      await retry.click()
      await expect(result).toContainText(/already checked/i)
      expect(calls).toEqual([
        "GET /api/v1/activities",
        "GET /api/v1/activities",
      ])
    }
  })
}
