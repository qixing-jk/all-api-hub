import type {
  BrowserContext,
  Locator,
  Page,
  Request,
  Route,
} from "@playwright/test"

import { OPTIONS_PAGE_PATH, POPUP_PAGE_PATH } from "~/constants/extensionPages"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { TEMP_CONTEXT_MODES } from "~/constants/tempContextMode"
import {
  ACCOUNT_STORAGE_KEYS,
  INTERNAL_TAB_STORAGE_KEY_PREFIX,
  NEW_API_TOKEN_ISSUANCE_KEY_PREFIX,
} from "~/services/core/storageKeys"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  E2E_NEW_API_RC22_AUTH,
  forceExtensionLanguage,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { parallelizeShardableSpec } from "~~/e2e/utils/parallelizeShardableSpec"
import {
  autoDetectAccountFromAddDialog,
  getAccountAddDialog,
  openAccountManagementPage,
} from "~~/e2e/utils/realSite/accountAdd"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { createDeferred } from "~~/tests/test-utils/deferred"

const origin = "https://oauth-flow.example.invalid"
const provider = "https://provider.example.invalid"
const token = "nap_oauth-fixture"
const rejected = {
  status: 401,
  json: { success: false, message: "Session expired" },
}
const scenarios = {
  Authorization: [
    "progress",
    "focus-failed",
    "switched",
    "closed",
    "timeout",
    "missing",
    "callback",
    "issuing",
    "disconnected",
    "popup",
    "callback-rejected",
  ],
  PageRecovery: [
    "slow-image",
    "redirect-slow-image",
    "missing-receiver-slow-image",
    "missing-receiver-protection",
    "missing-receiver-replacement-protection",
    "missing-receiver-replacement-protection-clear-first",
    "missing-receiver-replacement-protection-load-first",
    "missing-receiver-replacement-error",
    "missing-receiver-replacement-error-temp-tab",
    "blocked-parser",
    "blocked-parser-protection",
    "reload-blocked-parser",
    "reload-response-first-parser",
  ],
  Protection: [
    "navigation-protection",
    "foreign-navigation-protection",
    "foreign-probe-navigation-protection",
    "foreign-wait-navigation-protection",
    "initial-protection",
    "reload-protection",
    "reload-protection-clear-first",
    "reload-protection-load-first",
    "challenge",
    "login",
  ],
  Session: [
    "cancel-loading",
    "options-open-failed",
    "cancel-read",
    "cancel-recovery",
    "cancel-late-401",
    "cancel-late-identity",
    "expired",
    "HTML",
    "status-401",
    "status-401-message",
    "standalone-401",
    "reconnect-replacement",
    "reload",
  ],
} as const

type OAuthScenario = (typeof scenarios)[keyof typeof scenarios][number]

/** Keep tabs in the dialog's window even when detection has opened another window. */
async function createDialogWindowTab(
  page: Page,
  role: "user" | "internal" = "user",
) {
  const [tab, id] = await Promise.all([
    page.context().waitForEvent("page"),
    page.evaluate(
      async (prefix) => {
        const current = await chrome.tabs.getCurrent()
        if (!current) throw new Error("Missing account dialog tab")
        const tab = await chrome.tabs.create({
          windowId: current.windowId,
          ...(prefix ? { index: 0, active: false } : { active: true }),
          url: "about:blank",
        })
        if (tab.id == null) throw new Error("Missing new tab ID")
        if (prefix) await chrome.storage.local.set({ [prefix + tab.id]: true })
        return tab.id
      },
      role === "internal" ? INTERNAL_TAB_STORAGE_KEY_PREFIX : undefined,
    ),
  ])
  return { tab, id }
}

/** Model a persisted internal tab without racing the detection pool's cleanup timer. */
async function prependInternalTab(page: Page, replacementUrl: string) {
  const { tab: internal, id } = await createDialogWindowTab(page, "internal")
  await internal.goto(origin + "/#internal")
  const { tabs, ownership } = await page.evaluate(
    async ({ action, id, url }) => ({
      tabs: await chrome.tabs.query({ currentWindow: true, url }),
      ownership: await chrome.runtime.sendMessage({ action, tabIds: [id] }),
    }),
    { action: RuntimeActionIds.GetInternalTabIds, id, url: origin + "/*" },
  )
  expect(ownership).toEqual({ success: true, tabIds: [id] })
  expect(tabs[0]).toMatchObject({ id, active: false })
  expect(tabs.slice(1)).toContainEqual(
    expect.objectContaining({ url: replacementUrl, active: false }),
  )
  return internal
}

/** Change the page just before delivering one selected top-frame message. */
async function beforeNextTabMessage(
  page: Page,
  action: string,
  before: () => Promise<void>,
) {
  await page.exposeFunction("beforeTabMessage", before)
  await page.evaluate((action) => {
    chrome.tabs.sendMessage = new Proxy(chrome.tabs.sendMessage, {
      apply(send, target, args) {
        if (args[1]?.action !== action) return Reflect.apply(send, target, args)
        chrome.tabs.sendMessage = send
        return (
          globalThis as typeof globalThis & {
            beforeTabMessage(): Promise<void>
          }
        )
          .beforeTabMessage()
          .then(() => Reflect.apply(send, target, args))
      },
    })
  }, action)
}

async function activeTabUrl(page: Page) {
  return page.evaluate(async () => {
    const [active] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    })
    return active?.url
  })
}

/** Observe the first recovery's real completion even when the UI stops waiting for it. */
async function observeRecovery(page: Page) {
  const observer = await page.evaluateHandle(
    ({ prepare, read, expectedOrigin }) => {
      let tabId: number
      const done = new Promise<void>((resolve, reject) => {
        chrome.tabs.sendMessage = new Proxy(chrome.tabs.sendMessage, {
          apply(send, target, args) {
            const result = Reflect.apply(send, target, args)
            if (args[1]?.action === prepare) {
              chrome.tabs.sendMessage = send
              tabId = args[0]
              Promise.resolve(result).then(() => resolve(), reject)
            }
            return result
          },
        })
      })
      return async (wait: boolean) => {
        if (wait) await done
        const cached = await chrome.tabs.sendMessage(
          tabId,
          { action: read, expectedOrigin },
          { frameId: 0 },
        )
        return cached?.data?.session?.sid
      }
    },
    {
      prepare: RuntimeActionIds.ContentPrepareNewApiTokenSession,
      read: RuntimeActionIds.ContentNewApiDashboardSessionAuth,
      expectedOrigin: origin,
    },
  )
  return (wait: boolean) => observer.evaluate((read, wait) => read(wait), wait)
}

