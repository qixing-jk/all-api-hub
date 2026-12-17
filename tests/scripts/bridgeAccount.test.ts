import { expect, it } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { resolveAccountLogin } from "~/services/accountLogin/configCodec"
import {
  AUTO_CHECKIN_SKIP_REASONS,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_REQUEST_FAILURE_STAGE,
  CHECKIN_RESULT_STATUS,
  type CheckinAccountResult,
} from "~/types/autoCheckin"
import { summarizeCheckIn } from "~~/scripts/dev-bridge/checkInResult"
import {
  SAVED_AUTH,
  selectBridgeAccount,
} from "~~/scripts/dev-bridge/selectAccount"

const source = {
  id: "local-id",
  site_name: "private",
  site_url: "https://example.invalid/panel/",
  site_type: "sub2api",
  authType: SAVED_AUTH.AccessToken,
  account_info: {
    id: "42",
    username: "private",
    access_token: "fixture-token",
    extra: "private",
  },
  login: { credentials: "private" },
  sub2apiAuth: { refreshToken: "private" },
  kimiOpenPlatformAuth: { refreshToken: "private" },
  cookieAuth: { sessionCookie: "private" },
  notes: "private",
  checkIn: { automaticExecutionEnabled: true },
}

it("exposes product reason codes but no arbitrary values from the status row", () => {
  const failed = {
    status: CHECKIN_RESULT_STATUS.FAILED,
    accountName: "private",
    accountId: "private",
    timestamp: Date.now(),
    methodId: "private",
    rawMessage: "private",
    messageParams: { token: "private" },
  } as const
  for (const reasonCode of AUTO_CHECKIN_SKIP_REASONS)
    expect(summarizeCheckIn({ ...failed, reasonCode })).toStrictEqual({
      status: "failed",
      reasonCode,
    })
  for (const stage of Object.values(CHECKIN_REQUEST_FAILURE_STAGE)) {
    const requestFailure = { stage, httpStatus: 405 as const }
    expect(summarizeCheckIn({ ...failed, requestFailure })).toStrictEqual({
      status: "failed",
      requestFailure,
    })
  }
  for (const reconciliation of Object.values(CHECKIN_RECONCILIATION_OUTCOME))
    expect(summarizeCheckIn({ ...failed, reconciliation })).toStrictEqual({
      status: "failed",
      reconciliation,
    })
  const invalid = {
    ...failed,
    reasonCode: "private",
    retryable: "private",
    requestFailure: { httpStatus: 404, stage: "private" },
    reconciliation: "private",
  } as unknown as CheckinAccountResult
  expect(summarizeCheckIn(invalid)).toStrictEqual({ status: "failed" })
  expect(() =>
    summarizeCheckIn({
      ...invalid,
      status: "private",
    } as unknown as CheckinAccountResult),
  ).toThrow()
})

function response(...accounts: unknown[]) {
  return { status: 200, snapshots: { accounts } }
}

it("imports only the selected account's active authentication and site fields", () => {
  expect(selectBridgeAccount(response(source))).toStrictEqual({
    site_url: "https://example.invalid/panel/",
    site_type: "sub2api",
    authType: "access_token",
    account_info: { id: "42", access_token: "fixture-token" },
    disabled: false,
  })
})

it("preserves the configured login for Run now only on explicit request", () => {
  const login = {
    methodId: "password",
    credentials: { username: "member", password: " fixture-secret " },
    automaticRecovery: false,
  }
  const account = {
    ...source,
    site_type: "new-api",
    login: {
      ...login,
      credentials: { ...login.credentials, extra: "private" },
      extra: "private",
    },
  }
  const raw = response(account)
  const ordinary = selectBridgeAccount(raw, { runCheckin: true })
  const preserved = selectBridgeAccount(raw, {
    runCheckin: true,
    preserveLogin: true,
  })
  expect(ordinary).not.toHaveProperty("login")
  expect(Boolean(resolveAccountLogin(ordinary))).toBe(false)
  expect(preserved).toStrictEqual({ ...ordinary, login })
  expect(Boolean(resolveAccountLogin(preserved))).toBe(true)
})

it("preserves disabled state and copies only the saved cookie for cookie auth", () => {
  const account = selectBridgeAccount(
    response({
      ...source,
      authType: SAVED_AUTH.Cookie,
      disabled: true,
      cookieAuth: { sessionCookie: "session=fixture", other: "private" },
    }),
  )
  expect(account).toStrictEqual({
    site_url: source.site_url,
    site_type: source.site_type,
    authType: "cookie",
    disabled: true,
    account_info: { id: "42" },
    cookieAuth: { sessionCookie: "session=fixture" },
  })
})

it("preserves a cookie account's login choice without reviving unrelated legacy credentials", () => {
  const account = {
    ...source,
    authType: SAVED_AUTH.Cookie,
    login: { methodId: "github", automaticRecovery: true },
    passwordAuth: { username: "old", password: "private" },
    checkIn: { loginCheckIn: { provider: "password" } },
  }
  const selected = selectBridgeAccount(response(account), {
    preserveLogin: true,
  })
  expect(selected).toStrictEqual({
    ...selectBridgeAccount(response(account)),
    login: { methodId: "github", automaticRecovery: true },
  })
  const cleared = selectBridgeAccount(response({ ...account, login: null }), {
    preserveLogin: true,
  })
  expect(cleared).not.toHaveProperty("login")
  expect(resolveAccountLogin(cleared)).toBeUndefined()
})

it("keeps a saved same-day skip without importing unrelated methods, messages or URLs", () => {
  const evidence = {
    source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
    observedAt: Date.now(),
  }
  const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
  const selection = { mode: CHECK_IN_SELECTION_MODES.Manual, methodId }
  const detection = {
    outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
    evidence,
  }
  const status = {
    outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
    today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
    evidence,
  }
  const selected = selectBridgeAccount(
    response({
      ...source,
      checkIn: {
        automaticExecutionEnabled: false,
        selection,
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection,
              status: { ...status, availabilityMessage: "private" },
            },
            [AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn]: { detection },
          },
        },
        customCheckIn: { url: "private" },
        continueWhenVerificationRequired: true,
      },
    }),
    { runCheckin: true },
  )
  expect(selected.checkIn).toStrictEqual({
    automaticExecutionEnabled: false,
    selection,
    methodKnowledge: { methods: { [methodId]: { detection, status } } },
  })
})

it.each([
  { status: 403, snapshots: { accounts: [source] } },
  response(),
  response(source, source),
  response({ ref: 1, siteType: "new-api" }),
  response({ ...source, site_url: "https://user:pass@example.invalid" }),
  response({ ...source, site_url: "https://example.invalid/?secret=test" }),
  response({ ...source, site_type: { secret: "private" } }),
  response({
    ...source,
    account_info: { ...source.account_info, id: { secret: "private" } },
  }),
  response({
    ...source,
    account_info: { ...source.account_info, access_token: "" },
  }),
  response({ ...source, authType: SAVED_AUTH.Cookie, cookieAuth: undefined }),
  response({ ...source, authType: "unknown" }),
])("rejects denied, ambiguous or unusable responses (#%#)", (value) => {
  expect(() => selectBridgeAccount(value)).toThrow()
})
