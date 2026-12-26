import type { AccountSiteType } from "~/constants/siteType"
import { normalizeAccountLogin } from "~/services/accountLogin/configCodec"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile"
import { normalizeAccountSiteSupplementalAuth } from "~/services/accounts/accountSiteProfile/supplementalAuth"
import { normalizeAccountSiteProfileUrlForStorage } from "~/services/accounts/accountSiteProfile/urls"
import {
  parseManualQuotaFromUsd,
  resolveExchangeRate,
} from "~/services/accounts/editing/accountFormValidation"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import {
  getSub2ApiBrowserSessionDeployment,
  getSub2ApiBrowserSessionPolicy,
} from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import type { AccountDataCapability } from "~/services/apiAdapters/contracts/accountData"
import type {
  AccountPersistenceIdentityInput,
  PreparedAccountPersistenceIdentity,
} from "~/services/apiAdapters/contracts/accountPersistence"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  AuthTypeEnum,
  type AimlApiAuthConfig,
  type CheckInConfig,
  type KimiOpenPlatformAuthConfig,
  type SiteAccount,
  type Sub2ApiAuthConfig,
} from "~/types"
import type { AccountLoginConfiguration } from "~/types/accountLogin"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { t } from "~/utils/i18n/core"

export const accountPersistenceLogger = createLogger("AccountOperations")

export type TagIdsInput = string[] | undefined

interface AccountPersistenceInput {
  url: string
  siteName: string
  username: string
  accessToken: string
  userId: string
  exchangeRate: string
  notes: string
  tagIds: TagIdsInput
  /** Undefined preserves the current configuration; null explicitly clears it. */
  loginChange?: AccountLoginConfiguration | null
  checkInConfig: CheckInConfig
  siteType: AccountSiteType
  authType: AuthTypeEnum
  cookieAuthSessionCookie: string
  manualBalanceUsd?: string
  excludeFromTotalBalance: boolean
  excludeFromTodayIncome: boolean
  sub2apiAuth?: Sub2ApiAuthConfig
  /** Second static credential for sites whose console splits capabilities. */
  aimlApiAuth?: AimlApiAuthConfig
  kimiOpenPlatformAuth?: KimiOpenPlatformAuthConfig
}

export const requireAccountDataCapability = (
  siteType: string,
  accountData: AccountDataCapability | undefined,
): AccountDataCapability => {
  if (!accountData) {
    throw new Error(`accountData is not implemented for ${siteType}`)
  }

  return accountData
}

/** Prepares provider-owned identity or uses the ordinary entered account identity. */
export async function prepareAccountPersistenceIdentity(
  params: AccountPersistenceIdentityInput & {
    siteType: AccountSiteType
    browserOwnedCookieSession?: boolean
  },
): Promise<PreparedAccountPersistenceIdentity> {
  const account = getSiteTypeCapabilities(params.siteType).account
  if (params.browserOwnedCookieSession) {
    const expected = normalizeAccountIdentity(params.userId)
    if (!expected) throw new Error(t("messages:sub2api.loginRequired"))
    const baseUrl = params.baseUrl ?? ""
    const deployment = getSub2ApiBrowserSessionDeployment(baseUrl)
    if (!deployment) throw new Error(t("messages:sub2api.loginRequired"))
    const verified = await account?.bootstrap?.fetchUserInfo({
      baseUrl,
      directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
      protectionBypassExecution: undefined,
      auth: { authType: AuthTypeEnum.Cookie, userId: expected },
    })
    if (!verified || normalizeAccountIdentity(verified.id) !== expected)
      throw new Error(t("messages:sub2api.loginRequired"))
    return { id: expected, username: verified.username ?? undefined }
  }
  const persistence = account?.persistence
  const identity = persistence
    ? await persistence.prepareIdentity(params)
    : (normalizeAccountIdentity(params.userId) ?? "")
  return typeof identity === "string" ? { id: identity } : identity
}

/** Returns provider-controlled validation feedback when configured. */
export function getCredentialValidationMessage(
  siteType: AccountSiteType,
  error: unknown,
): string {
  return (
    getSiteTypeCapabilities(
      siteType,
    ).account?.persistence?.getValidationFailureMessage(error) ??
    getErrorMessage(error)
  )
}

/** Returns the provider's safe health diagnostic or the ordinary error message. */
export function getAccountHealthFailureReason(
  siteType: AccountSiteType,
  error: unknown,
): string {
  return (
    getSiteTypeCapabilities(
      siteType,
    ).account?.persistence?.getHealthFailureReason(error) ??
    getErrorMessage(error)
  )
}

