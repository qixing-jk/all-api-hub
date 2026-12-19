import { useEffect, useRef, useState, type ComponentProps } from "react"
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
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { PreferenceSettingSection as SettingSection } from "~/features/BasicSettings/components/shared/PreferenceSettingSection"
import { blurInputOnEnter } from "~/hooks/preferences/useDeferredPreferenceField"
import {
  DEFAULT_USAGE_HISTORY_PREFERENCES,
  USAGE_HISTORY_SCHEDULE_MODE,
} from "~/types/usageHistory"
import type { UsageHistoryScheduleMode } from "~/types/usageHistory"

interface UsageHistorySyncSettingsSectionProps {
  reset: Required<
    Pick<
      ComponentProps<typeof SettingSection>,
      "onReset" | "resetDisabled" | "resetRequiresConfirmation"
    >
  >
  isSavingSettings?: boolean
  onSyncIntervalMinutesCommit?: (value: number) => Promise<boolean>
  enabled: boolean
  onEnabledChange: (value: boolean) => void
  retentionDays: number
  onRetentionDaysChange: (value: number) => void
  scheduleMode: UsageHistoryScheduleMode
  onScheduleModeChange: (value: UsageHistoryScheduleMode) => void
  syncIntervalMinutes: number
  onSyncIntervalMinutesChange: (value: number) => void
  alarmsSupported: boolean
  onApplySettings: () => void | Promise<void>
}

/**
 * Usage-history synchronization settings section (enable/retention/schedule + actions).
 */
