import type { BrowserContext, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { LITELLM_MODEL_PRICE_TABLE_URL } from "~/services/modelPricing/modelPriceTable"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import { verifyAccountModelCatalog } from "~~/e2e/scenarios/modelListCatalog"
import { saveAutoDetectedAccountFromApp } from "~~/e2e/utils/accountLifecycle"
import {
  forceExtensionLanguage,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import {
  autoDetectAccountFromAddDialog,
  openAccountManagementPage,
} from "~~/e2e/utils/realSite/accountAdd"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.use({ isolatedProfile: true })

test("Luna offers the browser session without Cookie import before detection", async ({
  page,
  extensionId,
  extensionDir,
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
  await captureVisualViews({
    page,
    extensionDir,
    id: "luna-entry",
    ready: dialog,
    captureTarget: dialog,
    directory: process.env.AAH_VISUAL_CAPTURE_DIR ?? testInfo.outputDir,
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

type LunaVerification = "completed" | "abandoned" | "disabled"

async function prepareLuna(
  context: BrowserContext,
  page: Page,
  verification: LunaVerification = "completed",
) {
  const baseUrl = "https://luna-ai.shop"
  const state = {
    plaza: "missing",
    connections: 0,
    checked: false,
  }
  let csrf = "fixture-csrf"
  const requests: { method: string; path: string; bearer: boolean }[] = []
  const user = { id: 73, username: "fixture-luna", balance: 18 }
  const key = {
    id: 17,
    name: "Fixture key",
    key: "sk-fixture-luna",
    group_id: 9,
    status: "active",
  }
  const model = "fixture-luna-model"
  const unpricedModel = "fixture-luna-unpriced-model"
  const envelope = (data: object) => ({ code: 0, message: "ok", data })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await context.route(LITELLM_MODEL_PRICE_TABLE_URL, (route) =>
    route.fulfill({
      json: {
        [model]: {
          input_cost_per_token: 0.000002,
          output_cost_per_token: 0.000006,
        },
      },
    }),
  )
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
            if (response.ok && ${verification === "completed"}) document.body.innerHTML =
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
        request.postDataJSON()?.turnstile_token ===
          (verification === "disabled" ? "" : "fixture-verification")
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
          checkin_turnstile_enabled: verification !== "disabled",
        }),
      })
    } else if (path === "/api/v1/model-plaza" && bearer) {
      if (state.plaza === "expired") {
        return route.fulfill({
          status: 401,
          json: { code: 401, message: "Session expired" },
        })
      }
      if (state.plaza === "restored") {
        return route.fulfill({
          json: envelope({
            groups: [
              {
                id: 9,
                name: "fixture-group",
                rate_multiplier: 2,
                models: [
                  {
                    name: "restored-model",
                    pricing: {
                      billing_mode: "token",
                      input_price: 0.000003,
                      output_price: 0.000009,
                    },
                  },
                ],
              },
            ],
          }),
        })
      }
      await route.fulfill({
        status: 404,
        json: { code: 404, message: "Not Found" },
      })
    } else if (path === "/api/v1/keys" && bearer) {
      await route.fulfill({
        json: envelope({ items: [key], total: 1, pages: 1 }),
      })
    } else if (path === "/api/v1/groups/available" && bearer) {
      await route.fulfill({
        json: envelope([{ id: 9, name: "fixture-group", rate_multiplier: 1 }]),
      })
    } else if (path === "/api/v1/groups/rates" && bearer) {
      await route.fulfill({ json: envelope({ "9": 2 }) })
    } else if (path === "/api/v1/channels/available" && bearer) {
      await route.fulfill({ json: envelope([]) })
    } else if (
      path === "/v1/models" &&
      headers.authorization === `Bearer ${key.key}`
    ) {
      await route.fulfill({
        json: { data: [{ id: model }, { id: unpricedModel }] },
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
  // Leave the signed-in tab open, but run dialog actions and captures in front.
  await page.bringToFront()
  return { state, requests, site, baseUrl, worker, model, unpricedModel, key }
}

test("Luna lets the user reconnect in the same document after a rejected refresh", async ({
  context,
  page,
  extensionId,
}) => {
  const { site, baseUrl, state, requests } = await prepareLuna(context, page)
  await site.route(
    baseUrl + "/api/v1/auth/refresh",
    (route) => route.fulfill({ status: 401, json: { code: "UNAUTHORIZED" } }),
    { times: 1 },
  )
  await openAccountManagementPage({ page, extensionId })
  const dialog = await autoDetectAccountFromAddDialog(page, baseUrl)
  await expect(
    dialog.dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectErrorMessage,
    ),
  ).toBeVisible()
  expect(state.connections).toBe(0)
  await dialog.autoDetectButton.click()
  await expect(dialog.userIdInput).toHaveValue("73")
  await expect(dialog.usernameInput).toHaveValue("fixture-luna")
  expect(state.connections).toBe(1)
  expect(requests.filter(({ path }) => path === "/dashboard")).toHaveLength(1)
})

async function startLunaQuickCheckIn(
  context: BrowserContext,
  page: Page,
  extensionId: string,
  extensionDir: string,
  outputDir: string,
  verification: LunaVerification,
) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const { state, baseUrl, worker, requests } = await prepareLuna(
    context,
    page,
    verification,
  )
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
      if (verification === "completed")
        await captureVisualViews({
          page,
          extensionDir,
          id: "luna-automatic",
          ready: dialog,
          captureTarget: dialog,
          directory: process.env.AAH_VISUAL_CAPTURE_DIR ?? outputDir,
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
  return { state, requests }
}

test("Luna Quick Check-in offers reconnection if verification stops after session rotation", async ({
  context,
  page,
  extensionId,
  extensionDir,
}, testInfo) => {
  test.slow()
  const { state, requests } = await startLunaQuickCheckIn(
    context,
    page,
    extensionId,
    extensionDir,
    testInfo.outputDir,
    "abandoned",
  )
  const failure = page
    .getByRole("status")
    .filter({ hasText: /Human verification blocked check-in/i })
  await expect(failure).toBeVisible({ timeout: 30000 })
  const message = await failure.innerText()
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
  )
  const row = page
    .getByRole("row")
    .filter({ hasText: /Human verification blocked check-in/i })
  await expect(row).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    id: "luna-reconnect",
    ready: row,
    captureTarget: row,
    directory: process.env.AAH_VISUAL_CAPTURE_DIR,
  })
  expect(message).toContain("Refresh and connect browser session")
  await expect(row).toContainText("Refresh and connect browser session")
  expect(state.checked).toBe(false)
  expect(
    requests.filter(({ method }) => method === "POST").map(({ path }) => path),
  ).toEqual([
    "/api/v1/auth/refresh", // Auto Detect
    "/api/v1/auth/refresh", // Native points page
  ])
})

test("Luna Quick Check-in uses the connected tab without opening a challenge when Turnstile is disabled", async ({
  context,
  page,
  extensionId,
  extensionDir,
}, testInfo) => {
  test.slow()
  const { state, requests } = await startLunaQuickCheckIn(
    context,
    page,
    extensionId,
    extensionDir,
    testInfo.outputDir,
    "disabled",
  )
  await expect(
    page.getByRole("status").filter({ hasText: /Check-in successful/i }),
  ).toBeVisible({ timeout: 30000 })
  expect(state.checked).toBe(true)
  expect(requests.some(({ path }) => path === "/points")).toBe(false)
  expect(requests.filter(({ method }) => method === "POST")).toEqual([
    { method: "POST", path: "/api/v1/auth/refresh", bearer: false },
    { method: "POST", path: "/api/v1/user/points/check-in", bearer: true },
  ])
})

test("Luna Quick Check-in submits only in the connected document after the points page refreshes", async ({
  context,
  page,
  extensionId,
  extensionDir,
}, testInfo) => {
  test.slow()
  const { state, requests } = await startLunaQuickCheckIn(
    context,
    page,
    extensionId,
    extensionDir,
    testInfo.outputDir,
    "completed",
  )
  await expect(
    page.getByRole("status").filter({ hasText: /Check-in successful/i }),
  ).toBeVisible({ timeout: 30000 })
  await captureVisualViews({
    page,
    extensionDir,
    id: "luna-quick-checkin",
    ready: page.locator("body"),
    directory: process.env.AAH_VISUAL_CAPTURE_DIR ?? testInfo.outputDir,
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

test("Luna browser session saves the verified account, prices a selected key and reconnects after a plaza 401", async ({
  context,
  page,
  extensionId,
  extensionDir,
}, testInfo) => {
  test.slow()
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 900 })
  const capture = async (name: string) => {
    await captureVisualViews({
      page,
      extensionDir,
      id: name,
      ready: page.locator("body"),
      directory: process.env.AAH_VISUAL_CAPTURE_DIR ?? testInfo.outputDir,
    })
  }
  const { state, requests, site, baseUrl, worker, model, unpricedModel, key } =
    await prepareLuna(context, page)
  const saved = await saveAutoDetectedAccountFromApp({
    page,
    extensionId,
    serviceWorker: worker,
    baseUrl,
    siteType: SITE_TYPES.SUB2API,
    expectedSiteType: SITE_TYPES.SUB2API,
    async prepareDetectedDialog(dialog) {
      await expect(dialog.userIdInput).toHaveValue("73")
      await expect(dialog.usernameInput).toHaveValue("fixture-luna")
      await captureVisualViews({
        page,
        extensionDir,
        id: "luna-detected",
        ready: dialog.dialog,
        captureTarget: dialog.dialog,
        directory: process.env.AAH_VISUAL_CAPTURE_DIR ?? testInfo.outputDir,
      })
      await expect(dialog.sub2apiIndependentSessionOption).toHaveCount(0)
      await expect(dialog.sub2apiRefreshTokenInput).toHaveCount(0)
    },
  })
  const row = page.getByTestId(
    getAccountManagementListItemTestId(saved.accountId!),
  )
  await row.hover()
  await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
  const edit = page.getByRole("dialog", { name: "Edit Account", exact: true })
  await expect(
    edit.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput),
  ).toHaveValue("73")
  await expect(edit.locator("#account-check-in-method")).toContainText("Luna")
  await expect(
    edit.getByText(/check-in method could not be confirmed yet/i),
  ).toHaveCount(0)
  const record = (await readStoredAccounts(worker)).find(
    ({ id }) => id === saved.accountId,
  )
  expect(record?.authType).toBe(AuthTypeEnum.Cookie)
  expect(record?.account_info.access_token).toBe("")
  expect(record?.sub2apiAuth).toBeUndefined()
  expect(record?.cookieAuth?.sessionCookie).toBeFalsy()
  await capture("luna-saved")
  await expect(edit.getByText(/\bRe-detect\b/i)).toHaveCount(0)
  await expect(
    edit.getByTestId("account-dialog-redetect-button"),
  ).toHaveAccessibleName("Refresh and connect browser session")
  await expect
    .poll(() =>
      requests.some(
        ({ path, bearer }) => path === "/api/v1/user/points" && bearer,
      ),
    )
    .toBe(true)
  await verifyAccountModelCatalog({
    page,
    extensionId,
    accountId: saved.accountId!,
    expectations: {
      modelNames: [model, unpricedModel],
      runtimeKeyName: key.name,
      totalModels: 2,
    },
  })
  expect(requests).toContainEqual({
    method: "GET",
    path: "/api/v1/model-plaza",
    bearer: true,
  })
  await expect(
    page.getByText("Estimated", { exact: true }).first(),
  ).toBeVisible()
  // The fixture group doubles LiteLLM's input/output reference rates.
  await expect(page.getByText("$4.00/M").first()).toBeVisible()
  await expect(page.getByText("$12.00/M").first()).toBeVisible()
  await expect(page.getByText("fixture-group (2x)").first()).toBeVisible()
  // A model without a reference price stays callable and only loses its quote.
  await expect(
    page.getByText("No price found for this model.").first(),
  ).toBeVisible()
  await expect(page.getByText("Key group not recognized")).toHaveCount(0)
  expect(requests.filter(({ method }) => method === "POST")).toEqual([
    { method: "POST", path: "/api/v1/auth/refresh", bearer: false },
  ])
  await expect(
    page.getByText("Model data loaded successfully", { exact: true }),
  ).toBeHidden()
  await capture("luna-estimate")

  state.plaza = "expired"
  const expired = site.waitForResponse(
    (response) =>
      response.url() === baseUrl + "/api/v1/model-plaza" &&
      response.status() === 401,
  )
  await page.getByRole("button", { name: /Model plaza.*Retry/ }).click()
  await expired
  await expect(
    page.getByRole("button", { name: /Model plaza.*Retry/ }),
  ).toBeEnabled()
  await expect(
    page.getByText("The site login has expired.", { exact: false }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: model, exact: true }),
  ).toBeVisible()
  expect(state.connections).toBe(1)
  await capture("luna-expired")

  state.plaza = "restored"
  await openAccountManagementPage({ page, extensionId })
  await row.hover()
  await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
  await edit.getByTestId("account-dialog-redetect-button").click()
  await expect.poll(() => state.connections).toBe(2)
  await expect(edit.getByTestId("account-dialog-redetect-button")).toBeEnabled()
  await expect(
    edit.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput),
  ).toHaveValue("73")
  await edit.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton).click()
  await expect(edit).toBeHidden()
  await verifyAccountModelCatalog({
    page,
    extensionId,
    accountId: saved.accountId!,
    expectations: { modelNames: ["restored-model"] },
  })
  await expect(page.getByText("$6.00/M").first()).toBeVisible()
  await expect(page.getByText("$18.00/M").first()).toBeVisible()
  expect(
    requests.filter(({ method }) => method === "POST").map(({ path }) => path),
  ).toEqual(["/api/v1/auth/refresh", "/api/v1/auth/refresh"])
  const accounts = await readStoredAccounts(worker)
  expect(accounts).toHaveLength(1)
  expect(accounts[0]?.id).toBe(saved.accountId)
  expect(JSON.stringify(accounts)).not.toContain("fixture-browser-bearer")
  await capture("luna-restored")
})
