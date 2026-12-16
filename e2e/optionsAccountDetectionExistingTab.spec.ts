import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  E2E_NEW_API_RC22_AUTH,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getManifestRequiredPermissions,
  getPlasmoStorageJsonValue,
  getServiceWorker,
  requestAndExpectOptionalPermissions,
} from "~~/e2e/utils/extensionState"
import { openAccountManagementPage } from "~~/e2e/utils/realSite/accountAdd"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { withUiCreatedAccount } from "~~/scripts/cdp/sandbox.mjs"
import {
  assertAccountDetectionOutcome,
  detectAccountSiteType,
} from "~~/scripts/flows/auto-detect.mjs"

test("scoped-token New API detection from the URL field preserves identity and guides the missing Access Token", async ({
  context,
  page,
  extensionId,
}) => {
  const baseUrl = "https://scoped-token-detection.example.invalid"
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await stubNewApiSiteRoutes(context, {
    baseUrl,
    dashboardAuthMode: "auth-bundle",
  })
  await context.route(`${baseUrl}/security`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<h1 id="security-access">Security settings</h1>',
    }),
  )
  await context.route(`${baseUrl}/api/user/self`, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: { id: 1, username: "e2e-user", quota: 500000 },
      },
    }),
  )
  let credentialWrites = 0
  let scopedProbes = 0
  await context.route(`${baseUrl}/api/user/access_tokens`, (route) => {
    if (route.request().method() !== "GET") credentialWrites++
    else scopedProbes++
    return route.fulfill({ json: { success: true, data: [] } })
  })
  await context.route(`${baseUrl}/api/user/token`, (route) => {
    credentialWrites++
    return route.fulfill({
      status: 403,
      json: { success: false, code: "AUTH_INSUFFICIENT_PRIVILEGE" },
    })
  })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    autoProvisionKeyOnAccountAdd: false,
  })
  const site = await context.newPage()
  await site.goto(baseUrl)
  await openAccountManagementPage({ page, extensionId })
  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton).click()
  const dialog = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)
  const siteUrlInput = dialog.getByRole("combobox", { name: "Site URL" })
  await expect(
    dialog.getByRole("button", { name: "Choose from recently active tabs" }),
  ).toBeVisible()
  await siteUrlInput.fill(baseUrl)
  await expect(siteUrlInput).toHaveAttribute("aria-expanded", "true")
  await siteUrlInput.press("Escape")
  await expect(siteUrlInput).toHaveAttribute("aria-expanded", "false")
  await siteUrlInput.press("Enter")
  await expect(
    dialog.getByRole("heading", { name: /Add an Access Token for/ }),
  ).toBeVisible({ timeout: 30_000 })
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectErrorMessage),
  ).toContainText(`e2e-user · ${new URL(baseUrl).host}`)
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput),
  ).toHaveValue("")
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton),
  ).toHaveCount(0)
  await dialog.getByRole("button", { name: "Token instructions" }).click()
  await expect(
    page.getByText(/open your profile or security settings on the site/),
  ).toBeVisible()
  await page.keyboard.press("Escape")

  const openSecurity = dialog.getByRole("button", {
    name: "Get from site",
    exact: true,
  })
  await expect(openSecurity).toBeEnabled()
  const previousPages = new Set(context.pages())
  await openSecurity.click()
  // tabs.create may navigate before Playwright attaches route interception.
  // A failed initial navigation can replace its Page with an error document.
  // Resolve the live new page before replaying only this fixture GET.
  let destination = ""
  await expect
    .poll(async () => {
      destination = await worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        })
        return tab?.url ?? ""
      })
      return destination
    })
    .toBe(`${baseUrl}/security#security-access`)
  const newPages = () =>
    context.pages().filter((candidate) => !previousPages.has(candidate))
  await expect.poll(() => newPages().length).toBe(1)
  const security = newPages()[0]!
  await security.goto(destination)
  await expect(
    security.getByRole("heading", { name: "Security settings" }),
  ).toBeVisible()
  await page.bringToFront()
  await dialog.getByRole("button", { name: "Open full form" }).click()
  await assertAccountDetectionOutcome({
    page,
    expectedType: SITE_TYPES.NEW_API,
    fields: {
      userIdInput: "1",
      usernameInput: "e2e-user",
      siteUrlInput: baseUrl,
      accessTokenInput: "",
    },
    guidance:
      "Create a scoped token in the extension, or copy an existing token from the site.",
    saveState: "enabled",
  })
  expect(credentialWrites).toBe(0)
  expect(scopedProbes).toBeGreaterThan(0)
  expect(
    (await readStoredAccounts(worker)).filter(
      (account) => account.site_url === baseUrl,
    ),
  ).toEqual([])
})

