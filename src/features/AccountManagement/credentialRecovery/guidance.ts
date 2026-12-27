import {
  buildAccountLoginSettingsTarget,
  openAccountLoginSettings,
} from "~/features/AccountManagement/credentialRecovery/accountLoginSettings"
import toast from "~/lib/notify"
import { supportsAccountCredentialRecovery as supportsRecovery } from "~/services/accountCredentialRecovery/policy"
import { getAccountLoginMethods } from "~/services/accountLogin/capabilities"
import { getCheckInAccountLoginMode } from "~/services/checkin/autoCheckin/providers/registry"
import {
  ACCOUNT_AUTH_HEALTH_STATUS_CODES,
  SiteHealthStatus,
  type DisplaySiteData,
} from "~/types"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { t } from "~/utils/i18n/core"

const logger = createLogger("AccountCredentialRecoveryGuidance")

type RecoveryAccount = Pick<
  DisplaySiteData,
  "siteType" | "authType" | "baseUrl"
> &
  Partial<Pick<DisplaySiteData, "disabled" | "health">>

/** Check-in login settings can be available without credential replacement. */
export function supportsCheckInAccountLogin(
  account: RecoveryAccount,
  methodId?: string | null,
): boolean {
  return Boolean(
    !account.disabled &&
    getCheckInAccountLoginMode(methodId, account.baseUrl) &&
    getAccountLoginMethods({
      site_type: account.siteType,
      site_url: account.baseUrl,
      account_info: {},
    }).length,
  )
}

/** Only adopted accounts can use account login to replace their saved credential. */
export function supportsAccountCredentialRecovery(
  account: RecoveryAccount | null | undefined,
): boolean {
  return Boolean(
    account &&
    !account.disabled &&
    supportsRecovery({
      authType: account.authType,
      site_type: account.siteType,
      site_url: account.baseUrl,
      account_info: {},
    }),
  )
}

/** Uses the recorded authentication cause rather than guessing from warning text. */
export function hasCredentialRecoveryAuthenticationFailure(
  account: RecoveryAccount | null | undefined,
): boolean {
  return Boolean(
    supportsAccountCredentialRecovery(account) &&
    account?.health?.status === SiteHealthStatus.Warning &&
    account.health.code ===
      ACCOUNT_AUTH_HEALTH_STATUS_CODES.AUTHENTICATION_REQUIRED,
  )
}

/** Targets the account editor's login section from any extension surface. */
export function buildCredentialRecoveryNavigationTarget(accountId: string) {
  return buildAccountLoginSettingsTarget(accountId)
}

/** Reuses the active options page or opens one with the same account and section target. */
export async function openAccountCredentialRecoverySettings(accountId: string) {
  try {
    await openAccountLoginSettings(accountId)
  } catch (error) {
    logger.error("Failed to open account login configuration", {
      accountId,
      error,
    })
    toast.error(
      getErrorMessage(error, t("messages:toast.error.operationFailedGeneric")),
    )
    throw error
  }
}
