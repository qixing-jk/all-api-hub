import { CHECK_IN_SELECTION_MODES } from "~/constants/checkIn"
import { DIALOG_MODES, type DialogMode } from "~/constants/dialogModes"
import {
  isAccountSiteType,
  SITE_TYPES,
  type AccountSiteType,
} from "~/constants/siteType"
import {
  getAccountDialogSitePolicy,
  normalizeAccountDialogDraftForSitePolicy,
  type AccountDialogSitePolicy,
} from "~/features/AccountManagement/components/AccountDialog/form/sitePolicy"
import type { AccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/models"
import type { AccountAutoDetectRecoveryData } from "~/services/accounts/autoDetect/recovery"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { resolveNewAccountAutomaticExecutionEnabled } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { mergeUserOwnedCheckInDraft } from "~/services/checkin/autoCheckin/state"
import { AuthTypeEnum, type CheckInConfig } from "~/types"
import type { AccountAutoDetectResponse } from "~/types/serviceResponse"

type AutoDetectedAccountData = NonNullable<AccountAutoDetectResponse["data"]>

interface AutoDetectRecoveryResolution {
  recoveredSiteType?: AccountSiteType
  shouldAdoptSiteType: boolean
  nextSiteType: AccountSiteType
}

const isKnownAccountSiteType = (value: unknown): value is AccountSiteType =>
  isAccountSiteType(value) && value !== SITE_TYPES.UNKNOWN

/** Resolves recovery ownership once before React state is updated. */
export function resolveAutoDetectRecovery(params: {
  recoveryData?: AccountAutoDetectRecoveryData
  contextSiteType?: AccountSiteType
  currentSiteType: AccountSiteType
  canAdoptSiteType: boolean
  editCredentialRecovery?: { userId: string }
}): AutoDetectRecoveryResolution {
  const {
    recoveryData,
    contextSiteType,
    currentSiteType,
    canAdoptSiteType,
    editCredentialRecovery,
  } = params
  const recoveredSiteType = isKnownAccountSiteType(recoveryData?.siteType)
    ? recoveryData.siteType
    : isKnownAccountSiteType(contextSiteType)
      ? contextSiteType
      : undefined
  const recoveredUserId = normalizeAccountIdentity(recoveryData?.userId)
  const confirmedSiteTypeChange =
    editCredentialRecovery !== undefined &&
    recoveredSiteType !== undefined &&
    recoveredSiteType !== currentSiteType &&
    recoveredUserId !== null &&
    recoveredUserId === normalizeAccountIdentity(editCredentialRecovery?.userId)
  const shouldAdoptSiteType =
    recoveredSiteType !== undefined &&
    ((canAdoptSiteType && currentSiteType === SITE_TYPES.UNKNOWN) ||
      confirmedSiteTypeChange)
  const nextSiteType = shouldAdoptSiteType ? recoveredSiteType : currentSiteType
  return {
    recoveredSiteType,
    shouldAdoptSiteType,
    nextSiteType,
  }
}

/** Normalizes detected check-in data for both live and recovered results. */
export function normalizeDetectedCheckIn(
  checkIn: CheckInConfig,
): CheckInConfig {
  return {
    ...checkIn,
    customCheckIn: {
      ...checkIn.customCheckIn,
      url: checkIn.customCheckIn?.url ?? "",
      redeemUrl: checkIn.customCheckIn?.redeemUrl ?? "",
      openRedeemWithCheckIn:
        checkIn.customCheckIn?.openRedeemWithCheckIn ?? true,
      isCheckedInToday: checkIn.customCheckIn?.isCheckedInToday ?? false,
    },
  }
}

/** Fills recoverable gaps while preserving values already owned by the user. */
export function mergeAutoDetectRecoveryIntoDraft(params: {
  url?: string
  draft: AccountDialogDraft
  recoveryData: AccountAutoDetectRecoveryData
  nextSiteType: AccountSiteType
  hasExplicitAuthType: boolean
  sub2apiRefreshTokenPreferenceChanged: boolean
}): AccountDialogDraft {
  const {
    draft,
    recoveryData,
    nextSiteType,
    hasExplicitAuthType,
    sub2apiRefreshTokenPreferenceChanged,
  } = params
  const authType =
    !hasExplicitAuthType && recoveryData.authType
      ? recoveryData.authType
      : draft.authType
  const policy = getAccountDialogSitePolicy(
    nextSiteType,
    params.url,
    undefined,
    authType,
  )
  const recoverString = (current: string, recovered: string | undefined) => {
    const normalizedCurrent = current.trim()
    const normalizedRecovered = recovered?.trim() ?? ""
    if (!normalizedRecovered) return current
    if (normalizedCurrent) {
      return current
    }
    return normalizedRecovered
  }
  const recoveredCheckIn = recoveryData.checkIn
    ? normalizeDetectedCheckIn(recoveryData.checkIn)
    : undefined
  const canRecoverSub2ApiRefreshToken =
    policy.allowSub2ApiRefreshTokenState &&
    !sub2apiRefreshTokenPreferenceChanged
  const usesDefaultExchangeRate =
    !draft.exchangeRate.trim() &&
    policy.defaultExchangeRate !== undefined &&
    (recoveryData.exchangeRate ?? policy.defaultExchangeRate) ===
      policy.defaultExchangeRate
  const nextDraft: AccountDialogDraft = {
    ...draft,
    siteType: nextSiteType,
    siteName: draft.siteNameEdited
      ? draft.siteName
      : recoveryData.siteName?.trim() || draft.siteName,
    username: recoverString(draft.username, recoveryData.username),
    userId: recoverString(draft.userId, recoveryData.userId),
    accessToken: recoverString(draft.accessToken, recoveryData.accessToken),
    aimlApiKey: recoverString(draft.aimlApiKey, recoveryData.aimlApiKey),
    exchangeRate: recoverString(
      draft.exchangeRate,
      (recoveryData.exchangeRate ?? policy.defaultExchangeRate)?.toString(),
    ),
    ...(usesDefaultExchangeRate ? { exchangeRateAutomatic: true } : {}),
    authType,
    cookieAuthSessionCookie: policy.allowCookieAuthSession
      ? recoverString(
          draft.cookieAuthSessionCookie,
          recoveryData.cookieAuthSessionCookie,
        )
      : "",
    ...(!draft.login && !draft.loginChanged && recoveryData.login
      ? { login: recoveryData.login, loginChanged: true }
      : {}),
    checkIn: recoveredCheckIn
      ? mergeUserOwnedCheckInDraft({
          latest: recoveredCheckIn,
          draft: draft.checkIn,
          selectionChanged:
            draft.checkIn.selection.mode === CHECK_IN_SELECTION_MODES.Manual,
        })
      : draft.checkIn,
    sub2apiUseRefreshToken:
      canRecoverSub2ApiRefreshToken &&
      Boolean(recoveryData.sub2apiAuth?.refreshToken.trim())
        ? true
        : draft.sub2apiUseRefreshToken,
    sub2apiRefreshToken: canRecoverSub2ApiRefreshToken
      ? recoverString(
          draft.sub2apiRefreshToken,
          recoveryData.sub2apiAuth?.refreshToken,
        )
      : draft.sub2apiRefreshToken,
    sub2apiTokenExpiresAt:
      canRecoverSub2ApiRefreshToken && draft.sub2apiTokenExpiresAt === null
        ? (recoveryData.sub2apiAuth?.tokenExpiresAt ?? null)
        : draft.sub2apiTokenExpiresAt,
    kimiOpenPlatformAuth:
      recoveryData.kimiOpenPlatformAuth ?? draft.kimiOpenPlatformAuth,
  }

  return normalizeAccountDialogDraftForSitePolicy({
    draft: nextDraft,
    policy,
  })
}

/** Maps a complete auto-detect result into the dialog draft. */
export function buildDraftFromAutoDetectResult(params: {
  draft: AccountDialogDraft
  resultData: AutoDetectedAccountData
  nextSiteType: AccountSiteType
  siteUrl?: string
  nextCheckIn: CheckInConfig
  preserveExistingCheckIn: boolean
  automaticExecutionPreferenceChanged: boolean
  mode: DialogMode
  policy: AccountDialogSitePolicy
}): AccountDialogDraft {
  const {
    draft,
    resultData,
    nextSiteType,
    nextCheckIn,
    preserveExistingCheckIn,
    automaticExecutionPreferenceChanged,
    mode,
    policy,
  } = params

  const mergedCheckIn = preserveExistingCheckIn
    ? mergeUserOwnedCheckInDraft({
        latest: nextCheckIn,
        draft: draft.checkIn,
        selectionChanged:
          draft.checkIn.selection.mode === CHECK_IN_SELECTION_MODES.Manual,
      })
    : nextCheckIn
  const checkIn = preserveExistingCheckIn
    ? mergedCheckIn
    : {
        ...mergedCheckIn,
        automaticExecutionEnabled: resolveNewAccountAutomaticExecutionEnabled({
          siteType: nextSiteType,
          siteUrl: params.siteUrl,
          currentAutomaticExecutionEnabled: automaticExecutionPreferenceChanged
            ? draft.checkIn.automaticExecutionEnabled
            : mergedCheckIn.automaticExecutionEnabled,
          userPreferenceChanged: automaticExecutionPreferenceChanged,
          automaticExecutionDefault: mergedCheckIn.automaticExecutionEnabled,
          checkIn: mergedCheckIn,
        }),
      }
  const keepsExchangeRate =
    policy.preserveUserExchangeRateOnDetection && draft.exchangeRate.trim()
  const nextDraft: AccountDialogDraft = {
    ...draft,
    username: resultData.username,
    accessToken: resultData.accessToken,
    aimlApiKey: resultData.aimlApiAuth?.apiKey ?? draft.aimlApiKey,
    userId: resultData.userId,
    siteName: draft.siteNameEdited ? draft.siteName : resultData.siteName,
    exchangeRate: keepsExchangeRate
      ? draft.exchangeRate
      : resultData.exchangeRate
        ? resultData.exchangeRate.toString()
        : mode === DIALOG_MODES.ADD
          ? ""
          : draft.exchangeRate,
    ...(!keepsExchangeRate && resultData.exchangeRate
      ? {
          exchangeRateAutomatic:
            resultData.exchangeRate === policy.defaultExchangeRate,
        }
      : {}),
    siteType: nextSiteType,
    authType:
      resultData.authType ??
      (policy.forceAccessTokenAuth ? AuthTypeEnum.AccessToken : draft.authType),
    cookieAuthSessionCookie: policy.allowCookieAuthSession
      ? draft.cookieAuthSessionCookie
      : "",
    checkIn,
    ...(mode === DIALOG_MODES.ADD && !draft.loginChanged && resultData.login
      ? { login: resultData.login, loginChanged: true }
      : {}),
    sub2apiRefreshToken:
      policy.allowSub2ApiRefreshTokenState && resultData.sub2apiAuth
        ? resultData.sub2apiAuth.refreshToken
        : draft.sub2apiRefreshToken,
    sub2apiTokenExpiresAt:
      policy.allowSub2ApiRefreshTokenState && resultData.sub2apiAuth
        ? (resultData.sub2apiAuth.tokenExpiresAt ?? null)
        : draft.sub2apiTokenExpiresAt,
    kimiOpenPlatformAuth:
      resultData.kimiOpenPlatformAuth ?? draft.kimiOpenPlatformAuth,
  }

  return normalizeAccountDialogDraftForSitePolicy({
    draft: nextDraft,
    policy,
  })
}