test.describe("upgraded AnyRouter deployment", () => {
  // The fixture uses the canonical hostname. Unintercepted requests stay local.
  test.use({
    isolatedProfile: true,
    contextOptions: { proxy: { server: "http://127.0.0.1:1" } },
  })

  test("migrates an existing account in its edit dialog after token verification", async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    test.setTimeout(120_000)
    const baseUrl = "https://anyrouter.top"
    const token = "e2e-anyrouter-scoped-pat"
    const account = createStoredAccount({
      site_url: baseUrl,
      site_name: "My AnyRouter account",
      site_type: SITE_TYPES.ANYROUTER,
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "session=old-anyrouter-cookie" },
      account_info: { access_token: "" },
      notes: "Keep this note",
      checkIn: {
        automaticExecutionEnabled: false,
        selection: {
          mode: "automatic",
          methodId: AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
        },
      },
    })
    const writes: string[] = []
    const probes: {
      temporaryPage: boolean
      userId?: string
      cookieRules: string[]
    }[] = []
    await forceExtensionLanguage(page, "en")
    await stubLlmMetadataIndex(context)
    await stubNewApiSiteRoutes(context, {
      baseUrl,
      title: "Any Router",
      systemName: "Any Router",
      dashboardAuthMode: "auth-bundle",
      accessToken: token,
    })
    const worker = await getServiceWorker(context)
    const readProbeCookies = () =>
      worker.evaluate(async (url) => {
        const rules = await chrome.declarativeNetRequest.getSessionRules()
        return rules
          .filter(
            ({ condition }) =>
              condition.tabIds?.length === 1 &&
              condition.regexFilter &&
              new RegExp(condition.regexFilter).test(url),
          )
          .flatMap(({ action }) => action.requestHeaders ?? [])
          .filter(
            ({ header, operation }) =>
              header.toLowerCase() === "cookie" && operation === "set",
          )
          .map(({ value }) => value ?? "")
      }, `${baseUrl}/api/user/self`)
    await context.route(`${baseUrl}/api/user/self`, async (route) => {
      const request = route.request()
      const authorization = request.headers().authorization
      // Further reads can come from the normal post-save refresh.
      if (authorization === `Bearer ${token}` && probes.length < 3) {
        // Playwright intercepts the request before Chromium applies DNR. Inspect
        // the live tab-scoped Cookie overrides while this fetch is pending.
        probes.push({
          temporaryPage:
            !request.serviceWorker() &&
            request.frame().page() !== site &&
            new URL(request.frame().url()).origin === baseUrl,
          userId: request.headers()["new-api-user"],
          cookieRules: await readProbeCookies(),
        })
        if (probes.length === 1) {
          return route.fulfill({
            contentType: "text/html",
            body: '<html><script>const marker = "acw_sc__v2";</script></html>',
          })
        }
        if (probes.length === 2) {
          return route.fulfill({ json: { success: true, data: { id: 2 } } })
        }
      }
      return authorization === `Bearer ${token}` ||
        authorization === `Bearer ${E2E_NEW_API_RC22_AUTH.dashboardToken}`
        ? route.fulfill({
            json: {
              success: true,
              data: { id: 1, username: "e2e-user", quota: 1000 },
            },
          })
        : route.fulfill({
            status: 401,
            json: { success: false, code: "AUTH_UNAUTHORIZED" },
          })
    })
    await context.route(`${baseUrl}/api/user/checkin**`, (route) => {
      const request = route.request()
      if (request.method() !== "GET") writes.push(request.method())
      if (request.headers().authorization !== `Bearer ${token}`)
        return route.fulfill({ status: 401, json: { success: false } })
      return route.fulfill({
        json: {
          success: true,
          data: {
            enabled: true,
            stats: { checked_in_today: true, records: [] },
          },
        },
      })
    })
    await context.route(`${baseUrl}/api/user/token`, (route) => {
      writes.push("legacy-token")
      return route.fulfill({ status: 404, json: { success: false } })
    })
    await context.route(`${baseUrl}/api/user/access_tokens`, (route) => {
      if (route.request().method() !== "GET") writes.push("scoped-token")
      return route.fulfill({ json: { success: true, data: [] } })
    })
    await seedUserPreferences(worker, {
      autoProvisionKeyOnAccountAdd: false,
      tempWindowFallback: { enabled: true, tempContextMode: "tab" },
    })
    await seedStoredAccounts(worker, [account])
    const site = await context.newPage()
    await site.goto(baseUrl)
    await openAccountManagementPage({ page, extensionId })
    await page.bringToFront()
    const required = await getManifestRequiredPermissions(page)
    await requestAndExpectOptionalPermissions(
      page,
      ["cookies", "declarativeNetRequestWithHostAccess"].filter(
        (permission) => !required.includes(permission),
      ),
    )
    const accountRow = page.getByTestId(
      getAccountManagementListItemTestId(account.id),
    )
    await expect(accountRow).toBeVisible()
    await accountRow.hover()
    await accountRow
      .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton)
      .click()
    const dialog = page.getByRole("dialog", { name: "Edit Account" })
    const siteType = dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger,
    )
    await expect(siteType).toHaveAttribute(
      "data-site-type",
      SITE_TYPES.ANYROUTER,
    )
    await captureVisualViews({
      page,
      ready: siteType,
      captureTarget: dialog,
      id: "anyrouter-migration-saved-account",
      extensionDir,
      useConfiguredViews: false,
    })
    await dialog.getByRole("button", { name: "Re-detect" }).click()
    await expect(siteType).toHaveAttribute(
      "data-site-type",
      SITE_TYPES.ANYROUTER,
      { timeout: 30_000 },
    )
    const transition = page.getByTestId("account-dialog-protocol-transition")
    await expect(transition).toContainText("Review the site protocol change")
    await expect(transition).toBeFocused()
    const migrationDialog = page.getByRole("dialog", {
      name: "Review the site protocol change",
    })
    await expect(migrationDialog).toBeVisible()
    await expect(migrationDialog).toContainText("AnyRouter")
    await expect(migrationDialog).toContainText("New API")
    await expect(migrationDialog).toContainText("Cookie")
    await expect(migrationDialog).toContainText("Access Token")
    await expect(migrationDialog).toContainText(
      "A new access token will be required",
    )
    await expect(migrationDialog).toContainText(
      "Balance history, tags, notes, exchange rate, and automatic check-in settings stay unchanged.",
    )
    await expect(migrationDialog.getByRole("button")).toHaveCount(2)
    expect(await readStoredAccounts(worker)).toMatchObject([
      { id: account.id, site_type: SITE_TYPES.ANYROUTER },
    ])
    const keepCurrentSetup = migrationDialog.getByRole("button", {
      name: "Keep current setup",
    })
    const confirmMigration = migrationDialog.getByRole("button", {
      name: "Switch and add token",
    })
    const originalViewport = page.viewportSize()!
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 960 })
      await migrationDialog.focus()
      await page.keyboard.press("Tab")
      await expect(keepCurrentSetup).toBeFocused()
      await page.keyboard.press("Tab")
      await expect(confirmMigration).toBeFocused()
      const keepBounds = await keepCurrentSetup.boundingBox()
      const confirmBounds = await confirmMigration.boundingBox()
      expect(keepBounds).not.toBeNull()
      expect(confirmBounds).not.toBeNull()
      if (width < 640) {
        expect(keepBounds!.y + keepBounds!.height).toBeLessThanOrEqual(
          confirmBounds!.y,
        )
      } else {
        expect(keepBounds!.x + keepBounds!.width).toBeLessThanOrEqual(
          confirmBounds!.x,
        )
      }
    }
    await page.setViewportSize(originalViewport)
    await captureVisualViews({
      page,
      ready: migrationDialog,
      captureTarget: migrationDialog,
      id: "anyrouter-migration-review-before-apply",
      extensionDir,
      views: [
        { id: "desktop-light", width: 1440, height: 960, theme: "light" },
        { id: "desktop-dark", width: 1440, height: 960, theme: "dark" },
        { id: "360-light", width: 360, height: 640, theme: "light" },
        { id: "360-dark", width: 360, height: 640, theme: "dark" },
      ],
    })
    await migrationDialog.focus()
    await page.keyboard.press("Tab")
    await expect(
      migrationDialog.getByRole("button", { name: "Keep current setup" }),
    ).toBeFocused()
    await page.keyboard.press("Tab")
    await expect(confirmMigration).toBeFocused()
    await confirmMigration.click()
    await expect(siteType).toHaveAttribute(
      "data-site-type",
      SITE_TYPES.NEW_API,
      { timeout: 30_000 },
    )
    const tokenInput = dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput,
    )
    await expect(tokenInput).toBeEmpty()
    await expect(
      dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput),
    ).toHaveValue("1")
    await expect(
      dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteNameInput),
    ).toHaveValue(account.site_name)
    await expect(
      dialog.getByRole("button", { name: "Get from site" }),
    ).toBeVisible()
    expect(await readStoredAccounts(worker)).toMatchObject([
      { id: account.id, site_type: SITE_TYPES.ANYROUTER },
    ])
    await captureVisualViews({
      page,
      ready: tokenInput,
      captureTarget: dialog,
      id: "anyrouter-migration-token-guidance",
      extensionDir,
      useConfiguredViews: false,
    })

    await context.addCookies([
      { url: baseUrl, name: "session", value: "other-account", httpOnly: true },
      { url: baseUrl, name: "acw_sc__v2", value: "clearance" },
    ])
    await tokenInput.fill(token)
    const save = dialog.getByRole("button", { name: "Save & migrate" })
    // Keep both confirmation attempts within the warning's lifetime, even
    // when the runner takes several seconds to stabilize a pointer target.
    const now = Date.now()
    await page.clock.install({ time: now })
    await page.clock.pauseAt(now + 1000)
    await save.click()
    const retry = page.getByRole("button", { name: "Migrate anyway" })
    await expect(retry).toBeVisible({ timeout: 30_000 })
    const warning = page.getByRole("status").filter({ has: retry })
    await expect(warning).toContainText("later data reads may fail")
    await captureVisualViews({
      page,
      ready: retry,
      captureTarget: warning,
      waitForAnimationFrames: false,
      useConfiguredViews: false,
      id: "anyrouter-migration-unverified",
      extensionDir,
    })
    const expectProbe = (index: number, clearance: string) => {
      expect(probes).toHaveLength(index + 1)
      expect(probes[index]).toMatchObject({ temporaryPage: true, userId: "1" })
      const rules = probes[index]!.cookieRules
      expect(rules).toHaveLength(1)
      const cookies = rules[0]!.split(/;\s*/)
      expect(cookies).toContain(`acw_sc__v2=${clearance}`)
      expect(cookies).not.toContainEqual(expect.stringMatching(/^session=/))
    }
    expectProbe(0, "clearance")
    const balance = dialog.getByLabel("Manual Balance (USD)")
    await balance.fill("-1")
    await retry.click()
    await expect(balance).toBeFocused()
    await expect(balance).toHaveAttribute("aria-invalid", "true")
    await expect(retry).toBeEnabled()
    expectProbe(0, "clearance")
    await captureVisualViews({
      page,
      ready: balance,
      captureTarget: dialog,
      waitForAnimationFrames: false,
      useConfiguredViews: false,
      id: "anyrouter-migration-invalid-balance",
      extensionDir,
    })
    await balance.clear()
    await context.addCookies([
      { url: baseUrl, name: "acw_sc__v2", value: "renewed" },
    ])
    await retry.click()
    await page.clock.resume()
    const mismatch = page.getByText(
      /The detected account does not match the current account/,
    )
    await expect(mismatch).toBeVisible({ timeout: 30_000 })
    await captureVisualViews({
      page,
      ready: mismatch,
      captureTarget: mismatch,
      useConfiguredViews: false,
      beforeCapture: () => mismatch.hover(),
      id: "anyrouter-migration-mismatch",
      extensionDir,
    })
    expectProbe(1, "renewed")
    await expect.poll(readProbeCookies).toEqual([])
    expect(await readStoredAccounts(worker)).toMatchObject([
      {
        id: account.id,
        site_type: SITE_TYPES.ANYROUTER,
        cookieAuth: account.cookieAuth,
      },
    ])
    await save.click()
    await expect(dialog).toBeHidden({ timeout: 30_000 })
    const saved = await readStoredAccounts(worker)
    expect(saved).toMatchObject([
      {
        id: account.id,
        site_name: account.site_name,
        site_type: SITE_TYPES.NEW_API,
        authType: AuthTypeEnum.AccessToken,
        account_info: { id: "1", access_token: token },
        notes: account.notes,
        checkIn: {
          automaticExecutionEnabled: false,
          selection: { methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn },
        },
      },
    ])
    expect(saved[0]?.cookieAuth).toBeUndefined()
    expectProbe(2, "renewed")
    expect(await context.cookies(baseUrl)).toContainEqual(
      expect.objectContaining({ name: "session", value: "other-account" }),
    )
    expect(writes).toEqual([])
  })
})

