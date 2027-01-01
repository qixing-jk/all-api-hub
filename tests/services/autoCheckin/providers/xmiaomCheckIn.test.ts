import i18next from "i18next"
import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_EXECUTION_RESULT_KINDS,
} from "~/constants/checkIn"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import {
  getAutoCheckinSnapshotReadinessCategory,
  getAutoCheckinSnapshotStatusReason,
} from "~/features/AutoCheckin/readiness/snapshotFilters"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import {
  NewApiSessionIdentityError,
  NewApiSessionResponseError,
  verifyNewApiSessionIdentity,
} from "~/services/apiAdapters/newApi/account/authenticatedSession"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { executeTempWindowCheckinPageAction } from "~/services/browsingContext/tempPage/checkinTask"
import type { TempContextTaskLocalHooks } from "~/services/browsingContext/tempPage/contracts"
import { executeTempWindowTurnstileFetch } from "~/services/browsingContext/tempPage/fetchTasks"
import { tempWindowBackgroundRuntime } from "~/services/browsingContext/tempPage/runtime"
import { buildAutoCheckinAccountSnapshot } from "~/services/checkin/autoCheckin/accountSnapshot"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { discoverAccountCheckInMethods } from "~/services/checkin/autoCheckin/discovery/accountDiscovery"
import { prepareAutomaticCheckIn } from "~/services/checkin/autoCheckin/discovery/automaticDiscovery"
import { executeAccountCheckin } from "~/services/checkin/autoCheckin/execution/accountExecution"
import { buildSkippedSnapshotResult } from "~/services/checkin/autoCheckin/execution/runResults"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { newApiProvider } from "~/services/checkin/autoCheckin/providers/newApi"
import {
  probeCheckInRoute,
  readClaimStatus,
} from "~/services/checkin/autoCheckin/providers/newApiProtocol"
import { xmiaomProvider } from "~/services/checkin/autoCheckin/providers/xmiaom"
import { refreshSelectedStatus } from "~/services/checkin/autoCheckin/scheduling/refresh"
import { mergeRunResults } from "~/services/checkin/autoCheckin/scheduling/retryQueue"
import {
  runAutoCheckinNow,
  verifyAutoCheckinAccountStatus,
} from "~/services/checkin/autoCheckin/scheduling/schedulerMessaging"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import {
  PROTECTION_BYPASS_AUTOMATIC_FEATURES,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_USER_COMMANDS,
  TEMP_CONTEXT_TASK_KINDS,
  type ProtectionBypassExecuteRequest,
  type TempContextTask,
  type TempContextTaskResult,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  TEMP_WINDOW_REQUEST_SOURCES,
  type TempWindowCheckinPageAction,
  type TempWindowTurnstileFetch,
} from "~/types/tempWindowFetch"
import {
  CHECKIN_PAGE_ACTION_REASONS,
  CHECKIN_PAGE_ACTION_STATUSES,
  TURNSTILE_PRE_TRIGGER_KINDS,
  TURNSTILE_TOKEN_WAIT_STATUSES,
} from "~/types/turnstile"
import * as cookies from "~/utils/browser/cookieHelper"
import * as dnr from "~/utils/browser/dnrCookieInjector"
import { registerBackgroundProtectionBypassExecutor } from "~/utils/browser/tempWindowFetch"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { server } from "~~/tests/msw/server"
import {
  automaticExecution,
  userCommandExecution,
} from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { isolateWebLocks } from "~~/tests/test-utils/webLocks"

const siteUrl = "https://ai.xmiaom.com"
const endpoint = siteUrl + "/api/user/daily-reward"
const dashboardUrl = siteUrl + "/dashboard/overview"
const loginRefusal = { success: false, error_code: "session_required" }
const dailyLoginRefusal = {
  success: false,
  error_code: "checkin_login_required",
}
const verificationRefusal = {
  success: false,
  message: "Turnstile token invalid",
}
const accountChanges = {
  Readback: "readback",
  Navigation: "navigation",
  Verification: "verification",
  SwitchedAtVerification: "switched at verification",
  TokenReplacement: "tokenReplacement",
} as const
const receiverOutcomes = {
  Unavailable: "unavailable",
  Disable: "disable",
  Recover: "recover",
  LostReply: "lostReply",
} as const

beforeEach(isolateWebLocks)
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function privateSession() {
  const updateSessionRules = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("chrome", {
    runtime: { id: "extension-id" },
    permissions: { contains: async () => true },
    declarativeNetRequest: { updateSessionRules },
  })
  return updateSessionRules
}

const scenarios = {
  Manual: "manual",
  Unconfirmed: "unconfirmed selection",
  Scheduled: "scheduled",
  WrongUser: "wrong user",
  Switched: "switched",
  SwitchedAndClaimed: "switched and claimed",
  Disabled: "disabled",
  UserEdited: "user edited",
  TokenReplaced: "token replaced",
  CookieReplaced: "cookie replaced",
  EditedAfterRead: "cookie replaced before confirmation",
  LostReply: "lost reply",
  Mismatch: "mismatch",
  NewRules: "new rules",
  Claimed: "claimed",
  LateRules: "late rules",
  RefusedAgain: "refused again",
  DisabledCalendar: "disabled after confirmation",
  Reconfirm: "new rule after confirmation",
  LateMismatch: "late rule rejected",
} as const

function ruleScenario(
  scenario: (typeof scenarios)[keyof typeof scenarios],
  saved = true,
) {
  const rules = privateSession()
  const requests: Request[] = []
  const observe = ({ request }: { request: Request }) => {
    requests.push(request)
  }
  server.events.on("request:start", observe)
  onTestFinished(() => {
    server.events.removeListener("request:start", observe)
  })
  const scheduled =
    scenario === scenarios.Scheduled || scenario === scenarios.CookieReplaced
  const account = buildSiteAccount({
    site_url: siteUrl,
    site_type: SITE_TYPES.NEW_API,
    authType: scheduled ? AuthTypeEnum.Cookie : AuthTypeEnum.AccessToken,
    ...(saved ? { cookieAuth: { sessionCookie: "session=fixture" } } : {}),
    checkIn: createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    }),
  })
  if (scenario === scenarios.Unconfirmed)
    account.checkIn.methodKnowledge.methods = {}
  let confirmed = false
  let refused = false
  const late =
    scenario === scenarios.LateRules ||
    scenario === scenarios.RefusedAgain ||
    scenario === scenarios.LateMismatch
  const switched =
    scenario === scenarios.Switched || scenario === scenarios.SwitchedAndClaimed
  const claimed =
    scenario === scenarios.Claimed || scenario === scenarios.SwitchedAndClaimed
  const events: unknown[] = []
  server.use(
    // A malformed month can still consult the public availability switch.
    http.get(siteUrl + "/api/status", () =>
      HttpResponse.json({ success: true, data: { checkin_enabled: true } }),
    ),
    http.get(siteUrl + "/api/user/self", () =>
      HttpResponse.json({
        success: true,
        data: {
          id: (confirmed ? switched : scenario === scenarios.WrongUser) ? 2 : 1,
        },
      }),
    ),
    http.get(endpoint, () => {
      events.push("status")
      return HttpResponse.json({
        success: true,
        data: {
          enabled: !(confirmed && scenario === scenarios.DisabledCalendar),
          stats: {
            checked_in_today: confirmed && claimed,
          },
          rule: {
            requires_confirmation:
              ((!late || refused) && !confirmed) ||
              scenario === scenarios.NewRules ||
              (refused && scenario === scenarios.Reconfirm),
            version: "rules-3",
          },
        },
      })
    }),
    http.post(endpoint + "/rules/confirm", async ({ request }) => {
      events.push(await request.json())
      confirmed = true
      if (scenario === scenarios.LostReply) return HttpResponse.error()
      if (
        scenario === scenarios.Mismatch ||
        scenario === scenarios.LateMismatch
      )
        return HttpResponse.json({
          success: false,
          error_code: "checkin_rule_version_mismatch",
        })
      return HttpResponse.json({ success: true })
    }),
    http.post(endpoint, async ({ request }) => {
      if (
        (late && (!confirmed || scenario === scenarios.RefusedAgain)) ||
        scenario === scenarios.Reconfirm
      ) {
        refused = true
        events.push("refused")
        return HttpResponse.json(
          { success: false, error_code: "checkin_rule_confirmation_required" },
          { status: 403 },
        )
      }
      events.push(["claim", await request.text()])
      return HttpResponse.json({ success: true, data: { quota_awarded: 10 } })
    }),
  )
  const run = () =>
    executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      revalidateAccount: async (config) => ({
        ...account,
        checkIn: config ?? account.checkIn,
        disabled: confirmed && scenario === scenarios.Disabled,
        cookieAuth:
          (confirmed && scenario === scenarios.CookieReplaced) ||
          scenario === scenarios.EditedAfterRead
            ? { sessionCookie: "session=new" }
            : account.cookieAuth,
        account_info: {
          ...account.account_info,
          ...(confirmed && scenario === scenarios.UserEdited
            ? { id: "2" }
            : {}),
          ...(confirmed && scenario === scenarios.TokenReplaced
            ? { access_token: "new" }
            : {}),
        },
      }),
      context: {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: scheduled
          ? automaticExecution(
              PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin,
              PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
            )
          : userCommandExecution(PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin),
      },
    })
  return { account, events, run, requests, rules }
}

