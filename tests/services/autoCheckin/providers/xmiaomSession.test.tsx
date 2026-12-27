import { http, HttpResponse } from "msw"
import { afterEach, expect, it, vi } from "vitest"

import { RuntimeActionIds as actions } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { handleTriggerCheckinPageAction } from "~/entrypoints/content/messageHandlers/handlers/checkinPage"
import * as identity from "~/services/accountBrowserSession/identityVerification"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import type { AccountLoginRequest } from "~/services/apiAdapters/contracts/accountLogin"
import { createBrowserLoginContext } from "~/services/browserLogin/browserLogin"
import { createCompatibilityCheckInDetection } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import * as verification from "~/services/checkin/pageVerification"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { PAGE_VERIFICATION_STATUSES } from "~/types/turnstile"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

const origin = "https://ai.xmiaom.com"
const pageUrl = origin + "/dashboard/overview"
const path = "/api/user/daily-reward"
const tab = { id: 11, url: pageUrl, status: "complete" }

vi.mock("~/utils/browser/tabs", () => ({
  getTab: async () => tab,
  onTabRemoved: () => vi.fn(),
  onTabUpdated: () => vi.fn(),
}))
vi.mock("~/utils/browser/windows", () => ({
  createWindow: async () => ({ id: 20, tabs: [tab] }),
  onWindowRemoved: () => vi.fn(),
  removeWindow: vi.fn(),
}))
vi.mock("~/services/browserLogin/pageProtection", () => ({
  createLoginPageProtection: () => ({
    dispose: vi.fn(),
    waitForSite: async () => {},
    setVerificationReason: vi.fn(),
  }),
}))
vi.mock("~/services/accountLogin", () => ({
  loginAccount: (input: AccountLoginRequest) =>
    createBrowserLoginContext({
      id: "test",
      displayName: "New API",
      loginPath: "/sign-in",
      concurrencyKey: "test",
      clearEvidenceAction: "test:clear",
      execute: async () => ({
        status: "authenticated",
        identity: "82",
        evidence: {},
      }),
    }).authenticate({
      expectedIdentity: "82",
      requestId: input.requestId,
      origin,
      onAuthenticated: input.onAuthenticated,
    }),
}))

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

const scenarios = {
  Same: "same",
  Unconfirmed: "unconfirmed",
  NoReceiver: "no receiver",
  SameRetry: "same retry",
  Switched: "switched",
  SwitchedRetry: "switched retry",
  Missing: "missing",
  DisabledRetry: "disabled retry",
  DisabledConfirmRetry: "disabled confirm retry",
  SwitchedConfirmRetry: "switched confirm retry",
  SameConfirmRetry: "same confirm retry",
  LostConfirm: "lost confirm",
  LostClick: "lost click",
  AlreadyConfirmed: "already confirmed",
  InvalidMonth: "invalid month",
  AlreadyChecked: "already checked",
  NoButton: "already checked without button",
  DisabledNoButton: "disabled without button",
  Hidden: "missing button while eligible",
  StaleClick: "readback after midnight",
  CookieRefusal: "Cookie refused with login configured",
  PasswordEdited: "password edited",
  LoginRemoved: "login removed",
  ChangedBeforeRead: "changed before read",
  ChangedAfterClick: "changed after click",
  ChangedUnchecked: "changed to an unchecked user",
  LostUnchecked: "lost reply with negative readback",
} as const

