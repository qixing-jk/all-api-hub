import type { TFunction } from "i18next"

import type { NativeKeyManagementRow } from "~/features/KeyManagement/types"
import type { AccountCredentialIdentity } from "~/services/accounts/keys/accountCredentialIdentity"
import {
  ACCOUNT_KEY_RESOURCE_STATUSES,
  type AccountKeyResourceFacts,
  type AccountKeyResourceStatus,
} from "~/services/apiAdapters/contracts/accountKeyResource"

import {
  KEY_RESOURCE_CARD_STATUSES,
  type KeyResourceCardPresentation,
  type KeyResourceFact,
} from "./keyResourceCard"

/**
 * Share declared status labels and severity while preserving each adapter's
 * fallback for malformed runtime values outside the typed status contract.
 */
export function getAccountKeyResourceStatusPresentation(
  status: AccountKeyResourceStatus,
  t: TFunction,
  unrecognizedStatus: KeyResourceCardPresentation["status"] = KEY_RESOURCE_CARD_STATUSES.Unknown,
): Pick<KeyResourceCardPresentation, "status" | "statusLabel"> {
  switch (status) {
    case ACCOUNT_KEY_RESOURCE_STATUSES.Enabled:
      return {
        status: KEY_RESOURCE_CARD_STATUSES.Active,
        statusLabel: t("keyManagement:native.status.enabled"),
      }
    case ACCOUNT_KEY_RESOURCE_STATUSES.Disabled:
      return {
        status: KEY_RESOURCE_CARD_STATUSES.Inactive,
        statusLabel: t("keyManagement:native.status.disabled"),
      }
    case ACCOUNT_KEY_RESOURCE_STATUSES.Expired:
      return {
        status: KEY_RESOURCE_CARD_STATUSES.Inactive,
        statusLabel: t("keyManagement:native.status.expired"),
      }
    case ACCOUNT_KEY_RESOURCE_STATUSES.Unknown:
      return {
        status: KEY_RESOURCE_CARD_STATUSES.Unknown,
        statusLabel: t("keyManagement:native.status.unknown"),
      }
    default:
      return {
        status: unrecognizedStatus,
        statusLabel: t("keyManagement:native.status.unknown"),
      }
  }
}

/** Site-owned projection and detail formatting used by the shared resource list. */
export type AccountKeyResourceCardAdapter = {
  buildPresentation: (
    row: NativeKeyManagementRow,
    t: TFunction,
    options: {
      hasAssociatedSecret: boolean
      accountCredentialIdentity?: AccountCredentialIdentity
    },
  ) => KeyResourceCardPresentation
  buildDetailFacts: (
    facts: AccountKeyResourceFacts,
    t: TFunction,
  ) => KeyResourceFact[]
  getDetailsLoadFailedMessage: (t: TFunction) => string
}