it.each([scenarios.Manual, scenarios.Scheduled])(
  "does not probe an unverified dashboard route (%s)",
  async (scenario) => {
    const { account, requests } = ruleScenario(scenario)
    const path =
      scenario === scenarios.Manual
        ? "/api/user/alternate"
        : "/api/user/daily-reward"
    expect(
      await probeCheckInRoute({ account, path, observedAt: Date.now() }),
    ).toBeUndefined()
    expect(requests).toEqual([])
  },
)

it("discards a Cookie calendar when the account check crosses midnight", async () => {
  const { account, events } = ruleScenario(scenarios.Scheduled)
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 1, 0, 30) })
  server.use(
    http.get(siteUrl + "/api/user/self", () => {
      vi.setSystemTime(new Date().setHours(24, 0, 0, 0))
      return HttpResponse.json({ success: true, data: { id: 1 } })
    }),
  )
  expect(
    await readClaimStatus(
      account,
      TEMP_WINDOW_REQUEST_SOURCES.Background,
      userCommandExecution(PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin),
    ),
  ).toBeUndefined()
  expect(events).toEqual(["status"])
})

it("keeps a custom New API route out of Xmiaom discovery, refresh and execution", async () => {
  const { account, requests } = ruleScenario(scenarios.Scheduled)
  account.checkIn.routeOverrides = {
    "new-api:daily-checkin": {
      path: "/api/user/custom",
      source: "manual",
      observedAt: 1,
    },
  }
  const input = { account, observedAt: Date.now() }
  expect(await xmiaomProvider.detect!(input)).toMatchObject({
    outcome: "unsupported",
  })
  expect(xmiaomProvider.getReadiness(account).ready).toBe(false)
  expect(await xmiaomProvider.getStatus!(input)).toBeUndefined()
  const context = {
    tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
    protectionBypassExecution: userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
    ),
  }
  const attempt = xmiaomProvider.forExecution!(context)
  expect(await attempt.getAuthenticatedStatus(input)).toBeUndefined()
  expect(await attempt.checkIn(account, context)).toMatchObject({
    status: "skipped",
  })
  expect(requests).toEqual([])
})

it.each(["automatic", "manual"] as const)(
  "recovers a changed New API route after Xmiaom discovery in %s mode",
  async (mode) => {
    const { account, requests } = ruleScenario(scenarios.Scheduled)
    const { config } = await discoverAccountCheckInMethods(account, {})
    const methodId = "xmiaom:daily-checkin"
    expect(config.selection.methodId).toBe(methodId)
    if (mode === "manual") config.selection = { mode, methodId }
    config.routeOverrides = {
      "new-api:daily-checkin": {
        path: "/api/user/custom",
        source: "manual",
        observedAt: 1,
      },
    }
    config.methodKnowledge.lastFullDiscoveryAt = 1
    account.checkIn = config
    expect(buildAutoCheckinAccountSnapshot(account, "fixture").skipReason).toBe(
      "method_unavailable",
    )
    requests.length = 0
    server.use(
      http.get(siteUrl + "/api/user/custom", () =>
        HttpResponse.json({
          success: true,
          data: { enabled: true, stats: { checked_in_today: false } },
        }),
      ),
    )
    await accountConfigStore.mutate((store) => {
      store.accounts = [{ ...account, configVersion: CURRENT_CONFIG_VERSION }]
      return { changed: true, result: undefined }
    })
    const result = await prepareAutomaticCheckIn({
      account,
      isAutomaticExecutionEnabled: async () => true,
      context: {
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: automaticExecution(
          PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin,
          PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
        ),
      },
    })
    expect(result.account?.checkIn.selection).toEqual({
      mode,
      methodId: mode === "automatic" ? "new-api:daily-checkin" : methodId,
    })
    expect(requests.map(({ url }) => new URL(url).pathname)).toEqual(
      mode === "automatic" ? ["/api/user/custom"] : [],
    )
  },
)

it("upgrades an existing Auto choice once using only the new dashboard candidate", async () => {
  const { account, events, requests } = ruleScenario(scenarios.Scheduled)
  await accountConfigStore.mutate((config) => {
    config.accounts = [{ ...account, configVersion: CURRENT_CONFIG_VERSION }]
    return { changed: true, result: undefined }
  })
  const prepared = await prepareAutomaticCheckIn({
    account,
    isAutomaticExecutionEnabled: async () => true,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: automaticExecution(
        PROTECTION_BYPASS_AUTOMATIC_FEATURES.Checkin,
        PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
      ),
    },
  })
  expect(prepared.discovered).toBe(true)
  const saved = await accountQueries.getAccountById(account.id)
  expect(saved?.checkIn.selection).toEqual({
    mode: "automatic",
    methodId: "xmiaom:daily-checkin",
  })
  expect(
    saved?.checkIn.methodKnowledge.methods["new-api:daily-checkin"]?.detection
      .outcome,
  ).toBe("matched")
  expect(events).toEqual(["status"])
  expect(requests.map(({ url }) => new URL(url).pathname)).toEqual([
    "/api/user/daily-reward",
  ])
})

it("selects Xmiaom with one passive calendar read and executes the discovered method", async () => {
  const { account, events, run } = ruleScenario(scenarios.Scheduled)
  const { config } = await discoverAccountCheckInMethods(account, {})
  expect(config.selection).toEqual({
    mode: "automatic",
    methodId: "xmiaom:daily-checkin",
  })
  expect(events).toEqual(["status"])
  account.checkIn = config
  expect(await run()).toMatchObject({ result: { status: "success" } })
  expect(events.filter(Array.isArray)).toEqual([["claim", ""]])
})

it("does not reuse rule consent or submit when the admitted calendar proof is replaced", async () => {
  const { account, events } = ruleScenario(scenarios.Scheduled)
  const context = {
    tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
    protectionBypassExecution: userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
    ),
  }
  const attempt = newApiProvider.forExecution!(context)
  const status = await attempt.getAuthenticatedStatus({
    account,
    observedAt: Date.now(),
  })
  if (status?.outcome !== "known") throw new Error("Missing calendar")
  const result = await attempt.checkIn(account, {
    ...context,
    statusProof: structuredClone(status),
  })
  expect(events).toEqual(["status"])
  expect(result.reasonCode).toBe("status_unavailable")
})

it("keeps ordinary family decoding and self failures independent of a dashboard URL", async () => {
  const request = {
    baseUrl: siteUrl,
    directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
    auth: { authType: AuthTypeEnum.Cookie, userId: "1" },
  } as const
  server.use(
    http.get(endpoint, () => HttpResponse.json({ data: { enabled: true } })),
    http.get(siteUrl + "/api/user/self", () =>
      HttpResponse.json({ success: false }),
    ),
  )
  await expect
    .soft(
      newApiFamilyRequests.data(request, {
        endpoint: "/api/user/daily-reward?month=2026-12",
      }),
    )
    .resolves.toEqual({ enabled: true })
  await expect(
    verifyNewApiSessionIdentity(request, "1"),
  ).rejects.not.toBeInstanceOf(NewApiSessionIdentityError)
})

it("reports an interrupted dashboard identity read as unconfirmed", async () => {
  const request = {
    baseUrl: siteUrl,
    directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
    auth: { authType: AuthTypeEnum.Cookie, userId: "1" },
  } as const
  server.use(http.get(siteUrl + "/api/user/self", () => HttpResponse.error()))
  await expect(
    verifyNewApiSessionIdentity(request, "1"),
  ).rejects.toBeInstanceOf(NewApiSessionResponseError)
})

it.each([1, 2])(
  "checks user %i before accepting a positive Cookie calendar during discovery, refresh and configured login",
  async (id) => {
    const { account, run, requests } = ruleScenario(scenarios.Scheduled, false)
    account.login = {
      methodId: "password",
      credentials: { username: "target", password: "fixture" },
    }
    server.use(
      http.get(endpoint, () =>
        HttpResponse.json({
          success: true,
          data: { enabled: true, stats: { checked_in_today: true } },
        }),
      ),
      http.get(siteUrl + "/api/user/self", () =>
        HttpResponse.json({ success: true, data: { id } }),
      ),
    )
    const detected = await newApiProvider.detect!({
      account,
      observedAt: Date.now(),
    })
    const refreshed = await refreshSelectedStatus({
      config: account.checkIn,
      account,
      siteType: SITE_TYPES.NEW_API,
    })
    const saved =
      refreshed.methodKnowledge.methods[
        AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
      ]?.status
    const outcome = await run()
    if (id === 1) {
      expect(detected).toMatchObject({ status: { today: "checked" } })
      expect(saved).toMatchObject({ today: "checked" })
      expect(outcome).toMatchObject({ result: { status: "already_checked" } })
    } else {
      expect(detected).toMatchObject({ outcome: "unknown" })
      expect(saved).toMatchObject({ outcome: "unknown" })
      expect(outcome).toMatchObject({
        result: { reasonCode: "authentication_required" },
      })
    }
    expect(requests.map((r) => new URL(r.url).pathname)).toEqual(
      Array(3).fill(["/api/user/daily-reward", "/api/user/self"]).flat(),
    )
  },
)

