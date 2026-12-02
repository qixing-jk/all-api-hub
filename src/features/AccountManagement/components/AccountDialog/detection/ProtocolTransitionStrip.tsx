import { useEffect, useRef } from "react"
import { useTranslation } from "react-i18next"

import { Alert, Button } from "~/components/ui"
import type { AccountSiteType } from "~/constants/siteType"
import {
  PROTOCOL_TRANSITION_KINDS,
  type ProtocolTransitionFeedback,
} from "~/features/AccountManagement/components/AccountDialog/models"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"
import { AuthTypeEnum } from "~/types"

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
}: ProtocolTransitionStripProps) {
  const { t } = useTranslation("accountDialog")
  const stripRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (feedback.kind === PROTOCOL_TRANSITION_KINDS.StagedMigration) return
    stripRef.current?.focus()
    stripRef.current?.scrollIntoView({ block: "nearest" })
  }, [feedback.kind])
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
    case PROTOCOL_TRANSITION_KINDS.PendingMigration:
      title = t("reDetect.pending_migration.title", {
        defaultValue: "Review the site protocol change",
        targetType,
      })
      description = t("reDetect.pending_migration.description", {
        defaultValue:
          "Verified the same account ({{detectedIdentity}}). Site type will change from {{fromType}} to {{targetType}} after you apply this setup.",
        targetType: siteTypeLabel(feedback.toSiteType),
        fromType: siteTypeLabel(feedback.fromSiteType),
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
  const requiresNewToken =
    feedback.kind === PROTOCOL_TRANSITION_KINDS.PendingMigration &&
    feedback.clearsCookie === true
  const changesAuthType =
    feedback.kind === PROTOCOL_TRANSITION_KINDS.PendingMigration &&
    feedback.fromAuthType &&
    feedback.toAuthType &&
    feedback.fromAuthType !== feedback.toAuthType
  const tone =
    feedback.kind === PROTOCOL_TRANSITION_KINDS.IdentityMismatch
      ? "destructive"
      : requiresNewToken
        ? "warning"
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
        {feedback.kind === PROTOCOL_TRANSITION_KINDS.PendingMigration && (
          <div className="rounded-md border border-current/15 px-3 py-2 text-xs">
            <span className="font-medium">{t("reDetect.siteTypeChange")}</span>
            <span className="ml-2">
              {siteTypeLabel(feedback.fromSiteType)} →{" "}
              {siteTypeLabel(feedback.toSiteType)}
            </span>
            {changesAuthType && (
              <p className="mt-1">
                {t("reDetect.authTypeChange", {
                  fromType: t(
                    feedback.fromAuthType === AuthTypeEnum.Cookie
                      ? "siteInfo.authType.cookieAuth"
                      : "siteInfo.authType.accessToken",
                  ),
                  toType: t(
                    feedback.toAuthType === AuthTypeEnum.Cookie
                      ? "siteInfo.authType.cookieAuth"
                      : "siteInfo.authType.accessToken",
                  ),
                })}
              </p>
            )}
            {requiresNewToken && (
              <p className="mt-1">{t("reDetect.cookieWillBeCleared")}</p>
            )}
            <p className="mt-1">{t("reDetect.preservedAssets")}</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {feedback.kind === PROTOCOL_TRANSITION_KINDS.PendingMigration ? (
            <>
              <Button type="button" size="sm" onClick={onConfirmMigration}>
                {t(
                  requiresNewToken
                    ? "reDetect.applyMigrationWithToken"
                    : "reDetect.applyMigration",
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  onKeepCurrentSetup()
                  onFocusReturn()
                }}
              >
                {t("reDetect.keepCurrentSetup")}
              </Button>
            </>
          ) : feedback.kind ===
            PROTOCOL_TRANSITION_KINDS.SavedIdentityMissing ? (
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