for (const dashboardAuthMode of ["legacy", "auth-bundle"] as const) {
  test(`Options reads an existing ${dashboardAuthMode} account tab without opening another page`, async ({
    context,
    page,
    extensionId,
  }) => {
    const baseUrl = "https://options-existing-tab.example.invalid"
    await forceExtensionLanguage(page, "en")
    await stubLlmMetadataIndex(context)
    await stubNewApiSiteRoutes(context, { baseUrl, dashboardAuthMode })
    await seedUserPreferences(await getServiceWorker(context), {
      autoFillCurrentSiteUrlOnAccountAdd: false,
      autoProvisionKeyOnAccountAdd: false,
    })

    const sitePage = await context.newPage()
    await sitePage.goto(baseUrl)
    if (dashboardAuthMode === "legacy") {
      await sitePage.evaluate(() => {
        localStorage.setItem(
          "user",
          JSON.stringify({ id: 1, username: "e2e-user" }),
        )
      })
    }

    await openAccountManagementPage({ page, extensionId })
    await page.bringToFront()
    await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton).click()
    const dialog = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)
    await dialog
      .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput)
      .fill(baseUrl)

    const openedPages: string[] = []
    context.on("page", (openedPage) => openedPages.push(openedPage.url()))
    await detectAccountSiteType({ page, expectedType: SITE_TYPES.NEW_API })
    await assertAccountDetectionOutcome({
      page,
      expectedType: SITE_TYPES.NEW_API,
      fields: {
        userIdInput: "1",
        usernameInput: "e2e-user",
        siteUrlInput: baseUrl,
        accessTokenInput: "e2e-token",
      },
      saveState: "enabled",
    })
    expect(openedPages).toEqual([])
    expect(sitePage.isClosed()).toBe(false)
    expect(page.isClosed()).toBe(false)
  })
}