it.each([1, 2, null])(
  "attributes a positive first Cookie calendar to the saved account only after checking user %s",
  async (user) => {
    server.use(http.all("*", () => new HttpResponse(null, { status: 404 })))
    const { account } = setupCheckIn({})
    const trace: string[] = []
    server.use(
      http.get(endpoint, () => {
        trace.push("month")
        return HttpResponse.json({
          success: true,
          data: { enabled: true, stats: { checked_in_today: true } },
        })
      }),
      http.get(siteUrl + "/api/user/self", () => {
        trace.push("self")
        return HttpResponse.json({ success: true, data: { id: user } })
      }),
      http.post(endpoint, () => {
        trace.push("claim")
        return HttpResponse.error()
      }),
    )
    await accountConfigStore.mutate((config) => {
      config.accounts = [{ ...account, configVersion: CURRENT_CONFIG_VERSION }]
      return { changed: true, result: undefined }
    })
    await runAutoCheckinNow({
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    })
    const saved = (await accountQueries.getAccountById(account.id))?.checkIn
      .methodKnowledge.methods[AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]
      ?.status
    const result = (await autoCheckinStorage.getStatus())?.perAccount?.[
      account.id
    ]
    if (user === 1) {
      expect(saved).toMatchObject({ outcome: "known", today: "checked" })
      expect(result?.reasonCode).toBe("already_checked_today")
    } else {
      expect(
        saved?.outcome === "known" ? saved.today : undefined,
      ).toBeUndefined()
      expect(result?.reasonCode).not.toBe("already_checked_today")
    }
    expect(trace).toEqual(["month", "self"])
  },
)

it("shows the same session guidance in readiness, batch and direct skips without checking credentials online", async () => {
  const { account, run, requests } = ruleScenario(scenarios.Manual, false)
  const key = "autoCheckin:providerFallback.dashboardSessionRequired"
  const snapshot = buildAutoCheckinAccountSnapshot(account, "fixture")
  expect(getAutoCheckinSnapshotReadinessCategory(snapshot)).toBe(
    "setup_required",
  )
  expect(snapshot).toMatchObject({
    providerAvailable: false,
    autoCheckinEnabled: true,
    detectionEnabled: true,
    skipReason: "authentication_required",
  })
  const translator = i18next.createInstance()
  await translator.init({
    lng: "en",
    resources: {
      en: {
        autoCheckin: {
          providerFallback: { dashboardSessionRequired: "Session needed" },
        },
      },
    },
  })
  expect(getAutoCheckinSnapshotStatusReason(snapshot, translator.t)).toBe(
    "Session needed",
  )
  expect(buildSkippedSnapshotResult(snapshot, Date.now())).toMatchObject({
    reasonCode: "authentication_required",
    messageKey: key,
  })
  expect(await run()).toMatchObject({
    kind: "skipped",
    reason: "authentication_required",
    messageKey: key,
  })
  for (const changes of [
    { cookieAuth: { sessionCookie: "session=fixture" } },
    {
      login: {
        methodId: "password",
        credentials: { username: "target", password: "fixture" },
      },
    },
    { authType: AuthTypeEnum.Cookie },
    { site_url: "https://other.example.org" },
    {
      checkIn: {
        ...account.checkIn,
        routeOverrides: {
          "new-api:daily-checkin": {
            source: "manual" as const,
            path: "/api/user/checkin",
            observedAt: 1,
          },
        },
      },
    },
  ]) {
    expect(
      getAutoCheckinSnapshotReadinessCategory(
        buildAutoCheckinAccountSnapshot({ ...account, ...changes }, "fixture"),
      ),
    ).toBe("ready")
  }
  expect(requests).toEqual([])
})

it.each([scenarios.Manual, scenarios.Unconfirmed])(
  "stops without any reward request when a token account lacks a saved session (%s)",
  async (scenario) => {
    const { events, run } = ruleScenario(scenario, false)
    const outcome = await run()
    expect(events).toEqual([])
    expect(outcome).toEqual({
      kind: "skipped",
      reason: "authentication_required",
      messageKey: "autoCheckin:providerFallback.dashboardSessionRequired",
    })
  },
)

it.each(["password", "unsupported"])(
  "uses the saved Cookie when %s login is incomplete or unavailable",
  async (methodId) => {
    const { account, run, events } = ruleScenario(scenarios.Manual)
    account.login = { methodId }
    expect(await run()).toMatchObject({ result: { status: "success" } })
    expect(events).toContainEqual(["claim", ""])
  },
)

it("uses only the verified saved Cookie for the entire reward flow of a token account", async () => {
  const { requests, run, rules } = ruleScenario(scenarios.Manual)
  expect(await run()).toMatchObject({ result: { status: "success" } })
  expect(requests.some((r) => r.headers.has("Authorization"))).toBe(false)
  expect(requests.map((r) => new URL(r.url).pathname)).toEqual([
    "/api/user/self",
    "/api/user/daily-reward",
    "/api/user/self",
    "/api/user/daily-reward/rules/confirm",
    "/api/user/self",
    "/api/user/daily-reward",
    "/api/user/self",
    "/api/user/daily-reward",
  ])
  const applied = rules.mock.calls.filter(([changes]) => changes.addRules)
  expect(applied).toHaveLength(requests.length)
  for (const [changes] of applied)
    expect(changes.addRules[0].action.requestHeaders).toContainEqual({
      header: "cookie",
      operation: "set",
      value: "session=fixture",
    })
})

it("ignores the account refresh bearer and caller headers when detecting a dashboard session", async () => {
  const { account, requests, events } = ruleScenario(scenarios.Manual)
  const request = {
    baseUrl: siteUrl,
    auth: {
      authType: AuthTypeEnum.AccessToken,
      userId: "1",
      accessToken: "management",
    },
    requestHeaders: { Authorization: "Bearer injected" },
    directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  }
  expect(
    await newApiProvider.detect!({ account, request, observedAt: 1 }),
  ).toMatchObject({ detection: { outcome: "matched" } })
  expect(events).toEqual(["status"])
  expect(requests.map((r) => r.headers.get("Authorization"))).toEqual([
    null,
    null,
  ])
  expect(request.auth.accessToken).toBe("management")
})

it.each([2, null, 1])(
  "verifies the current Cookie user (%s) before a rule-free scheduled claim",
  async (id) => {
    const { requests, run } = ruleScenario(scenarios.Scheduled)
    server.use(
      http.get(siteUrl + "/api/user/self", () =>
        HttpResponse.json({ success: true, data: { id } }),
      ),
      http.get(endpoint, () =>
        HttpResponse.json({
          success: true,
          data: {
            enabled: true,
            stats: { checked_in_today: false },
            rule: { requires_confirmation: false },
          },
        }),
      ),
    )
    const outcome = await run()
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(
      id === 1 ? 1 : 0,
    )
    expect(requests.some((r) => r.url.endsWith("/api/user/self"))).toBe(true)
    if (id === 1)
      expect(outcome).toMatchObject({ result: { status: "success" } })
  },
)

it("does not treat a failed identity recheck as a reason to open the webpage", async () => {
  const { events, run } = ruleScenario(scenarios.LateRules)
  let self = 0
  server.use(
    http.get(siteUrl + "/api/user/self", () =>
      HttpResponse.json({ success: true, data: { id: ++self === 1 ? 1 : 2 } }),
    ),
  )
  expect(await run()).toMatchObject({
    result: {
      reasonCode: "authentication_required",
      messageKey: "autoCheckin:providerFallback.dashboardSessionRequired",
    },
  })
  expect(events).toEqual(["status"])
})

it("does not authorize a recovery after the confirmed Cookie user changes on refusal", async () => {
  const { run, requests } = ruleScenario(scenarios.Scheduled)
  let refused = false
  server.use(
    http.get(siteUrl + "/api/user/self", () =>
      HttpResponse.json({ success: true, data: { id: refused ? 2 : 1 } }),
    ),
    http.post(endpoint, () => {
      refused = true
      return HttpResponse.json(loginRefusal)
    }),
  )
  expect(await run()).toMatchObject({
    result: { status: "skipped", reasonCode: "account_unavailable" },
  })
  expect(requests.filter((r) => r.method === "POST").map((r) => r.url)).toEqual(
    [endpoint + "/rules/confirm", endpoint],
  )
})

it("stops a rule-free claim if the preflight identity service is offline", async () => {
  const { run, requests } = ruleScenario(scenarios.Scheduled)
  server.use(
    http.get(siteUrl + "/api/user/self", () => HttpResponse.error()),
    http.get(endpoint, () =>
      HttpResponse.json({
        success: true,
        data: { enabled: true, stats: { checked_in_today: false } },
      }),
    ),
  )
  expect(await run()).toMatchObject({ result: { status: "failed" } })
  expect(requests.some((r) => r.method === "POST")).toBe(false)
})

