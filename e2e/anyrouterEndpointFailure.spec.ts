import { ACCOUNT_LOGIN_PROVIDERS } from "~/constants/accountLogin"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import enFeedback from "~/locales/en/accountDialog.json" with { type: "json" }
import enCommon from "~/locales/en/common.json" with { type: "json" }
import { ANYROUTER_CONSOLE } from "~/services/accountSiteDefinitions/deployments"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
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

const configuredClaimRequests = [
  "GET",
  "GET",
  "POST",
  "GET",
  "GET",
  "POST",
] as const
const manualClaimRequests = [...configuredClaimRequests, "GET", "GET"] as const
const fixtureOrigin = "https://aliyun-checkin.example.invalid"
const fixtureLogin = {
  siteUrl: fixtureOrigin,
  loginMethod: ACCOUNT_LOGIN_PROVIDERS.Github,
}
const anyRouterLogin = {
  siteUrl: ANYROUTER_CONSOLE.origin,
  loginMethod: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
}

// Preserve the observed inline challenge structure without replaying site code.
const scriptChallenge = `<html><script>var arg1='${"0".repeat(40)}';document.cookie='acw_sc__v2='+value;</script></html>`
const unexpectedPage = "<html><body>Unexpected page</body></html>"
const tokenRequired = "Turnstile token is required"

