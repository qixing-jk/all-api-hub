import { useCallback, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  ActionGroup,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Switch,
} from "~/components/ui"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { END_OF_DAY_REFRESH_TIME_LABEL } from "~/features/BalanceHistory/contracts"
import { PreferenceSettingSection as SettingSection } from "~/features/BasicSettings/components/shared/PreferenceSettingSection"
import toast from "~/lib/notify"
import { DEFAULT_BALANCE_HISTORY_PREFERENCES } from "~/types/dailyBalanceHistory"
import { hasAlarmsAPI } from "~/utils/browser/alarms"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { getPreferenceWriteFailureMessage } from "~/utils/feedback/preferenceFeedback"
import { matchesDefaultSettings } from "~/utils/preferences/matchesDefaultSettings"

const logger = createLogger("BalanceHistorySettings")

/**
 * Balance-history capture settings (enable/retention/end-of-day capture) hosted in Basic Settings.
 * Kept separate from the visualization page to avoid mixing configuration with charts.
 */
export default function BalanceHistorySettings() {
  const { t } = useTranslation("balanceHistory")
  const { preferences, updateBalanceHistory } = useUserPreferencesContext()

  const [enabled, setEnabled] = useState<boolean>(
    preferences.balanceHistory?.enabled ??
      DEFAULT_BALANCE_HISTORY_PREFERENCES.enabled,
  )
  const [endOfDayCaptureEnabled, setEndOfDayCaptureEnabled] = useState<boolean>(
    preferences.balanceHistory?.endOfDayCapture?.enabled ?? false,
  )
  const [estimatedTodayIncomeEnabled, setEstimatedTodayIncomeEnabled] =
    useState<boolean>(
      preferences.balanceHistory?.estimatedTodayIncome?.enabled ?? false,
    )
  const [retentionDays, setRetentionDays] = useState(
    String(
      preferences.balanceHistory?.retentionDays ??
        DEFAULT_BALANCE_HISTORY_PREFERENCES.retentionDays,
    ),
  )
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    setEnabled(
      preferences.balanceHistory?.enabled ??
        DEFAULT_BALANCE_HISTORY_PREFERENCES.enabled,
    )
    setEndOfDayCaptureEnabled(
      preferences.balanceHistory?.endOfDayCapture?.enabled ?? false,
    )
    setEstimatedTodayIncomeEnabled(
      preferences.balanceHistory?.estimatedTodayIncome?.enabled ?? false,
    )
  }, [preferences.balanceHistory])

  useEffect(() => {
    setRetentionDays(
      String(
        preferences.balanceHistory?.retentionDays ??
          DEFAULT_BALANCE_HISTORY_PREFERENCES.retentionDays,
      ),
    )
  }, [preferences.balanceHistory?.retentionDays])

  const alarmsSupported = hasAlarmsAPI()

  const safeRetentionDays = Number(retentionDays)
  const retentionValid =
    Number.isSafeInteger(safeRetentionDays) && safeRetentionDays >= 1

  const handleApplySettings = useCallback(async () => {
    if (!retentionValid || isSaving) return
    setIsSaving(true)
    let toastId: string | undefined
    try {
      toastId = toast.loading(t("messages.loading.savingSettings"))
      const writeResult = await updateBalanceHistory({
        retentionDays: safeRetentionDays,
      })

      if (!writeResult.ok) {
        toast.error(
          getPreferenceWriteFailureMessage(writeResult.reason, {
            fallback: t("settings:messages.saveSettingsFailed"),
          }),
          { id: toastId },
        )
        return
      }

      toast.success(t("messages.success.settingsSaved"), { id: toastId })
    } catch (error) {
      logger.error("Failed to save balance history settings", error)
      toast.error(
        t("messages.error.settingsSaveFailed", {
          error: getErrorMessage(error),
        }),
        { id: toastId },
      )
    } finally {
      setIsSaving(false)
    }
  }, [safeRetentionDays, retentionValid, isSaving, t, updateBalanceHistory])
  const saveToggle = async (
    updates: Parameters<typeof updateBalanceHistory>[0],
    accept: () => void,
  ) => {
    setIsSaving(true)
    try {
      const result = await updateBalanceHistory(updates)
      if (result.ok) accept()
      else toast.error(t("settings:messages.saveSettingsFailed"))
    } catch {
      toast.error(t("settings:messages.saveSettingsFailed"))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <SettingSection
      resetRequiresConfirmation={
        (preferences.balanceHistory?.retentionDays ??
          DEFAULT_BALANCE_HISTORY_PREFERENCES.retentionDays) >
        DEFAULT_BALANCE_HISTORY_PREFERENCES.retentionDays
      }
      resetDescription={t("settings:messages.resetHistoryConfirmDesc")}
      resetDisabled={
        isSaving ||
        (matchesDefaultSettings(
          preferences.balanceHistory,
          DEFAULT_BALANCE_HISTORY_PREFERENCES,
        ) &&
          Number(retentionDays) ===
            DEFAULT_BALANCE_HISTORY_PREFERENCES.retentionDays)
      }
      onReset={async () => {
        const result = await updateBalanceHistory(
          DEFAULT_BALANCE_HISTORY_PREFERENCES,
        )
        if (result.ok) {
          setEnabled(DEFAULT_BALANCE_HISTORY_PREFERENCES.enabled)
          setEndOfDayCaptureEnabled(
            DEFAULT_BALANCE_HISTORY_PREFERENCES.endOfDayCapture.enabled,
          )
          setEstimatedTodayIncomeEnabled(
            DEFAULT_BALANCE_HISTORY_PREFERENCES.estimatedTodayIncome.enabled,
          )
          setRetentionDays(
            String(DEFAULT_BALANCE_HISTORY_PREFERENCES.retentionDays),
          )
        }
        return result
      }}
      id="balance-history"
      title={t("title")}
      description={t("description")}
    >
      <Card>
        <CardContent className="space-y-density-4">
          <div
            id="balance-history-enabled"
            className="flex items-center justify-between gap-x-3 gap-y-density-3"
          >
            <div>
              <Label className="text-sm font-medium">
                {t("settings.enabled")}
              </Label>
              <div className="text-xs text-muted-foreground">
                {t("settings.enabledHint")}
              </div>
            </div>
            <Switch
              aria-label={t("settings.enabled")}
              checked={enabled}
              onChange={(value) =>
                void saveToggle({ enabled: value }, () => setEnabled(value))
              }
              disabled={isSaving}
            />
          </div>

          <div
            id="balance-history-end-of-day-capture"
            className="flex items-center justify-between gap-x-3 gap-y-density-3"
          >
            <div>
              <Label className="text-sm font-medium">
                {t("settings.endOfDayCapture")}
              </Label>
              <div className="text-xs text-muted-foreground">
                {t("settings.endOfDayCaptureHint", {
                  time: END_OF_DAY_REFRESH_TIME_LABEL,
                })}
              </div>
            </div>
            <Switch
              aria-label={t("settings.endOfDayCapture")}
              checked={endOfDayCaptureEnabled}
              onChange={(value) =>
                void saveToggle({ endOfDayCapture: { enabled: value } }, () =>
                  setEndOfDayCaptureEnabled(value),
                )
              }
              disabled={!alarmsSupported || isSaving}
            />
          </div>

          <div
            id="balance-history-estimated-today-income"
            className="flex items-center justify-between gap-x-3 gap-y-density-3"
          >
            <div>
              <Label className="text-sm font-medium">
                {t("settings.estimatedTodayIncome")}
              </Label>
              <div className="text-xs text-muted-foreground">
                {t("settings.estimatedTodayIncomeHint")}
              </div>
            </div>
            <Switch
              aria-label={t("settings.estimatedTodayIncome")}
              checked={estimatedTodayIncomeEnabled}
              onChange={(value) =>
                void saveToggle(
                  { estimatedTodayIncome: { enabled: value } },
                  () => setEstimatedTodayIncomeEnabled(value),
                )
              }
              disabled={isSaving}
            />
          </div>

          {!alarmsSupported && (
            <div className="text-xs text-muted-foreground">
              {t("settings.alarmUnsupported")}
            </div>
          )}

          <div
            id="balance-history-retention-days"
            className="grid grid-cols-1 gap-x-2 gap-y-density-2"
          >
            <Label
              htmlFor="balance-history-retention-days-input"
              className="text-sm font-medium"
            >
              {t("settings.retentionDays")}
            </Label>
            <Input
              id="balance-history-retention-days-input"
              type="number"
              min={1}
              value={retentionDays}
              required
              disabled={isSaving}
              aria-label={t("settings.retentionDays")}
              onChange={(event) => setRetentionDays(event.target.value)}
            />
          </div>

          <p className="text-sm text-muted-foreground">
            {t("settings:messages.retentionSaveHint")}
          </p>
          <ActionGroup className="items-stretch justify-start">
            <Button
              id="balance-history-apply-settings"
              disabled={!retentionValid || isSaving}
              variant="default"
              size="sm"
              onClick={() => void handleApplySettings()}
            >
              {t("actions.applySettings")}
            </Button>
          </ActionGroup>
        </CardContent>
      </Card>
    </SettingSection>
  )
}