it.each([
  "expired",
  "forbidden",
  "missing",
  "unavailable",
  "installation failed",
])("stops before reading rewards when a saved session is %s", async (state) => {
  const { events, run, rules } = ruleScenario(scenarios.Manual)
  if (state === "unavailable") vi.stubGlobal("chrome", undefined)
  if (state === "installation failed")
    rules.mockRejectedValueOnce(new Error("DNR unavailable"))
  server.use(
    http.get(siteUrl + "/api/user/self", () =>
      HttpResponse.json(
        { success: false },
        {
          status: state === "expired" ? 401 : state === "forbidden" ? 403 : 200,
        },
      ),
    ),
  )
  expect(await run()).toMatchObject({
    kind: "skipped",
    reason: "authentication_required",
    messageKey: "autoCheckin:providerFallback.dashboardSessionRequired",
  })
  expect(events).toEqual([])
})

it.each([
  [200, "session_required", true],
  [200, "checkin_login_required", true],
  [403, "checkin_login_required", true],
  [401, "session_required", true],
  [200, "unknown", false],
  [429, "session_required", false],
  [503, "checkin_login_required", false],
] as const)(
  "classifies a rule confirmation refusal (HTTP %i, %s) without claiming",
  async (status, error_code, login) => {
    const { events, run } = ruleScenario(scenarios.Manual)
    const confirm = vi.fn()
    server.use(
      http.post(endpoint + "/rules/confirm", () => {
        confirm()
        return HttpResponse.json(
          { success: false, error_code, message: "Site-specific refusal" },
          { status },
        )
      }),
    )
    const outcome = await run()
    expect(confirm).toHaveBeenCalledOnce()
    expect(events.filter((event) => event !== "status")).toEqual([])
    expect(outcome).toMatchObject({
      result: {
        status: "failed",
        reasonCode: login
          ? "authentication_required"
          : "manual_verification_required",
        ...(login && error_code === "checkin_login_required"
          ? { messageKey: "autoCheckin:providerFallback.dailyLoginRequired" }
          : {}),
        retryable: false,
      },
    })
  },
)

it.each([
  ["https://ai.xmiaom.com.example.org", "/api/user/checkin"],
  ["http://ai.xmiaom.com", "/api/user/checkin"],
  ["https://other.example.org", "/api/user/daily-reward"],
  [siteUrl, "/api/user/alternate"],
])("preserves ordinary token status reads on %s%s", async (url, path) => {
  const { account } = ruleScenario(scenarios.Manual, false)
  account.site_url = url
  if (path !== "/api/user/checkin")
    account.checkIn.routeOverrides = {
      "new-api:daily-checkin": { path, source: "manual", observedAt: 1 },
    }
  const auth: string[] = []
  server.use(
    http.get(url + path, ({ request }) => {
      auth.push(request.headers.get("authorization") ?? "")
      return HttpResponse.json({
        // A compatible fork can omit success even on the same path.
        ...(path === "/api/user/checkin" ? { success: true } : {}),
        data: { enabled: true, stats: { checked_in_today: true } },
      })
    }),
  )
  expect(
    await newApiProvider.getStatus!({ account, observedAt: 1 }),
  ).toMatchObject({ today: "checked" })
  expect(auth).toEqual(["Bearer " + account.account_info.access_token])
})

it.each([
  ["https://other.example.org", "/api/user/daily-reward"],
  [siteUrl, "/api/user/alternate"],
])(
  "keeps Cookie verification on the selected route at %s%s",
  async (url, path) => {
    const { account, requests } = ruleScenario(scenarios.Scheduled)
    account.site_url = url
    account.checkIn.routeOverrides = {
      "new-api:daily-checkin": { path, source: "manual", observedAt: 1 },
    }
    server.use(
      http.get(url + path, () =>
        HttpResponse.json({
          success: true,
          data: { enabled: true, stats: { checked_in_today: false } },
        }),
      ),
    )
    expect(
      await newApiProvider.getStatus!({
        account,
        observedAt: Date.now(),
        verifyResult: true,
      }),
    ).toMatchObject({ today: "not_checked" })
    expect(requests.map((r) => new URL(r.url).pathname)).toEqual([path])
  },
)

it.each([newApiProvider, xmiaomProvider])(
  "retains private Cookie identity checks before manual token account status reads (#%#)",
  async (provider) => {
    const { account, requests } = ruleScenario(scenarios.Manual)
    expect(
      await provider.getStatus!({
        account,
        observedAt: Date.now(),
        verifyResult: true,
      }),
    ).toMatchObject({ today: "not_checked" })
    expect(requests.map((r) => new URL(r.url).pathname)).toEqual([
      "/api/user/self",
      "/api/user/daily-reward",
    ])
    expect(requests.some((r) => r.headers.has("Authorization"))).toBe(false)
  },
)

it("does not confirm a rule with a different Cookie than the status read", async () => {
  const { events, run } = ruleScenario(scenarios.EditedAfterRead)
  await run()
  expect(events).toEqual(["status"])
})

it("does not read another user's rewards with a saved Cookie", async () => {
  const { events, run } = ruleScenario(scenarios.WrongUser)
  expect(await run()).toMatchObject({
    kind: "skipped",
    reason: "authentication_required",
    messageKey: "autoCheckin:providerFallback.dashboardSessionRequired",
  })
  expect(events).toEqual([])
})

it.each([
  scenarios.Switched,
  scenarios.SwitchedAndClaimed,
  scenarios.Disabled,
  scenarios.UserEdited,
  scenarios.TokenReplaced,
  scenarios.CookieReplaced,
])("stops if the rule confirmation account changes (%s)", async (scenario) => {
  const { events, run } = ruleScenario(scenario)
  const outcome = await run()
  expect(events.filter((event) => typeof event !== "string")).toEqual([
    { version: "rules-3", confirmed: true },
  ])
  expect(outcome).toMatchObject({
    result: {
      status: "skipped",
      reasonCode: "account_unavailable",
      ...(scenario === scenarios.Switched ||
      scenario === scenarios.SwitchedAndClaimed
        ? {
            messageKey: "autoCheckin:providerFallback.dashboardSessionRequired",
          }
        : {}),
    },
  })
})

it.each([
  scenarios.LostReply,
  scenarios.Mismatch,
  scenarios.NewRules,
  scenarios.Claimed,
])(
  "does not claim or replay after rule confirmation (%s)",
  async (scenario) => {
    const { events, run } = ruleScenario(scenario)
    const outcome = await run()
    expect(events.filter((event) => typeof event !== "string")).toEqual([
      { version: "rules-3", confirmed: true },
    ])
    expect(outcome).toMatchObject({
      result:
        scenario === scenarios.Claimed
          ? { status: "already_checked" }
          : { status: "failed", retryable: false },
    })
  },
)

it.each([
  scenarios.DisabledCalendar,
  scenarios.Reconfirm,
  scenarios.LateMismatch,
])(
  "never repeats a rule confirmation or a rejected claim (%s)",
  async (scenario) => {
    const { run, events } = ruleScenario(scenario)
    const outcome = await run()
    const confirm = { version: "rules-3", confirmed: true }
    expect(events.filter((e) => e !== "status")).toEqual(
      scenario === scenarios.LateMismatch
        ? ["refused", confirm]
        : scenario === scenarios.Reconfirm
          ? [confirm, "refused"]
          : [confirm],
    )
    expect(outcome).toMatchObject({
      result: {
        status: "failed",
        reasonCode:
          scenario === scenarios.DisabledCalendar
            ? "method_disabled"
            : "manual_verification_required",
      },
    })
  },
)

it.each([scenarios.LateRules, scenarios.RefusedAgain])(
  "continues only once after a definite rule refusal and a fresh pending version (%s)",
  async (scenario) => {
    const { events, run } = ruleScenario(scenario)
    const outcome = await run()
    expect(events.filter((event) => event !== "status")).toEqual([
      "refused",
      { version: "rules-3", confirmed: true },
      scenario === scenarios.LateRules ? ["claim", ""] : "refused",
    ])
    expect(outcome).toMatchObject({
      result: {
        status: scenario === scenarios.LateRules ? "success" : "failed",
      },
    })
  },
)

it.each([scenarios.Manual, scenarios.Scheduled])(
  "confirms the current rule once and rechecks status before one claim on overlapping %s runs",
  async (scenario) => {
    const { events, run } = ruleScenario(scenario)
    const results = await Promise.all([run(), run()])
    expect(events).toEqual([
      "status",
      { version: "rules-3", confirmed: true },
      "status",
      ["claim", ""],
    ])
    for (const result of results)
      expect(result).toMatchObject({ result: { status: "success" } })
  },
)

it.each(["initial", "confirmed"])(
  "rejects an invalid dashboard month before a write (%s)",
  async (stage) => {
    const { run, requests } = ruleScenario(scenarios.Manual)
    let first = true
    server.use(
      http.get(endpoint, () => {
        const pending = first
        first = false
        return HttpResponse.json({
          success: pending && stage === "confirmed" ? true : "false",
          data: {
            enabled: true,
            stats: { checked_in_today: false },
            rule: { requires_confirmation: pending, version: "rules-3" },
          },
        })
      }),
    )
    await run()
    expect(
      requests.filter((r) => r.method === "POST").map((r) => r.url),
    ).toEqual(stage === "confirmed" ? [endpoint + "/rules/confirm"] : [])
  },
)

