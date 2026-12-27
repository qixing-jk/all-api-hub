import { z } from "zod"

import { isAccountSiteType, SITE_TYPES } from "~/constants/siteType"
import type { TagIdsInput } from "~/services/accounts/accountPersistence/shared"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile"
import { normalizeAccountSiteProfileUrlForStorage } from "~/services/accounts/accountSiteProfile/urls"
import { selectForStorage } from "~/services/accountSiteDefinitions/accountCookies"
import { getSub2ApiBrowserSessionPolicy } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import {
  AuthTypeEnum,
  type AimlApiAuthConfig,
  type CheckInConfig,
  type KimiOpenPlatformAuthConfig,
  type Sub2ApiAuthConfig,
} from "~/types"
import type { AccountKeyAutoProvisionMode } from "~/types/accountKeyAutoProvisioning"
import type { AccountLoginConfiguration } from "~/types/accountLogin"
import type { CheckInMethodSelection } from "~/types/checkIn"
import type { AccountMigrationConfirmation } from "~/types/serviceResponse"

/** Form data shared by account creation and editing. */
export interface AccountSaveInput {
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
  siteType: string
  authType: AuthTypeEnum
  cookieAuthSessionCookie: string
  manualBalanceUsd?: string
  excludeFromTotalBalance?: boolean
  excludeFromTodayIncome?: boolean
  sub2apiAuth?: Sub2ApiAuthConfig
  /** Second static credential for sites whose console splits capabilities. */
  aimlApiAuth?: AimlApiAuthConfig
}

interface AccountSaveOptions {
  deferDataRefresh?: boolean
  kimiOpenPlatformAuth?: KimiOpenPlatformAuthConfig
}

/** Original Sub2API session and identity loaded before background renewal. */
export const loadedSub2ApiAuthSchema = z.object({
  siteUrl: z.string(),
  userId: z.string(),
  accessToken: z.string(),
  refreshToken: z.string().optional(),
  tokenExpiresAt: z.number().optional(),
})

export type LoadedSub2ApiAuth = Readonly<
  z.infer<typeof loadedSub2ApiAuthSchema>
>

export interface AccountCreateRequest extends AccountSaveInput {
  options?: AccountSaveOptions & {
    skipAutoProvisionKeyOnAccountAdd?: boolean
    backgroundProvisioning?: AccountKeyAutoProvisionMode
  }
}

export interface AccountUpdateRequest extends AccountSaveInput {
  accountId: string
  /** Omission preserves the current backup credential. An empty value clears it. */
  gptGodBackupKey?: string
  options?: AccountSaveOptions & {
    migrationConfirmation?: AccountMigrationConfirmation
    selectionChanged?: boolean
    protectionBypassExecution?: ProtectionBypassExecution
    discoveryBaseSelection?: CheckInMethodSelection
    loadedSub2ApiAuth?: LoadedSub2ApiAuth
    /** Explicit switch to Browser. An absent draft token alone never requests deletion. */
    clearSub2ApiRefreshCredentials?: boolean
    loadedKimiAuth?: {
      accessToken: string
      refreshToken?: string
      organizationId?: string
    }
  }
}

/** Applies the same site, cookie, and optional flag defaults to both save paths. */
export function normalizeAccountSaveInput(input: AccountSaveInput) {
  const normalizedSiteType = isAccountSiteType(input.siteType)
    ? input.siteType
    : SITE_TYPES.UNKNOWN
  // Cookie selection and the save-time refresh must use the same console.
  const url = getAccountSiteProductProfile(normalizedSiteType).urls
    .storeOriginOnly
    ? normalizeAccountSiteProfileUrlForStorage({
        siteType: normalizedSiteType,
        url: input.url,
      })
    : input.url
  const browserOwnedCookieSession =
    getSub2ApiBrowserSessionPolicy({
      url,
      siteType: normalizedSiteType,
      authType: input.authType,
    })?.browserOwnedCookieSession === true
  return {
    ...input,
    url,
    ...(browserOwnedCookieSession
      ? { accessToken: "", cookieAuthSessionCookie: "", sub2apiAuth: undefined }
      : {}),
    excludeFromTotalBalance: input.excludeFromTotalBalance ?? false,
    excludeFromTodayIncome: input.excludeFromTodayIncome ?? false,
    normalizedSiteType,
    browserOwnedCookieSession,
    sessionCookieHeader:
      input.authType === AuthTypeEnum.Cookie && !browserOwnedCookieSession
        ? selectForStorage(
            normalizedSiteType,
            url,
            input.cookieAuthSessionCookie,
          )
        : "",
  }
}