export default function UsageHistorySyncSettingsSection({
  reset,
  isSavingSettings = false,
  onSyncIntervalMinutesCommit,
  enabled,
  onEnabledChange,
  retentionDays,
  onRetentionDaysChange,
  scheduleMode,
  onScheduleModeChange,
  syncIntervalMinutes,
  onSyncIntervalMinutesChange,
  alarmsSupported,
  onApplySettings,
}: UsageHistorySyncSettingsSectionProps) {
  const { t } = useTranslation("usageAnalytics")
  const applyButtonRef = useRef<HTMLButtonElement>(null)
  const intervalInputRef = useRef<HTMLInputElement>(null)

  const [intervalDraft, setIntervalDraft] = useState(
    String(syncIntervalMinutes / 60),
  )
  useEffect(
    () => setIntervalDraft(String(syncIntervalMinutes / 60)),
    [syncIntervalMinutes],
  )

  const commitInterval = () => {
    if (
      intervalInputRef.current?.reportValidity() &&
      onSyncIntervalMinutesCommit &&
      Number(intervalDraft) * 60 !== syncIntervalMinutes
    ) {
      return onSyncIntervalMinutesCommit(Number(intervalDraft) * 60)
    }
  }

  return (
    <SettingSection
      {...reset}
      resetDisabled={
        isSavingSettings ||
        (reset.resetDisabled &&
          Number(intervalDraft) * 60 ===
            DEFAULT_USAGE_HISTORY_PREFERENCES.syncIntervalMinutes)
      }
      onReset={async () => {
        const result = await reset.onReset()
        if (result.ok)
          setIntervalDraft(
            String(DEFAULT_USAGE_HISTORY_PREFERENCES.syncIntervalMinutes / 60),
          )
        return result
      }}
      resetDescription={t("settings:messages.resetHistoryConfirmDesc")}
      id={SETTINGS_ANCHORS.USAGE_HISTORY_SYNC}
      title={t("syncTab.settingsTitle")}
      description={t("syncTab.settingsDescription")}
    >
      <Card>
        <CardContent className="space-y-density-4">
          <div className="flex items-center justify-between gap-x-3 gap-y-density-3">
            <div id={SETTINGS_ANCHORS.USAGE_HISTORY_ENABLED}>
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
              onChange={onEnabledChange}
              disabled={isSavingSettings}
            />
          </div>

          <div
            id={SETTINGS_ANCHORS.USAGE_HISTORY_RETENTION_DAYS}
            className="grid grid-cols-1 gap-x-2 gap-y-density-2"
          >
            <Label className="text-sm font-medium">
              {t("settings.retentionDays")}
            </Label>
            <Input
              aria-label={t("settings.retentionDays")}
              type="number"
              min={1}
              value={retentionDays}
              onChange={(event) =>
                onRetentionDaysChange(Number(event.target.value))
              }
            />
          </div>

          <div
            id={
              scheduleMode === USAGE_HISTORY_SCHEDULE_MODE.ALARM
                ? SETTINGS_ANCHORS.USAGE_HISTORY_MANUAL
                : undefined
            }
            className="flex items-center justify-between gap-3"
          >
            <Label htmlFor={SETTINGS_ANCHORS.USAGE_HISTORY_SCHEDULE_MODE}>
              {t("settings.timer")}
            </Label>
            <Switch
              id={SETTINGS_ANCHORS.USAGE_HISTORY_SCHEDULE_MODE}
              aria-label={t("settings.timer")}
              checked={scheduleMode === USAGE_HISTORY_SCHEDULE_MODE.ALARM}
              disabled={
                isSavingSettings ||
                (!alarmsSupported &&
                  scheduleMode !== USAGE_HISTORY_SCHEDULE_MODE.ALARM)
              }
              onChange={(value) =>
                onScheduleModeChange(
                  value
                    ? USAGE_HISTORY_SCHEDULE_MODE.ALARM
                    : USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH,
                )
              }
            />
          </div>
          {!alarmsSupported && (
            <p className="text-xs text-muted-foreground">
              {t("settings.alarmUnsupported")}
            </p>
          )}
          {scheduleMode !== USAGE_HISTORY_SCHEDULE_MODE.ALARM && (
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor={SETTINGS_ANCHORS.USAGE_HISTORY_MANUAL}>
                {t("settings.scheduleModes.manual")}
              </Label>
              <Switch
                id={SETTINGS_ANCHORS.USAGE_HISTORY_MANUAL}
                size="sm"
                aria-label={t("settings.scheduleModes.manual")}
                checked={scheduleMode === USAGE_HISTORY_SCHEDULE_MODE.MANUAL}
                disabled={isSavingSettings}
                onChange={(value) =>
                  onScheduleModeChange(
                    value
                      ? USAGE_HISTORY_SCHEDULE_MODE.MANUAL
                      : USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH,
                  )
                }
              />
            </div>
          )}
          <div
            id={SETTINGS_ANCHORS.USAGE_HISTORY_INTERVAL_HOURS}
            className="grid grid-cols-1 gap-x-2 gap-y-density-2"
          >
            <Label className="text-sm font-medium">
              {t("settings.syncIntervalHours")}
            </Label>
            <Input
              type="number"
              min={1}
              max={24}
              ref={intervalInputRef}
              value={intervalDraft}
              disabled={isSavingSettings}
              required
              onBlur={(event) => {
                // Let Apply sequence both writes instead of disabling itself
                // between the pointer-down blur and its click event.
                if (event.relatedTarget !== applyButtonRef.current)
                  void commitInterval()
              }}
              onKeyDown={blurInputOnEnter}
              onChange={(event) => {
                setIntervalDraft(event.target.value)
                if (!onSyncIntervalMinutesCommit)
                  onSyncIntervalMinutesChange(Number(event.target.value) * 60)
              }}
            />
          </div>

          <p className="text-sm text-muted-foreground">
            {t("settings:messages.retentionSaveHint")}
          </p>
          <ActionGroup className="items-stretch justify-start">
            <Button
              id={SETTINGS_ANCHORS.USAGE_HISTORY_APPLY_SETTINGS}
              ref={applyButtonRef}
              disabled={
                isSavingSettings ||
                !Number.isSafeInteger(retentionDays) ||
                retentionDays < 1
              }
              variant="default"
              size="sm"
              onBlur={() => {
                if (!isSavingSettings) void commitInterval()
              }}
              onClick={async () => {
                if ((await commitInterval()) === false) return
                await onApplySettings()
              }}
            >
              {t("actions.applySettings")}
            </Button>
          </ActionGroup>
        </CardContent>
      </Card>
    </SettingSection>
  )
}