/** Run both temporary-page tasks through their real pre-dispatch hooks. */
async function executePageTask<T extends TempContextTask>(
  request: ProtectionBypassExecuteRequest<T>,
  hooks?: TempContextTaskLocalHooks,
) {
  let result: TempWindowCheckinPageAction | TempWindowTurnstileFetch | undefined
  const reply = (
    response?: TempWindowCheckinPageAction | TempWindowTurnstileFetch,
  ) => {
    result = response
  }
  if (request.task.kind === TEMP_CONTEXT_TASK_KINDS.NativePageAction)
    await executeTempWindowCheckinPageAction(
      request.task.params,
      true,
      reply,
      undefined,
      hooks,
    )
  else if (request.task.kind === TEMP_CONTEXT_TASK_KINDS.TurnstileFetch)
    await executeTempWindowTurnstileFetch(
      request.task.params,
      true,
      reply,
      undefined,
      hooks,
    )
  else throw new Error("Unexpected temporary context")
  return result as TempContextTaskResult<T>
}

type CookieUser = number | null | "unavailable" | "offline"

function setupCheckIn({
  status = 200,
  body = loginRefusal,
  readback,
  changeDuring,
  pageUser = "1",
  missingReceiver,
  cookieEdit,
  noTrigger,
  assistedReceipt,
  assistedStatus = 200,
  readbackSuccess = true,
  userAfterRefusal = 1,
  userAfterClick,
  challenge = false,
}: {
  challenge?: boolean
  userAfterRefusal?: CookieUser
  userAfterClick?: CookieUser
  readbackSuccess?: boolean | string | number | null
  noTrigger?: boolean
  assistedStatus?: number
  assistedReceipt?: Record<string, unknown>
  status?: number
  body?: Record<string, unknown>
  readback?: Record<string, unknown>
  changeDuring?: (typeof accountChanges)[keyof typeof accountChanges]
  pageUser?: string | null
  missingReceiver?: (typeof receiverOutcomes)[keyof typeof receiverOutcomes]
  cookieEdit?: { authType: AuthTypeEnum; sessionCookie: string }
}) {
  const account = buildSiteAccount({
    site_url: siteUrl,
    site_type: SITE_TYPES.NEW_API,
    authType: cookieEdit?.authType ?? AuthTypeEnum.Cookie,
    cookieAuth: { sessionCookie: "session=fixture" },
    checkIn: createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    }),
  })
  if (noTrigger)
    account.checkIn.customCheckIn = {
      ...account.checkIn.customCheckIn,
      turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
    }
  if (cookieEdit?.authType === AuthTypeEnum.AccessToken) privateSession()
  let disabled = false
  let tokenReplaced = false
  let sessionUser: typeof userAfterRefusal = 1
  let savedCookie = account.cookieAuth
  let clickAttempts = 0
  const deliveries = vi.fn()
  const replay = vi.fn()
  const verify = vi.fn()
  let clicks = 0
  let posts = 0
  server.use(
    http.get(siteUrl + "/api/user/self", () =>
      sessionUser === "offline"
        ? HttpResponse.error()
        : sessionUser === "unavailable"
          ? HttpResponse.json({ success: false })
          : HttpResponse.json({ success: true, data: { id: sessionUser } }),
    ),
    http.get(endpoint, () => {
      if (posts && changeDuring === accountChanges.Readback) disabled = true
      return HttpResponse.json({
        success: posts ? readbackSuccess : true,
        data:
          posts && readback
            ? readback
            : {
                enabled: true,
                stats: {
                  checked_in_today: clicks > 0 || replay.mock.calls.length > 0,
                },
              },
      })
    }),
    http.get(siteUrl + "/api/status", () =>
      HttpResponse.json({
        success: true,
        data: { checkin_enabled: true },
      }),
    ),
    http.post(endpoint, () => {
      posts++
      sessionUser = userAfterRefusal
      if (challenge)
        return HttpResponse.html("<html>Challenge</html>", {
          status: 403,
          headers: { "cf-mitigated": "challenge" },
        })
      return HttpResponse.json(
        { message: "Site-specific refusal", ...body },
        { status },
      )
    }),
  )
  const navigate = vi.fn(async () => {
    if (changeDuring === accountChanges.Navigation) disabled = true
  })
  vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockResolvedValue({
    tabId: 123,
    navigate,
    ownerWindowId: undefined,
    inspect: async () => null,
    release: async () => {},
  })
  vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(undefined)
  vi.spyOn(cookies, "getCookieHeaderForUrl").mockResolvedValue("")
  const installRule = vi
    .spyOn(dnr, "applyTempWindowCookieRule")
    .mockResolvedValue(998)
  const removeRule = vi
    .spyOn(dnr, "removeTempWindowCookieRule")
    .mockResolvedValue(true)
  vi.spyOn(browser.tabs, "sendMessage").mockImplementation(
    async (_, message) => {
      switch (message.action) {
        case RuntimeActionIds.ContentGetUserFromLocalStorage:
          if (!pageUser) return { success: false }
          return {
            success: true,
            data: {
              userId: pageUser,
              identityVerified: true,
              user: { id: pageUser },
            },
          }
        case RuntimeActionIds.ContentInspectCheckinPage:
          return {
            success: true,
            hasTarget: true,
            pageUrl: dashboardUrl,
            candidates: [],
          }
        case RuntimeActionIds.ContentTriggerCheckinPageAction:
          clickAttempts++
          if (
            missingReceiver === receiverOutcomes.Unavailable ||
            (missingReceiver && clickAttempts === 1)
          ) {
            disabled = missingReceiver === receiverOutcomes.Disable
            throw new Error(
              "Could not establish connection. Receiving end does not exist.",
            )
          }
          deliveries(message)
          clicks++
          if (userAfterClick !== undefined) sessionUser = userAfterClick
          if (missingReceiver === receiverOutcomes.LostReply)
            throw new Error(
              "The message port closed before a response was received.",
            )
          return {
            success: true,
            status: CHECKIN_PAGE_ACTION_STATUSES.Clicked,
            reason: CHECKIN_PAGE_ACTION_REASONS.Clicked,
            clicked: true,
          }
        case RuntimeActionIds.ContentWaitForTurnstileToken:
          verify(message)
          if (changeDuring === accountChanges.SwitchedAtVerification)
            sessionUser = 2
          if (changeDuring === accountChanges.Verification) disabled = true
          if (changeDuring === accountChanges.TokenReplacement)
            tokenReplaced = true
          if (cookieEdit)
            savedCookie = { sessionCookie: cookieEdit.sessionCookie }
          return {
            success: true,
            status: TURNSTILE_TOKEN_WAIT_STATUSES.TokenObtained,
            token: "fixture",
            detection: { hasTurnstile: true },
          }
        case RuntimeActionIds.ContentPerformTempWindowFetch:
          replay(message)
          return {
            success: assistedStatus === 200,
            status: assistedStatus,
            data: assistedReceipt ?? {
              success: true,
              data: { quota_awarded: 10 },
            },
          }
        default:
          throw new Error("Unexpected tab message")
      }
    },
  )
  onTestFinished(
    registerBackgroundProtectionBypassExecutor({ execute: executePageTask }),
  )
  return {
    account,
    restoreSession() {
      sessionUser = 1
    },
    get posts() {
      return posts
    },
    get clicks() {
      return clicks
    },
    get clickAttempts() {
      return clickAttempts
    },
    deliveries,
    navigate,
    replay,
    verify,
    installRule,
    removeRule,
    revalidateAccount: async (config?: typeof account.checkIn) => ({
      ...account,
      disabled,
      cookieAuth: savedCookie,
      ...(tokenReplaced
        ? {
            account_info: {
              ...account.account_info,
              access_token: "replacement",
            },
          }
        : {}),
      checkIn: config ?? account.checkIn,
    }),
  }
}

