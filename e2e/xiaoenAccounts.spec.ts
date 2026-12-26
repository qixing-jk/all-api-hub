import type { BrowserContext, Locator } from "@playwright/test"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { DIALOG_MODES } from "~/constants/dialogModes"
import { SITE_TYPES } from "~/constants/siteType"
import {
  getAccountManagementSiteTypeOptionTestId,
  ACCOUNT_MANAGEMENT_TEST_IDS as ids,
} from "~/features/AccountManagement/testIds"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  COOKIE_OVERRIDE_SCOPES,
  getServiceWorker,
  readCookieOverrides,
} from "~~/e2e/utils/extensionState"
import {
  autoDetectAccountFromAddDialog,
  expectAccountListItemVisible,
  openAccountManagementPage,
  waitForSavedAccount,
} from "~~/e2e/utils/realSite/accountAdd"

const CONSOLES = {
  Free: "https://free.supxh.xin",
  Go: "https://go.toter.me",
} as const
const SAVED_COOKIE = "auth_token=fixture"

function createXiaoenAccount(
  overrides: Parameters<typeof createStoredAccount>[0],
) {
  return createStoredAccount({
    site_type: SITE_TYPES.XIAOEN,
    authType: AuthTypeEnum.Cookie,
    account_info: { access_token: "" },
    ...overrides,
  })
}

/** Exercise local validation and persistence without contacting either console. */
async function prepareManualEntry(context: BrowserContext) {
  await context.route(
    /^https?:\/\/(free\.supxh\.xin|go\.toter\.me|another\.example)\b/,
    (route) => route.abort(),
  )
  return getServiceWorker(context)
}

async function openEditor(row: Locator) {
  await row.hover()
  await row.getByTestId(ids.rowEditButton).click()
}

function sessionCookie(dialog: Locator) {
  return dialog.getByRole("textbox", { name: /^Session Cookie/ })
}

async function addConsoleCookie(
  context: BrowserContext,
  url: string,
  value: string,
) {
  await context.addCookies([
    { name: "auth_token", value, url, httpOnly: true, secure: true },
  ])
}

const signedOut = { status: 401, json: { success: false, message: "未登录" } }

test.use({ isolatedProfile: true })

test.beforeEach(async ({ page, context, extensionId }, testInfo) => {
  testInfo.annotations.push({ type: "extension", description: extensionId })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await seedUserPreferences(await getServiceWorker(context), {
    usageHistory: { enabled: false },
    accountAutoRefresh: { enabled: false, refreshOnOpen: false },
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    autoProvisionKeyOnAccountAdd: false,
    siteAnnouncementNotifications: {
      enabled: false,
      notificationEnabled: false,
    },
  })
})

for (const [mode, destination, capture] of [
  [DIALOG_MODES.ADD, "https://go.toter.me:8443", "add"],
  [DIALOG_MODES.ADD, "https://another.example:8443", "custom"],
  [DIALOG_MODES.EDIT, "http://free.supxh.xin", "edit"],
] as const) {
  test(`Xiaoen accepts ${destination} on ${mode} without a stored Cookie`, async ({
    context,
    page,
    extensionId,
  }, testInfo) => {
    const worker = await prepareManualEntry(context)
    const editing = mode === DIALOG_MODES.EDIT
    const saved = createXiaoenAccount({
      site_url: CONSOLES.Free,
      site_name: "My Xiaoen",
    })
    if (editing) await seedStoredAccounts(worker, [saved])
    await openAccountManagementPage({ page, extensionId })
    const dialog = page.getByTestId(ids.accountDialog)
    const url = dialog.getByTestId(ids.siteUrlInput)
    if (editing) {
      const row = await expectAccountListItemVisible(page, saved.id)
      await openEditor(row)
      await expect(sessionCookie(dialog)).toHaveValue("")
      await url.fill(destination)
    } else {
      await page.getByTestId(ids.addAccountButton).click()
      await url.fill(destination)
      await dialog.getByTestId(ids.manualAddButton).click()
      await dialog.getByTestId(ids.siteTypeTrigger).click()
      await page
        .getByTestId(
          getAccountManagementSiteTypeOptionTestId(SITE_TYPES.XIAOEN),
        )
        .click()
      await dialog.getByTestId(ids.siteNameInput).fill("My Xiaoen")
      await dialog.getByTestId(ids.userIdInput).fill("1")
      await dialog.getByTestId(ids.exchangeRateInput).fill("7")
    }
    const auth = dialog.getByTestId(ids.authTypeTrigger)
    // The manual form keeps the URL's initial auth choice on a site type change.
    if (capture === "custom") {
      await expect(auth).toHaveAttribute(
        "data-auth-type",
        AuthTypeEnum.AccessToken,
      )
      await dialog.screenshot({
        path: testInfo.outputPath("custom-initial.png"),
        animations: "disabled",
      })
      await auth.click()
      await page.getByRole("option", { name: "Cookie Authentication" }).click()
    }
    await expect(auth).toHaveAttribute("data-auth-type", AuthTypeEnum.Cookie)
    await url.press("Tab")
    await expect(url).not.toHaveAttribute("aria-invalid", "true")
    await expect(sessionCookie(dialog)).toHaveValue("")
    await dialog.screenshot({
      path: testInfo.outputPath(capture + ".png"),
      animations: "disabled",
    })
    await dialog.getByTestId(ids.confirmAddButton).click()
    await expect(dialog).toBeHidden()
    const accounts = await readStoredAccounts(worker)
    expect(accounts[0]?.cookieAuth?.sessionCookie).toBeFalsy()
    expect(accounts).toMatchObject([
      {
        ...(editing ? { id: saved.id } : {}),
        site_url: destination,
        site_name: "My Xiaoen",
        site_type: "xiaoen",
        authType: "cookie",
        account_info: { id: "1" },
      },
    ])
  })
}