/** Install the controlled site responses separately from the user actions and assertions. */
async function setupOAuthRoutes(
  context: BrowserContext,
  scenario: OAuthScenario,
) {
  const counts = { state: 0, callback: 0, issue: 0, refresh: 0, logout: 0 }
  const gates = {
    connecting: createDeferred<void>(),
    confirming: createDeferred<void>(),
    issuing: createDeferred<void>(),
    checking: createDeferred<void>(),
  }
  const tracking = {
    active: false,
    reconnecting: false,
    reconnectTab: undefined as string | undefined,
  }
  const interruptedRefresh = createDeferred<void>()
  const interruptedRead = createDeferred<void>()
  const subsequentReadStarted = createDeferred<void>()
  const statusReadStarted = createDeferred<void>()
  const late401 = scenario === "cancel-late-401"
  const lateIdentity = scenario === "cancel-late-identity"
  let identityReads = 0
  let activeSelfReads = 0
  const ok = (route: Route, data: unknown) =>
    route.fulfill({ json: { success: true, data } })
  await context.route(origin + "/api/user/auth/*", async (route) => {
    if (tracking.active) {
      if (route.request().url().endsWith("/logout")) counts.logout++
      else counts.refresh++
      if (scenario === "cancel-recovery") {
        interruptedRefresh.resolve()
        await gates.connecting.promise
      }
      if (scenario === "login") return route.fulfill(rejected)
      if (late401 || lateIdentity) {
        const session = counts.refresh === 1 ? "session-B" : "session-C"
        return ok(route, {
          access_token: session,
          token_type: "Bearer",
          access_expires_at: Date.now() / 1000 + 300,
          user: { id: 1 },
          session: { sid: session, current: true },
        })
      }
      if (scenario === "switched")
        return ok(route, {
          access_token: "other",
          token_type: "Bearer",
          access_expires_at: Date.now() / 1000 + 300,
          user: { id: 99 },
          session: { sid: "other", current: true },
        })
    }
    return route.fallback()
  })
  await context.route(origin + "/api/user/self", async (route) => {
    if (tracking.active) {
      activeSelfReads++
      if (activeSelfReads > 1) subsequentReadStarted.resolve()
    }
    if (tracking.reconnecting)
      tracking.reconnectTab = route.request().frame().url()
    if (!tracking.active) return route.fallback()
    if (route.request().headers().authorization === "Bearer " + token) {
      if (scenario === "progress") await gates.checking.promise
    } else if (late401 || lateIdentity) {
      identityReads++
      const auth = route.request().headers().authorization
      if (
        (late401 && identityReads === 2) ||
        (lateIdentity && auth === "Bearer session-B")
      ) {
        interruptedRead.resolve()
        await gates.connecting.promise
        if (late401) return route.fulfill(rejected)
      } else if (
        identityReads === 1 ||
        (lateIdentity && auth !== "Bearer session-C")
      )
        return route.fulfill(rejected)
      return ok(route, { id: 1 })
    } else if (!counts.refresh) {
      if (scenario === "reload" && activeSelfReads > 1)
        return route.fulfill(rejected)
      if (
        [
          "reload",
          "reload-protection",
          "reload-protection-clear-first",
          "reload-protection-load-first",
          "reload-blocked-parser",
          "reload-response-first-parser",
          "cancel-read",
          "cancel-loading",
        ].includes(scenario)
      ) {
        interruptedRead.resolve()
        await gates.connecting.promise
      }
      if (
        scenario === "cancel-recovery" ||
        (scenario.endsWith("navigation-protection") &&
          scenario !== "foreign-wait-navigation-protection") ||
        scenario === "expired" ||
        scenario === "switched" ||
        scenario === "login"
      )
        return route.fulfill(rejected)
      if (scenario === "status-401")
        return route.fulfill({
          status: 401,
          json: tracking.reconnecting
            ? { success: false, code: "401" }
            : { code: 401 },
        })
      if (scenario === "status-401-message")
        return route.fulfill({
          status: 401,
          json: {
            code: tracking.reconnecting ? "401" : 401,
            message: "Unauthorized",
          },
        })
      if (scenario === "standalone-401")
        return route.fulfill({ status: 401, json: { message: "Unauthorized" } })
      if (
        scenario === "HTML" ||
        scenario === "foreign-wait-navigation-protection" ||
        scenario === "challenge" ||
        scenario === "reconnect-replacement"
      )
        return route.fulfill({
          status: 401,
          headers:
            scenario === "challenge" ? { "cf-mitigated": "challenge" } : {},
          contentType: "text/html",
          body: "<html>Intermediary</html>",
        })
    }
    return route.fallback()
  })
  if (scenario === "reload-response-first-parser")
    await context.route(origin + "/api/status", async (route) => {
      if (tracking.active) {
        statusReadStarted.resolve()
        await gates.checking.promise
      }
      return route.fallback()
    })
  await context.route(origin + "/api/user/access_tokens/catalog", (route) =>
    ok(route, {
      default_expiry_days: 10,
      max_tokens: 5,
      groups: [
        {
          group: "user",
          resources: [
            {
              resource: "profile",
              label_key: "Profile",
              actions: [{ action: "read", label_key: "Read" }],
            },
          ],
        },
      ],
    }),
  )
  await context.route(origin + "/api/verify/methods**", (route) =>
    ok(route, {
      scope: "access_token.generate",
      methods: [{ method: "oauth", available: true }],
      oauth_providers: [{ slug: "company", name: "Example ID" }],
      password_encryption_enabled: false,
    }),
  )
  await context.route(origin + "/api/oauth/state", async (route) => {
    counts.state++
    expect(route.request().postDataJSON()).toMatchObject({
      intent: "verify",
      provider: "company",
      scope: "access_token.generate",
      context: { expires_at: 0, scopes: ["profile:read"] },
    })
    if (scenario === "progress") await gates.connecting.promise
    return ok(route, {
      flow_token: "fixture-state",
      expires_at: Date.now() / 1000 + 300,
      authorization_url: provider + "/authorize?state=fixture-state",
    })
  })
  await context.route(provider + "/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<a href="${origin}/oauth/company?state=fixture-state${scenario === "missing" ? "" : "&amp;code=once"}">Approve</a>`,
    }),
  )
  await context.route(origin + "/oauth/company**", (route) =>
    route.fulfill({ contentType: "text/html", body: "Return" }),
  )
  await context.route(origin + "/api/oauth/company**", async (route) => {
    counts.callback++
    expect(new URL(route.request().url()).searchParams.get("code")).toBe("once")
    if (scenario === "progress" || scenario === "callback")
      await gates.confirming.promise
    if (scenario === "callback" || scenario === "callback-rejected")
      return route.fulfill(rejected)
    return ok(route, {
      proof_token: "proof",
      method: "oauth",
      scope: "access_token.generate",
      expires_at: Date.now() / 1000 + 300,
    })
  })
  await context.route(origin + "/api/user/access_tokens", async (route) => {
    if (route.request().method() === "GET") return ok(route, { items: [] })
    expect(route.request().method()).toBe("POST")
    counts.issue++
    expect(route.request().headers()["x-security-proof"]).toBe("proof")
    if (scenario === "progress" || scenario === "issuing")
      await gates.issuing.promise
    if (scenario === "issuing") return route.abort()
    return ok(route, {
      token,
      item: { ...route.request().postDataJSON(), id: 7 },
    })
  })
  return {
    counts,
    gates,
    tracking,
    interruptedRefresh,
    interruptedRead,
    subsequentReadStarted,
    statusReadStarted,
    late401,
    lateIdentity,
  }
}

