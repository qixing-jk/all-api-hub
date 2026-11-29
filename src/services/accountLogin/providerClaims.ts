import { supportsAccountCredentialRecovery } from "~/services/accountCredentialRecovery/policy"
import { getAccountLoginMethods } from "~/services/accountLogin/capabilities"
import { resolveAccountLogin } from "~/services/accountLogin/configCodec"
import { getBrowserLoginIdentity } from "~/services/accountLogin/identityScope"
import { resolveLoginIdentityScope } from "~/services/accountSiteDefinitions/deployments"
import {
  AccountWriteRejectedError,
  type AccountWriteGuard,
} from "~/services/core/accountWriteGuard"
import type { SiteAccount } from "~/types"
import {
  LOGIN_PROVIDER_EVIDENCE_OUTCOMES,
  type LoginProviderEvidenceMap,
} from "~/types/loginProviderEvidence"
import { t } from "~/utils/i18n/core"

import { loginProviderEvidence } from "./providerEvidence"

export type LoginClaimTarget = Pick<SiteAccount, "site_url"> &
  Partial<
    Pick<
      SiteAccount,
      | "id"
      | "site_type"
      | "authType"
      | "disabled"
      | "checkIn"
      | "login"
      | "account_info"
    >
  >

export interface LoginProviderClaimConflict {
  provider: string
  providerLabel: string
  owner: Pick<SiteAccount, "id" | "site_name">
}

/**
 * An unattended browser login reuses the external identity already signed in.
 * Within one account service, retrying another account with that identity only
 * disturbs the session and produces an identity mismatch (PR #1497). Independent
 * services can reuse that identity. Manual configuration establishes no claim.
 */
export function getLoginProviderClaim(
  account: LoginClaimTarget,
): string | null {
  if (account.disabled === true) return null
  const login = resolveAccountLogin(account)
  if (!login) return null
  const target = { ...account, account_info: account.account_info ?? {} }
  const method = getAccountLoginMethods(target).find(
    (item) => item.id === login.methodId,
  )
  if (!method?.browserIdentity) return null
  const automaticCheckIn =
    method.automaticCheckIn &&
    account.checkIn?.automaticExecutionEnabled === true
  const automaticRecovery =
    login.automaticRecovery === true &&
    supportsAccountCredentialRecovery(target, method.id)
  return automaticCheckIn || automaticRecovery ? method.id : null
}

/** Identity ownership is separate from browser-session concurrency. */
function claimKey(account: LoginClaimTarget): string | null {
  const provider = getLoginProviderClaim(account)
  const scope = resolveLoginIdentityScope(account.site_url)
  return provider && scope ? JSON.stringify([scope, provider]) : null
}

// Rejected identities rank below untried accounts so the working account can prove itself.
const CLAIMANT_RANK = {
  ProvenByLogin: 0,
  Untried: 1,
  RejectedByLogin: 2,
} as const

/** Ranks one claimant against the last login outcome recorded for it. */
function getClaimantRank(
  account: SiteAccount,
  provider: string,
  evidence: LoginProviderEvidenceMap,
): number {
  const entry = evidence[account.id]
  const identity = getBrowserLoginIdentity(
    account,
    getAccountLoginMethods(account).find((method) => method.id === provider),
  )
  if (
    !entry ||
    !identity ||
    entry.provider !== provider ||
    entry.scope !== identity.scope ||
    entry.identity !== identity.identity
  )
    return CLAIMANT_RANK.Untried
  return entry.outcome === LOGIN_PROVIDER_EVIDENCE_OUTCOMES.Success
    ? CLAIMANT_RANK.ProvenByLogin
    : CLAIMANT_RANK.RejectedByLogin
}

/** Picks one owner among the accounts claiming the same provider. */
function pickProviderOwner(
  claimants: readonly SiteAccount[],
  provider: string,
  evidence: LoginProviderEvidenceMap,
): SiteAccount {
  return claimants.reduce((best, candidate) => {
    const bestRank = getClaimantRank(best, provider, evidence)
    const candidateRank = getClaimantRank(candidate, provider, evidence)
    if (candidateRank !== bestRank) {
      return candidateRank < bestRank ? candidate : best
    }
    // Within an observed tier, the more recent observation is the better
    // evidence of which identity the browser currently holds.
    if (bestRank !== CLAIMANT_RANK.Untried) {
      const bestAt = evidence[best.id]?.at
      const candidateAt = evidence[candidate.id]?.at
      // A ranked claimant always has evidence; without a timestamp neither
      // candidate is more recent, so the incumbent stays.
      if (bestAt === undefined || candidateAt === undefined) return best
      if (candidateAt !== bestAt) return candidateAt > bestAt ? candidate : best
    }
    // Never tried, or equally recent: stay deterministic and storage-order
    // independent. Account ids are random, so this is arbitrary by design - it
    // only decides which duplicate gets to prove itself first.
    return candidate.id < best.id ? candidate : best
  })
}