for (const fixture of [
  {
    scenario: "GET",
    siteUrl: fixtureOrigin,
    loginMethod: undefined,
    protectedMethod: "GET",
    expectedRequests: ["GET", "GET", "POST"],
  },
  {
    scenario: "POST",
    siteUrl: fixtureOrigin,
    loginMethod: undefined,
    protectedMethod: "POST",
    expectedRequests: ["GET", "POST", "POST"],
  },
  {
    scenario: "Linux DO",
    ...anyRouterLogin,
    protectedMethod: "both",
    expectedRequests: configuredClaimRequests,
  },
  {
    scenario: "unexpected HTML",
    ...anyRouterLogin,
    protectedMethod: "both",
    directClaimHtml: unexpectedPage,
    expectedRequests: ["GET", "GET", "POST", "GET", "GET"],
  },
  {
    scenario: "browser HTML",
    ...anyRouterLogin,
    protectedMethod: "both",
    browserHtml: unexpectedPage,
    expectedRequests: manualClaimRequests,
  },
  {
    scenario: "GitHub",
    ...fixtureLogin,
    protectedMethod: "both",
    expectedRequests: configuredClaimRequests,
  },
  {
    scenario: "manual verification",
    browserHtml: scriptChallenge,
    ...anyRouterLogin,
    protectedMethod: "both",
    expectedRequests: manualClaimRequests,
  },
  {
    scenario: "Turnstile",
    browserRejection: tokenRequired,
    ...anyRouterLogin,
    protectedMethod: "both",
    expectedRequests: manualClaimRequests,
  },
  {
    scenario: "Turnstile wording",
    browserRejection: "Turnstile verification required",
    ...fixtureLogin,
    protectedMethod: "both",
    expectedRequests: manualClaimRequests,
  },
  {
    scenario: "Turnstile unavailable",
    browserRejection: tokenRequired,
    blockFinalReadback: true,
    ...fixtureLogin,
    protectedMethod: "both",
    expectedRequests: manualClaimRequests,
  },
] as const) {
  const {
    scenario,
    siteUrl,
    loginMethod,
    protectedMethod,
    expectedRequests,
    directClaimHtml,
    browserHtml,
    browserRejection,
    blockFinalReadback,
  } = {
    directClaimHtml: scriptChallenge,
    browserHtml: undefined,
    browserRejection: undefined,
    blockFinalReadback: false,
    ...fixture,
  }
  test(`uses the saved New API token for ${scenario} protection`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    const unexpected =
      directClaimHtml === unexpectedPage || browserHtml === unexpectedPage
    const manual = Boolean(browserRejection) || browserHtml === scriptChallenge
    const accountId = "aliyun-new-api"
    let claims = 0
    let identityReadsBeforeClaim = 0
    let siteVisits = 0
    let checkedIn = false
    const checkInRequests: string[] = []
    await stubLlmMetadataIndex(context)
    if (protectedMethod === "GET")
      await context.addCookies([
        {
          url: siteUrl,
          name: "checkin_fixture_session",
          value: "browser-session",
          sameSite: "None",
          secure: true,
        },
      ])
    await context.route(`${siteUrl}/**`, async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (request.isNavigationRequest()) {
        siteVisits++
        return route.fulfill({
          contentType: "text/html",
          headers: {
            "set-cookie":
              "checkin_fixture_session=browser-session; Path=/; Secure; SameSite=None",
          },
          body: "<!doctype html><html><head><title>Check-in fixture</title></head><body>Check-in fixture</body></html>",
        })
      }
      if (path === "/api/user/self") {
        // The normal balance refresh after a successful claim can read /self.
        if (!checkedIn) identityReadsBeforeClaim++
        return route.fulfill({ json: { success: true, data: { id: "1" } } })
      }
      if (path !== "/api/user/checkin") {
        return route.fulfill({ json: { success: true, data: {} } })
      }
      if (!checkedIn) checkInRequests.push(request.method())
      const headers = await request.allHeaders()
      const isClaim = request.method() === "POST"
      if (isClaim) {
        claims++
        if (claims === 1) expect(headers.cookie).toBeUndefined()
        else {
          expect(headers.cookie).toContain(
            "checkin_fixture_session=browser-session",
          )
          expect(headers.authorization).toBe("Bearer e2e-token")
          if (browserHtml)
            return route.fulfill({
              contentType: "text/html; charset=utf-8",
              body: browserHtml,
            })
        }
      }
      if (
        (!isClaim && claims === 2 && blockFinalReadback) ||
        ((protectedMethod === "both" || request.method() === protectedMethod) &&
          !headers.cookie?.includes(
            "checkin_fixture_session=browser-session",
          )) ||
        headers.authorization !== "Bearer e2e-token"
      ) {
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: isClaim ? directClaimHtml : scriptChallenge,
        })
      }
      if (isClaim && browserRejection)
        return route.fulfill({
          json: { success: false, message: browserRejection },
        })
      if (isClaim) checkedIn = true
      return route.fulfill({
        json: {
          success: true,
          ...(isClaim ? { message: "Check-in successful" } : {}),
          data: isClaim
            ? { checkin_date: formatLocalDayKey(), quota_awarded: 500 }
            : { enabled: true, stats: { checked_in_today: checkedIn } },
        },
      })
    })

    const worker = await getServiceWorker(context)
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id: accountId,
        site_name: "Aliyun New API fixture",
        site_url: siteUrl,
        site_type: SITE_TYPES.NEW_API,
        ...(loginMethod ? { login: { methodId: loginMethod } } : {}),
        checkIn: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NEW_API,
          supported: true,
          automaticExecutionEnabled: true,
        }),
      }),
    ])
    await seedUserPreferences(worker, {
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        globalEnabled: false,
        pretriggerDailyOnUiOpen: false,
      },
    })
    await forceExtensionLanguage(page, "en")
    installExtensionPageGuards(page)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto(
      `chrome-extension://${extensionId}/options.html#autoCheckin`,
    )
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: "Run now", exact: true }).click()

    await expect
      .poll(async () => {
        const status = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
          worker,
          "autoCheckin_status",
        )
        return status?.perAccount?.[accountId]
      })
      .toMatchObject({
        status: manual || unexpected ? "failed" : "success",
        methodId: "new-api:daily-checkin",
      })
    expect(claims).toBe(
      expectedRequests.filter((method) => method === "POST").length,
    )
    expect(checkInRequests).toEqual(expectedRequests)
    expect(identityReadsBeforeClaim).toBe(0)
    if (protectedMethod === "POST") expect(siteVisits).toBe(1)
    const row = page
      .getByRole("row")
      .filter({ hasText: "Aliyun New API fixture" })
    await expect(row).toContainText(
      unexpected
        ? "check today’s record on the site"
        : manual
          ? "refresh the account in the extension"
          : "Check-in successful",
    )
    if (manual) await expect(row).toContainText(`${siteUrl}/console/personal`)
    await captureVisualViews({
      page,
      ready: row,
      captureTarget: row,
      id: `new-api-${scenario.toLowerCase().replace(" ", "-")}-protection`,
      extensionDir,
      beforeCapture: () =>
        expect(
          page.getByText(
            manual || unexpected
              ? "Auto check-in finished with failures. See the results for details."
              : "Auto check-in completed.",
            { exact: true },
          ),
        ).toBeHidden(),
    })
  })
}