/** Keep browser login, current-tab transport, message retries and the DOM receiver connected. */
async function runSession(
  scenario: (typeof scenarios)[keyof typeof scenarios],
) {
  const account = buildSiteAccount({
    site_url: origin,
    site_type: SITE_TYPES.NEW_API,
    authType:
      scenario === scenarios.CookieRefusal
        ? AuthTypeEnum.Cookie
        : AuthTypeEnum.AccessToken,
    login: {
      methodId: "password",
      credentials: { username: "target", password: "fixture" },
    },
    account_info: { ...buildSiteAccount().account_info, id: "82" },
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: "automatic", methodId: "xmiaom:daily-checkin" },
      methodKnowledge: {
        methods: {
          "xmiaom:daily-checkin": {
            detection: createCompatibilityCheckInDetection(),
          },
        },
      },
    },
  })
  if (scenario === scenarios.Unconfirmed)
    account.checkIn.methodKnowledge.methods = {}
  const clicks: string[] = []
  const confirmations: string[] = []
  let user = "82"
  let disabled = false
  let login = account.login
  let attempts = 0
  let confirmAttempts = 0
  const confirmRetry =
    scenario === scenarios.SameConfirmRetry ||
    scenario === scenarios.DisabledConfirmRetry ||
    scenario === scenarios.SwitchedConfirmRetry
  const clickRetry =
    scenario === scenarios.SameRetry ||
    scenario === scenarios.DisabledRetry ||
    scenario === scenarios.SwitchedRetry
  const alreadyConfirmed = scenario === scenarios.AlreadyConfirmed
  const button = document.createElement("button")
  button.textContent = "Check in now"
  button.onclick = () => {
    clicks.push(user)
    if (scenario === scenarios.StaleClick)
      vi.setSystemTime(new Date().setHours(24, 0, 0, 0))
  }
  document.body.replaceChildren(button)
  vi.spyOn(accountCheckInState, "rememberNativeCheckInPage").mockResolvedValue(
    true,
  )
  vi.spyOn(verification, "waitForPageVerification").mockResolvedValue({
    status: PAGE_VERIFICATION_STATUSES.NotPresent,
  })
  const verify = vi
    .spyOn(identity, "verifyAccountBrowserIdentity")
    .mockImplementation(async () =>
      scenario === scenarios.Missing ? null : user,
    )
  vi.spyOn(browser.tabs, "sendMessage").mockImplementation(async (_, msg) => {
    if (msg.action === actions.ContentNewApiDashboardSessionAuth) return null
    if (msg.action === actions.ContentPerformTempWindowFetch) {
      const url = new URL(msg.fetchUrl)
      expect(url.origin).toBe(origin)
      expect(new Headers(msg.fetchOptions.headers).has("Authorization")).toBe(
        false,
      )
      const route = url.pathname
      const ok = (data: unknown) => ({
        success: true,
        status: 200,
        data: { success: true, data },
      })
      if (route === "/api/user/auth/refresh") return { status: 404, data: {} }
      if (route === "/api/user/self") return ok({ id: user })
      if (route === path + "/rules/confirm") {
        if (++confirmAttempts === 1 && confirmRetry) {
          if (scenario === scenarios.DisabledConfirmRetry) disabled = true
          if (scenario === scenarios.SwitchedConfirmRetry) user = "96"
          throw Error(
            "Could not establish connection. Receiving end does not exist.",
          )
        }
        confirmations.push(user)
        if (scenario === scenarios.LostConfirm)
          throw Error("The message port closed before a response was received.")
        return ok({})
      }
      if (route === path) {
        if (scenario === scenarios.InvalidMonth)
          return {
            success: true,
            status: 200,
            data: {
              success: "true",
              data: { enabled: true, stats: { checked_in_today: false } },
            },
          }
        if (scenario === scenarios.PasswordEdited)
          login = {
            methodId: "password",
            credentials: { username: "target", password: "replacement" },
          }
        if (scenario === scenarios.LoginRemoved && confirmations.length)
          login = undefined
        if (scenario === scenarios.ChangedBeforeRead) user = "96"
        return ok({
          enabled: scenario !== scenarios.DisabledNoButton,
          stats: {
            checked_in_today:
              (user !== "82" && scenario !== scenarios.ChangedUnchecked) ||
              (clicks.includes(user) && scenario !== scenarios.LostUnchecked) ||
              scenario === scenarios.AlreadyChecked ||
              scenario === scenarios.NoButton,
          },
          rule: {
            version: 7,
            requires_confirmation: !alreadyConfirmed && !confirmations.length,
          },
        })
      }
      throw Error("unexpected " + route)
    }
    if (msg.action === actions.ContentInspectCheckinPage)
      return {
        success: true,
        hasTarget:
          scenario !== scenarios.NoButton &&
          scenario !== scenarios.DisabledNoButton &&
          scenario !== scenarios.Hidden,
        pageUrl,
        candidates: [],
      }
    if (msg.action !== actions.ContentTriggerCheckinPageAction)
      throw Error("unexpected " + msg.action)
    attempts++
    if (scenario === scenarios.NoReceiver || (attempts === 1 && clickRetry)) {
      if (scenario === scenarios.SwitchedRetry) user = "96"
      if (scenario === scenarios.DisabledRetry) disabled = true
      throw Error(
        "Could not establish connection. Receiving end does not exist.",
      )
    }
    if (scenario === scenarios.Switched || alreadyConfirmed) user = "96"
    const result = await new Promise((resolve) =>
      handleTriggerCheckinPageAction(msg, resolve),
    )
    if (
      scenario === scenarios.LostClick ||
      scenario === scenarios.LostUnchecked
    )
      throw Error("The message port closed before a response was received.")
    if (
      scenario === scenarios.ChangedAfterClick ||
      scenario === scenarios.ChangedUnchecked
    )
      user = "96"
    return result
  })
  const directRequests: string[] = []
  server.use(
    http.get(origin + "/api/user/self", () =>
      HttpResponse.json({ success: true, data: { id: 82 } }),
    ),
    http.all(origin + path + "*", ({ request }) => {
      directRequests.push(request.method)
      if (scenario === scenarios.CookieRefusal)
        return HttpResponse.json(
          request.method === "GET"
            ? {
                success: true,
                data: { enabled: true, stats: { checked_in_today: false } },
              }
            : { success: false, error_code: "session_required" },
        )
      return HttpResponse.json({ success: false }, { status: 403 })
    }),
  )
  let persisted = account.checkIn
  const outcome = await executeSelectedCheckIn({
    account,
    globalAutomaticExecutionEnabled: true,
    revalidateAccount: async (config) => {
      if (config) persisted = config
      return { ...account, login, disabled, checkIn: persisted }
    },
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })
  expect(directRequests).toEqual(
    scenario === scenarios.CookieRefusal ? ["GET", "POST", "GET"] : [],
  )
  return { clicks, confirmations, outcome, verify, attempts }
}