/** Delegates diagnostic disclosure to the provider's persistence boundary. */
export function getAccountOperationLogDetails(
  siteType: AccountSiteType,
  ordinaryDetails: unknown,
  safeDetails: Record<string, unknown>,
): unknown {
  const persistence = getSiteTypeCapabilities(siteType).account?.persistence
  return persistence
    ? persistence.getOperationLogDetails(ordinaryDetails, safeDetails)
    : ordinaryDetails
}

/** Normalizes tag ids from the account form into a trimmed, de-duplicated list. */
function normalizeTagIdsInput(tagIds: TagIdsInput): string[] {
  if (!tagIds || tagIds.length === 0) {
    return []
  }

  return Array.from(
    new Set(
      tagIds
        .map((id) => (typeof id === "string" ? id.trim() : String(id ?? "")))
        .filter((id) => id.length > 0),
    ),
  )
}

/** Normalizes supplemental authentication data for the selected account site. */
function normalizeSupplementalAuthInput(
  siteType: AccountSiteType,
  sub2apiAuth: Sub2ApiAuthConfig | undefined,
  aimlApiAuth: AimlApiAuthConfig | undefined,
): {
  sub2apiAuth?: Sub2ApiAuthConfig
  aimlApiAuth?: AimlApiAuthConfig
} {
  const normalized = normalizeAccountSiteSupplementalAuth({
    siteType,
    sub2apiAuth,
    aimlApiAuth,
  })
  return {
    ...(normalized.sub2apiAuth ? { sub2apiAuth: normalized.sub2apiAuth } : {}),
    // Full account edits must explicitly clear a removed supplemental key.
    aimlApiAuth: normalized.aimlApiAuth,
  }
}

/** Builds normalized account fields and request inputs shared by create and update. */
export function buildAccountPersistenceContext(
  input: AccountPersistenceInput & {
    accountIdentity: SiteAccount["account_info"]["id"]
    sessionCookieHeader: string
    clearCookieAuth?: boolean
  },
) {
  const manualQuota = parseManualQuotaFromUsd(input.manualBalanceUsd)
  const siteUrl = normalizeAccountSiteProfileUrlForStorage(input)
  const browserOwned =
    getSub2ApiBrowserSessionPolicy(input)?.browserOwnedCookieSession
  const cookieFields: Pick<SiteAccount, "cookieAuth"> =
    input.authType === AuthTypeEnum.Cookie && !browserOwned
      ? { cookieAuth: { sessionCookie: input.sessionCookieHeader.trim() } }
      : input.clearCookieAuth || browserOwned
        ? { cookieAuth: undefined }
        : {}

  return {
    sessionCookieHeader: input.sessionCookieHeader,
    manualQuota,
    requestBaseUrl: getAccountSiteProductProfile(input.siteType).urls
      .storeOriginOnly
      ? siteUrl
      : input.url.trim(),
    requestAccountIdentity: getSiteTypeCapabilities(input.siteType).account
      ?.persistence?.usePreparedIdentityForRequests
      ? input.accountIdentity
      : (normalizeAccountIdentity(input.userId) ?? ""),
    fields: {
      ...(input.loginChange !== undefined
        ? { login: normalizeAccountLogin(input.loginChange) }
        : {}),
      site_name: input.siteName.trim(),
      site_url: siteUrl,
      site_type: input.siteType,
      authType: input.authType,
      excludeFromTotalBalance: input.excludeFromTotalBalance === true,
      excludeFromTodayIncome: input.excludeFromTodayIncome === true,
      ...cookieFields,
      ...normalizeSupplementalAuthInput(
        input.siteType,
        input.sub2apiAuth,
        input.aimlApiAuth,
      ),
      ...(browserOwned ? { sub2apiAuth: undefined } : {}),
      ...(input.kimiOpenPlatformAuth
        ? { kimiOpenPlatformAuth: input.kimiOpenPlatformAuth }
        : {}),
      exchange_rate: resolveExchangeRate(input.exchangeRate),
      notes: input.notes,
      manualBalanceUsd:
        manualQuota === undefined ? "" : input.manualBalanceUsd!.trim(),
      tagIds: normalizeTagIdsInput(input.tagIds),
      account_info: {
        id: input.accountIdentity,
        access_token: input.accessToken.trim(),
        username: input.username.trim(),
      },
    },
  }
}
