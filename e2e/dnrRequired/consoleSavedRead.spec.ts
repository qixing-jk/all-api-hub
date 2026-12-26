import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import {
  getAccountManagementListItemTestId,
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
  getManifestRequiredPermissions,
  getServiceWorker,
  requestAndExpectOptionalPermissions,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { consoles, dashboard } from "~~/tests/test-utils/consoleSavedRead"

test("saved console refresh rejects another user and restores matching observations", async ({
  context,
  page,
  extensionId,
}, testInfo) => {
  await page.setViewportSize({ width: 1400, height: 1250 })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    accountAutoRefresh: { enabled: false, refreshOnOpen: false },
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    tempWindowFallback: { enabled: false },
  })
  const rejection = new Map<
    string,
    { status: number; json?: unknown; headers?: Record<string, string> }
  >([
    [SITE_TYPES.CUBENCE, { status: 401, json: { error: "Unauthorized" } }],
    [SITE_TYPES.KRILL, { status: 200, json: { success: false, code: 401 } }],
    [
      SITE_TYPES.GPTGOD,
      { status: 200, json: { code: 0, data: { feature: {}, settings: {} } } },
    ],
    [SITE_TYPES.WORKBUDDY, { status: 302, headers: { location: "/login" } }],
    [SITE_TYPES.NOFXONE, { status: 200, json: null }],
  ])
  let userId = 42
  const paths = new Map<string, string[]>()
  for (const site of consoles) {
    if (rejection.has(site.site)) {
      const names =
        site.site === SITE_TYPES.GPTGOD
          ? [site.cookie, "EGG_SESS.sig"]
          : [site.cookie]
      await context.addCookies(
        names.map((name) => ({
          name,
          value: "matching-fixture",
          url: site.origin,
          httpOnly: true,
          secure: true,
        })),
      )
    }
    const seen: string[] = []
    paths.set(site.site, seen)
    await context.route(site.origin + "/**", async (route) => {
      const path = new URL(route.request().url()).pathname
      seen.push(path)
      const signedOut = rejection.get(site.site)
      if (
        signedOut &&
        path === site.path &&
        seen.filter((p) => p === site.path).length === 1
      ) {
        return route.fulfill(signedOut)
      }
      const body = path === site.path ? site.profile(userId) : dashboard(path)
      if (typeof body === "string")
        return route.fulfill({ contentType: "text/html", body })
      return route.fulfill({
        status: body === undefined ? 404 : 200,
        json: body ?? {},
      })
    })
  }
  const accounts = consoles.map((site) =>
    createStoredAccount({
      id: "saved-" + site.site,
      site_name: site.site,
      site_type: site.site,
      site_url: site.origin,
      authType: AuthTypeEnum.Cookie,
      cookieAuth: site.cookie
        ? {
            sessionCookie:
              site.cookie +
              "=saved" +
              (site.site === SITE_TYPES.GPTGOD ? "; EGG_SESS.sig=test" : ""),
          }
        : undefined,
      account_info: {
        id: "41",
        username: "member",
        access_token: "",
        quota: undefined,
      },
    }),
  )
  await seedStoredAccounts(worker, accounts)
  await page.goto(
    "chrome-extension://" + extensionId + "/" + OPTIONS_PAGE_PATH + "#account",
  )
  await waitForExtensionRoot(page)
  const required = await getManifestRequiredPermissions(page)
  await requestAndExpectOptionalPermissions(
    page,
    ["cookies", "declarativeNetRequestWithHostAccess"].filter(
      (p) => !required.includes(p),
    ),
  )
  for (const id of [42, 41]) {
    userId = id
    for (const account of accounts) {
      await test.step(account.site_type + " profile " + id, async () => {
        const site = consoles.find((s) => s.site === account.site_type)!
        const seen = paths.get(site.site)!
        seen.length = 0
        const row = page.getByTestId(
          getAccountManagementListItemTestId(account.id),
        )
        await row.hover()
        await row.getByTestId(ids.rowMoreActionsButton).click()
        await page.getByTestId(ids.rowRefreshMenuItem).click()
        const stored = async () =>
          (await readStoredAccounts(worker)).find((a) => a.id === account.id)!
        await expect
          .poll(async () => (await stored()).health.status, {
            message: site.site + " profile " + id,
            timeout: 10000,
          })
          .toBe(id === 42 ? SiteHealthStatus.Warning : SiteHealthStatus.Healthy)
        const result = await stored()
        expect(result.account_info.id).toBe("41")
        expect(result.cookieAuth?.sessionCookie).toBe(
          account.cookieAuth?.sessionCookie,
        )
        expect(seen.filter((p) => p === site.path)).toHaveLength(
          rejection.has(site.site) ? 2 : 1,
        )
        if (site.site === SITE_TYPES.REFABLE)
          expect(seen.filter((p) => p === "/api/auth/refresh")).toHaveLength(1)
        if (id === 42)
          expect(
            seen.filter(
              (p) => dashboard(p) !== undefined && p !== "/api/auth/refresh",
            ),
          ).toEqual([])
        else if (site.site === SITE_TYPES.SHAREDCHAT)
          expect(seen).toContain("/frontend-api/vibe-code/quota")
        else
          expect(result.account_info.balance?.positions.length).toBeGreaterThan(
            0,
          )
      })
    }
    await page.mouse.move(0, 0)
    await page
      .getByRole("status")
      .filter({ hasText: /refresh/i })
      .first()
      .waitFor({ state: "hidden" })
    await page.screenshot({
      path: testInfo.outputPath("accounts-" + id + ".png"),
      fullPage: true,
    })
    await testInfo.attach("requests-" + id, {
      body: JSON.stringify(Object.fromEntries(paths)),
      contentType: "application/json",
    })
  }
})