it.each([
  { action: "challenge", user: 2, checked: true },
  { action: "challenge", user: 2, checked: false },
  { action: "click", user: 2, checked: true },
  { action: "challenge", user: null, checked: true },
  { action: "click", user: "unavailable", checked: false },
  { action: "challenge", user: "offline", checked: false },
] as const)(
  "verifies a pending Cookie result only after restoring its session ($action, user $user, checked $checked)",
  async ({ action, user, checked }) => {
    server.use(http.all("*", () => new HttpResponse(null, { status: 404 })))
    const fixture = setupCheckIn({
      ...(action === "click"
        ? { userAfterClick: user }
        : { challenge: true, userAfterRefusal: user }),
      readback:
        action === "click" && checked
          ? undefined
          : { enabled: true, stats: { checked_in_today: checked } },
    })
    const { account } = fixture
    await accountConfigStore.mutate((config) => {
      config.accounts = [{ ...account, configVersion: CURRENT_CONFIG_VERSION }]
      return { changed: true, result: undefined }
    })
    const execution = userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.VerifyCheckinStatus,
    )
    const savedStatus = async () => {
      const saved = await accountQueries.getAccountById(account.id)
      return saved?.checkIn.methodKnowledge.methods[
        AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
      ]?.status
    }
    const result = async () => {
      const state = await autoCheckinStorage.getStatus()
      expect(state?.retryState?.pendingAccountIds ?? []).toEqual([])
      return state?.perAccount?.[account.id]
    }

    await runAutoCheckinNow({
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    })
    const pending = await result()
    expect(pending).toMatchObject({
      status: "uncertain",
      messageKey: "autoCheckin:providerFallback.checkinSessionUnconfirmed",
      reconciliation: "unavailable",
      retryable: false,
    })
    expect(pending?.awards).toBeUndefined()
    for (const context of [execution, undefined]) {
      expect(
        await verifyAutoCheckinAccountStatus(account.id, context),
      ).toMatchObject({ success: false, outcome: "unavailable" })
      expect(await result()).toEqual(pending)
      const status = await savedStatus()
      expect(status).toMatchObject({ outcome: "unknown" })
      expect(status).not.toHaveProperty("today")
    }

    fixture.restoreSession()
    const today = checked ? "checked" : "not_checked"
    expect(
      await verifyAutoCheckinAccountStatus(account.id, execution),
    ).toMatchObject({
      success: true,
      outcome: "verified",
      verifiedStatus: today,
    })
    expect(await savedStatus()).toMatchObject({ outcome: "known", today })
    expect(await result()).toMatchObject({
      status: checked ? "success" : "failed",
      reconciliation: today,
      ...(checked ? {} : { retryable: false }),
    })
    expect(fixture.posts).toBe(1)
    expect(fixture.clicks).toBe(action === "click" ? 1 : 0)
    expect(fixture.replay).not.toHaveBeenCalled()
  },
)

async function runCheckIn(options: Parameters<typeof setupCheckIn>[0]) {
  const fixture = setupCheckIn(options)
  const outcome = await executeSelectedCheckIn({
    account: fixture.account,
    globalAutomaticExecutionEnabled: true,
    revalidateAccount: fixture.revalidateAccount,
    context: {
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
      ),
    },
  })
  expect(fixture.posts).toBe(1)
  if (outcome.kind !== CHECK_IN_METHOD_EXECUTION_RESULT_KINDS.Executed)
    throw new Error("Check-in did not run")
  return {
    ...fixture,
    result: outcome.result,
    confirmation: outcome.confirmation,
  }
}

async function runAndExpectRetryQueue(
  fixture: ReturnType<typeof setupCheckIn>,
  pending: string[] = [],
) {
  const { account } = fixture
  vi.spyOn(
    accountCheckInState,
    "prepareAccountForSelectedCheckIn",
  ).mockResolvedValue(account)
  const { result } = await executeAccountCheckin(
    account,
    account.site_name,
    TEMP_WINDOW_REQUEST_SOURCES.Background,
    userCommandExecution(PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin),
  )
  const ledger = mergeRunResults({
    current: undefined,
    today: formatLocalDayKey(),
    enabled: true,
    maxAttempts: 3,
    results: { [account.id]: result },
    replacePendingWithResults: true,
  })
  expect(ledger?.pendingAccountIds ?? []).toEqual(pending)
  return result
}

it.each([1, 2, null, "unavailable", "offline"] as const)(
  "keeps a delivered native click out of automatic retries after Cookie readback (%s)",
  async (userAfterClick) => {
    const fixture = setupCheckIn({ userAfterClick })
    const result = await runAndExpectRetryQueue(fixture)
    expect(fixture.posts).toBe(1)
    expect(fixture.clicks).toBe(1)
    expect(fixture.replay).not.toHaveBeenCalled()
    if (userAfterClick === 1) {
      expect(result.status).toBe("success")
    } else {
      expect(result).toMatchObject({
        status: "uncertain",
        reasonCode: "mutation_outcome_unknown",
        reconciliation: "unavailable",
        retryable: false,
        messageKey: "autoCheckin:providerFallback.checkinSessionUnconfirmed",
      })
      expect(result.rawMessage).toBeUndefined()
      expect(result.awards).toBeUndefined()
    }
  },
)

it.each([
  { message: "Unexpected gateway response" },
  { success: "false", message: "denied" },
  { success: 1, message: "already checked in" },
  { message: "Turnstile token invalid" },
  { error_code: "checkin_rule_confirmation_required" },
])(
  "allows only readback for malformed dashboard receipts ($message)",
  async (body) => {
    const { result, clicks, verify, replay } = await runCheckIn({
      body,
      readback:
        "success" in body
          ? { enabled: true, stats: { checked_in_today: false } }
          : { enabled: true },
    })
    expect(clicks).toBe(0)
    expect(verify).not.toHaveBeenCalled()
    expect(replay).not.toHaveBeenCalled()
    expect(result).toMatchObject({ status: "uncertain", retryable: false })
  },
)

it.each([AuthTypeEnum.AccessToken, AuthTypeEnum.Cookie])(
  "rechecks the verified %s session before a standalone verification submission",
  async (authType) => {
    const { result, replay, verify } = await runCheckIn({
      body: verificationRefusal,
      noTrigger: true,
      changeDuring: accountChanges.SwitchedAtVerification,
      cookieEdit: { authType, sessionCookie: "session=fixture" },
    })
    expect(verify).toHaveBeenCalledOnce()
    expect(replay).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      reasonCode: "authentication_required",
      retryable: false,
    })
  },
)

it.each([
  { checked: true, flag: "false", body: loginRefusal },
  { checked: false, flag: "false", body: verificationRefusal },
  { checked: false, flag: 1, body: loginRefusal },
  { checked: true, flag: null, body: verificationRefusal },
])(
  "rejects an invalid dashboard month after refusal ($checked, $flag)",
  async ({ checked, flag, body }) => {
    const { result, clicks, replay, verify } = await runCheckIn({
      body,
      noTrigger: true,
      readbackSuccess: flag,
      readback: {
        enabled: true,
        stats: {
          checked_in_today: checked,
          records: [
            { checkin_date: formatLocalDayKey(), quota_awarded: 34950 },
          ],
        },
      },
    })
    expect(clicks).toBe(0)
    expect(replay).not.toHaveBeenCalled()
    expect(verify).not.toHaveBeenCalled()
    expect(result.status).toBe("failed")
    expect(result.awards).toBeUndefined()
  },
)

it.each([1, 2, null, "unavailable"] as const)(
  "binds the Cookie reward after a refusal to the same user (%s)",
  async (userAfterRefusal) => {
    const { result, clicks, replay, confirmation } = await runCheckIn({
      userAfterRefusal,
      readback: {
        enabled: true,
        stats: {
          checked_in_today: true,
          records: [
            { checkin_date: formatLocalDayKey(), quota_awarded: 34950 },
          ],
        },
      },
    })
    expect(clicks).toBe(0)
    expect(replay).not.toHaveBeenCalled()
    if (userAfterRefusal === 1) {
      expect(result.status).toBe("already_checked")
      expect(result.awards).toMatchObject([{ amount: { value: "0.0699" } }])
    } else {
      expect(result).toMatchObject({
        reasonCode: "authentication_required",
        retryable: false,
      })
      expect(confirmation.kind).toBe("unavailable")
      expect(result.awards).toBeUndefined()
    }
  },
)

it.each([1, 2, null, "unavailable", "offline"] as const)(
  "requires matching Cookie identity after a 403 challenge (%s)",
  async (userAfterRefusal) => {
    const { result, clicks, replay, confirmation, verify } = await runCheckIn({
      challenge: true,
      userAfterRefusal,
      readback: {
        enabled: true,
        stats: {
          checked_in_today: true,
          records: [
            { checkin_date: formatLocalDayKey(), quota_awarded: 34950 },
          ],
        },
      },
    })
    expect(clicks).toBe(0)
    expect(replay).not.toHaveBeenCalled()
    expect(verify).not.toHaveBeenCalled()
    if (userAfterRefusal === 1) {
      expect(result.status).toBe("success")
      expect(confirmation.kind).toBe("observed")
      expect(result.awards).toMatchObject([{ amount: { value: "0.0699" } }])
    } else {
      expect(result).toMatchObject({
        status: "uncertain",
        messageKey: "autoCheckin:providerFallback.checkinSessionUnconfirmed",
        retryable: false,
      })
      expect(confirmation.kind).toBe("unavailable")
      expect(result.awards).toBeUndefined()
    }
  },
)

it("does not click after a negative month from a switched Cookie session", async () => {
  const { result, clicks, navigate } = await runCheckIn({ userAfterRefusal: 2 })
  expect(result.reasonCode).toBe("authentication_required")
  expect(navigate).not.toHaveBeenCalled()
  expect(clicks).toBe(0)
})

it("does not start dashboard verification after a refusal without an actionable readback", async () => {
  const { clicks, replay, verify } = await runCheckIn({
    body: verificationRefusal,
    readback: { enabled: true },
  })
  expect(clicks).toBe(0)
  expect(verify).not.toHaveBeenCalled()
  expect(replay).not.toHaveBeenCalled()
})

