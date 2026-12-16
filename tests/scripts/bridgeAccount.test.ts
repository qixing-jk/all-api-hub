import { expect, it } from "vitest"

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
