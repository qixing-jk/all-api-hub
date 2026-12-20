import { useCallback, useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

import {
  getCredentialAssociationForLocator,
  KEY_CREDENTIAL_ASSOCIATION_STATES,
} from "~/features/KeyManagement/associations/credentialAssociations"
import {
  KEY_MANAGEMENT_ASSOCIATION_TARGET_STATES,
  type KeyManagementAssociationTargetResultState,
} from "~/features/KeyManagement/constants"
import type { KeyResourceCredentialAssociation } from "~/features/KeyManagement/inventory/KeyResourceCard"
import { getKeyManagementAssociationTargetId } from "~/features/KeyManagement/testIds"
import type {
  KeyManagementDisplayRow,
  KeyManagementEntry,
  NativeKeyManagementRow,
} from "~/features/KeyManagement/types"
import {
  isAccountKeyResourceLocatorMatch,
  isAccountRuntimeKeyLocatorMatch,
} from "~/features/KeyManagement/utils"
import {
  getAccountRuntimeKeyLocatorIdentity,
  type AccountRuntimeKeyLocator,
} from "~/services/accounts/keys/accountRuntimeKeys"
import {
  hasAssociatedProfileKeyMismatch,
  type AccountRuntimeKeySecretEvidence,
} from "~/services/apiCredentialProfiles/accountImport/accountRuntimeKeyEvidence"
import type {
  ApiCredentialProfile,
  ApiCredentialProfileLink,
} from "~/types/apiCredentialProfiles"
import { revealNavigationTarget } from "~/utils/dom/navigationTarget"
import { openApiCredentialProfilesPage } from "~/utils/navigation"

interface UseTokenCredentialAssociationsParams {
  associationTarget?: ApiCredentialProfileLink | null
  canAssociateExistingCredential: boolean
  canManageCredentialAssociations: boolean
  credentialProfileLinks: readonly ApiCredentialProfileLink[]
  getCredentialProfileForLocator?: (
    locator: AccountRuntimeKeyLocator,
  ) => ApiCredentialProfile | undefined
  filteredDisplayRows: readonly KeyManagementDisplayRow[]
  isLoading: boolean
  nativeLoading: boolean
  onAssociateAssociation?: (
    locator: AccountRuntimeKeyLocator,
    displayLabel?: string,
    targetSecret?: string,
  ) => void
  onAssociationTargetStatusChange?: (
    status: KeyManagementAssociationTargetResultState,
  ) => void
  onUnlinkAssociation?: (associationId: string) => void | Promise<void>
}

/** Adapts durable links to token-row actions and targeted navigation state. */
export function useTokenCredentialAssociations({
  associationTarget,
  canAssociateExistingCredential,
  canManageCredentialAssociations,
  credentialProfileLinks,
  getCredentialProfileForLocator,
  filteredDisplayRows,
  isLoading,
  nativeLoading,
  onAssociateAssociation,
  onAssociationTargetStatusChange,
  onUnlinkAssociation,
}: UseTokenCredentialAssociationsParams) {
  const { t } = useTranslation(["apiCredentialProfiles", "keyManagement"])
  const focusedAssociationSignatureRef = useRef<string | null>(null)
  const associationTargetSignature = associationTarget
    ? `${associationTarget.id}:${getAccountRuntimeKeyLocatorIdentity(
        associationTarget.locator,
      )}`
    : null

  const getAssociationPresentation = useCallback(
    (
      locator: AccountRuntimeKeyLocator,
      displayLabel?: string,
      targetSecret?: string,
      evidence?: AccountRuntimeKeySecretEvidence,
    ): KeyResourceCredentialAssociation | undefined => {
      const association = getCredentialAssociationForLocator(
        credentialProfileLinks,
        locator,
      )
      const canAssociateExisting =
        canManageCredentialAssociations &&
        canAssociateExistingCredential &&
        Boolean(onAssociateAssociation)

      if (association.status === KEY_CREDENTIAL_ASSOCIATION_STATES.Unlinked) {
        if (!canAssociateExisting) return undefined

        return {
          status: KEY_CREDENTIAL_ASSOCIATION_STATES.Unlinked,
          label: t("apiCredentialProfiles:association.notLinked"),
          actionLabel: t("apiCredentialProfiles:association.linkExisting"),
          associateLabel: t("apiCredentialProfiles:association.linkExisting"),
          onAssociate: () =>
            onAssociateAssociation?.(locator, displayLabel, targetSecret),
        }
      }

      if (
        association.status ===
        KEY_CREDENTIAL_ASSOCIATION_STATES.NeedsConfirmation
      ) {
        return {
          status: KEY_CREDENTIAL_ASSOCIATION_STATES.NeedsConfirmation,
          label: t("keyManagement:credentialAssociation.needsConfirmation"),
          actionLabel: t(
            "keyManagement:credentialAssociation.reviewCredential",
          ),
          onOpen: () => {
            void openApiCredentialProfilesPage()
          },
          associateLabel: t("apiCredentialProfiles:association.linkExisting"),
          onAssociate: canAssociateExisting
            ? () =>
                onAssociateAssociation?.(locator, displayLabel, targetSecret)
            : undefined,
        }
      }

      const mismatch =
        evidence &&
        hasAssociatedProfileKeyMismatch(
          locator,
          evidence,
          getCredentialProfileForLocator?.(locator)?.apiKey,
        )
      const mismatchLabel = mismatch
        ? t("apiCredentialProfiles:association.secretComparison.mismatchLabel")
        : undefined
      return {
        status: mismatch
          ? KEY_CREDENTIAL_ASSOCIATION_STATES.NeedsConfirmation
          : KEY_CREDENTIAL_ASSOCIATION_STATES.Linked,
        label: mismatchLabel ?? t("keyManagement:credentialAssociation.linked"),
        triggerAriaLabel: mismatchLabel,
        actionLabel: t("keyManagement:credentialAssociation.viewCredential"),
        onOpen: mismatch
          ? undefined
          : () => {
              void openApiCredentialProfilesPage({
                profileId: association.profileId,
              })
            },
        associateLabel: t("apiCredentialProfiles:association.linkExisting"),
        onAssociate: canAssociateExisting
          ? () => onAssociateAssociation?.(locator, displayLabel, targetSecret)
          : undefined,
        onUnlink: onUnlinkAssociation
          ? () => {
              void onUnlinkAssociation(association.associationId)
            }
          : undefined,
        unlinkLabel: t("apiCredentialProfiles:association.removeLink"),
      }
    },
    [
      canAssociateExistingCredential,
      canManageCredentialAssociations,
      credentialProfileLinks,
      getCredentialProfileForLocator,
      onAssociateAssociation,
      onUnlinkAssociation,
      t,
    ],
  )

  const getRuntimeEntryNavigationProps = useCallback(
    (entry: KeyManagementEntry) => {
      if (
        !associationTarget ||
        !isAccountRuntimeKeyLocatorMatch(
          entry.runtimeKey,
          associationTarget.locator,
        )
      ) {
        return undefined
      }
      return {
        targetId: getKeyManagementAssociationTargetId(associationTarget.id),
        isNavigationTarget: true as const,
      }
    },
    [associationTarget],
  )

  const getNativeNavigationProps = useCallback(
    (row: NativeKeyManagementRow) => {
      if (
        !associationTarget ||
        !isAccountKeyResourceLocatorMatch(
          row.facts.ref,
          associationTarget.locator,
        )
      ) {
        return undefined
      }
      return {
        targetId: getKeyManagementAssociationTargetId(associationTarget.id),
        isNavigationTarget: true as const,
      }
    },
    [associationTarget],
  )

  useEffect(() => {
    if (!associationTarget) {
      focusedAssociationSignatureRef.current = null
      return
    }
    if (isLoading || nativeLoading) return
    if (focusedAssociationSignatureRef.current === associationTargetSignature) {
      return
    }

    const target = document.getElementById(
      getKeyManagementAssociationTargetId(associationTarget.id),
    )
    if (!target) {
      onAssociationTargetStatusChange?.(
        KEY_MANAGEMENT_ASSOCIATION_TARGET_STATES.Missing,
      )
      return
    }

    revealNavigationTarget(target, {
      behavior: "smooth",
      block: "center",
      focus: true,
    })
    focusedAssociationSignatureRef.current = associationTargetSignature
    onAssociationTargetStatusChange?.(
      KEY_MANAGEMENT_ASSOCIATION_TARGET_STATES.Found,
    )
  }, [
    associationTarget,
    associationTargetSignature,
    filteredDisplayRows,
    isLoading,
    nativeLoading,
    onAssociationTargetStatusChange,
  ])

  return {
    getAssociationPresentation,
    getNativeNavigationProps,
    getRuntimeEntryNavigationProps,
  }
}