it.each([scenarios.DisabledNoButton, scenarios.Hidden])(
  "does not claim when the login tab has no target (%s)",
  async (scenario) => {
    const { clicks, confirmations, outcome } = await runSession(scenario)
    expect(clicks).toEqual([])
    expect(confirmations).toEqual([])
    expect(outcome).toMatchObject({
      result: {
        status: "failed",
        ...(scenario === scenarios.DisabledNoButton
          ? { reasonCode: "method_disabled" }
          : {}),
      },
    })
  },
)

it("does not attribute tomorrow's login-tab calendar to today's click", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 1, 0, 30) })
  const { clicks, outcome } = await runSession(scenarios.StaleClick)
  expect(clicks).toEqual(["82"])
  expect(outcome).toMatchObject({
    result: { status: "uncertain", retryable: false },
  })
})

it("rejects an invalid dashboard month before a login-tab click", async () => {
  const { clicks, confirmations } = await runSession(scenarios.InvalidMonth)
  expect(confirmations).toEqual([])
  expect(clicks).toEqual([])
})

it.each([
  scenarios.Same,
  scenarios.CookieRefusal,
  scenarios.Unconfirmed,
  scenarios.SameRetry,
  scenarios.Switched,
  scenarios.SwitchedRetry,
  scenarios.Missing,
])(
  "checks the dashboard identity on delivery after rule confirmation (%s)",
  async (scenario) => {
    const { clicks, confirmations, outcome, verify } =
      await runSession(scenario)
    const sameUser =
      scenario === scenarios.Same ||
      scenario === scenarios.CookieRefusal ||
      scenario === scenarios.Unconfirmed ||
      scenario === scenarios.SameRetry
    expect(confirmations).toEqual(["82"])
    expect(clicks).toEqual(sameUser ? ["82"] : [])
    expect(verify).toHaveBeenCalledExactlyOnceWith({
      siteType: SITE_TYPES.NEW_API,
      url: pageUrl,
      fresh: true,
    })
    expect(outcome).toMatchObject({
      result: sameUser
        ? { status: "success" }
        : {
            status: "failed",
            reasonCode: "authentication_required",
            messageKey: "autoCheckin:providerFallback.dashboardSessionRequired",
          },
    })
  },
)

