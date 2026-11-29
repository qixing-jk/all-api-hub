import { resolveLoginIdentityScope } from "~/services/accountSiteDefinitions/deployments"
import type {
  AccountLoginMethodDefinition,
  AccountLoginTarget,
} from "~/services/apiAdapters/contracts/accountLogin"

/** Facts identifying one browser-backed method in an account service. */
export function getBrowserLoginIdentity(
  target: AccountLoginTarget,
  method: AccountLoginMethodDefinition | undefined,
) {
  const scope = resolveLoginIdentityScope(target.site_url)
  if (!scope || !method?.browserIdentity) return null
  return {
    scope,
    provider: method.id,
    label: method.label,
    identity: String(target.account_info.id ?? "").trim(),
  }
}
