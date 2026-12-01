import { useCallback, useMemo } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  Heading4,
  Modal,
  WorkflowTransitionButton,
} from "~/components/ui"
import type { TempWindowFallbackIssue } from "~/features/AccountManagement/utils/tempWindowFallbackReminder"
import { ProtectionBypassHistoryLink } from "~/features/ProtectionBypass/components/ProtectionBypassHistoryLink"
import { TEMP_WINDOW_HEALTH_STATUS_CODES } from "~/types"
import {
  getProtectionBypassUiVariant,
  ProtectionBypassUiVariants,
} from "~/utils/browser/protectionBypass"
import {
  openProtectionBypassHistory,
  openSettingsTab,
} from "~/utils/navigation"

export interface TempWindowFallbackReminderDialogProps {
  isOpen: boolean
  issue: TempWindowFallbackIssue
  onClose: () => void
  onNeverRemind: () => Promise<void> | void
}

/**
 * Reminder dialog shown when refresh health indicates temp-window fallback is required,
 * but is blocked by disabled configuration or missing permissions. Invalid
 * invocation context is handled as a local retry and never reaches this dialog.
 */
export function TempWindowFallbackReminderDialog({
  isOpen,
  issue,
  onClose,
  onNeverRemind,
}: TempWindowFallbackReminderDialogProps) {
  const { t } = useTranslation(["shieldBypass", "common"])

  const protectionBypassUiVariant = getProtectionBypassUiVariant()
  const isCookieInterceptorVariant =
    protectionBypassUiVariant ===
    ProtectionBypassUiVariants.TempWindowWithCookieInterceptor

  const title = isCookieInterceptorVariant
    ? t("shieldBypass:tempWindowFallbackReminder.titleWithCookieInterceptor")
    : t("shieldBypass:tempWindowFallbackReminder.titleTempWindowOnly")

  const description = useMemo(() => {
    if (issue.code === TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED) {
      return isCookieInterceptorVariant
        ? t(
            "shieldBypass:tempWindowFallbackReminder.descriptionPermissionWithCookieInterceptor",
            {
              accountName: issue.accountName,
            },
          )
        : t(
            "shieldBypass:tempWindowFallbackReminder.descriptionPermissionTempWindowOnly",
            {
              accountName: issue.accountName,
            },
          )
    }

    return isCookieInterceptorVariant
      ? t(
          "shieldBypass:tempWindowFallbackReminder.descriptionDisabledWithCookieInterceptor",
          {
            accountName: issue.accountName,
          },
        )
      : t(
          "shieldBypass:tempWindowFallbackReminder.descriptionDisabledTempWindowOnly",
          {
            accountName: issue.accountName,
          },
        )
  }, [isCookieInterceptorVariant, issue.accountName, issue.code, t])

  const handleNotNow = useCallback(async () => {
    onClose()
  }, [onClose])

  const handleOpenSettings = useCallback(async () => {
    onClose()
    await openSettingsTab(issue.settingsTab, {
      anchor: issue.settingsAnchor,
      preserveHistory: true,
    })
  }, [issue.settingsAnchor, issue.settingsTab, onClose])

  const handleNeverRemind = useCallback(async () => {
    await onNeverRemind()
    onClose()
  }, [onClose, onNeverRemind])

  const handleOpenHistory = async () => {
    await openProtectionBypassHistory()
    onClose()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleNotNow}
      title={title}
      header={<Heading4>{title}</Heading4>}
      footer={
        <div className="flex flex-col gap-x-3 gap-y-density-3 sm:flex-row sm:items-center sm:justify-end">
          <Button variant="outline" onClick={handleNeverRemind}>
            {t("shieldBypass:tempWindowFallbackReminder.actions.neverRemind")}
          </Button>
          <Button variant="outline" onClick={handleNotNow}>
            {t("shieldBypass:tempWindowFallbackReminder.actions.notNow")}
          </Button>
          <WorkflowTransitionButton onClick={handleOpenSettings}>
            {t("shieldBypass:tempWindowFallbackReminder.actions.openSettings")}
          </WorkflowTransitionButton>
        </div>
      }
    >
      <div className="space-y-density-3">
        <p className="text-sm leading-relaxed">{description}</p>
        <div className="space-y-density-1">
          <p className="text-xs text-muted-foreground">
            {t("shieldBypass:history.entryDescription")}
          </p>
          <ProtectionBypassHistoryLink onOpen={handleOpenHistory} />
        </div>
      </div>
    </Modal>
  )
}