it.each([200, 401, 403])(
  "keeps daily login guidance after standalone verification (HTTP %i)",
  async (assistedStatus) => {
    const fixture = setupCheckIn({
      body: verificationRefusal,
      noTrigger: true,
      assistedStatus,
      assistedReceipt: dailyLoginRefusal,
      readback: { enabled: true, stats: { checked_in_today: false } },
    })
    const result = await runAndExpectRetryQueue(fixture)
    expect(fixture.replay).toHaveBeenCalledOnce()
    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "authentication_required",
      messageKey: "autoCheckin:providerFallback.dailyLoginRequired",
      retryable: false,
    })
  },
)

it.each([
  [403, { success: false, code: "checkin_login_required" }],
  [403, { success: false, data: dailyLoginRefusal }],
  [403, { ...dailyLoginRefusal, message: "Too many requests" }],
  [408, dailyLoginRefusal],
  [429, dailyLoginRefusal],
  [503, dailyLoginRefusal],
] as const)(
  "does not infer a daily login requirement from ambiguous verification replies (HTTP %i, %j)",
  async (assistedStatus, assistedReceipt) => {
    const { result, replay } = await runCheckIn({
      body: verificationRefusal,
      noTrigger: true,
      assistedStatus,
      assistedReceipt,
      readback: { enabled: true, stats: { checked_in_today: false } },
    })
    expect(replay).toHaveBeenCalledOnce()
    expect(result.messageKey).not.toBe(
      "autoCheckin:providerFallback.dailyLoginRequired",
    )
    expect(result.status).not.toBe("success")
  },
)

it("prefers verified completion over a daily login refusal after standalone verification", async () => {
  const { result, replay } = await runCheckIn({
    body: verificationRefusal,
    noTrigger: true,
    assistedReceipt: dailyLoginRefusal,
  })
  expect(replay).toHaveBeenCalledOnce()
  expect(result.status).toBe("already_checked")
})

it("does not accept a non-boolean receipt from assisted dashboard verification", async () => {
  const { result, replay } = await runCheckIn({
    body: verificationRefusal,
    noTrigger: true,
    assistedReceipt: { success: "false" },
    readback: { enabled: true, stats: { checked_in_today: false } },
  })
  expect(replay).toHaveBeenCalledOnce()
  expect(result).toMatchObject({ status: "uncertain", retryable: false })
})

it.each([
  "lost",
  "malformed",
  "missing amount",
  "other day",
  "switched",
  "invalid readback",
  "day rolled over",
  "missing switch",
])(
  "reconciles a dashboard receipt with only the same user's current grant (%s)",
  async (scenario) => {
    if (scenario === "day rolled over")
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 1, 0, 30) })
    const { requests, run } = ruleScenario(scenarios.Manual)
    let sent = false
    const record = {
      checkin_date:
        scenario === "other day" ? "2000-01-01" : formatLocalDayKey(),
      ...(scenario === "missing amount" ? {} : { quota_awarded: 34950 }),
    }
    server.use(
      http.get(siteUrl + "/api/user/self", () =>
        HttpResponse.json({
          success: true,
          data: { id: sent && scenario === "switched" ? 2 : 1 },
        }),
      ),
      http.post(endpoint, () => {
        sent = true
        if (scenario === "day rolled over")
          vi.setSystemTime(new Date().setHours(24, 0, 0, 0))
        return scenario === "malformed"
          ? HttpResponse.json({ success: "false" })
          : HttpResponse.error()
      }),
      http.get(endpoint, () =>
        HttpResponse.json({
          success: sent && scenario === "invalid readback" ? "false" : true,
          data: {
            enabled: sent && scenario === "missing switch" ? undefined : true,
            stats: { checked_in_today: sent, records: sent ? [record] : [] },
          },
        }),
      ),
    )
    const outcome = await run()
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(1)
    expect(
      requests.filter((r) => r.url.startsWith(endpoint + "?")),
    ).toHaveLength(
      scenario === "switched" || scenario === "day rolled over" ? 1 : 2,
    )
    if (outcome.kind !== "executed") throw new Error("missing attempt")
    expect(outcome.result.status).toBe(
      scenario === "switched" ||
        scenario === "invalid readback" ||
        scenario === "day rolled over"
        ? "uncertain"
        : "success",
    )
    if (
      scenario === "lost" ||
      scenario === "malformed" ||
      scenario === "missing switch"
    )
      expect(outcome.result.awards).toMatchObject([
        {
          kind: "gift-credit",
          scope: { walletId: "xmiaom:temporary-balance" },
          amount: { value: "0.0699" },
        },
      ])
    else expect(outcome.result.awards).toBeUndefined()
  },
)

it("queues a Cookie check-in when the click never reaches a receiver", async () => {
  const fixture = setupCheckIn({
    missingReceiver: receiverOutcomes.Unavailable,
  })
  const result = await runAndExpectRetryQueue(fixture, [fixture.account.id])
  expect(fixture.clickAttempts).toBe(5)
  expect(fixture.clicks).toBe(0)
  expect(fixture.replay).not.toHaveBeenCalled()
  expect(result).toMatchObject({
    status: "failed",
    reasonCode: "checkin_page_unavailable",
    retryable: true,
  })
}, 15000)

const dashboardRefusals = [
  { status: 200, body: verificationRefusal },
  { status: 403, body: loginRefusal },
]

it.each(dashboardRefusals)(
  "does not retry an undelivered HTTP $status recovery click after deactivation",
  async (input) => {
    const { clicks, clickAttempts, replay, result } = await runCheckIn({
      ...input,
      missingReceiver: receiverOutcomes.Disable,
    })
    expect(clickAttempts).toBe(1)
    expect(clicks).toBe(0)
    expect(replay).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      status: "skipped",
      reasonCode: "account_unavailable",
    })
  },
)

it.each(
  dashboardRefusals.flatMap((input) => [
    { ...input, retry: false },
    { ...input, retry: true },
  ]),
)(
  "binds the HTTP $status dashboard click to the selected account (retry $retry)",
  async ({ retry, ...input }) => {
    const { clicks, clickAttempts, deliveries, result } = await runCheckIn({
      ...input,
      missingReceiver: retry ? receiverOutcomes.Recover : undefined,
    })
    expect(clickAttempts).toBe(retry ? 2 : 1)
    expect(deliveries).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        expectedUserId: "1",
        siteType: SITE_TYPES.NEW_API,
        url: dashboardUrl,
      }),
    )
    expect(clicks).toBe(1)
    expect(result?.status).toBe("success")
  },
)

it.each([1, 2, null] as const)(
  "settles a lost dashboard click by readback only (user %s)",
  async (userAfterClick) => {
    const fixture = setupCheckIn({
      missingReceiver: receiverOutcomes.LostReply,
      userAfterClick,
    })
    const result = await runAndExpectRetryQueue(fixture)
    expect(fixture.clicks).toBe(1)
    expect(fixture.replay).not.toHaveBeenCalled()
    expect(result).toMatchObject(
      userAfterClick === 1
        ? { status: "success" }
        : {
            status: "uncertain",
            reasonCode: "mutation_outcome_unknown",
            retryable: false,
            messageKey:
              "autoCheckin:providerFallback.checkinSessionUnconfirmed",
          },
    )
  },
)

it.each(dashboardRefusals)(
  "does not repeat an HTTP $status recovery click when the reply is lost and readback is negative",
  async (input) => {
    const { clicks, clickAttempts, replay, verify, result } = await runCheckIn({
      ...input,
      missingReceiver: receiverOutcomes.LostReply,
      readback: { enabled: true, stats: { checked_in_today: false } },
    })
    expect(clickAttempts).toBe(2)
    expect(clicks).toBe(1)
    expect(verify).not.toHaveBeenCalled()
    expect(replay).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      status: "uncertain",
      reasonCode: "mutation_outcome_unknown",
      retryable: false,
    })
  },
)

it.each([
  loginRefusal,
  verificationRefusal,
  { success: false, message: "Try the dashboard" },
])(
  "does not switch a saved token account to an ambient native click ($message)",
  async (body) => {
    const { clicks, verify, navigate, replay, result } = await runCheckIn({
      body,
      cookieEdit: {
        authType: AuthTypeEnum.AccessToken,
        sessionCookie: "session=fixture",
      },
    })
    expect(clicks).toBe(0)
    expect(navigate).not.toHaveBeenCalled()
    expect(verify).not.toHaveBeenCalled()
    expect(replay).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      reasonCode: "authentication_required",
      retryable: false,
    })
  },
)

it.each([null, "99"])(
  "does not replay a token account claim if the verification page identity is %s",
  async (pageUser) => {
    const { clicks, verify, replay, result } = await runCheckIn({
      body: verificationRefusal,
      pageUser,
      cookieEdit: {
        authType: AuthTypeEnum.AccessToken,
        sessionCookie: "session=fixture",
      },
    })
    expect(clicks).toBe(0)
    expect(verify).not.toHaveBeenCalled()
    expect(replay).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      reasonCode: "authentication_required",
      messageKey: "autoCheckin:providerFallback.dashboardSessionRequired",
    })
  },
)

