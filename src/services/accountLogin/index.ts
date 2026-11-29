import type {
  AccountLoginMethod,
  AccountLoginRequest,
  AccountLoginResult,
  AccountLoginTarget,
} from "~/services/apiAdapters/contracts/accountLogin"

import { getBrowserLoginIdentity } from "./identityScope"
import { loginProviderEvidence } from "./providerEvidence"

/** Lists this adapter's available methods without changing the site's login session. */
export async function discoverAccountLoginMethods(
  account: AccountLoginTarget,
): Promise<AccountLoginMethod[]> {
  const { getAccountLoginCapability } =
    await import("~/services/apiAdapters/registry")
  const capability = getAccountLoginCapability(account)
  return capability ? capability.discover(account) : []
}

/** Authenticates an account under its requested session policy; callers interpret optional side effects. */
export async function loginAccount(
  request: AccountLoginRequest,
): Promise<AccountLoginResult> {
  const { getAccountLoginCapability } =
    await import("~/services/apiAdapters/registry")
  const capability = getAccountLoginCapability(request.account)
  if (!capability) return { status: "unsupported" }
  const accountId = request.account.id
  // Capture the initiating scope before asynchronous navigation can outlive an edit.
  const identity = getBrowserLoginIdentity(
    request.account,
    capability.methods.find((method) => method.id === request.methodId),
  )
  const result = await capability.login(request)
  if (accountId && identity?.identity) {
    const outcome =
      result.status === "authenticated" && result.identity === identity.identity
        ? "success"
        : result.status === "identity_mismatch"
          ? "identity_mismatch"
          : null
    if (outcome) {
      await loginProviderEvidence.record({ accountId, ...identity, outcome })
    }
  }
  return result
}
