import type { TFunction } from "i18next"

import { AccountRuntimeKeySecretUnavailableError } from "~/services/accounts/keys/accountRuntimeKeys"
import { RESOURCE_FAILURE_RECOVERY_HINTS } from "~/services/apiAdapters/contracts/resourceNative"

/** A scope denial has its own recovery instructions. */
export function isKeyRevealPermissionError(error: unknown) {
  return (
    error instanceof AccountRuntimeKeySecretUnavailableError &&
    error.recoveryHint === RESOURCE_FAILURE_RECOVERY_HINTS.KeyRevealPermission
  )
}

/** Keep account-row, quick-list and key-management disclosure feedback consistent. */
export function keySecretFailureMessage(error: unknown, t: TFunction) {
  if (!(error instanceof AccountRuntimeKeySecretUnavailableError)) return
  return isKeyRevealPermissionError(error)
    ? t("keyManagement:messages.keyRevealPermission")
    : t("keyManagement:messages.revealFailed")
}