/** Keep each set of independent cases in a separate duration-balanced CI spec. */
export function registerNewApiTokenOAuthTests(group: keyof typeof scenarios) {
  parallelizeShardableSpec()
  test.use({ isolatedProfile: true })
  for (const scenario of scenarios[group]) registerOAuthScenario(scenario)
}

function registerOAuthScenario(scenario: OAuthScenario) {
  test(`OAuth token creation across tab changes: ${scenario}`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    const replacementProtection = scenario.startsWith(
      "missing-receiver-replacement-protection",
    )
    if (
      process.env.AAH_VISUAL_CAPTURE_DIR ||
      scenario.endsWith("-protection") ||
      replacementProtection
    )
      test.setTimeout(160_000)
    if (scenario === "timeout") await page.clock.install()
    await page.emulateMedia({ reducedMotion: "reduce" })
    await forceExtensionLanguage(page, "en")
    await stubLlmMetadataIndex(context)
    await stubNewApiSiteRoutes(context, {
      baseUrl: origin,
      dashboardAuthMode: "auth-bundle",
      accessToken: token,
    })
    let site = await context.newPage()
    await site.goto(origin)
    const {
      counts,
      gates,
      tracking,
      interruptedRefresh,
      interruptedRead,
      subsequentReadStarted,
      statusReadStarted,
      late401,
      lateIdentity,
    } = await setupOAuthRoutes(context, scenario)
    const pageReadEvents: Array<{
      type: string
      url: string
      status?: number
      failure?: string
    }> = []
    const replacementEvents: Record<string, unknown>[] = []
    let storageReadback:
      | {
          localKeys: string[]
          sessionKeys: string[]
          containsFixtureToken: boolean
        }
      | undefined
    try {
      const worker = await getServiceWorker(context)
      await seedUserPreferences(worker, {
        autoFillCurrentSiteUrlOnAccountAdd: false,
        openChangelogOnUpdate: false,
        ...(scenario === "missing-receiver-replacement-error-temp-tab" && {
          tempWindowFallback: {
            enabled: true,
            tempContextMode: TEMP_CONTEXT_MODES.Tab,
          },
        }),
      })
      if (scenario === "popup") {
        await page.goto(
          "chrome-extension://" + extensionId + "/" + POPUP_PAGE_PATH,
        )
        await waitForExtensionRoot(page)
        // Exercise the full-page handoff on browsers without a side panel.
        await page.evaluate(() => {
          Object.defineProperty(chrome, "sidePanel", { value: undefined })
        })
      } else await openAccountManagementPage({ page, extensionId })
      // Detection can open another matching tab. Capture the original before
      // that happens so removing its receiver cannot affect a different page.
      const missingReceiver = scenario.startsWith("missing-receiver-")
      const originalTabId = missingReceiver
        ? await page.evaluate(async (url) => {
            const tabs = await chrome.tabs.query({ url, currentWindow: true })
            if (tabs.length !== 1 || tabs[0]?.id == null)
              throw new Error("Expected one original site tab before detection")
            return tabs[0].id
          }, site.url())
        : undefined
      let { dialog, accessTokenInput } = await autoDetectAccountFromAddDialog(
        page,
        origin,
      )
      if (replacementProtection) {
        await page.exposeFunction(
          "recordReplacementRecovery",
          (event: Record<string, unknown>) => {
            replacementEvents.push({ at: Date.now(), ...event })
          },
        )
        await page.evaluate(
          (actions) => {
            const record = (event: Record<string, unknown>) =>
              (
                globalThis as typeof globalThis & {
                  recordReplacementRecovery(
                    event: Record<string, unknown>,
                  ): Promise<void>
                }
              ).recordReplacementRecovery(event)
            chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
              if (change.status)
                void record({
                  type: "tab-status",
                  tabId,
                  status: change.status,
                  url: tab.url,
                })
            })
            const send = chrome.tabs.sendMessage
            chrome.tabs.sendMessage = new Proxy(send, {
              apply(target, receiver, args) {
                const action = args[1]?.action
                if (!actions.includes(action))
                  return Reflect.apply(target, receiver, args)
                void record({ type: "message", tabId: args[0], action })
                return Promise.resolve(
                  Reflect.apply(target, receiver, args),
                ).then(
                  (reply) => {
                    void record({
                      type: "reply",
                      tabId: args[0],
                      action,
                      success: reply?.success,
                      passed: reply?.passed,
                      origin: reply?.origin,
                      code: reply?.code,
                    })
                    return reply
                  },
                  (error: unknown) => {
                    void record({
                      type: "message-error",
                      tabId: args[0],
                      action,
                      error: String(error),
                    })
                    throw error
                  },
                )
              },
            })
          },
          [
            RuntimeActionIds.ContentCheckCapGuard,
            RuntimeActionIds.ContentCheckCloudflareGuard,
            RuntimeActionIds.ContentCheckAliyunGuard,
            RuntimeActionIds.ContentNewApiDashboardSessionAuth,
            RuntimeActionIds.ContentPrepareNewApiTokenSession,
          ],
        )
      }
      const button = (name: string) =>
        dialog.getByRole("button", { name, exact: true })
      const pendingPage = async (protectedSite = true) => {
        await context.route(origin + "/guard", (route) =>
          route.fulfill({
            contentType: "text/html",
            body: protectedSite
              ? '<title>Just a moment</title><div id="cf-wrapper">Security check</div><img src="/pending">'
              : '<title>Dashboard</title><img src="/pending">',
          }),
        )
        await context.route(origin + "/pending", async (route) => {
          await gates.checking.promise
          await route.fulfill({ status: 204 })
        })
        await site.goto(origin + "/guard", { waitUntil: "domcontentloaded" })
      }
      const initialProtection =
        scenario === "initial-protection" ||
        scenario === "missing-receiver-protection"
      if (initialProtection) await pendingPage()
      const blockParser = async () => {
        const blocked = createDeferred<void>()
        await context.route(origin + "/blocking.js", async (route) => {
          blocked.resolve()
          await gates.checking.promise
          await route.fulfill({ contentType: "text/javascript", body: "" })
        })
        await context.route(origin + "/loading", (route) =>
          route.fulfill({
            contentType: "text/html",
            body:
              '<script src="/blocking.js"></script>' +
              (scenario === "blocked-parser-protection"
                ? '<title>Just a moment</title><div id="cf-wrapper">Security check</div>'
                : "<title>Dashboard</title>"),
          }),
        )
        await site.goto(origin + "/loading", { waitUntil: "commit" })
        await blocked.promise
      }
      const initialTimeout =
        scenario === "blocked-parser" ||
        scenario === "blocked-parser-protection"
      if (initialTimeout) {
        await expect(button("Create token in extension")).toBeVisible()
        await blockParser()
      }
      const slowImage = scenario.endsWith("slow-image")
      if (slowImage) await pendingPage(false)
      if (originalTabId != null) {
        // Remove just this test document's listeners, as after an extension reload.
        const removeReceiver = () =>
          page.evaluate(async (tabId) => {
            const [result] = await chrome.scripting.executeScript({
              target: { tabId },
              func: () => {
                const cleanup = globalThis.__aahCleanupContentMessageHandlers
                cleanup?.()
                return Boolean(cleanup)
              },
            })
            return result?.result
          }, originalTabId)
        await expect.poll(removeReceiver).toBe(true)
        if (scenario.startsWith("missing-receiver-replacement-"))
          await page.evaluate(() => {
            const inject = chrome.scripting.executeScript
            chrome.scripting.executeScript = () => {
              chrome.scripting.executeScript = inject
              throw new Error("Reinjection unavailable")
            }
          })
      }
      if (scenario === "redirect-slow-image") {
        // Change the actual SPA route after the tab snapshot, while the image is pending.
        await beforeNextTabMessage(
          page,
          RuntimeActionIds.ContentGetDocumentState,
          () =>
            site.evaluate(() =>
              history.replaceState(null, "", "/dashboard?account=1"),
            ),
        )
      }
      let blockOptions = scenario === "options-open-failed"
      if (blockOptions)
        await context.route(
          origin + "/api/user/access_tokens/catalog",
          (route) =>
            blockOptions ? route.fulfill(rejected) : route.fallback(),
        )
      if (scenario === "popup") {
        await button("Open full form").click()
        await dialog
          .getByPlaceholder("Optional, enter notes")
          .fill("Keep these notes")
        const opened = context.waitForEvent("page")
        await button("Create token in extension").click()
        const destination = await opened
        await expect(destination).toHaveURL(new RegExp(OPTIONS_PAGE_PATH))
        await page.close()
        page = destination
        ;({ dialog, accessTokenInput } = getAccountAddDialog(page))
      } else await button("Create token in extension").click()
      const name = dialog.getByLabel("Token name", { exact: true })
      const capture = async (id: string, ready: Locator) => {
        await expect(ready).toBeVisible()
        await page.bringToFront()
        await captureVisualViews({
          page,
          extensionDir,
          id: "oauth-" + id,
          ready:
            id === "HTML" || id === "reload-protection"
              ? button("Reconnect website session")
              : ready,
          captureTarget: dialog,
          assertView: async () => {
            if (id === "HTML") {
              await expect(dialog.getByRole("alert")).toBeFocused()
              await expect(button("Reconnect website session")).toBeVisible()
            }
            if (id === "authorizing" || id === "focus-failed") {
              const cancel = await button("Cancel").boundingBox()
              const go = await button("Go to authorization").boundingBox()
              expect(go?.y).toBe(cancel?.y)
            }
          },
          views: [
            { id: "desktop", width: 1249, height: 900, theme: "light" },
            ...([
              "authorizing",
              "focus-failed",
              "HTML",
              "initial-protection",
              "reload-protection",
              "open-failed",
              "options-open-failed",
            ].includes(id)
              ? [
                  {
                    id: "narrow",
                    width: 340,
                    height: 680,
                    theme: "light" as const,
                  },
                  {
                    id: "dark",
                    width: 1249,
                    height: 900,
                    theme: "dark" as const,
                  },
                ]
              : []),
          ],
        })
      }
      const checkOpenFailure = async (id: string) => {
        await page.evaluate(() => {
          const update = chrome.tabs.update
          chrome.tabs.update = () => {
            chrome.tabs.update = update
            throw new Error("Site tab closed")
          }
        })
        await button("Open site page").click()
        const failed = dialog.getByText("Could not open the site page.", {
          exact: false,
        })
        await capture(id, failed)
        await expect(
          dialog.locator('[data-slot="modal-footer"]').getByRole("alert"),
        ).toHaveCount(0)
      }
      if (scenario === "options-open-failed") {
        await expect(button("Open site page")).toBeVisible()
        await checkOpenFailure(scenario)
        blockOptions = false
        await button("Reconnect website session").click()
        await expect(name).toBeEnabled()
        return
      }
      const openSelectedSite = async (previous?: Page) => {
        if (previous) {
          await previous.goto(origin + "/other")
          await previous.bringToFront()
          await expect.poll(() => activeTabUrl(page)).toBe(previous.url())
        }
        await button("Open site page").click()
        await expect
          .poll(() => site.evaluate(() => document.visibilityState))
          .toBe("visible")
        if (previous)
          await expect.poll(() => activeTabUrl(page)).toBe(site.url())
      }
      const checkProtection = async (previous?: Page) => {
        const warning = dialog.getByRole("alert")
        try {
          await expect(warning).toContainText("Complete the security check", {
            timeout: 30_000,
          })
        } finally {
          if (replacementProtection) {
            replacementEvents.push({
              at: Date.now(),
              type: "warning",
              text: await warning.textContent(),
            })
            await capture(scenario, warning)
          }
        }
        if (scenario === "blocked-parser-protection")
          expect(tracking.reconnectTab).toBeUndefined()
        if (scenario.startsWith("reload-protection")) {
          await expect(warning).toBeFocused()
          await expect(warning).toBeInViewport({ ratio: 1 })
          await expect(button("Reconnect website session")).toBeInViewport({
            ratio: 1,
          })
          await expect(button("Open site page")).toBeInViewport({ ratio: 1 })
        }
        if (!replacementProtection) await capture(scenario, warning)
        gates.checking.resolve()
        if (previous) {
          await expect(warning).toContainText("Refresh site page & retry")
          await expect(button("Reconnect website session")).toHaveCount(0)
        }
        await openSelectedSite(previous)
        await site.goto(origin)
        await (previous ?? page).bringToFront()
        if (previous) {
          expect(counts.refresh).toBe(0)
          tracking.reconnecting = true
        } else tracking.active = false
        if (previous) {
          const reloaded = site.waitForEvent("domcontentloaded")
          await button("Refresh site page & retry").click()
          await reloaded
        } else await button("Reconnect website session").click()
        await expect(warning).toHaveCount(0)
        await expect(name).toBeEnabled()
        if (replacementProtection) {
          replacementEvents.push({
            at: Date.now(),
            type: "token-form-ready",
            url: site.url(),
          })
          await capture(scenario + "-recovered", name)
        }
        if (previous) expect(tracking.reconnectTab).toBe(site.url())
        expect(counts).toEqual({
          state: 0,
          callback: 0,
          issue: 0,
          refresh: previous ? 1 : 0,
          logout: 0,
        })
      }
      if (scenario.startsWith("missing-receiver-replacement-error")) {
        const refresh = button("Refresh site page & retry")
        await expect(refresh).toBeVisible()
        const previous = site
        await previous.goto("about:blank")
        site = (await createDialogWindowTab(page)).tab
        const withInternalTab =
          scenario === "missing-receiver-replacement-error-temp-tab"
        await site.goto(withInternalTab ? origin + "/#replacement" : origin)
        await page.bringToFront()
        const internal = withInternalTab
          ? await prependInternalTab(page, site.url())
          : undefined
        const reloads = { user: 0, internal: 0 }
        site.on("domcontentloaded", () => reloads.user++)
        internal?.on("domcontentloaded", () => reloads.internal++)
        await page.evaluate((read) => {
          chrome.tabs.sendMessage = new Proxy(chrome.tabs.sendMessage, {
            apply(send, target, args) {
              if (args[1]?.action !== read)
                return Reflect.apply(send, target, args)
              chrome.tabs.sendMessage = send
              throw new Error("Session probe interrupted")
            },
          })
        }, RuntimeActionIds.ContentNewApiDashboardSessionAuth)
        await refresh.click()
        await expect(dialog.getByRole("alert")).toContainText(
          "We can’t confirm",
        )
        expect(reloads).toEqual({ user: 1, internal: 0 })
        await openSelectedSite(previous)
        await previous.bringToFront()
        tracking.reconnecting = true
        await button("Reconnect website session").click()
        await expect(name).toBeEnabled()
        expect(tracking.reconnectTab).toBe(site.url())
        if (internal) {
          expect(internal.isClosed()).toBe(false)
          expect(reloads.internal).toBe(0)
          await internal.close()
        }
        return
      }
      if (replacementProtection) {
        const refresh = button("Refresh site page & retry")
        await expect(refresh).toBeVisible()
        const previous = site
        await previous.goto("about:blank")
        const replacement = await createDialogWindowTab(page)
        site = replacement.tab
        await pendingPage(
          scenario === "missing-receiver-replacement-protection",
        )
        if (scenario !== "missing-receiver-replacement-protection") {
          await page.exposeFunction("afterReplacementGuard", async () => {
            replacementEvents.push({
              at: Date.now(),
              type: "clear-guard-before-challenge",
              readyState: await site.evaluate(() => document.readyState),
            })
            if (scenario.endsWith("-load-first")) {
              gates.checking.resolve()
              await site.waitForLoadState("load")
              replacementEvents.push({
                at: Date.now(),
                type: "load-before-challenge",
              })
            }
            await site.evaluate(() => {
              const content = document.createElement("div")
              content.id = "cf-content"
              content.textContent = "Security verification required"
              const guard = document.createElement("div")
              guard.id = "cf-wrapper"
              guard.textContent = "Security check"
              document.body.append(content, guard)
            })
            const readyState = await site.evaluate(() => document.readyState)
            replacementEvents.push({
              at: Date.now(),
              type: "challenge-visible",
              readyState,
            })
            expect(readyState).toBe(
              scenario.endsWith("-load-first") ? "complete" : "interactive",
            )
          })
          await page.evaluate((action) => {
            const send = chrome.tabs.sendMessage
            chrome.tabs.sendMessage = new Proxy(send, {
              apply(target, receiver, args) {
                const result = Reflect.apply(target, receiver, args)
                if (args[1]?.action !== action) return result
                return Promise.resolve(result).then(async (reply) => {
                  if (reply?.success && reply.passed) {
                    chrome.tabs.sendMessage = send
                    await (
                      globalThis as typeof globalThis & {
                        afterReplacementGuard(): Promise<void>
                      }
                    ).afterReplacementGuard()
                  }
                  return reply
                })
              },
            })
          }, RuntimeActionIds.ContentCheckCloudflareGuard)
        }
        replacementEvents.push({
          at: Date.now(),
          type: "before-refresh",
          originalTabId,
          replacementTabId: replacement.id,
          originalUrl: previous.url(),
          url: site.url(),
          readyState: await site.evaluate(() => document.readyState),
        })
        const reloaded = site.waitForEvent("domcontentloaded")
        tracking.active = true
        await refresh.click()
        await reloaded
        replacementEvents.push({
          at: Date.now(),
          type: "reloaded-domcontentloaded",
          url: site.url(),
          readyState: await site.evaluate(() => document.readyState),
        })
        await checkProtection(previous)
        return
      }
      if (initialProtection) {
        await expect(dialog.getByText("Still loading…")).toBeVisible()
        await checkProtection()
        return
      }
      const reconnectFromOtherTab = async () => {
        const other = (await createDialogWindowTab(page)).tab
        await other.goto(origin + "/other")
        await expect.poll(() => activeTabUrl(page)).toBe(other.url())
        await button("Open site page").click()
        await expect.poll(() => activeTabUrl(page)).toBe(site.url())
        await expect
          .poll(() => site.evaluate(() => document.visibilityState))
          .toBe("visible")
        await other.bringToFront()
        expect(counts.refresh).toBe(0)
        tracking.reconnecting = true
        await button("Reconnect website session").click()
        await expect.poll(() => tracking.reconnectTab).toBe(site.url())
        await expect(dialog.getByRole("alert")).toHaveCount(0)
      }
      if (initialTimeout) {
        await expect(dialog.getByText("Still loading…")).toBeVisible()
        await expect(button("Reconnect website session")).toBeVisible({
          timeout: 26_000,
        })
        expect(await site.evaluate(() => document.readyState)).toBe("loading")
        gates.checking.resolve()
        await site.waitForLoadState("load")
        if (scenario === "blocked-parser-protection") {
          tracking.active = true
          tracking.reconnecting = true
          await button("Reconnect website session").click()
          await checkProtection()
          return
        }
        await reconnectFromOtherTab()
        await expect(name).toBeEnabled()
        expect(counts).toEqual({
          state: 0,
          callback: 0,
          issue: 0,
          refresh: 0,
          logout: 0,
        })
        return
      }
      await name.fill("My draft")
      if (slowImage) {
        if (scenario === "redirect-slow-image")
          await expect(site).toHaveURL(origin + "/dashboard?account=1")
        expect(await site.evaluate(() => document.readyState)).toBe(
          "interactive",
        )
        gates.checking.resolve()
      }
      const phase = async (stage: keyof typeof gates, label: string) => {
        await capture(stage, button(label))
        gates[stage].resolve()
      }
      if (
        [
          "progress",
          "expired",
          "switched",
          "login",
          "cancel-recovery",
        ].includes(scenario)
      )
        await site.reload()
      if (scenario === "disconnected") await site.close()
      if (scenario === "reload-protection")
        await page.setViewportSize({ width: 340, height: 680 })
      const readCache =
        late401 || lateIdentity ? await observeRecovery(page) : undefined
      if (scenario === "reconnect-replacement") {
        const { tab: replacement, id: replacementId } =
          await createDialogWindowTab(page)
        await replacement.goto(origin)
        const ready = await page.evaluate(
          async ({ tabId, url, action }) => {
            const response = await chrome.tabs.sendMessage(
              tabId,
              {
                action,
                expectedOrigin: new URL(url).origin,
                expectedIdentity: "1",
              },
              { frameId: 0 },
            )
            return response?.success
          },
          {
            tabId: replacementId,
            url: replacement.url(),
            action: RuntimeActionIds.ContentPrepareNewApiTokenSession,
          },
        )
        expect(ready).toBe(true)
      }
      const foreign = "https://other-oauth-flow.example.invalid"
      const foreignRequests: string[] = []
      const manualWait = scenario === "foreign-wait-navigation-protection"
      const pendingPageReads = new Set<Request>()
      const isPageRead = (request: Request) => {
        const url = new URL(request.url())
        return (
          url.origin === origin &&
          request.method() === "GET" &&
          [
            "/api/user/self",
            "/api/status",
            "/api/user/access_tokens/catalog",
            "/api/verify/methods",
          ].includes(url.pathname)
        )
      }
      if (
        scenario === "reload-blocked-parser" ||
        scenario === "reload-response-first-parser" ||
        scenario.startsWith("reload-protection") ||
        scenario === "cancel-loading" ||
        scenario === "reload"
      ) {
        context.on("request", (request) => {
          if (!isPageRead(request)) return
          pendingPageReads.add(request)
          pageReadEvents.push({ type: "request", url: request.url() })
        })
        context.on("response", (response) => {
          if (!isPageRead(response.request())) return
          pageReadEvents.push({
            type: "response",
            url: response.url(),
            status: response.status(),
          })
        })
        context.on("requestfinished", (request) => {
          if (!isPageRead(request)) return
          pendingPageReads.delete(request)
          pageReadEvents.push({ type: "requestfinished", url: request.url() })
        })
        context.on("requestfailed", (request) => {
          if (!isPageRead(request)) return
          pendingPageReads.delete(request)
          pageReadEvents.push({
            type: "requestfailed",
            url: request.url(),
            failure: request.failure()?.errorText,
          })
        })
        site.on("framenavigated", (frame) => {
          if (frame === site.mainFrame())
            pageReadEvents.push({ type: "navigation", url: frame.url() })
        })
      }
      tracking.active = true
      if (manualWait) {
        await button("Verify and create token").click()
        await expect(dialog.getByRole("alert")).toContainText(
          "We can’t confirm",
        )
        await pendingPage(false)
      }
      if (scenario.endsWith("navigation-protection")) {
        // Navigate during the readiness wait, a guard probe, or final preparation.
        await beforeNextTabMessage(
          page,
          manualWait
            ? RuntimeActionIds.ContentNewApiDashboardSessionAuth
            : scenario === "foreign-probe-navigation-protection"
              ? RuntimeActionIds.ContentCheckCloudflareGuard
              : RuntimeActionIds.ContentPrepareNewApiTokenSession,
          async () => {
            gates.checking.resolve()
            if (scenario.startsWith("foreign-")) {
              await context.route(foreign + "/**", (route) => {
                const path = new URL(route.request().url()).pathname
                if (path.startsWith("/api/")) foreignRequests.push(path)
                return route.fulfill({
                  contentType: "text/html",
                  body: '<form id="challenge-form"></form>',
                })
              })
              await site.goto(foreign + "/guard")
              return
            }
            await pendingPage()
            await site.waitForLoadState("load")
          },
        )
      }
      if (manualWait) {
        await button("Reconnect website session").click()
        await expect(site).toHaveURL(foreign + "/guard")
        await expect(button("Reconnect website session")).toBeEnabled({
          timeout: 30_000,
        })
      } else await button("Verify and create token").click()
      if (scenario.endsWith("navigation-protection")) {
        await expect
          .poll(
            async () =>
              counts.refresh > 0 ||
              (await dialog.getByRole("alert").isVisible()),
          )
          .toBe(true)
        expect(counts.refresh).toBe(0)
        await expect(name).toHaveValue("My draft")
        if (scenario.startsWith("foreign-")) {
          await expect(site).toHaveURL(foreign + "/guard")
          await expect(dialog.getByRole("alert")).toContainText(
            "We can’t confirm",
          )
          expect(foreignRequests).toEqual([])
          expect(counts).toEqual({
            state: 0,
            callback: 0,
            issue: 0,
            refresh: 0,
            logout: 0,
          })
          // Offer a matching tab in this window even if auto-detection left one elsewhere.
          const originalSite = (await createDialogWindowTab(page)).tab
          await originalSite.goto(origin + "/other")
          await site.bringToFront()
          await expect.poll(() => activeTabUrl(page)).toBe(site.url())
          await button("Open site page").click()
          await expect.poll(() => activeTabUrl(page)).toBe(originalSite.url())
        } else await checkProtection()
        return
      }
      if (
        scenario === "reload-blocked-parser" ||
        scenario === "reload-response-first-parser"
      ) {
        await interruptedRead.promise
        if (scenario === "reload-response-first-parser") {
          const selfResponse = context.waitForEvent(
            "response",
            (response) =>
              response.url() === origin + "/api/user/self" &&
              response.request().method() === "GET",
          )
          gates.connecting.resolve()
          await selfResponse
          await statusReadStarted.promise
          await expect
            .poll(
              () =>
                [...pendingPageReads].filter(
                  (request) =>
                    new URL(request.url()).pathname !== "/api/status",
                ).length,
            )
            .toBe(0)
          const statusResponse = context.waitForEvent(
            "response",
            (response) =>
              response.url() === origin + "/api/status" &&
              response.request().method() === "GET",
          )
          gates.checking.resolve()
          await statusResponse
          await expect.poll(() => pendingPageReads.size).toBe(0)
        }
        await blockParser()
        if (scenario === "reload-blocked-parser") gates.connecting.resolve()
        if (scenario === "reload-response-first-parser") {
          await site.waitForLoadState("load")
          await expect(name).toHaveValue("My draft")
        } else {
          await expect(dialog.getByRole("alert")).toContainText(
            "We can’t confirm",
            { timeout: 30_000 },
          )
          await expect(name).toHaveValue("My draft")
          expect(counts).toEqual({
            state: 0,
            callback: 0,
            issue: 0,
            refresh: 0,
            logout: 0,
          })
          const storedState = await worker.evaluate(async () => ({
            local: await chrome.storage.local.get(null),
            session: await chrome.storage.session.get(null),
          }))
          expect(JSON.stringify(storedState)).not.toContain(token)
          storageReadback = {
            localKeys: Object.keys(storedState.local),
            sessionKeys: Object.keys(storedState.session),
            containsFixtureToken: JSON.stringify(storedState).includes(token),
          }
          gates.checking.resolve()
          await site.waitForLoadState("load")
          await reconnectFromOtherTab()
          await expect(name).toHaveValue("My draft")
          await button("Verify and create token").click()
        }
      }
      if (scenario.startsWith("reload-protection")) {
        await interruptedRead.promise
        if (scenario !== "reload-protection") {
          await page.exposeFunction("afterClearProtectionGuards", async () => {
            pageReadEvents.push({
              type: "initial-guards-clear",
              url: site.url(),
            })
            if (scenario === "reload-protection-load-first") {
              gates.checking.resolve()
              await site.waitForLoadState("load")
              pageReadEvents.push({
                type: "load-before-challenge",
                url: site.url(),
              })
            }
            await site.evaluate(() => {
              const content = document.createElement("div")
              content.id = "cf-content"
              content.textContent = "Security verification required"
              const guard = document.createElement("div")
              guard.id = "cf-wrapper"
              guard.textContent = "Security check"
              document.body.append(content, guard)
            })
            pageReadEvents.push({ type: "challenge-visible", url: site.url() })
          })
          await page.evaluate(
            (actions) => {
              const send = chrome.tabs.sendMessage
              const cleared = new Set<string>()
              chrome.tabs.sendMessage = new Proxy(send, {
                apply(target, receiver, args) {
                  const result = Reflect.apply(target, receiver, args)
                  if (!actions.includes(args[1]?.action)) return result
                  return Promise.resolve(result).then(async (reply) => {
                    if (reply?.success && reply.passed)
                      cleared.add(args[1].action)
                    if (cleared.size === actions.length) {
                      cleared.clear()
                      chrome.tabs.sendMessage = send
                      await (
                        globalThis as typeof globalThis & {
                          afterClearProtectionGuards(): Promise<void>
                        }
                      ).afterClearProtectionGuards()
                    }
                    return reply
                  })
                },
              })
            },
            [
              RuntimeActionIds.ContentCheckCapGuard,
              RuntimeActionIds.ContentCheckCloudflareGuard,
              RuntimeActionIds.ContentCheckAliyunGuard,
            ],
          )
        }
        await pendingPage(scenario === "reload-protection")
        gates.connecting.resolve()
        await checkProtection()
        await expect(name).toHaveValue("My draft")
        pageReadEvents.push({ type: "final-ui-draft-ready", url: site.url() })
        const storedState = await worker.evaluate(async () => ({
          local: await chrome.storage.local.get(null),
          session: await chrome.storage.session.get(null),
        }))
        storageReadback = {
          localKeys: Object.keys(storedState.local),
          sessionKeys: Object.keys(storedState.session),
          containsFixtureToken: JSON.stringify(storedState).includes(token),
        }
        expect(storageReadback.containsFixtureToken).toBe(false)
        return
      }
      if (
        scenario === "cancel-read" ||
        scenario === "cancel-recovery" ||
        scenario === "cancel-loading" ||
        readCache
      ) {
        await (
          scenario === "cancel-recovery" ? interruptedRefresh : interruptedRead
        ).promise
        const guardStarted = createDeferred<void>()
        const releaseGuard = createDeferred<void>()
        if (scenario === "cancel-loading") {
          await beforeNextTabMessage(
            page,
            RuntimeActionIds.ContentCheckCloudflareGuard,
            async () => {
              pageReadEvents.push({
                type: "guard-wait-started",
                url: site.url(),
              })
              guardStarted.resolve()
              await releaseGuard.promise
              pageReadEvents.push({
                type: "stale-guard-released-after-cancel",
                url: site.url(),
              })
            },
          )
          await pendingPage(false)
          expect(await site.evaluate(() => document.readyState)).toBe(
            "interactive",
          )
          await expect(button("Cancel")).toBeVisible()
          await guardStarted.promise
          pageReadEvents.push({
            type: "cancel-during-document-loading",
            url: site.url(),
          })
        }
        await button("Cancel").click()
        const retry = button("Verify and create token")
        await expect(retry).toBeEnabled({ timeout: 2000 })
        if (!readCache) await capture(scenario, retry)
        await expect(name).toHaveValue("My draft")
        expect(counts).toEqual({
          state: 0,
          callback: 0,
          issue: 0,
          refresh: scenario === "cancel-recovery" || lateIdentity ? 1 : 0,
          logout: 0,
        })
        if (!readCache) gates.connecting.resolve()
        if (scenario === "cancel-loading") {
          releaseGuard.resolve()
          gates.checking.resolve()
          await site.waitForLoadState("load")
          await expect(retry).toBeEnabled()
          await expect(name).toHaveValue("My draft")
          expect(counts.state).toBe(0)
          expect(counts.issue).toBe(0)
          pageReadEvents.push({
            type: "late-read-released-retry-still-ready",
            url: site.url(),
          })
          await site.goto(origin)
        }
        await retry.click()
      }
      if (scenario === "reload") {
        await interruptedRead.promise
        await site.reload({ waitUntil: "commit" })
        gates.connecting.resolve()
        await site.waitForLoadState("load")
        await subsequentReadStarted.promise
      }
      const unconfirmed =
        scenario === "HTML" ||
        scenario === "standalone-401" ||
        scenario === "reconnect-replacement" ||
        scenario === "status-401" ||
        scenario === "status-401-message"
      if (
        unconfirmed ||
        scenario === "challenge" ||
        scenario === "switched" ||
        scenario === "disconnected" ||
        scenario === "login"
      ) {
        const expected = {
          HTML: "We can’t confirm",
          "standalone-401": "We can’t confirm",
          "reconnect-replacement": "We can’t confirm",
          "status-401": "We can’t confirm",
          "status-401-message": "We can’t confirm",
          challenge: "Complete the security check",
          switched: "does not match",
          disconnected: "site tab disconnected",
          login: "Sign in to oauth-flow.example.invalid with account ID 1",
        }[scenario]
        await capture(
          scenario,
          dialog.getByRole("alert").filter({ hasText: expected }),
        )
        await expect(name).toHaveValue("My draft")
        if (unconfirmed) {
          if (scenario === "HTML") await checkOpenFailure("open-failed")
          // The old bearer still gets an inconclusive 401. Only manual reconnect can
          // obtain a fresh session without reloading this document.
          if (scenario === "reconnect-replacement") {
            await site.close()
            expect(counts.refresh).toBe(0)
            tracking.reconnecting = true
            await button("Reconnect website session").click()
            await expect(name).toBeEnabled()
            await expect(dialog.getByRole("alert")).toHaveCount(0)
          } else await reconnectFromOtherTab()
          await expect(name).toHaveValue("My draft")
        }
        expect(counts).toEqual({
          state: 0,
          callback: 0,
          issue: 0,
          refresh:
            unconfirmed || scenario === "switched" || scenario === "login"
              ? 1
              : 0,
          logout: 0,
        })
        if (!unconfirmed) return
        await button("Verify and create token").click()
      }
      if (scenario === "progress")
        await phase("connecting", "Connecting to site…")
      await expect.poll(() => counts.state).toBe(1)
      // OAuth allows 20s to install the callback marker in a new tab before
      // provider navigation. Keep the normal timeout for each surrounding step.
      await expect(button("Go to authorization")).toBeVisible({
        timeout: 20_000,
      })
      const findProvider = () =>
        context.pages().find((tab) => tab.url().startsWith(provider))
      await expect.poll(() => Boolean(findProvider())).toBe(true)
      const auth = findProvider()!
      await expect(auth.getByText("Approve")).toBeVisible()
      if (readCache) {
        const expected = lateIdentity
          ? "session-C"
          : E2E_NEW_API_RC22_AUTH.sessionId
        expect(await readCache(false)).toBe(expected)
        gates.connecting.resolve()
        const cached = await readCache(true)
        expect({ refresh: counts.refresh, cached }).toEqual({
          refresh: lateIdentity ? 2 : 0,
          cached: expected,
        })
      }
      if (scenario === "progress") {
        await capture(
          "authorizing",
          dialog.getByText(
            "Authorize with Example ID. Keep the original site tab open.",
          ),
        )
        await button("Go to authorization").click()
        await expect
          .poll(() => auth.evaluate(() => document.visibilityState))
          .toBe("visible")
        await site.reload()
      }
      if (scenario === "focus-failed") {
        await page.bringToFront()
        await page.evaluate(() => {
          chrome.tabs.update = new Proxy(chrome.tabs.update, {
            apply(update, receiver, args) {
              if (args[1]?.active) {
                chrome.tabs.update = update
                throw new Error("Tab activation temporarily unavailable")
              }
              return Reflect.apply(update, receiver, args)
            },
          })
        })
        await button("Go to authorization").click()
        await capture(
          scenario,
          dialog.getByText(
            "Switch to the Example ID authorization tab manually. Keep the original site tab open.",
          ),
        )
        await expect(button("Cancel")).toBeEnabled()
        await expect(button("Go to authorization")).toBeEnabled()
        await expect(name).toHaveValue("My draft")
        expect(auth.isClosed()).toBe(false)
        await auth.bringToFront()
      }
      if (scenario === "timeout") await page.clock.fastForward(301000)
      if (scenario === "closed") await auth.close()
      else if (scenario !== "timeout") await auth.getByText("Approve").click()
      if (
        scenario === "closed" ||
        scenario === "timeout" ||
        scenario === "missing"
      ) {
        const expected = {
          closed: "verification was cancelled",
          timeout: "Verification timed out",
          missing: "Authorization could not be confirmed",
        }[scenario]
        await capture(scenario, dialog.getByText(expected, { exact: false }))
        await expect(name).toHaveValue("My draft")
        await expect(button("Verify and create token")).toBeEnabled()
        expect(counts).toEqual({
          state: 1,
          callback: 0,
          issue: 0,
          refresh: 0,
          logout: 0,
        })
        return
      }
      if (scenario === "progress") {
        await phase("confirming", "Confirming authorization…")
        await phase("issuing", "Creating token…")
        await phase("checking", "Checking token…")
      }
      if (scenario === "callback" || scenario === "issuing") {
        await expect
          .poll(() =>
            scenario === "callback" ? counts.callback : counts.issue,
          )
          .toBe(1)
        await site.reload()
        gates[scenario === "callback" ? "confirming" : "issuing"].resolve()
        if (scenario === "issuing") {
          await capture(scenario + "-lost", button("Review existing tokens"))
          await expect(button("Verify and create token")).toHaveCount(0)
        } else {
          await capture(scenario + "-lost", dialog.getByRole("alert"))
          await expect(name).toHaveValue("My draft")
        }
      } else if (scenario === "callback-rejected") {
        await capture(
          scenario,
          dialog.getByText(
            "Sign in to oauth-flow.example.invalid with account ID 1",
            { exact: false },
          ),
        )
        await expect(name).toHaveValue("My draft")
      } else {
        // A callback exchange and issuance can each finish within the normal
        // wait while their combined latency exceeds the input assertion's budget.
        await expect.poll(() => counts.callback).toBe(1)
        await expect.poll(() => counts.issue).toBe(1)
        await expect(accessTokenInput).toHaveValue(token)
        if (scenario === "reload-response-first-parser") {
          const storedState = await worker.evaluate(async () => ({
            local: await chrome.storage.local.get(null),
            session: await chrome.storage.session.get(null),
          }))
          storageReadback = {
            localKeys: Object.keys(storedState.local),
            sessionKeys: Object.keys(storedState.session),
            containsFixtureToken: JSON.stringify(storedState).includes(token),
          }
        }
        if (scenario === "popup")
          await expect(
            dialog.getByPlaceholder("Optional, enter notes"),
          ).toHaveValue("Keep these notes")
        if (
          ["reload-protection", "cancel-loading", "reload"].includes(scenario)
        ) {
          const storedState = await worker.evaluate(async () => ({
            local: await chrome.storage.local.get(null),
            session: await chrome.storage.session.get(null),
          }))
          storageReadback = {
            localKeys: Object.keys(storedState.local),
            sessionKeys: Object.keys(storedState.session),
            containsFixtureToken: JSON.stringify(storedState).includes(token),
          }
        }
      }
      expect(counts).toEqual({
        state: 1,
        callback: 1,
        issue:
          scenario === "callback" || scenario === "callback-rejected" ? 0 : 1,
        refresh: lateIdentity
          ? 2
          : unconfirmed ||
              [
                "expired",
                "reload",
                "reload-blocked-parser",
                "cancel-recovery",
              ].includes(scenario)
            ? 1
            : 0,
        logout: 0,
      })
    } finally {
      if (replacementProtection) {
        const worker = await getServiceWorker(context)
        const storedState = await worker.evaluate(async () => ({
          local: await chrome.storage.local.get(null),
          session: await chrome.storage.session.get(null),
        }))
        const readback = {
          localKeys: Object.keys(storedState.local),
          sessionKeys: Object.keys(storedState.session),
          containsFixtureToken: JSON.stringify(storedState).includes(token),
          hasSavedAccounts: Object.hasOwn(
            storedState.local,
            ACCOUNT_STORAGE_KEYS.ACCOUNTS,
          ),
          hasIssuanceRecord: Object.keys(storedState.local).some((key) =>
            key.startsWith(NEW_API_TOKEN_ISSUANCE_KEY_PREFIX),
          ),
        }
        storageReadback = readback
        await test.info().attach("replacement-recovery-events.json", {
          body: JSON.stringify({ replacementEvents, counts }, null, 2),
          contentType: "application/json",
        })
        expect(readback).toMatchObject({
          containsFixtureToken: false,
          hasSavedAccounts: false,
          hasIssuanceRecord: false,
        })
      }
      for (const gate of Object.values(gates)) gate.resolve()
      await site.close()
      if (
        scenario === "reload-blocked-parser" ||
        scenario === "reload-response-first-parser" ||
        scenario.startsWith("reload-protection") ||
        scenario === "cancel-loading" ||
        scenario === "reload"
      )
        await test.info().attach("page-recovery-read-events.json", {
          body: JSON.stringify(pageReadEvents, null, 2),
          contentType: "application/json",
        })
      if (storageReadback)
        await test.info().attach("page-recovery-storage-readback.json", {
          body: JSON.stringify(storageReadback, null, 2),
          contentType: "application/json",
        })
    }
  })
}
