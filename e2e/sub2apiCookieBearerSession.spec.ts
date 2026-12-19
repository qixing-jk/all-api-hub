import type { BrowserContext, Page } from "@playwright/test"

import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import { saveAutoDetectedAccountFromApp } from "~~/e2e/utils/accountLifecycle"
import {
  forceExtensionLanguage,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { openAccountManagementPage } from "~~/e2e/utils/realSite/accountAdd"

test.use({ isolatedProfile: true })

test("Luna offers the browser session without Cookie import before detection", async ({
  page,
  extensionId,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 900 })
  await forceExtensionLanguage(page, "en")
  await openAccountManagementPage({ page, extensionId })
  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton).click()
  const dialog = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)
  await dialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput)
    .fill("https://luna-ai.shop")
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.authTypeTrigger),
  ).toHaveAttribute("data-auth-type", AuthTypeEnum.Cookie)
  await dialog.screenshot({
    path: testInfo.outputPath("luna-entry.png"),
    animations: "disabled",
  })
  await expect(
    dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.cookiePermissionRecommendation,
    ),
  ).toHaveCount(0)
  await expect(
    dialog.getByRole("button", { name: /Imported Cookies are not supported/ }),
  ).toBeVisible()
})

async function prepareLuna(context: BrowserContext, page: Page) {
  const baseUrl = "https://luna-ai.shop"
  const state = { connections: 0, checked: false }
  let csrf = "fixture-csrf"
  const requests: { method: string; path: string; bearer: boolean }[] = []
  const user = { id: 73, username: "fixture-luna", balance: 18 }
  const envelope = (data: object) => ({ code: 0, message: "ok", data })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    accountAutoRefresh: {
      ...DEFAULT_PREFERENCES.accountAutoRefresh,
      enabled: false,
      refreshOnOpen: false,
    },
    autoCheckin: {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: false,
      pretriggerDailyOnUiOpen: false,
    },
    autoProvisionKeyOnAccountAdd: false,
  })
  await context.route(`${baseUrl}/**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    const headers = await request.allHeaders()
    const bearer =
      state.connections > 0 &&
      headers.authorization ===
        "Bearer fixture-browser-bearer-" + state.connections
    requests.push({ method, path, bearer })
    if (path === "/dashboard") {
      await route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>Luna fixture</title><script>localStorage.setItem("auth_user", ${JSON.stringify(JSON.stringify(user))})</script>`,
      })
    } else if (path === "/points") {
      await route.fulfill({
        contentType: "text/html",
        // Luna refreshes its own session on startup, before rendering Turnstile.
        body: `<!doctype html><title>Fixture points</title><body><script>
          navigator.locks.request("luna-auth-refresh", async () => {
            const response = await fetch("/api/v1/auth/refresh", {
              method: "POST", body: "{}",
              headers: {
                "Content-Type": "application/json",
                "X-CSRF-Token": document.cookie.split("luna_auth_csrf=")[1].split(";")[0],
              },
            })
            if (response.ok) document.body.innerHTML =
              '<input name="cf-turnstile-response" type="hidden" value="fixture-verification">'
          })
        </script></body>`,
      })
    } else if (path === "/api/v1/user/points/check-in" && method === "POST") {
      const authorized =
        !state.checked &&
        bearer &&
        !headers.cookie &&
        headers["x-csrf-token"] === csrf &&
        request.frame().page() === site &&
        request.postDataJSON()?.turnstile_token === "fixture-verification"
      if (authorized) state.checked = true
      await route.fulfill(
        authorized
          ? { json: envelope({ attendance: { awarded_points: 3 } }) }
          : { status: 401, json: { code: "UNAUTHORIZED" } },
      )
    } else if (path === "/api/v1/settings/public") {
      await route.fulfill({ json: envelope({ site_name: "Luna fixture" }) })
    } else if (path === "/api/v1/auth/refresh" && method === "POST") {
      const permitted =
        headers["x-csrf-token"] === csrf &&
        headers.cookie?.includes("fixture_refresh=host-only") &&
        request.postData() === "{}"
      if (permitted) csrf = "fixture-csrf-" + (state.connections + 1)
      await route.fulfill(
        permitted
          ? {
              headers: {
                "Set-Cookie": `luna_auth_csrf=${csrf}; Path=/; Secure; SameSite=Strict`,
              },
              json: envelope({
                access_token: "fixture-browser-bearer-" + ++state.connections,
                expires_in: 600,
              }),
            }
          : { status: 401, json: { code: "UNAUTHORIZED" } },
      )
    } else if (path === "/api/v1/auth/me" && bearer) {
      await route.fulfill({ json: envelope(user) })
    } else if (path === "/api/v1/user/points" && bearer) {
      await route.fulfill({
        json: envelope({
          checked_in_today: state.checked,
          checkin_turnstile_enabled: true,
        }),
      })
    } else if (path === "/api/v1/usage/stats" && bearer) {
      await route.fulfill({
        json: envelope({
          today_requests: 0,
          today_tokens: 0,
          today_actual_cost: 0,
        }),
      })
    } else {
      await route.fulfill({ status: 401, json: { code: "UNAUTHORIZED" } })
    }
  })
  await context.addCookies([
    {
      name: "luna_auth_csrf",
      value: "fixture-csrf",
      url: baseUrl,
      sameSite: "Strict",
    },
    {
      name: "fixture_refresh",
      value: "host-only",
      url: baseUrl,
      sameSite: "Strict",
      httpOnly: true,
    },
  ])
  const site = await context.newPage()
  await site.goto(`${baseUrl}/dashboard`)
  return { state, requests, site, baseUrl, worker }
}

