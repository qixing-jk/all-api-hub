import type { AccountKeyResourceOpenInput } from "~/services/apiAdapters/contracts/accountKeyResource"

/** Keep the native resource owner separate from the request's credentials. */
export function buildAccountKeyResourceOpenInput(
  { id, name, siteType }: AccountKeyResourceOpenInput["account"],
  request: AccountKeyResourceOpenInput["request"],
): AccountKeyResourceOpenInput {
  return { account: { id, name, siteType }, request }
}
