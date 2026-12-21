import { useTranslation } from "react-i18next"

import { Card, CardItem, WorkflowTransitionButton } from "~/components/ui"
import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { PreferenceSettingSection } from "~/features/BasicSettings/components/shared/PreferenceSettingSection"
import {
  DEFAULT_TURNSTILE_ASSIST_PRESENTATION,
  type TurnstileAssistPresentation,
} from "~/services/checkin/turnstile/assistPresentation"
import { normalizeTempWindowFallbackPreferences } from "~/services/preferences/tempWindowFallbackPreferences"
import { openSettingsTab } from "~/utils/navigation"

import { TurnstileNotificationStatus } from "./TurnstileNotificationStatus"

/** One preference for login and check-in. Only Notifications owns its reset. */
export function VerificationReminders({
  inline = false,
}: {
  inline?: boolean
}) {
  const { t } = useTranslation("settings")
  const { tempWindowFallback, updateTempWindowFallback } =
    useUserPreferencesContext()
  const preference =
    normalizeTempWindowFallbackPreferences(
      tempWindowFallback,
    ).turnstileAssistPresentation
  const save = (turnstileAssistPresentation: TurnstileAssistPresentation) =>
    updateTempWindowFallback({ turnstileAssistPresentation })
  const title = t("refresh.shieldTurnstileAssistTitle")
  const description = t("refresh.shieldTurnstileAssistDesc")
  const controls = (
    <TurnstileNotificationStatus preference={preference} onChange={save} />
  )
  if (inline)
    return (
      <CardItem
        title={title}
        description={description}
        leftContent={
          <WorkflowTransitionButton
            type="button"
            variant="link"
            size="sm"
            className="mt-density-1 h-auto min-h-0 p-0 text-xs"
            onClick={() =>
              void openSettingsTab(BASIC_SETTINGS_TAB_IDS.Notifications, {
                preserveHistory: true,
                anchor: SETTINGS_ANCHORS.SHIELD_TURNSTILE_ASSIST,
              })
            }
          >
            {t("refresh.manageVerificationReminders")}
          </WorkflowTransitionButton>
        }
        rightContentClassName="[@container(min-width:42rem)]:flex-1"
        rightContent={controls}
      />
    )
  return (
    <PreferenceSettingSection
      id={SETTINGS_ANCHORS.SHIELD_TURNSTILE_ASSIST}
      title={title}
      description={description}
      resetRequiresConfirmation={false}
      resetDisabled={preference === DEFAULT_TURNSTILE_ASSIST_PRESENTATION}
      onReset={() => save(DEFAULT_TURNSTILE_ASSIST_PRESENTATION)}
    >
      <Card>
        <CardItem>{controls}</CardItem>
      </Card>
    </PreferenceSettingSection>
  )
}