test("Options detects and saves a white-label AuthBundle account through a temporary tab", async ({
  context,
  page,
  extensionId,
}) => {
  const baseUrl = "https://options-nailao-detection.example.invalid"
  const origin = new URL(baseUrl).origin
  const managementPat = E2E_NEW_API_RC22_AUTH.managementPat
  const dashboardToken = E2E_NEW_API_RC22_AUTH.dashboardToken
  let unauthorizedSelfReads = 0

  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await stubNewApiSiteRoutes(context, {
    baseUrl,
    title: "奶酪公益站 - 免费AI公益站｜注册即送额度，每日签到",
    systemName: "奶酪公益站",
    dashboardAuthMode: "auth-bundle",
    accessToken: managementPat,
  })
  await context.route(`${origin}/api/user/self`, async (route) => {
    const authorization = route.request().headers()["authorization"]
    const isDashboardRequest = authorization === `Bearer ${dashboardToken}`
    const isPatRequest = authorization === `Bearer ${managementPat}`
    if (isDashboardRequest || isPatRequest) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: {
            id: 1,
            username: "e2e-user",
            ...(isPatRequest ? { access_token: managementPat } : {}),
          },
        }),
      })
      return
    }

    unauthorizedSelfReads += 1
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({
        success: false,
        code: "AUTH_UNAUTHORIZED",
        message: "invalid access token",
      }),
    })
  })
  const serviceWorker = await getServiceWorker(context)
  await seedUserPreferences(serviceWorker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    autoProvisionKeyOnAccountAdd: false,
    logging: { consoleEnabled: true, level: "info" },
    tempWindowFallback: { enabled: true, tempContextMode: "tab" },
  })

  await openAccountManagementPage({ page, extensionId })
  await page.bringToFront()
  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton).click()
  const dialog = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)
  await dialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput)
    .fill(baseUrl)

  // With no open site tab, this explicit add flow must read the site through
  // its temporary browsing context. The visible title/status name are custom,
  // while the unauthenticated identity endpoint only reports a generic 401.
  // Capture the initiating tab while the request is live. The first page
  // event can belong to another tab or precede the site's navigation.
  const existingPages = new Set(context.pages())
  const refreshPageUrls: string[] = []
  await context.route(`${origin}/api/user/auth/refresh`, async (route) => {
    const tab = route.request().frame().page()
    if (!existingPages.has(tab)) refreshPageUrls.push(tab.url())
    await route.fallback()
  })
  await dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectButton).click()
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput),
  ).toHaveValue("1")
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
  ).toHaveAttribute("data-site-type", SITE_TYPES.NEW_API)
  expect(refreshPageUrls.some((url) => url.startsWith(`${origin}/`))).toBe(true)
  expect(unauthorizedSelfReads).toBeGreaterThan(0)
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput),
  ).toHaveValue(managementPat)
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton),
  ).toBeEnabled()
  await withUiCreatedAccount(
    serviceWorker,
    async (name) => {
      await dialog
        .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteNameInput)
        .fill(name)
      await dialog
        .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton)
        .click()
      await expect(dialog).toBeHidden()
    },
    async (saved) => {
      expect(saved.account_info.id).toBe("1")
      expect(saved.account_info.access_token).toBe(managementPat)
      expect(JSON.stringify(saved)).not.toContain(
        E2E_NEW_API_RC22_AUTH.dashboardToken,
      )
    },
  )
  expect(
    (await readStoredAccounts(serviceWorker)).filter(
      (account) => account.site_url === baseUrl,
    ),
  ).toEqual([])

  await expect
    .poll(async () => {
      const history = await getPlasmoStorageJsonValue<{
        entries: { scope: string; message: string; details: string | null }[]
      }>(serviceWorker, STORAGE_KEYS.LOG_HISTORY)
      return (
        history?.entries.some((entry) => {
          if (
            entry.scope !== "RuntimeMessages" ||
            entry.message !== "AccountDetectionRelay"
          )
            return false
          try {
            const relay = JSON.parse(entry.details ?? "null") as {
              event?: string
              details?: {
                events?: {
                  event: string
                  siteType?: string
                  extractor?: string
                }[]
              }
            } | null
            return (
              relay?.event === "detection_finished" &&
              relay.details?.events?.some(
                (event) =>
                  event.event === "extractor_started" &&
                  event.extractor === "new-api-auth-bundle" &&
                  event.siteType === SITE_TYPES.UNKNOWN,
              )
            )
          } catch {
            return false
          }
        }) ?? false
      )
    })
    .toBe(true)
})