test("Luna Quick Check-in submits only in the connected document after the points page refreshes", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  test.slow()
  await page.emulateMedia({ reducedMotion: "reduce" })
  const { state, baseUrl, worker, requests } = await prepareLuna(context, page)
  const saved = await saveAutoDetectedAccountFromApp({
    page,
    extensionId,
    serviceWorker: worker,
    baseUrl,
    siteType: SITE_TYPES.SUB2API,
    expectedSiteType: SITE_TYPES.SUB2API,
    async prepareDetectedDialog({ dialog }) {
      const detect = dialog.getByRole("button", {
        name: "Detect method",
        exact: true,
      })
      await detect.click()
      const method = dialog.locator("#account-check-in-method")
      await expect(method).toContainText("Luna", { timeout: 30000 })
      await method.click()
      await page.getByRole("option", { name: /Luna/ }).click()
      await dialog
        .getByRole("button", { name: "Restore automatic selection" })
        .click()
      await dialog.screenshot({
        path: testInfo.outputPath("luna-automatic.png"),
        animations: "disabled",
      })
      await expect(method).toContainText(/Automatic selection.*Luna/)
      const enabled = dialog.locator("#account-check-in-automatic-execution")
      if (!(await enabled.isChecked())) await enabled.click()
      await expect(enabled).toBeChecked()
    },
  })
  const record = (await readStoredAccounts(worker)).find(
    ({ id }) => id === saved.accountId,
  )
  expect(record?.checkIn.selection).toEqual({
    mode: "automatic",
    methodId: "luna-ai:daily-checkin",
  })
  const row = page.getByTestId(
    getAccountManagementListItemTestId(saved.accountId!),
  )
  await row.hover()
  await row
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowMoreActionsButton)
    .click()
  const quick = page.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.rowQuickCheckinMenuItem,
  )
  await expect(quick).toBeVisible()
  await quick.click()
  await expect(
    page.getByRole("status").filter({ hasText: /Check-in successful/i }),
  ).toBeVisible({ timeout: 30000 })
  await page.screenshot({
    path: testInfo.outputPath("luna-quick-checkin.png"),
    animations: "disabled",
  })
  expect(state.checked).toBe(true)
  const renewal = requests
    .map(({ path }) => path)
    .lastIndexOf("/api/v1/auth/refresh")
  expect(requests.slice(renewal + 1, renewal + 4)).toEqual([
    { method: "GET", path: "/api/v1/auth/me", bearer: true },
    { method: "GET", path: "/api/v1/user/points", bearer: true },
    { method: "POST", path: "/api/v1/user/points/check-in", bearer: true },
  ])
  expect(
    requests.filter(({ method }) => method === "POST").map(({ path }) => path),
  ).toEqual([
    "/api/v1/auth/refresh", // Auto Detect
    "/api/v1/auth/refresh", // Native points page
    "/api/v1/auth/refresh", // Revalidate in the connected document
    "/api/v1/user/points/check-in",
  ])
})