it.each([
  scenarios.DisabledRetry,
  scenarios.DisabledConfirmRetry,
  scenarios.SwitchedConfirmRetry,
  scenarios.SameConfirmRetry,
  scenarios.LostConfirm,
  scenarios.LostClick,
])(
  "guards undelivered actions without replaying a lost reply (%s)",
  async (scenario) => {
    const { clicks, confirmations, outcome } = await runSession(scenario)
    const sent =
      scenario === scenarios.SameConfirmRetry ||
      scenario === scenarios.LostClick
    expect(confirmations).toEqual(
      scenario === scenarios.DisabledConfirmRetry ||
        scenario === scenarios.SwitchedConfirmRetry
        ? []
        : ["82"],
    )
    expect(clicks).toEqual(sent ? ["82"] : [])
    expect(outcome).toMatchObject({
      result: {
        status: sent
          ? "success"
          : scenario === scenarios.LostConfirm
            ? "failed"
            : "skipped",
      },
    })
  },
)

it.each([scenarios.PasswordEdited, scenarios.LoginRemoved])(
  "stops a configured session after login changes (%s)",
  async (scenario) => {
    const { clicks, confirmations, outcome } = await runSession(scenario)
    expect(confirmations).toEqual(
      scenario === scenarios.LoginRemoved ? ["82"] : [],
    )
    expect(clicks).toEqual([])
    expect(outcome).toMatchObject({
      result: { status: "skipped", reasonCode: "account_unavailable" },
    })
  },
)

it("checks delivery identity even when the dashboard already accepted the rules", async () => {
  const { clicks, confirmations, outcome } = await runSession(
    scenarios.AlreadyConfirmed,
  )
  expect(confirmations).toEqual([])
  expect(clicks).toEqual([])
  expect(outcome).toMatchObject({
    result: {
      status: "failed",
      reasonCode: "authentication_required",
      messageKey: "autoCheckin:providerFallback.dashboardSessionRequired",
    },
  })
})

it.each([
  scenarios.AlreadyChecked,
  scenarios.NoButton,
  scenarios.ChangedBeforeRead,
])(
  "binds an existing grant to the authenticated user (%s)",
  async (scenario) => {
    const { clicks, confirmations, outcome } = await runSession(scenario)
    expect(confirmations).toEqual([])
    expect(clicks).toEqual([])
    expect(outcome).toMatchObject({
      result:
        scenario !== scenarios.ChangedBeforeRead
          ? { status: "already_checked" }
          : {
              status: "failed",
              reasonCode: "authentication_required",
              messageKey:
                "autoCheckin:providerFallback.dashboardSessionRequired",
            },
    })
  },
)

it("allows retry when the login-tab click never reaches a receiver", async () => {
  vi.useFakeTimers()
  try {
    const session = runSession(scenarios.NoReceiver)
    await vi.advanceTimersByTimeAsync(65_000)
    const { clicks, attempts, outcome } = await session
    expect(attempts).toBe(8)
    expect(clicks).toEqual([])
    expect(outcome).toMatchObject({
      result: {
        status: "failed",
        reasonCode: "checkin_page_unavailable",
        retryable: true,
      },
    })
  } finally {
    vi.useRealTimers()
  }
})

it("keeps a lost login-tab click pending even when the calendar has not updated", async () => {
  const { clicks, outcome } = await runSession(scenarios.LostUnchecked)
  expect(clicks).toEqual(["82"])
  expect(outcome).toMatchObject({
    result: {
      status: "uncertain",
      reasonCode: "mutation_outcome_unknown",
      retryable: false,
    },
  })
}, 15000)

it.each([scenarios.ChangedAfterClick, scenarios.ChangedUnchecked])(
  "does not credit another dashboard user or retry after the admitted click (%s)",
  async (scenario) => {
    const { clicks, outcome } = await runSession(scenario)
    expect(clicks).toEqual(["82"])
    expect(outcome).toMatchObject({
      result: {
        status: "uncertain",
        reasonCode: "mutation_outcome_unknown",
        retryable: false,
        messageKey: "autoCheckin:providerFallback.checkinSessionUnconfirmed",
      },
    })
  },
  15000,
)