test("Options discovers and saves an unknown Sub2API account through the shared temporary-tab probe", async ({
  context,
  page,
  extensionId,
}) => {
  const baseUrl = "https://options-sub2-probe.example.invalid"
  const user = {
    id: 123,
    username: "probe-user",
    email: "probe@example.invalid",
    balance: 2,
  }
  const accessToken = "e2e-sub2-probe-token"
  let verifiedPageReads = 0
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await context.route(`${baseUrl}/**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === "/api/v1/auth/me") {
      if (request.headers().authorization === `Bearer ${accessToken}`) {
        verifiedPageReads += 1
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ code: 0, message: "ok", data: user }),
        })
      } else {
        // The extension's unauthenticated detector cannot classify this shielded
        // response; only the logged-in page can confirm the account protocol.
        await route.fulfill({
          status: 401,
          contentType: "text/html",
          body: "Authentication required",
        })
      }
      return
    }
    if (path === "/api/status") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: { system_name: "Custom AI Console" },
        }),
      })
      return
    }
    if (path === "/api/user/self") {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ success: false, message: "Unauthorized" }),
      })
      return
    }
    if (path.startsWith("/api/")) {
      await route.fulfill({
        status: 404,
        contentType: "text/plain",
        body: "Not found",
      })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<!doctype html><title>Custom AI Console</title><script>
      localStorage.setItem('auth_token', ${JSON.stringify(accessToken)});
      localStorage.setItem('auth_user', JSON.stringify(${JSON.stringify(user)}));
    </script><h1>Custom AI Console</h1>`,
    })
  })
  const serviceWorker = await getServiceWorker(context)
  await seedUserPreferences(serviceWorker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    autoProvisionKeyOnAccountAdd: false,
    tempWindowFallback: { enabled: true, tempContextMode: "tab" },
  })
  await openAccountManagementPage({ page, extensionId })
  await page.bringToFront()
  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton).click()
  const dialog = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)
  await dialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput)
    .fill(baseUrl)
  await dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectButton).click()
  // Wait for the complete temporary-page detection before checking its fields.
  await assertAccountDetectionOutcome({
    page,
    expectedType: SITE_TYPES.SUB2API,
    fields: { userIdInput: "123", accessTokenInput: accessToken },
    saveState: "enabled",
  })
  expect(verifiedPageReads).toBeGreaterThan(0)
  await dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton).click()
  await expect(dialog).toBeHidden()
  const saved = (await readStoredAccounts(serviceWorker)).find(
    (account) => account.site_url === baseUrl,
  )
  expect(saved?.site_type).toBe(SITE_TYPES.SUB2API)
  expect(saved?.account_info.id).toBe("123")
  expect(saved?.account_info.access_token).toBe(accessToken)
})
