import { CHECK_IN_SELECTION_MODES } from "~/constants/checkIn"
import {
  getAccountSiteProductProfile,
  isAccountAuthTypeAllowed,
} from "~/services/accounts/accountSiteProfile"
import {
  hasSameCheckInRequestCredentials,
  normalizeAccountIdentity,
} from "~/services/accounts/identity/accountIdentity"
import { NEW_API_TOKEN_VALIDATION_STATUSES } from "~/services/apiService/newApiFamily/accessTokens/protocol"
import {
  supportsNewApiTokenSetup,
  validateNewApiAccessToken,
} from "~/services/apiService/newApiFamily/accessTokens/validation"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  discoverCheckInMethods,
  hasConfirmedCheckInReplacement,
} from "~/services/checkin/autoCheckin/discovery/discovery"
import { isCheckInMethodId } from "~/services/checkin/autoCheckin/providers/registry"
import {
  AccountWriteRejectedError,
  type AccountWriteGuard,
} from "~/services/core/accountWriteGuard"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, type CheckInConfig, type SiteAccount } from "~/types"
import {
  ACCOUNT_SAVE_CONFIRMATIONS,
  type AccountMigrationConfirmation,
} from "~/types/serviceResponse"
import { t } from "~/utils/i18n/core"

/** Verify the replacement credential and collect read-only evidence before editing the same account. */
export async function prepareAccountSiteMigration(input: {
  account: SiteAccount
  targetSiteType: SiteAccount["site_type"]
  url: string
  userId: string
  authType: AuthTypeEnum
  accessToken: string
  checkIn: CheckInConfig
  selectionChanged?: boolean
  migrationConfirmation?: AccountMigrationConfirmation
  protectionBypassExecution?: ProtectionBypassExecution
}) {
  const {
    account,
    url,
    userId,
    authType,
    accessToken,
    selectionChanged,
    migrationConfirmation,
    protectionBypassExecution,
  } = input
  if (migrationConfirmation && !migrationConfirmation.matchesSource(account))
    return {
      ok: false,
      message: t("shieldBypass:history.denials.resource_stale"),
    } as const

  const matchesSource = (current: SiteAccount) =>
    hasSameCheckInRequestCredentials(current, account)
  const identityMismatch = () =>
    t("accountDialog:messages.autoDetectIdentityMismatch")
  const retryVerification = () =>
    t("messages:errors.validation.updateAccountFailed", {
      error: t("accountDialog:accessTokenValidation.retry"),
    })
  const expectedUserId = normalizeAccountIdentity(account.account_info.id)
  if (!expectedUserId || normalizeAccountIdentity(userId) !== expectedUserId)
    return { ok: false, message: identityMismatch() } as const
  const profile = getAccountSiteProductProfile(input.targetSiteType)
  if (!isAccountAuthTypeAllowed(input.targetSiteType, authType))
    return { ok: false, message: retryVerification() } as const

  if (authType === AuthTypeEnum.AccessToken) {
    if (!accessToken.trim())
      return { ok: false, message: retryVerification() } as const
    if (supportsNewApiTokenSetup(input.targetSiteType)) {
      const auth = await validateNewApiAccessToken({
        baseUrl: url,
        siteType: input.targetSiteType,
        userId: expectedUserId,
        accessToken,
        protectionBypassExecution,
        // Migration needs page clearance on the first probe and each confirmed retry.
        forMigration: true,
      })
      if (auth.status === NEW_API_TOKEN_VALIDATION_STATUSES.IDENTITY_MISMATCH)
        return { ok: false, message: identityMismatch() } as const
      if (auth.status === NEW_API_TOKEN_VALIDATION_STATUSES.INVALID)
        return {
          ok: false,
          message: t("accountDialog:accessTokenValidation.migrationRejected"),
        } as const
      if (
        auth.status !== NEW_API_TOKEN_VALIDATION_STATUSES.VALID &&
        !migrationConfirmation
      )
        return {
          ok: false,
          confirmationRequired: {
            kind: ACCOUNT_SAVE_CONFIRMATIONS.UnverifiedMigration,
            matchesSource,
          },
          message: t("accountDialog:accessTokenValidation.migrationUnverified"),
        } as const
    }
  } else if (
    authType === AuthTypeEnum.Cookie &&
    !profile.auth.usesBrowserCookieSession &&
    !input.account.cookieAuth?.sessionCookie
  ) {
    return { ok: false, message: retryVerification() } as const
  }

  const guard: AccountWriteGuard = (config) => {
    const current = config.accounts.find(({ id }) => id === account.id)
    if (!current || !matchesSource(current))
      throw new AccountWriteRejectedError(identityMismatch())
  }
  const baseSelection = account.checkIn.selection
  const runDiscovery =
    !selectionChanged &&
    baseSelection.mode === CHECK_IN_SELECTION_MODES.Automatic
  let checkIn = input.checkIn
  let discoveryBaseSelection: CheckInConfig["selection"] | undefined
  if (runDiscovery) {
    const candidate: SiteAccount = {
      ...account,
      site_type: input.targetSiteType,
      site_url: url,
      authType,
      cookieAuth: undefined,
      account_info: { ...account.account_info, access_token: accessToken },
      checkIn: { ...checkIn, selection: baseSelection },
    }
    const discovery = await discoverCheckInMethods({
      account: candidate,
      config: candidate.checkIn,
      observedAt: Math.max(
        Date.now(),
        (account.checkIn.methodKnowledge.lastFullDiscoveryAt ?? 0) + 1,
      ),
      deadlineMs: 5_000,
      request: bindApiTransportRequest(
        {
          baseUrl: url,
          siteType: input.targetSiteType,
          auth: {
            authType,
            userId: expectedUserId,
            accessToken,
            ...(authType === AuthTypeEnum.Cookie
              ? { cookie: account.cookieAuth?.sessionCookie }
              : {}),
          },
          protectionBypassExecution,
        },
        API_DIRECT_REQUEST_REASONS.ProviderProtocol,
      ),
    })
    const methodId = discovery.config.selection.methodId
    const knowledge = isCheckInMethodId(methodId)
      ? discovery.config.methodKnowledge.methods[methodId]
      : undefined
    const isConfirmedReplacement =
      methodId !== baseSelection.methodId &&
      hasConfirmedCheckInReplacement(knowledge?.detection, knowledge?.status)
    if (isConfirmedReplacement) {
      checkIn = discovery.config
      discoveryBaseSelection = baseSelection
    } else {
      checkIn = {
        ...discovery.config,
        selection: baseSelection,
      }
    }
  }

  return { ok: true, checkIn, discoveryBaseSelection, guard } as const
}