test("Xiaoen keeps the Cookie and check-in on a dashboard path but isolates a new origin after 401", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  const worker = await getServiceWorker(context)
  const reads: string[] = []
  let recovered = false
  await addConsoleCookie(context, CONSOLES.Go, "expired-go")
  for (const origin of Object.values(CONSOLES)) {
    await context.route(origin + "/**", (route) => {
      const request = route.request()
      expect(request.method()).toBe("GET")
      if (new URL(request.url()).pathname !== "/api/auth/me")
        return route.abort()
      reads.push(origin)
      if (origin === CONSOLES.Go && recovered)
        return route.fulfill({
          json: {
            success: true,
            data: {
              id: "1",
              username: "e2e-user",
              hasSignedInToday: false,
              quota: 5000,
            },
          },
        })
      return route.fulfill(signedOut)
    })
  }
  const methodId = AUTO_CHECKIN_METHOD_IDS.XiaoenDailyCheckIn
  const observedAt = Date.now()
  const saved = createXiaoenAccount({
    site_url: CONSOLES.Free,
    site_name: "肖恩 AI",
    cookieAuth: { sessionCookie: SAVED_COOKIE },
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: "automatic", methodId },
      methodKnowledge: {
        lastFullDiscoveryAt: observedAt,
        methods: {
          [methodId]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt },
            },
            status: {
              outcome: "known",
              today: "checked",
              evidence: { source: "probe", observedAt },
            },
          },
        },
      },
    },
  })
  await seedStoredAccounts(worker, [saved])
  await openAccountManagementPage({ page, extensionId })
  const row = await expectAccountListItemVisible(page, saved.id)
  const dialog = page.getByTestId(ids.accountDialog)
  const url = dialog.getByTestId(ids.siteUrlInput)
  const checked = row.getByRole("button", { name: /^Checked in today/ })
  const captureFilter = async (name: string, expected: RegExp) => {
    await expect(page.getByText("Account updated successfully")).toBeHidden()
    await page.getByTitle("All check-in states").click()
    const option = page.getByRole("option", { name: expected })
    await expect(option).toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath(name + ".png"),
      animations: "disabled",
    })
    await expect(option).toHaveAttribute("data-count", "1")
    await page.keyboard.press("Escape")
  }
  const waitForFailedRefresh = (baseUrl: string, previousSync: number) =>
    waitForSavedAccount({
      serviceWorker: worker,
      siteType: SITE_TYPES.XIAOEN,
      baseUrl,
      predicate: (account) =>
        account.id === saved.id &&
        account.last_sync_time > previousSync &&
        !!account.health.reason?.includes("401"),
    })
  await expect(checked).toBeVisible()
  await openEditor(row)
  await expect(sessionCookie(dialog)).toHaveValue(SAVED_COOKIE)
  const grant = dialog.getByTestId(ids.cookiePermissionGrantButton)
  if (await grant.isVisible()) await grant.click()
  await url.fill(CONSOLES.Free + "/dashboard")
  await expect(sessionCookie(dialog)).toHaveValue(SAVED_COOKIE)
  await dialog.getByTestId(ids.confirmAddButton).click()
  await expect(dialog).toBeHidden()
  const original = await waitForFailedRefresh(
    CONSOLES.Free,
    saved.last_sync_time,
  )
  expect(new Set(reads)).toEqual(new Set([CONSOLES.Free]))
  reads.length = 0
  expect(original).toMatchObject({
    cookieAuth: { sessionCookie: SAVED_COOKIE },
    checkIn: saved.checkIn,
  })

  await expect(checked).toBeVisible()
  await captureFilter("same-origin", /^Checked in/)
  await openEditor(row)
  await expect(sessionCookie(dialog)).toHaveValue(SAVED_COOKIE)
  await url.fill(new URL(CONSOLES.Go).hostname)
  await url.press("Tab")
  await expect(sessionCookie(dialog)).toHaveValue("")
  await dialog.screenshot({
    path: testInfo.outputPath("stored-go.toter.me.png"),
    animations: "disabled",
  })
  await dialog.getByTestId(ids.confirmAddButton).click()
  await expect(dialog).toBeHidden()
  const changed = await waitForFailedRefresh(
    CONSOLES.Go,
    original.last_sync_time,
  )
  expect(new Set(reads)).toEqual(new Set([CONSOLES.Go]))
  await expect(row.getByTestId(ids.rowOpenButton)).toHaveAttribute(
    "title",
    /go\.toter\.me/,
  )
  await captureFilter("changed-origin", /^Configuration \/ method unavailable/)
  await page.getByTitle("All check-in states").click()
  await page.getByRole("option", { name: /^Checked in/ }).click()
  await expect(row).toBeHidden()
  await page.getByTitle("Checked in", { exact: true }).click()
  await page.getByRole("option", { name: /^All check-in states/ }).click()
  expect(await readStoredAccounts(worker)).toHaveLength(1)
  expect(changed.checkIn).toEqual({
    ...original.checkIn,
    methodKnowledge: { methods: {} },
  })
  await expect(checked).toBeHidden()
  expect(changed.cookieAuth?.sessionCookie).toBeFalsy()
  const redetect = row.getByRole("button", {
    name: /^Check-in method needs re-detection/,
  })
  await expect(redetect).toBeVisible()
  reads.length = 0
  recovered = true
  await addConsoleCookie(context, CONSOLES.Go, "restored-go")
  await redetect.click()
  await expect(
    row.getByRole("button", { name: /^Not checked in today/ }),
  ).toBeVisible()
  expect(new Set(reads)).toEqual(new Set([CONSOLES.Go]))
  const restored = await waitForSavedAccount({
    serviceWorker: worker,
    siteType: SITE_TYPES.XIAOEN,
    baseUrl: CONSOLES.Go,
    predicate: (account) => account.id === saved.id,
  })
  expect(
    restored.checkIn.methodKnowledge.methods[methodId]?.status,
  ).toMatchObject({ today: "not_checked" })
  await captureFilter("redetected", /^Not checked in/)
})

