import { useTranslation } from "react-i18next"

import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  WorkflowTransitionButton,
} from "~/components/ui"
import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { AUTO_CHECKIN_TARGET_IDS } from "~/features/BasicSettings/components/tabs/CheckinRedeem/searchTargets"
import { useBrowserNotificationAvailability } from "~/hooks/useBrowserNotificationAvailability"
import { resolveTurnstileAssistPresentation } from "~/services/checkin/turnstile/assistPresentation"
import { BROWSER_NOTIFICATION_AVAILABILITY } from "~/services/notifications/browserNotificationAvailability"
import { normalizeTempWindowFallbackPreferences } from "~/services/preferences/tempWindowFallbackPreferences"
import type { CheckInConfig } from "~/types"
import { openSettingsTabInNewTab } from "~/utils/navigation"

/** Account-level choice for the continuation preference; absent inherits the global one. */
const VERIFICATION_CONTINUATION_VALUES = {
  inherit: "inherit",
  enabled: "enabled",
  disabled: "disabled",
} as const

/** The account controls waiting, while reminder channels apply across accounts. */
function AccountReminderSummary() {
  const { t } = useTranslation("settings")
  const { tempWindowFallback } = useUserPreferencesContext()
  const preference =
    normalizeTempWindowFallbackPreferences(
      tempWindowFallback,
    ).turnstileAssistPresentation
  const channels = resolveTurnstileAssistPresentation({
    preference,
    canNotify: true,
  })
  const [status] = useBrowserNotificationAvailability(channels.notify)
  return (
    <div className="mt-density-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span className="font-medium">
        {t("refresh.shieldTurnstileAssistTitle")}
      </span>
      {channels.page && <span>{t("refresh.shieldTurnstileAssistPage")}</span>}
      {channels.notify && (
        <span>
          {status === BROWSER_NOTIFICATION_AVAILABILITY.Available
            ? t("refresh.shieldTurnstileAssistNotify")
            : t(`refresh.turnstileNotificationStatus.${status}`)}
        </span>
      )}
      {!channels.page && !channels.notify && (
        <span>{t("refresh.shieldTurnstileAssistQuietNotice")}</span>
      )}
      <WorkflowTransitionButton
        type="button"
        variant="link"
        size="sm"
        className="h-auto min-h-0 p-0 text-xs"
        onClick={() =>
          void openSettingsTabInNewTab(BASIC_SETTINGS_TAB_IDS.Notifications, {
            anchor: SETTINGS_ANCHORS.SHIELD_TURNSTILE_ASSIST,
            highlight: true,
            keepCurrentWindow: true,
          })
        }
      >
        {t("refresh.manageVerificationReminders")}
      </WorkflowTransitionButton>
    </div>
  )
}

/** Owns the account override and its link to the global verification preference. */
export function AccountVerificationContinuation({
  controlId,
  checkIn,
  onCheckInChange,
}: {
  controlId: string
  checkIn: CheckInConfig
  onCheckInChange: (value: CheckInConfig) => void
}) {
  const { t } = useTranslation("accountDialog")
  const { preferences } = useUserPreferencesContext()
  const verificationContinuationSelection =
    checkIn.continueWhenVerificationRequired === true
      ? VERIFICATION_CONTINUATION_VALUES.enabled
      : checkIn.continueWhenVerificationRequired === false
        ? VERIFICATION_CONTINUATION_VALUES.disabled
        : VERIFICATION_CONTINUATION_VALUES.inherit
  // Inheriting must still show what it resolves to; the global default is off.
  const globalContinueWhenVerificationRequired =
    preferences?.autoCheckin?.continueWhenVerificationRequired === true
  return (
    <div className="flex flex-col gap-x-4 gap-y-density-2 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex-1">
        <Label htmlFor={controlId}>
          {t("accountDialog:form.checkIn.verificationContinuation.label")}
        </Label>
        <p className="mt-density-1 text-xs text-muted-foreground">
          {t("accountDialog:form.checkIn.verificationContinuation.desc")}
        </p>
        <WorkflowTransitionButton
          type="button"
          variant="link"
          size="sm"
          className="mt-density-1 h-auto min-h-0 justify-start p-0 text-xs font-medium text-muted-foreground hover:text-foreground"
          onClick={() => {
            // A background tab keeps this form and its unsaved draft mounted.
            void openSettingsTabInNewTab(BASIC_SETTINGS_TAB_IDS.CheckinRedeem, {
              anchor: AUTO_CHECKIN_TARGET_IDS.continueWhenVerificationRequired,
              highlight: true,
              keepCurrentWindow: true,
            })
          }}
        >
          {t(
            "accountDialog:form.checkIn.verificationContinuation.openSettings",
          )}
        </WorkflowTransitionButton>
        {(checkIn.continueWhenVerificationRequired ??
          globalContinueWhenVerificationRequired) && <AccountReminderSummary />}
      </div>
      <Select
        value={verificationContinuationSelection}
        onValueChange={(value) =>
          onCheckInChange({
            ...checkIn,
            continueWhenVerificationRequired:
              value === VERIFICATION_CONTINUATION_VALUES.inherit
                ? undefined
                : value === VERIFICATION_CONTINUATION_VALUES.enabled,
          })
        }
      >
        <SelectTrigger
          className="w-full sm:w-56"
          id={controlId}
          aria-label={t(
            "accountDialog:form.checkIn.verificationContinuation.label",
          )}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={VERIFICATION_CONTINUATION_VALUES.inherit}>
            {t(
              globalContinueWhenVerificationRequired
                ? "accountDialog:form.checkIn.verificationContinuation.inheritOn"
                : "accountDialog:form.checkIn.verificationContinuation.inheritOff",
            )}
          </SelectItem>
          <SelectItem value={VERIFICATION_CONTINUATION_VALUES.enabled}>
            {t("accountDialog:form.checkIn.verificationContinuation.on")}
          </SelectItem>
          <SelectItem value={VERIFICATION_CONTINUATION_VALUES.disabled}>
            {t("accountDialog:form.checkIn.verificationContinuation.off")}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}
