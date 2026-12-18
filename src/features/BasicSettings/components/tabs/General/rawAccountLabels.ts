import type { RawBridgeAccountOption as Account } from "~/services/devBridge/contracts"
import { AuthTypeEnum } from "~/types/auth"

export const ACCOUNT_FILTER = {
  All: "all",
  Enabled: "enabled",
  Token: "Token",
  Cookie: "Cookie",
} as const

/** Use the site user ID when the account has no display name. */
export function userLabel(account: Account) {
  return account.username || (account.siteUserId && "ID " + account.siteUserId)
}

/** Name the active credential method without displaying any credential. */
export function authLabel(account: Account) {
  return account.authType === AuthTypeEnum.AccessToken
    ? ACCOUNT_FILTER.Token
    : account.authType === AuthTypeEnum.Cookie
      ? ACCOUNT_FILTER.Cookie
      : "—"
}

/** Keep the site and user together when reviewing selected rows. */
export function accountLabel(account: Account) {
  return [
    account.siteName ||
      account.siteType ||
      (!account.origin && "#" + account.ref),
    userLabel(account),
    account.origin,
  ]
    .filter(Boolean)
    .join(" · ")
}

export type AccountFilter = (typeof ACCOUNT_FILTER)[keyof typeof ACCOUNT_FILTER]

/** A reference matches exactly. Text search covers the same identity fields as the picker. */
export function filterAccounts(
  choices: Account[],
  query: string,
  filter: AccountFilter,
) {
  const term = query.trim().toLowerCase()
  const ref = /^(?:#|ref:)(\d+)$/.exec(term)?.[1]
  const matches = choices.filter((a) => {
    if (
      filter === ACCOUNT_FILTER.Enabled
        ? a.disabled
        : filter !== ACCOUNT_FILTER.All && filter !== authLabel(a)
    )
      return false
    if (ref) return String(a.ref) === ref
    return [
      a.siteName,
      a.username,
      a.siteUserId,
      a.siteType,
      a.authType,
      authLabel(a),
      a.origin,
      a.notes,
      ...(a.tags ?? []),
    ].some((v) => v?.toLowerCase().includes(term))
  })
  return { matches, ref }
}
