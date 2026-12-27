import { ACCOUNT_LOGIN_PROVIDERS } from "~/constants/accountLogin"
import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { AutoCheckinMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { AuthTypeEnum, type AccountStorageConfig } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  type AutoCheckinStatus,
} from "~/types/autoCheckin"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedAutoCheckinStatus,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
  holdExtensionWindowNavigation,
} from "~~/e2e/utils/extensionState"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

// Viewport emulation resizes popups too; keep native window sizing observable.
test.use({ viewport: null })

const AUTHORIZATION_CHALLENGE = { Reload: "reload", Open: "open" } as const

for (const scenario of [
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    unattended: false,
  },
  {
    matchingIdentity: false,
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    unattended: false,
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.Github,
    unattended: false,
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    unattended: true,
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.Github,
    unattended: true,
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    unattended: true,
    staleChallengeMarker: true,
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    unattended: true,
    authorizationChallenge: AUTHORIZATION_CHALLENGE.Reload,
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.Github,
    unattended: true,
    authorizationChallenge: AUTHORIZATION_CHALLENGE.Open,
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    unattended: true,
    authorizationChallenge: AUTHORIZATION_CHALLENGE.Open,
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    unattended: false,
    preparationFailure: true,
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.Github,
    unattended: false,
    protectedPage: "/login",
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    unattended: false,
    protectedPage: "/console/token",
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.Github,
    unattended: true,
    protectedPage: "/login",
    protectionOutcome: "continue",
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    unattended: true,
    protectedPage: "/console/token",
    protectionOutcome: "continue",
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.Github,
    unattended: false,
    protectedPage: "/login",
    protectionOutcome: "cancel",
  },
  {
    matchingIdentity: true,
    provider: ACCOUNT_LOGIN_PROVIDERS.LinuxDo,
    unattended: false,
    protectedPage: "/console/token",
    protectionOutcome: "cancel",
  },
] as const) {
  const { matchingIdentity, provider, unattended } = scenario
  const challenge =
    "authorizationChallenge" in scenario
      ? scenario.authorizationChallenge
      : undefined
  const openReminder = challenge === AUTHORIZATION_CHALLENGE.Open

  const protectedPage =
    "protectedPage" in scenario ? scenario.protectedPage : undefined
  const protectionOutcome =
    "protectionOutcome" in scenario ? scenario.protectionOutcome : undefined
  const expectsReminder = openReminder || !!protectionOutcome
  const cancelled = protectionOutcome === "cancel"
  const preparationFailure = "preparationFailure" in scenario
  const checkInSucceeded = matchingIdentity && !cancelled && !preparationFailure
  const staleMarker = "staleChallengeMarker" in scenario
  const outcome = staleMarker
    ? "uses explicit consent despite a stale challenge marker"
    : challenge
      ? openReminder
        ? "continues verification beyond the unattended deadline after opening the reminder"
        : "succeeds after the authorization challenge reloads"
      : preparationFailure
        ? "explains an OAuth preparation failure"
        : cancelled
          ? "cancels"
          : checkInSucceeded
            ? "succeeds"
            : "rejects another account"
  test(`${unattended ? "background" : "manual"} ${provider} login check-in ${outcome} without storing cookies${protectionOutcome ? ` with persistent protection ${protectionOutcome} at ${protectedPage}` : protectedPage ? ` after protection clears at ${protectedPage}` : ""}`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    if (openReminder) test.setTimeout(90_000)
    let authorizationVisits = 0
    let imageRequests = 0
    // The consent control is usable while this nonessential image is pending.
    const slowImage =
      provider === ACCOUNT_LOGIN_PROVIDERS.LinuxDo &&
      unattended &&
      !protectedPage &&
      !openReminder
    if (slowImage)
      await context.route("https://connect.linux.do/slow.png", () => {
        imageRequests++
      })
    const worker = await getServiceWorker(context)
    await worker.evaluate(() => {
      const observation = {
        popupIds: [] as number[],
        focusedIds: [] as number[],
      }
      ;(
        globalThis as typeof globalThis & {
          checkinWindowFocus: typeof observation
        }
      ).checkinWindowFocus = observation
      chrome.windows.onCreated.addListener((window) => {
        if (window.type !== "popup" || window.id === undefined) return
        observation.popupIds.push(window.id)
        if (window.focused) observation.focusedIds.push(window.id)
      })
      chrome.windows.onFocusChanged.addListener((windowId) => {
        observation.focusedIds.push(windowId)
      })
    })
    await stubLlmMetadataIndex(context)
    const calls: string[] = []
    let protectedPageLoadedAt = 0
    let contentSelfReads = 0
    let loggedOut = false
    const user = { id: matchingIdentity ? "17" : "18", checked_in: true }
    await context.route("https://agentrouter.org/**", async (route) => {
      const url = new URL(route.request().url())
      const path = url.pathname
      calls.push(path)
      if (
        preparationFailure &&
        path === "/api/status" &&
        !route.request().serviceWorker()
      ) {
        await route.fulfill({ status: 503, json: { success: false } })
        return
      }
      if (!route.request().serviceWorker() && path === "/api/user/self")
        contentSelfReads++
      if (
        protectedPage &&
        !route.request().serviceWorker() &&
        (path === "/api/status" || path === "/api/user/self")
      ) {
        expect(
          await route
            .request()
            .frame()
            .evaluate(() =>
              Boolean(document.querySelector('meta[name="aliyun_waf_aa"]')),
            ),
        ).toBe(false)
      }
      let payload: unknown
      if (path === "/api/status")
        payload = {
          success: true,
          data: {
            system_name: "Agent Router",
            linuxdo_oauth: true,
            linuxdo_client_id: "test-client",
            github_oauth: true,
            github_client_id: "test-client",
          },
        }
      else if (path === "/api/user/logout") {
        loggedOut = true
        payload = { success: true }
      } else if (path === "/api/oauth/state")
        payload = { success: loggedOut, data: "signed-test-state" }
      else if (path === "/api/user/self")
        payload = { success: true, data: user }
      if (payload) {
        await route.fulfill({ json: payload })
        return
      }
      if (path === `/oauth/${provider}`) {
        expect(url.searchParams.get("state")).toBe("signed-test-state")
        await route.fulfill({
          contentType: "text/html; charset=utf-8",
          headers: {
            "set-cookie":
              "session=browser-only-session; Path=/; Secure; HttpOnly",
          },
          body: `<script>localStorage.setItem('user', ${JSON.stringify(JSON.stringify(user))}); location.replace('/console/token');</script>`,
        })
        return
      }
      if (path === protectedPage) protectedPageLoadedAt = Date.now()
      await route.fulfill({
        contentType: "text/html; charset=utf-8",
        // Simulate the site's asynchronous protection script completing. The
        // extension must wait for removal before calling a business endpoint.
        body:
          path === protectedPage
            ? protectionOutcome
              ? '<html><head><title>Agent Router</title><meta name="aliyun_waf_aa"></head><body>Verification<button onclick="document.querySelector(\'meta[name=aliyun_waf_aa]\').remove()">Complete verification</button></body></html>'
              : '<html><head><title>Agent Router</title><meta name="aliyun_waf_aa"></head><body>Verification<script>setTimeout(() => document.querySelector("meta[name=aliyun_waf_aa]").remove(), 1200)</script></body></html>'
            : "<html><head><title>Agent Router</title></head><body>Agent Router</body></html>",
      })
    })
    const authorizationEndpoint =
      provider === ACCOUNT_LOGIN_PROVIDERS.LinuxDo
        ? "https://connect.linux.do/oauth2/authorize"
        : "https://github.com/login/oauth/authorize"
    await context.route(authorizationEndpoint + "**", async (route) => {
      const url = new URL(route.request().url())
      expect(url.searchParams.get("client_id")).toBe("test-client")
      expect(url.searchParams.get("state")).toBe("signed-test-state")
      const authWindow = await worker.evaluate(async () => {
        const windows = await chrome.windows.getAll()
        const popup = windows.find((item) => item.type === "popup")
        if (!popup) throw new Error("OAuth login window is missing")
        return popup
      })
      if (!protectionOutcome && !authorizationVisits)
        expect(authWindow.focused).toBe(false)
      expect(authWindow.width).toBe(700)
      expect(authWindow.height).toBe(500)
      authorizationVisits++
      if (challenge && authorizationVisits === 1) {
        await route.fulfill({
          status: 403,
          headers: { "cf-mitigated": "challenge" },
          contentType: "text/html; charset=utf-8",
          // An inert script preserves the observed challenge marker without
          // loading third-party code. Clearance replaces the whole document.
          body: `<title>Just a moment...</title>
              <script type="application/json" src="/cdn-cgi/challenge-platform/fixture"></script>
              ${
                openReminder
                  ? '<button hidden onclick="location.reload()">Complete verification</button><script>setTimeout(() => document.querySelector("button").hidden=false, 46000)</script>'
                  : "<script>setTimeout(() => location.reload(), 1500)</script>"
              }`,
        })
        return
      }
      if (provider === ACCOUNT_LOGIN_PROVIDERS.Github) {
        // An already-authorized GitHub session returns without another click.
        await route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: "<script>location.replace('https://agentrouter.org/oauth/github?code=test-code&state=signed-test-state');</script>",
        })
        return
      }
      await route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<html><body>${staleMarker ? '<script type="application/json" src="/cdn-cgi/challenge-platform/fixture"></script>' : ""}${slowImage ? '<img src="/slow.png">' : ""}<a href="https://agentrouter.org/oauth/${provider}?code=test-code&amp;state=signed-test-state">允许</a></body></html>`,
      })
    })
    const saved = createStoredAccount({
      id: "login-checkin",
      site_name: "Agent Router",
      site_url: "https://agentrouter.org",
      site_type: SITE_TYPES.NEW_API,
      authType: AuthTypeEnum.AccessToken,
      account_info: {
        id: "17",
        username: "user",
        access_token: "unchanged-access-token",
      },
      checkIn: {
        automaticExecutionEnabled: true,
        loginCheckIn: { provider },
        selection: {
          mode: "automatic",
          methodId: AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
        },
        methodKnowledge: {
          methods: {
            [AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn]: {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: Date.now() },
              },
            },
          },
        },
      },
    })
    // A daily alarm near the end of its random window can open another login
    // popup during a manual run. Keep automatic execution enabled for both.
    if (!unattended) {
      await seedAutoCheckinStatus(worker, {
        lastDailyRunDay: formatLocalDayKey(new Date()),
      })
    }
    await seedStoredAccounts(worker, [saved])
    await seedUserPreferences(worker, {
      tempWindowFallback: {
        ...DEFAULT_PREFERENCES.tempWindowFallback!,
        // Keep the custom dimensions inside headless Chromium's 800x600 screen.
        windowWidth: 700,
        windowHeight: 500,
        ...(expectsReminder
          ? { turnstileAssistPresentation: "page" as const }
          : {}),
      },
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        globalEnabled: true,
        pretriggerDailyOnUiOpen: false,
      },
    })
    const hasCookiePermission = await worker.evaluate(async () => {
      await chrome.permissions.remove({ permissions: ["cookies"] })
      return await chrome.permissions.contains({ permissions: ["cookies"] })
    })
    expect(hasCookiePermission).toBe(false)
    await forceExtensionLanguage(page, "en")
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
    )
    const releaseNavigation = await holdExtensionWindowNavigation(
      context,
      worker,
      "https://agentrouter.org/login",
    )
    let backgroundRun: Promise<{ res?: { success?: boolean } }> | undefined
    if (unattended) {
      if (expectsReminder) {
        // Page reminders require document focus. Older headless Chrome keeps
        // this page unfocused after navigation, even with bringToFront().
        await page
          .getByRole("heading", { name: "Auto Check-in", exact: true })
          .click()
        await expect
          .poll(() => page.evaluate(() => document.hasFocus()))
          .toBe(true)
      }
      // Scheduling may already target tomorrow (for example after the daily
      // window closes). Exercise that state, then explicitly admit today's run.
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)
      await seedAutoCheckinStatus(worker, {
        dailyAlarmTargetDay: `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`,
      })
      const scheduled = await page.evaluate(
        (type) =>
          chrome.runtime.sendMessage({
            id: "schedule-checkin",
            timestamp: Date.now(),
            type,
            data: { minutesFromNow: 1 },
          }),
        AutoCheckinMessageTypes.DebugScheduleDailyAlarmForToday,
      )
      expect(scheduled.res?.success).toBe(true)
      backgroundRun = page.evaluate(
        (type) =>
          chrome.runtime.sendMessage({
            id: "background-checkin",
            type,
            timestamp: Date.now(),
          }),
        AutoCheckinMessageTypes.DebugTriggerDailyAlarmNow,
      )
      await releaseNavigation()
    } else {
      await page.getByRole("button", { name: "Run now", exact: true }).click()
      await releaseNavigation()
    }
    if (protectionOutcome) {
      const reminder = page.getByRole("button", {
        name: "Open login window",
        exact: true,
      })
      await expect(reminder).toBeVisible({ timeout: 45_000 })
      expect(protectedPageLoadedAt).toBeGreaterThan(0)
      expect(Date.now() - protectedPageLoadedAt).toBeGreaterThanOrEqual(20_000)
      const loginPage = context
        .pages()
        .find(
          (candidate) =>
            candidate.url() === `https://agentrouter.org${protectedPage}`,
        )
      expect(loginPage).toBeDefined()
      await expect(
        loginPage!.locator('meta[name="aliyun_waf_aa"]'),
      ).toHaveCount(1)
      const automaticFocus = await worker.evaluate(() => {
        const state = (globalThis as any).checkinWindowFocus
        return {
          opened: state.popupIds.length,
          focused: state.focusedIds.filter((id: number) =>
            state.popupIds.includes(id),
          ),
        }
      })
      expect(automaticFocus).toEqual({ opened: 1, focused: [] })
      if (protectedPage === "/login" && protectionOutcome === "continue") {
        await captureVisualViews({
          page,
          ready: reminder,
          id: "persistent-waf-login-reminder",
          extensionDir,
        })
      }
      expect(calls.filter((path) => path === "/api/user/logout")).toHaveLength(
        protectedPage === "/login" ? 0 : 1,
      )
      expect(calls.filter((path) => path === "/api/oauth/state")).toHaveLength(
        protectedPage === "/login" ? 0 : 1,
      )
      expect(contentSelfReads).toBe(0)
      if (cancelled) await loginPage!.close()
      else {
        // A deliberate reminder click may focus the existing window. The prior
        // assertion establishes that the background attempt did not focus it.
        await reminder.click()
        await loginPage!
          .getByRole("button", { name: "Complete verification", exact: true })
          .click()
      }
    }
    if (openReminder) {
      const reminder = page.getByRole("button", {
        name: "Open login window",
        exact: true,
      })
      await expect(reminder).toBeVisible({ timeout: 40_000 })
      await expect(
        page.getByText("AgentRouter auto check-in · user", { exact: true }),
      ).toBeVisible()
      await expect(
        page.getByText(
          provider === ACCOUNT_LOGIN_PROVIDERS.Github
            ? /on GitHub/
            : /on Linux DO/,
        ),
      ).toBeVisible()
      const auth = context
        .pages()
        .find((candidate) =>
          candidate.url().startsWith(authorizationEndpoint + "?"),
        )
      expect(auth).toBeDefined()
      await reminder.click()
      // The fixture enables completion only after the original 45 seconds.
      await auth!
        .getByRole("button", { name: "Complete verification" })
        .click({ timeout: 35_000 })
    }
    if (backgroundRun) expect((await backgroundRun).res?.success).toBe(true)
    // Closing the site after Linux DO consent leaves the grant unconfirmed.
    const closedAfterConsent =
      cancelled &&
      protectedPage === "/console/token" &&
      provider === ACCOUNT_LOGIN_PROVIDERS.LinuxDo
    await expect
      .poll(
        async () =>
          (
            await getPlasmoStorageJsonValue<AutoCheckinStatus>(
              worker,
              "autoCheckin_status",
            )
          )?.perAccount?.[saved.id],
        { timeout: 30_000 },
      )
      .toMatchObject(
        closedAfterConsent
          ? {
              status: CHECKIN_RESULT_STATUS.UNCERTAIN,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN,
              retryable: false,
            }
          : {
              status: checkInSucceeded
                ? CHECKIN_RESULT_STATUS.SUCCESS
                : CHECKIN_RESULT_STATUS.FAILED,
            },
      )
    if (expectsReminder) {
      await expect(
        page.getByRole("button", { name: "Open login window", exact: true }),
      ).toHaveCount(0)
      expect(
        await worker.evaluate(
          async () =>
            (await chrome.windows.getAll()).filter(
              (window) => window.type === "popup",
            ).length,
        ),
      ).toBe(0)
    }
    if (preparationFailure) {
      await expect(
        page.getByText(
          "Auto check-in finished with failures. See the results for details.",
          { exact: true },
        ),
      ).toBeVisible()
      const message = page.getByText(
        "Check-in stopped before third-party sign-in could start. Try again later, or open the site and check in manually.",
        { exact: true },
      )
      await expect(message).toBeVisible()
      await captureVisualViews({
        page,
        ready: message,
        id: "oauth-preparation-failure",
        extensionDir,
      })
      await page
        .getByRole("row")
        .filter({ has: message })
        .getByRole("button", { name: "More", exact: true })
        .click()
      expect(calls).not.toContain("/api/user/logout")
      expect(calls).not.toContain("/api/oauth/state")
      expect(calls).not.toContain(`/oauth/${provider}`)
      const [manualCheckInPage] = await Promise.all([
        context.waitForEvent("page"),
        page
          .getByRole("menuitem", { name: "Manual sign-in", exact: true })
          .click(),
      ])
      await expect(manualCheckInPage).toHaveURL(
        "https://agentrouter.org/console/personal",
      )
    } else if (!cancelled) {
      if (slowImage) expect(imageRequests).toBe(1)
      if (challenge || slowImage) {
        expect(authorizationVisits).toBe(challenge ? 2 : 1)
        expect(
          calls.filter((path) => path === `/oauth/${provider}`),
        ).toHaveLength(1)
      }
      expect(calls.indexOf("/api/user/logout")).toBeLessThan(
        calls.indexOf("/api/oauth/state"),
      )
      expect(calls).toContain("/api/user/self")
    } else expect(contentSelfReads).toBe(0)
    if (protectedPage) {
      expect(
        calls.filter((path) => path === protectedPage),
        JSON.stringify(calls),
      ).toHaveLength(1)
      expect(calls.filter((path) => path === "/api/user/logout")).toHaveLength(
        cancelled && protectedPage === "/login" ? 0 : 1,
      )
      expect(calls.filter((path) => path === "/api/oauth/state")).toHaveLength(
        cancelled && protectedPage === "/login" ? 0 : 1,
      )
    }
    const focusedPopups = await worker.evaluate(() => {
      const observation = (
        globalThis as typeof globalThis & {
          checkinWindowFocus: { popupIds: number[]; focusedIds: number[] }
        }
      ).checkinWindowFocus
      return {
        opened: observation.popupIds.length,
        focused: observation.focusedIds.filter((id) =>
          observation.popupIds.includes(id),
        ),
      }
    })
    expect(focusedPopups.opened).toBe(1)
    if (!expectsReminder || cancelled) expect(focusedPopups.focused).toEqual([])
    const stored = atIndex(
      (await getPlasmoStorageJsonValue<AccountStorageConfig>(
        worker,
        STORAGE_KEYS.ACCOUNTS,
      ))!.accounts,
      0,
    )
    expect(stored.authType).toBe(AuthTypeEnum.AccessToken)
    expect(stored.account_info.access_token).toBe("unchanged-access-token")
    expect(stored.cookieAuth).toEqual(saved.cookieAuth)
  })
}
