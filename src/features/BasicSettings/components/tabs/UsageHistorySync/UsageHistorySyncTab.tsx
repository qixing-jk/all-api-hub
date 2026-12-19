import { useCallback, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import toast from "~/lib/notify"
import { sendUsageHistoryMessage } from "~/services/history/usageHistory/messaging"
import { UsageHistoryMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import {
  DEFAULT_USAGE_HISTORY_PREFERENCES,
  USAGE_HISTORY_SCHEDULE_MODE,
} from "~/types/usageHistory"
import type { UsageHistoryScheduleMode } from "~/types/usageHistory"
import { hasAlarmsAPI } from "~/utils/browser/alarms"
import { getErrorMessage } from "~/utils/core/error"
import { matchesDefaultSettings } from "~/utils/preferences/matchesDefaultSettings"

import UsageHistorySyncSettingsSection from "./UsageHistorySyncSettingsSection"

/** Edit collection preferences independently of account sync activity. */
export default function UsageHistorySyncTab() {
  const { t } = useTranslation("usageAnalytics")
  const { preferences, loadPreferences } = useUserPreferencesContext()

  const [enabled, setEnabled] = useState<boolean>(
    preferences.usageHistory?.enabled ??
      DEFAULT_USAGE_HISTORY_PREFERENCES.enabled,
  )
  const [retentionDays, setRetentionDays] = useState<number>(
    preferences.usageHistory?.retentionDays ??
      DEFAULT_USAGE_HISTORY_PREFERENCES.retentionDays,
  )
  const [scheduleMode, setScheduleMode] = useState<UsageHistoryScheduleMode>(
    preferences.usageHistory?.scheduleMode ??
      DEFAULT_USAGE_HISTORY_PREFERENCES.scheduleMode,
  )
  const [syncIntervalMinutes, setSyncIntervalMinutes] = useState<number>(
    preferences.usageHistory?.syncIntervalMinutes ??
      DEFAULT_USAGE_HISTORY_PREFERENCES.syncIntervalMinutes,
  )

  useEffect(() => {
    setEnabled(
      preferences.usageHistory?.enabled ??
        DEFAULT_USAGE_HISTORY_PREFERENCES.enabled,
    )
    setScheduleMode(
      preferences.usageHistory?.scheduleMode ??
        DEFAULT_USAGE_HISTORY_PREFERENCES.scheduleMode,
    )
    setSyncIntervalMinutes(
      preferences.usageHistory?.syncIntervalMinutes ??
        DEFAULT_USAGE_HISTORY_PREFERENCES.syncIntervalMinutes,
    )
  }, [preferences.usageHistory])

  useEffect(() => {
    setRetentionDays(
      preferences.usageHistory?.retentionDays ??
        DEFAULT_USAGE_HISTORY_PREFERENCES.retentionDays,
    )
  }, [preferences.usageHistory?.retentionDays])

  const [isSavingSettings, setIsSavingSettings] = useState(false)
  const saveSettings = useCallback(
    async (settings: {
      enabled?: boolean
      retentionDays?: number
      scheduleMode?: UsageHistoryScheduleMode
      syncIntervalMinutes?: number
    }) => {
      setIsSavingSettings(true)
      try {
        const response = await sendUsageHistoryMessage(
          UsageHistoryMessageTypes.UpdateSettings,
          {
            settings,
          },
        )

        if (!response?.success) {
          throw new Error(response?.error || "Unknown error")
        }

        if (response?.data?.warning) {
          toast.warning(
            t("messages.warning.scheduleFallback", {
              warning: response.data.warning,
            }),
          )
        }
        if (response.data?.pruneFailed)
          toast.warning(t("messages.warning.pruneFailed"))
        if (!response.data?.warning && !response.data?.pruneFailed) {
          toast.success(t("messages.success.settingsSaved"))
        }

        await loadPreferences()
        return {
          ok: true,
          scheduleFallback: Boolean(response.data?.warning),
        } as const
      } catch (error) {
        toast.error(
          t("messages.error.settingsSaveFailed", {
            error: getErrorMessage(error),
          }),
        )
        return { ok: false } as const
      } finally {
        setIsSavingSettings(false)
      }
    },
    [loadPreferences, t],
  )

  const alarmsSupported = hasAlarmsAPI()

  return (
    <div className="space-y-density-6">
      <UsageHistorySyncSettingsSection
        reset={{
          resetDisabled:
            isSavingSettings ||
            (matchesDefaultSettings(
              preferences.usageHistory,
              DEFAULT_USAGE_HISTORY_PREFERENCES,
            ) &&
              retentionDays ===
                DEFAULT_USAGE_HISTORY_PREFERENCES.retentionDays),
          resetRequiresConfirmation:
            (preferences.usageHistory?.retentionDays ??
              DEFAULT_USAGE_HISTORY_PREFERENCES.retentionDays) >
            DEFAULT_USAGE_HISTORY_PREFERENCES.retentionDays,
          onReset: async () => {
            const defaults = DEFAULT_USAGE_HISTORY_PREFERENCES
            const result = await saveSettings({
              enabled: defaults.enabled,
              retentionDays: defaults.retentionDays,
              scheduleMode: defaults.scheduleMode,
              syncIntervalMinutes: defaults.syncIntervalMinutes,
            })
            if (result.ok) {
              setEnabled(defaults.enabled)
              setRetentionDays(defaults.retentionDays)
              setScheduleMode(defaults.scheduleMode)
              setSyncIntervalMinutes(defaults.syncIntervalMinutes)
            }
            return result
          },
        }}
        enabled={enabled}
        onEnabledChange={(value) => {
          void saveSettings({ enabled: value }).then((result) => {
            if (result.ok) setEnabled(value)
          })
        }}
        retentionDays={retentionDays}
        onRetentionDaysChange={setRetentionDays}
        scheduleMode={scheduleMode}
        onScheduleModeChange={(value) => {
          void saveSettings({ scheduleMode: value }).then((result) => {
            if (result.ok)
              setScheduleMode(
                result.scheduleFallback
                  ? USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH
                  : value,
              )
          })
        }}
        syncIntervalMinutes={syncIntervalMinutes}
        onSyncIntervalMinutesChange={setSyncIntervalMinutes}
        alarmsSupported={alarmsSupported}
        onApplySettings={() =>
          saveSettings({ retentionDays }).then(() => undefined)
        }
        isSavingSettings={isSavingSettings}
        onSyncIntervalMinutesCommit={(value) =>
          saveSettings({ syncIntervalMinutes: value }).then((result) => {
            if (result.ok) setSyncIntervalMinutes(value)
            return result.ok
          })
        }
      />
    </div>
  )
}