test("Xiaoen keeps both console accounts independent in one browser", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  const free = {
    origin: CONSOLES.Free,
    id: "free-account",
    quota: 36000,
    checked: true,
  }
  const go = {
    origin: CONSOLES.Go,
    id: "go-account",
    quota: 12500,
    checked: false,
  }
  const consoles = [free, go]
  const reads: string[] = []
  let expired = false
  const worker = await getServiceWorker(context)
  for (const site of consoles) {
    await addConsoleCookie(context, site.origin, site.id)
    await context.route(site.origin + "/**", async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      const headers = await request.allHeaders()
      expect(request.method()).toBe("GET")
      if (headers.cookie) expect(headers.cookie).toBe("auth_token=" + site.id)
      if (path === "/api/auth/me") {
        const login = headers.cookie
          ? [headers.cookie]
          : await readCookieOverrides(
              worker,
              request.url(),
              COOKIE_OVERRIDE_SCOPES.Extension,
            )
        expect(login).toEqual(["auth_token=" + site.id])
        reads.push(site.id)
        if (site === go && expired) return route.fulfill(signedOut)
        return route.fulfill({
          json: {
            success: true,
            data: {
              id: site.id,
              username: site.id,
              quota: site.quota,
              dailyQuota: 2000,
              permanentQuota: site.quota - 2000,
              hasSignedInToday: site.checked,
            },
          },
        })
      }
      if (path.startsWith("/api/"))
        return route.fulfill({ status: 404, json: { success: false } })
      return route.fulfill({
        contentType: "text/html",
        body: "<title>肖恩 AI</title>",
      })
    })
  }
  await openAccountManagementPage({ page, extensionId })
  for (const site of consoles) {
    const form = await autoDetectAccountFromAddDialog(
      page,
      site.origin,
      async () => {
        const grant = page.getByTestId(ids.cookiePermissionGrantButton)
        if (await grant.isVisible()) await grant.click()
      },
    )
    await expect(form.userIdInput).toBeVisible({ timeout: 30000 })
    await expect(form.dialog.getByTestId(ids.authTypeTrigger)).toHaveAttribute(
      "data-auth-type",
      "cookie",
    )
    await expect(form.userIdInput).toHaveValue(site.id)
    await expect(form.siteTypeTrigger).toHaveAttribute(
      "data-site-type",
      "xiaoen",
    )
    await form.dialog.screenshot({
      path: testInfo.outputPath(site.id + "-detect.png"),
      animations: "disabled",
    })
    await expect(form.siteNameInput).toHaveValue("肖恩 AI")
    await form.confirmAddButton.click()
    const saved = await waitForSavedAccount({
      serviceWorker: worker,
      baseUrl: site.origin,
      siteType: SITE_TYPES.XIAOEN,
      // The initial save contains an empty snapshot until the first refresh finishes.
      predicate: (account) =>
        account.account_info.balance?.positions.length === 3,
    })
    expect(saved).toMatchObject({
      authType: "cookie",
      site_name: "肖恩 AI",
      site_url: site.origin,
      account_info: { id: site.id },
    })
    const row = await expectAccountListItemVisible(page, saved.id)
    await expect(row).toContainText(site.quota / 1000 + "K credits")
    await expect(row).toContainText(site.id)
    await expect(row.getByTestId(ids.rowOpenButton)).toHaveAttribute(
      "title",
      new RegExp(site.origin.replaceAll(".", "\\.")),
    )
    expect(saved.account_info.balance?.positions).toMatchObject([
      { id: "available", amount: { value: String(site.quota) } },
      { id: "permanent", amount: { value: String(site.quota - 2000) } },
      { id: "daily", amount: { value: "2000" } },
    ])
    expect(saved.checkIn).toMatchObject({
      selection: { mode: "automatic", methodId: "xiaoen:daily-checkin" },
      methodKnowledge: {
        methods: {
          "xiaoen:daily-checkin": {
            status: { today: site.checked ? "checked" : "not_checked" },
          },
        },
      },
    })
  }
  const accounts = await readStoredAccounts(worker)
  expect(accounts).toHaveLength(2)
  const selected = accounts.find((account) => account.site_url === go.origin)!
  const row = await expectAccountListItemVisible(page, selected.id)
  const capture = async (name: string) =>
    page.getByTestId(ids.accountListView).screenshot({
      path: testInfo.outputPath(name + ".png"),
      animations: "disabled",
    })
  const refresh = async () => {
    await row.hover({ position: { x: 8, y: 8 } })
    await row.getByTestId(ids.rowMoreActionsButton).press("Enter")
    await page.getByTestId(ids.rowRefreshMenuItem).click()
  }
  const current = async () =>
    (await readStoredAccounts(worker)).find(
      (account) => account.id === selected.id,
    )!
  await capture("both")
  const search = page.getByRole("textbox", { name: /enter site information/i })
  await search.fill(new URL(go.origin).hostname)
  await expect(row).toContainText(go.origin)
  await expect(page.getByTestId(ids.accountListView)).not.toContainText(free.id)
  await capture("search")
  await search.clear()
  await search.blur()
  await expect(page.getByTestId(ids.accountListView)).toContainText(free.id)
  await page.setViewportSize({ width: 390, height: 844 })
  await capture("narrow")
  await page.setViewportSize({ width: 1440, height: 1000 })
  reads.length = 0
  expired = true
  await refresh()
  await expect
    .poll(async () => (await current()).health)
    .toMatchObject({
      status: "warning",
      code: "authentication_required",
      reason: expect.stringContaining("401"),
    })
  const health = row.getByRole("button", {
    name: "Click to refresh health status",
  })
  await health.focus()
  await health.hover()
  await expect(page.getByText(/HTTP 401: 未登录/).first()).toBeVisible()
  await expect(row).toContainText("12.5K credits")
  await page.screenshot({
    path: testInfo.outputPath("expired.png"),
    animations: "disabled",
  })
  await page.mouse.move(0, 0)
  expired = false
  go.quota = 18500
  await refresh()
  await expect(row).toContainText("18.5K credits")
  expect((await current()).health.status).toBe(SiteHealthStatus.Healthy)
  const original = accounts.find((account) => account.site_url === free.origin)!
  expect(
    (await readStoredAccounts(worker)).find(
      (account) => account.id === original.id,
    ),
  ).toEqual(original)
  expect(new Set(reads)).toEqual(new Set([go.id]))
  await page.mouse.move(0, 0)
  await page.getByTestId(ids.addAccountButton).focus()
  await capture("recovered")
  await health.hover()
  await expect(page.getByText(/HTTP 401: 未登录/)).toBeHidden()
})