/** Resolve ownership separately for every deployment and browser login method. */
export function resolveLoginProviderOwners(
  accounts: readonly SiteAccount[],
  evidence: LoginProviderEvidenceMap = {},
): Map<string, SiteAccount> {
  const groups = new Map<
    string,
    { provider: string; accounts: SiteAccount[] }
  >()
  for (const account of accounts) {
    const key = claimKey(account)
    if (!key) continue
    const group = groups.get(key)
    if (group) group.accounts.push(account)
    else {
      const provider = getLoginProviderClaim(account)
      if (provider) groups.set(key, { provider, accounts: [account] })
    }
  }
  const owners = new Map<string, SiteAccount>()
  for (const [key, { provider, accounts }] of groups) {
    owners.set(key, pickProviderOwner(accounts, provider, evidence))
  }
  return owners
}

/** Missing ownership evidence never blocks an otherwise eligible account. */
export function getLoginProviderClaimedByAnother(
  account: SiteAccount,
  owners?: ReadonlyMap<string, SiteAccount>,
  usage?: "checkIn",
): string | null {
  if (
    usage === "checkIn" &&
    !getAccountLoginMethods(account).some(
      (method) =>
        method.id === getLoginProviderClaim(account) && method.automaticCheckIn,
    )
  )
    return null
  const key = claimKey(account)
  const owner = key ? owners?.get(key) : undefined
  return owner && owner.id !== account.id
    ? getLoginProviderClaim(account)
    : null
}

/** The draft's identity and automatic-use intent determine whether it conflicts. */
export function findLoginProviderConflict(input: {
  accounts: readonly SiteAccount[]
  siteUrl?: string
  siteType?: SiteAccount["site_type"]
  authType?: SiteAccount["authType"]
  disabled?: boolean
  checkIn?: SiteAccount["checkIn"]
  login?: SiteAccount["login"]
  accountId?: string
  evidence?: LoginProviderEvidenceMap
}): LoginProviderClaimConflict | null {
  const target = {
    site_url: input.siteUrl ?? "",
    site_type: input.siteType,
    authType: input.authType,
    disabled: input.disabled,
    checkIn: input.checkIn,
    ...(Object.prototype.hasOwnProperty.call(input, "login")
      ? { login: input.login }
      : {}),
  }
  const key = claimKey(target)
  if (!key) return null
  const owner = resolveLoginProviderOwners(input.accounts, input.evidence).get(
    key,
  )
  if (!owner || owner.id === input.accountId) return null
  const provider = getLoginProviderClaim(target)!
  const identityTarget = { ...target, account_info: {} }
  const identity = getBrowserLoginIdentity(
    identityTarget,
    getAccountLoginMethods(identityTarget).find(
      (method) => method.id === provider,
    ),
  )
  if (!identity) return null
  return {
    provider,
    providerLabel: identity.label,
    owner: { id: owner.id, site_name: owner.site_name },
  }
}

/** Compute only the options the current draft would claim, including its latest URL and intent. */
export function resolveLoginProviderClaims(input: {
  accounts: readonly SiteAccount[]
  target: LoginClaimTarget
  accountId?: string
  evidence?: LoginProviderEvidenceMap
}): LoginProviderClaimConflict[] {
  const target = {
    ...input.target,
    account_info: input.target.account_info ?? {},
  }
  return getAccountLoginMethods(target).flatMap((method) => {
    const conflict = findLoginProviderConflict({
      accounts: input.accounts,
      evidence: input.evidence,
      accountId: input.accountId ?? target.id,
      siteUrl: target.site_url,
      siteType: target.site_type,
      authType: target.authType,
      disabled: target.disabled,
      checkIn: target.checkIn,
      login: { ...resolveAccountLogin(target), methodId: method.id },
    })
    return conflict ? [conflict] : []
  })
}

/** A transactional account write would conflict with another automatic login. */
export class LoginProviderClaimConflictError extends AccountWriteRejectedError {
  constructor(readonly conflict: LoginProviderClaimConflict) {
    super(
      t("messages:errors.validation.loginProviderInUse", {
        provider: conflict.providerLabel,
        account: conflict.owner.site_name,
      }),
    )
    this.name = "LoginProviderClaimConflictError"
  }
}

/** Evaluate the candidate against current storage inside the account transaction. */
export async function createLoginProviderClaimGuard(input: {
  siteUrl?: string
}): Promise<AccountWriteGuard | undefined> {
  if (!resolveLoginIdentityScope(input.siteUrl ?? "")) return undefined
  const evidence = await loginProviderEvidence.readAll()
  return (config, candidate) => {
    const candidateKey = claimKey(candidate)
    const conflict = findLoginProviderConflict({
      // Re-rank an existing claimant using the identity that will be saved.
      // A newly claimed scope must still defer to its existing owner.
      accounts: config.accounts.map((account) =>
        account.id === candidate.id && claimKey(account) === candidateKey
          ? candidate
          : account,
      ),
      evidence,
      accountId: candidate.id,
      siteUrl: candidate.site_url,
      siteType: candidate.site_type,
      authType: candidate.authType,
      disabled: candidate.disabled,
      checkIn: candidate.checkIn,
      login: candidate.login,
    })
    if (conflict) throw new LoginProviderClaimConflictError(conflict)
  }
}