it.each([
  {
    authType: AuthTypeEnum.Cookie,
    sessionCookie: "session=replacement",
    allowed: false,
  },
  { authType: AuthTypeEnum.Cookie, sessionCookie: "", allowed: false },
  {
    authType: AuthTypeEnum.Cookie,
    sessionCookie: "session=fixture",
    allowed: true,
  },
  {
    authType: AuthTypeEnum.AccessToken,
    sessionCookie: "session=replacement",
    allowed: false,
  },
  {
    authType: AuthTypeEnum.AccessToken,
    sessionCookie: "session=fixture",
    allowed: true,
  },
])(
  "checks only the cookie used for a verified $authType submission ($sessionCookie)",
  async ({ authType, sessionCookie, allowed }) => {
    const { clicks, replay, result, installRule, removeRule, verify } =
      await runCheckIn({
        body: verificationRefusal,
        pageUser: null,
        noTrigger: true,
        cookieEdit: { authType, sessionCookie },
      })
    expect(verify).toHaveBeenCalledOnce()
    expect(clicks).toBe(0)
    if (allowed) {
      expect(
        new Headers(replay.mock.calls[0]?.[0].fetchOptions.headers).has(
          "authorization",
        ),
      ).toBe(false)
      expect(installRule).toHaveBeenCalledWith(
        expect.objectContaining({ cookieHeader: "session=fixture" }),
      )
      expect(removeRule).toHaveBeenCalledWith(998)
    } else {
      expect(installRule).not.toHaveBeenCalled()
      expect(removeRule).not.toHaveBeenCalled()
    }

    expect(replay).toHaveBeenCalledTimes(allowed ? 1 : 0)
    expect(result).toMatchObject(
      allowed
        ? { status: "success" }
        : { status: "skipped", reasonCode: "account_unavailable" },
    )
  },
)

it.each([
  accountChanges.Readback,
  accountChanges.Navigation,
  undefined,
] as const)(
  "checks admission before a Turnstile dashboard click (disabled during %s)",
  async (changeDuring) => {
    const { clicks, navigate, replay, result } = await runCheckIn({
      body: verificationRefusal,
      changeDuring,
    })
    expect(navigate).toHaveBeenCalledTimes(
      changeDuring === accountChanges.Readback ? 0 : 1,
    )
    expect(clicks).toBe(changeDuring ? 0 : 1)
    expect(replay).not.toHaveBeenCalled()
    expect(result?.status).toBe(changeDuring ? "skipped" : "success")
  },
)

it.each([
  accountChanges.Verification,
  accountChanges.TokenReplacement,
  undefined,
] as const)(
  "checks the saved account before a Turnstile POST (change during %s)",
  async (changeDuring) => {
    const { clicks, verify, replay, result } = await runCheckIn({
      body: verificationRefusal,
      pageUser: null,
      changeDuring,
    })
    expect(clicks).toBe(0)
    expect(verify).toHaveBeenCalledOnce()
    expect(verify.mock.calls[0]?.[0]).not.toHaveProperty("signInCapOrigin")
    if (changeDuring) {
      expect(replay).not.toHaveBeenCalled()
      expect(result).toMatchObject({
        status: "skipped",
        reasonCode: "account_unavailable",
      })
    } else {
      expect(replay).toHaveBeenCalledOnce()
      const [request] = replay.mock.calls[0]!
      expect(request.fetchUrl).toBe(endpoint + "?turnstile=fixture")
      expect(request.fetchOptions.method).toBe("POST")
      expect(request.fetchOptions.body).toBeUndefined()
      expect(result?.status).toBe("success")
    }
  },
)

it.each([200, 403])(
  "skips the dashboard click after HTTP %i if the account is disabled during navigation",
  async (status) => {
    const { clicks, navigate, result } = await runCheckIn({
      status,
      changeDuring: accountChanges.Navigation,
    })
    expect(navigate).toHaveBeenCalledOnce()
    expect(clicks).toBe(0)
    expect(result).toMatchObject({
      status: "skipped",
      reasonCode: "account_unavailable",
    })
  },
)

it.each([
  {
    readback: { enabled: true, stats: { checked_in_today: true } },
    expected: { status: "already_checked" },
  },
  {
    readback: { enabled: true },
    expected: { status: "failed", reasonCode: "authentication_required" },
  },
])(
  "requires an explicit negative status after HTTP 403 ($readback)",
  async ({ readback, expected }) => {
    const { navigate, result } = await runCheckIn({ status: 403, readback })
    expect(navigate).not.toHaveBeenCalled()
    expect(result).toMatchObject(expected)
  },
)

it("stops before opening the dashboard if a session refusal readback disables the account", async () => {
  const { result, clicks, navigate } = await runCheckIn({
    changeDuring: accountChanges.Readback,
  })
  expect(result.status).toBe("skipped")
  expect(clicks).toBe(0)
  expect(navigate).not.toHaveBeenCalled()
})

it("confirms a single dashboard click while the account stays admitted", async () => {
  const { clicks, result } = await runCheckIn({})
  expect(clicks).toBe(1)
  expect(result?.status).toBe("success")
})

it.each([200, 401, 403])(
  "stops after a daily login refusal (HTTP %i) without clicking or scheduling a retry",
  async (status) => {
    const fixture = setupCheckIn({ status, body: dailyLoginRefusal })
    const result = await runAndExpectRetryQueue(fixture)
    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "authentication_required",
      messageKey: "autoCheckin:providerFallback.dailyLoginRequired",
      retryable: false,
    })
    expect(fixture.posts).toBe(1)
    expect(fixture.navigate).not.toHaveBeenCalled()
  },
)

it.each([2, null, "offline"] as const)(
  "preserves the daily login refusal when readback identity fails (%s)",
  async (userAfterRefusal) => {
    const fixture = setupCheckIn({
      body: dailyLoginRefusal,
      userAfterRefusal,
      readback: { enabled: true, stats: { checked_in_today: true } },
    })
    const result = await runAndExpectRetryQueue(fixture)
    expect(fixture.navigate).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      status: "failed",
      messageKey: "autoCheckin:providerFallback.dailyLoginRequired",
      retryable: false,
    })
    expect(result.awards).toBeUndefined()
  },
)

it.each([true, false])(
  "keeps a confirmed reward ahead of a daily login refusal (enabled %s)",
  async (enabled) => {
    const { result, clicks } = await runCheckIn({
      body: dailyLoginRefusal,
      readback: { enabled, stats: { checked_in_today: true } },
    })
    expect(result.status).toBe("already_checked")
    expect(clicks).toBe(0)
  },
)

it("preserves a daily login refusal for a token with a private Cookie", async () => {
  const { result, navigate } = await runCheckIn({
    body: dailyLoginRefusal,
    cookieEdit: {
      authType: AuthTypeEnum.AccessToken,
      sessionCookie: "session=fixture",
    },
  })
  expect(navigate).not.toHaveBeenCalled()
  expect(result).toMatchObject({
    reasonCode: "authentication_required",
    messageKey: "autoCheckin:providerFallback.dailyLoginRequired",
    retryable: false,
  })
})

it.each([
  [403, "session_required"],
  [401, "session_required"],
] as const)(
  "recovers HTTP %i %s through one verified click",
  async (status, error_code) => {
    const { clicks, result } = await runCheckIn({
      status,
      body: { success: false, error_code },
    })
    expect(clicks).toBe(1)
    expect(result?.status).toBe("success")
  },
)

it("keeps the rules link when a 403 refusal lacks a fresh pending rule", async () => {
  const { navigate, result } = await runCheckIn({
    status: 403,
    body: { success: false, error_code: "checkin_rule_confirmation_required" },
  })
  expect(navigate).not.toHaveBeenCalled()
  expect(result).toMatchObject({
    reasonCode: "manual_verification_required",
    messageKey: "autoCheckin:providerFallback.checkinRulesConfirmation",
  })
})

it("does not click for a different dashboard identity after HTTP rejection", async () => {
  const { navigate, clicks, result } = await runCheckIn({
    status: 403,
    pageUser: "999",
  })
  expect(navigate).toHaveBeenCalledOnce()
  expect(clicks).toBe(0)
  expect(result?.status).toBe("failed")
})

it.each([
  { status: 401, body: { success: false } },
  { status: 403, body: { success: false } },
  { status: 403, body: { success: false, code: "session_required" } },
  { status: 403, body: { error_code: "session_required" } },
  { status: 403, body: { message: undefined } },
  {
    status: 403,
    body: {
      success: false,
      error_code: "session_required",
      message: "Too many requests",
    },
  },
  { status: 408 },
  { status: 429 },
  { status: 503 },
])(
  "does not navigate on a generic, throttled or ambiguous HTTP $status response ($body)",
  async (input) => {
    const { navigate, clicks, result } = await runCheckIn(input)
    expect(navigate).not.toHaveBeenCalled()
    expect(clicks).toBe(0)
    expect(result?.status).not.toBe("success")
  },
)
