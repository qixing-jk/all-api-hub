import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

import { Alert, Button } from "~/components/ui"
import type { AccountSiteType } from "~/constants/siteType"
import {
  PROTOCOL_TRANSITION_KINDS,
  type ProtocolTransitionFeedback,
} from "~/features/AccountManagement/components/AccountDialog/models"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"

import { ProtocolMigrationDialog } from "./ProtocolMigrationDialog"

export type { ProtocolTransitionFeedback } from "~/features/AccountManagement/components/AccountDialog/models"

interface ProtocolTransitionStripProps {
  feedback: ProtocolTransitionFeedback
  savedUsername?: string
  savedUserId?: string
  onConfirmMigration: () => void
  onKeepCurrentSetup: () => void
  onUndoMigration: () => void
  onRetry: () => void
  onOpenLogin: () => void
  onFillDetectedUserId: () => void
  onFocusReturn: () => void
  onFocusAfterMigration?: () => void
}

/** Keeps migration and identity recovery feedback visible inside the edit dialog. */
export function ProtocolTransitionStrip({
  feedback,
  savedUsername,
  savedUserId,
  onConfirmMigration,
  onKeepCurrentSetup,
  onUndoMigration,
  onRetry,
  onOpenLogin,
  onFillDetectedUserId,
  onFocusReturn,
  onFocusAfterMigration,
}: ProtocolTransitionStripProps) {
  const { t } = useTranslation("accountDialog")
  const stripRef = useRef<HTMLDivElement>(null)
  const previousFeedbackKind = useRef<
    ProtocolTransitionFeedback["kind"] | undefined
  >(undefined)
  useEffect(() => {
    if (previousFeedbackKind.current === feedback.kind) return
    previousFeedbackKind.current = feedback.kind
    if (feedback.kind === PROTOCOL_TRANSITION_KINDS.PendingMigration) return
    if (feedback.kind === PROTOCOL_TRANSITION_KINDS.StagedMigration) {
      onFocusAfterMigration?.()
      return
    }
    stripRef.current?.focus()
    stripRef.current?.scrollIntoView({ block: "nearest" })
  }, [feedback.kind, onFocusAfterMigration])
  const isMigration =
    feedback.kind === PROTOCOL_TRANSITION_KINDS.PendingMigration ||
    feedback.kind === PROTOCOL_TRANSITION_KINDS.StagedMigration
  const targetType =
    "toSiteType" in feedback ? feedback.toSiteType : feedback.suggestedSiteType
  const detectedIdentity = [feedback.detectedUsername, feedback.detectedUserId]
    .filter(Boolean)
    .join(" · ")
  const siteTypeLabel = (siteType?: AccountSiteType) => {
    if (!siteType) return t("reDetect.siteTypeChange")
    const definition = getAccountSiteDefinition(siteType)
    if (definition?.onboarding?.displayName)
      return definition.onboarding.displayName
    return t("reDetect.siteTypeChange")
  }
  if (feedback.kind === PROTOCOL_TRANSITION_KINDS.PendingMigration) {
    return (
      <ProtocolMigrationDialog
        fromSiteType={siteTypeLabel(feedback.fromSiteType)}
        toSiteType={siteTypeLabel(feedback.toSiteType)}
        detectedIdentity={detectedIdentity}
        fromAuthType={feedback.fromAuthType}
        toAuthType={feedback.toAuthType}
        clearsCookie={feedback.clearsCookie}
        onConfirm={onConfirmMigration}
        onKeepCurrentSetup={onKeepCurrentSetup}
        onFocusReturn={onFocusReturn}
      />
    )
  }
  let title: string
  let description: string
  switch (feedback.kind) {
    case PROTOCOL_TRANSITION_KINDS.IdentityMismatch:
      title = t("reDetect.identity_mismatch.title")
      description = t("reDetect.identity_mismatch.description", {
        defaultValue:
          "Editing {{savedIdentity}}. The signed-in account is {{detectedIdentity}}. No changes were applied.",
        savedIdentity: [savedUsername, savedUserId].filter(Boolean).join(" · "),
        detectedIdentity,
      })
      break
    case PROTOCOL_TRANSITION_KINDS.DetectedIdentityMissing:
      title = t("reDetect.detected_identity_missing.title", {
        defaultValue: "Could not verify the signed-in account",
        targetType: siteTypeLabel(targetType),
      })
      description = t("reDetect.detected_identity_missing.description", {
        defaultValue:
          "The site may now use {{targetType}}, but it did not provide a User ID. Existing setup is unchanged.",
        targetType: siteTypeLabel(targetType),
      })
      break
    case PROTOCOL_TRANSITION_KINDS.SavedIdentityMissing:
      title = t("reDetect.saved_identity_missing.title", {
        defaultValue: "The saved account has no User ID",
        targetType: siteTypeLabel(targetType),
      })
      description = t("reDetect.saved_identity_missing.description", {
        defaultValue:
          "The site may now use {{targetType}} and the signed-in account is {{detectedIdentity}}, but it cannot be matched automatically.",
        targetType: siteTypeLabel(targetType),
        detectedIdentity,
      })
      break
    case PROTOCOL_TRANSITION_KINDS.StagedMigration:
      title = t("reDetect.staged_migration.title", {
        defaultValue: "Migration setup applied to this draft",
        targetType: siteTypeLabel(targetType),
      })
      description = t("reDetect.staged_migration.description", {
        defaultValue:
          "The draft now uses {{targetType}}. Save to migrate this account, or undo to restore the previous setup.",
        targetType: siteTypeLabel(targetType),
      })
  }
  const tone =
    feedback.kind === PROTOCOL_TRANSITION_KINDS.IdentityMismatch
      ? "destructive"
      : isMigration
        ? "info"
        : "warning"

  return (
    <Alert
      variant={tone}
      ref={stripRef}
      className={
        feedback.kind === PROTOCOL_TRANSITION_KINDS.StagedMigration
          ? "py-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          : "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 max-sm:px-3 max-sm:py-density-2"
      }
      title={title}
      role={
        isMigration ||
        feedback.kind === PROTOCOL_TRANSITION_KINDS.SavedIdentityMissing
          ? "status"
          : "alert"
      }
      tabIndex={-1}
      aria-atomic="true"
      data-testid="account-dialog-protocol-transition"
    >
      <div className="space-y-density-2 text-sm leading-relaxed max-sm:space-y-density-1 max-sm:leading-snug">
        <p>{description}</p>
        <div className="flex flex-wrap gap-2">
          {feedback.kind === PROTOCOL_TRANSITION_KINDS.SavedIdentityMissing ? (
            <>
              {feedback.detectedUserId && (
                <Button type="button" size="sm" onClick={onFillDetectedUserId}>
                  {t("reDetect.fillDetectedUserId")}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  onKeepCurrentSetup()
                  onFocusReturn()
                }}
              >
                {t("reDetect.dismiss")}
              </Button>
            </>
          ) : feedback.kind === PROTOCOL_TRANSITION_KINDS.StagedMigration ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onUndoMigration()
                onFocusReturn()
              }}
            >
              {t("reDetect.undoMigration")}
            </Button>
          ) : (
            <>
              <Button type="button" size="sm" onClick={onOpenLogin}>
                {t("reDetect.openSiteLogin")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onRetry}
              >
                {t("mode.reDetect")}
              </Button>
            </>
          )}
        </div>
      </div>
    </Alert>
  )
}