for (const entrypoint of ["Run now", "Quick Check-in"] as const) {
  test(`AnyRouter ${entrypoint} reports endpoint failure without retrying or switching methods`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    const siteUrl = "https://anyrouter-checkin.example.invalid"
    const requests: string[] = []
    await stubLlmMetadataIndex(context)
    await context.route(`${siteUrl}/**`, async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      requests.push(`${request.method()} ${path}`)
      if (request.isNavigationRequest())
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><html><head><title>AnyRouter fixture</title></head><body>AnyRouter fixture</body></html>",
        })
      if (path === "/api/user/sign_in")
        return route.fulfill({
          status: 404,
          json: { success: false, message: "Not found" },
        })
      return route.fulfill({
        json: {
          success: true,
          data: { id: 1, username: "fixture-user", quota: 0 },
        },
      })
    })
    const worker = await getServiceWorker(context)
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id: "anyrouter-endpoint",
        site_name: "AnyRouter endpoint fixture",
        site_url: siteUrl,
        site_type: SITE_TYPES.ANYROUTER,
        checkIn: createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.ANYROUTER,
          supported: true,
          automaticExecutionEnabled: true,
        }),
      }),
    ])
    await seedUserPreferences(worker, {
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        globalEnabled: false,
        pretriggerDailyOnUiOpen: false,
      },
    })
    await expect
      .poll(() => getPlasmoStorageJsonValue(worker, "autoCheckin_status"))
      .toBeTruthy()
    await forceExtensionLanguage(page, "en")
    installExtensionPageGuards(page)
    await page.emulateMedia({ reducedMotion: "reduce" })
    const quickCheckin = entrypoint === "Quick Check-in"
    await page.goto(
      `chrome-extension://${extensionId}/options.html#${quickCheckin ? "account" : "autoCheckin"}`,
    )
    await waitForExtensionRoot(page)
    if (quickCheckin) {
      const account = page.getByTestId(
        getAccountManagementListItemTestId("anyrouter-endpoint"),
      )
      await account.hover()
      await account
        .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowMoreActionsButton)
        .click()
    }
    const trigger = quickCheckin
      ? page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowQuickCheckinMenuItem)
      : page.getByRole("button", { name: "Run now", exact: true })
    // AnyRouter can spend up to 20s loading a temporary page before the POST.
    // Start the result assertions' timeout only once that page gets the 404.
    const [claim] = await Promise.all([
      context.waitForEvent("response", {
        predicate: (response) =>
          response.url() === `${siteUrl}/api/user/sign_in` &&
          response.request().method() === "POST",
        timeout: 30_000,
      }),
      trigger.click(),
    ])
    expect(claim.status()).toBe(404)
    if (quickCheckin) {
      const toast = page
        .getByRole("status")
        .filter({ hasText: "AnyRouter endpoint fixture:" })
      await expect(toast).toContainText(
        "A request made during check-in reached an unavailable or unsupported endpoint.",
      )
      await expect(toast).not.toContainText("Site Type")
      await captureVisualViews({
        page,
        ready: toast,
        captureTarget: toast,
        id: "anyrouter-quick-checkin-toast",
        extensionDir,
      })
      await page.getByRole("button", { name: "Close", exact: true }).click()
      await page.evaluate(() => {
        window.location.hash = "autoCheckin"
      })
      await waitForExtensionRoot(page)
    }
    await expect
      .poll(async () => {
        const status = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
          worker,
          "autoCheckin_status",
        )
        return status?.perAccount?.["anyrouter-endpoint"]
      })
      .toMatchObject({
        status: "failed",
        reasonCode: "endpoint_unavailable",
        retryable: false,
        methodId: "anyrouter:daily-checkin",
        requestFailure: { httpStatus: 404, stage: "claim" },
      })
    const row = page
      .getByRole("row")
      .filter({ hasText: "AnyRouter endpoint fixture" })
    await expect(row).toContainText(
      "A request made during check-in reached an unavailable or unsupported endpoint.",
    )
    await expect(row).not.toContainText("Site Type")
    expect(requests.filter((request) => request.startsWith("POST "))).toEqual([
      "POST /api/user/sign_in",
    ])
    await captureVisualViews({
      page,
      ready: row,
      captureTarget: row,
      id: quickCheckin
        ? "anyrouter-quick-checkin-failure"
        : "anyrouter-run-now-failure",
      extensionDir,
      beforeCapture: () =>
        expect(
          page.getByText(
            "Auto check-in finished with failures. See the results for details.",
            { exact: true },
          ),
        ).toBeHidden(),
    })
    await row
      .getByRole("button", { name: enCommon.actions.more, exact: true })
      .click()
    const feedback = enFeedback.checkInFeedback
    await page
      .getByRole("menuitem", { name: feedback.feedback, exact: true })
      .click()
    const dialog = page.getByRole("dialog", {
      name: feedback.title,
      exact: true,
    })
    await expect(dialog.getByLabel(feedback.notes)).toBeVisible()
    await expect(
      dialog.getByText(feedback.scanning, { exact: true }),
    ).not.toBeVisible()
    await dialog.getByText(feedback.preview, { exact: true }).click()
    const report = await dialog.getByLabel(feedback.fullReport).inputValue()
    expect(report).toContain("endpoint_unavailable")
    expect(report).toContain("execution http status</th><td>404</td>")
    expect(report).toContain("execution request stage</th><td>claim</td>")
    expect(report).not.toContain("no_provider")
    expect(requests.filter((request) => request.startsWith("POST "))).toEqual([
      "POST /api/user/sign_in",
    ])
  })
}
