import type { AuthTypeEnum } from "../../src/types/auth.ts"

// Node strips types but cannot execute the extension's TypeScript enum.
export const SAVED_AUTH = {
  AccessToken: "access_token",
  Cookie: "cookie",
} as const satisfies Record<string, `${AuthTypeEnum}`>

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

/** Project a live raw response into the narrow input for withTemporaryAccount. */
export function selectBridgeAccount(response: unknown) {
  const result = response as {
    status?: number
    snapshots?: { accounts?: unknown[] }
  }
  const accounts = result?.snapshots?.accounts
  if (
    result?.status !== 200 ||
    !Array.isArray(accounts) ||
    accounts.length !== 1
  )
    throw new Error("Expected one authorized raw account")
  const account = accounts[0] as {
    site_url?: unknown
    site_type?: unknown
    disabled?: unknown
    authType?: unknown
    account_info?: { id?: unknown; access_token?: unknown }
    cookieAuth?: { sessionCookie?: unknown }
  }
  const id = account?.account_info?.id
  if (
    !nonempty(account?.site_url) ||
    !nonempty(account.site_type) ||
    !nonempty(id)
  )
    throw new Error("Missing site or account identity")
  const url = new URL(account.site_url)
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Expected a site base URL")
  const site = {
    site_url: account.site_url,
    site_type: account.site_type,
  }
  const disabled = account.disabled === true
  const access_token = account.account_info?.access_token
  if (account.authType === SAVED_AUTH.AccessToken && nonempty(access_token))
    return {
      ...site,
      authType: SAVED_AUTH.AccessToken,
      disabled,
      account_info: { id, access_token },
    } as const
  const sessionCookie = account.cookieAuth?.sessionCookie
  if (account.authType === SAVED_AUTH.Cookie && nonempty(sessionCookie))
    return {
      ...site,
      authType: SAVED_AUTH.Cookie,
      disabled,
      account_info: { id },
      cookieAuth: { sessionCookie },
    } as const
  throw new Error("Unsupported or missing saved authentication")
}
