import { BASIC_SETTINGS_TAB_IDS } from "~/constants/basicSettingsTabs"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import {
  buildControlDefinition,
  buildSectionDefinition,
  DEFAULT_BREADCRUMBS,
} from "~/features/OptionsSearch/registryHelpers"
import type { OptionsSearchItemDefinition } from "~/features/OptionsSearch/types"

const usageBreadcrumbs = [
  ...DEFAULT_BREADCRUMBS,
  "settings:tabs.accountUsage",
  "usageAnalytics:syncTab.settingsTitle",
] as const

export const usageHistorySyncSearchSections: OptionsSearchItemDefinition[] = [
  buildSectionDefinition(
    "section:usage-history-sync",
    BASIC_SETTINGS_TAB_IDS.AccountUsage,
    SETTINGS_ANCHORS.USAGE_HISTORY_SYNC,
    "usageAnalytics:syncTab.settingsTitle",
    300,
    { keywordKeys: ["common:actions.reset"] },
  ),
]

export const usageHistorySyncSearchControls: OptionsSearchItemDefinition[] = [
  buildControlDefinition(
    "control:usage-history-sync-enabled",
    BASIC_SETTINGS_TAB_IDS.AccountUsage,
    SETTINGS_ANCHORS.USAGE_HISTORY_ENABLED,
    "usageAnalytics:settings.enabled",
    600,
    {
      descriptionKey: "usageAnalytics:settings.enabledHint",
      breadcrumbsKeys: [...usageBreadcrumbs],
      keywords: ["usage", "sync", "history"],
    },
  ),
  buildControlDefinition(
    "control:usage-history-sync-schedule-mode",
    BASIC_SETTINGS_TAB_IDS.AccountUsage,
    SETTINGS_ANCHORS.USAGE_HISTORY_SCHEDULE_MODE,
    "usageAnalytics:settings.timer",
    601,
    {
      descriptionKey: "usageAnalytics:settings.enabledHint",
      breadcrumbsKeys: [...usageBreadcrumbs],
      keywords: ["usage", "sync", "alarm", "after refresh"],
    },
  ),
  buildControlDefinition(
    "control:usage-history-sync-manual",
    BASIC_SETTINGS_TAB_IDS.AccountUsage,
    SETTINGS_ANCHORS.USAGE_HISTORY_MANUAL,
    "usageAnalytics:settings.scheduleModes.manual",
    605,
    {
      breadcrumbsKeys: [...usageBreadcrumbs],
      keywords: ["manual", "usage", "sync"],
    },
  ),
  buildControlDefinition(
    "control:usage-history-sync-retention-days",
    BASIC_SETTINGS_TAB_IDS.AccountUsage,
    SETTINGS_ANCHORS.USAGE_HISTORY_RETENTION_DAYS,
    "usageAnalytics:settings.retentionDays",
    602,
    {
      breadcrumbsKeys: [...usageBreadcrumbs],
      keywords: ["usage", "sync", "retention", "days"],
    },
  ),
  buildControlDefinition(
    "control:usage-history-sync-interval-hours",
    BASIC_SETTINGS_TAB_IDS.AccountUsage,
    SETTINGS_ANCHORS.USAGE_HISTORY_INTERVAL_HOURS,
    "usageAnalytics:settings.syncIntervalHours",
    603,
    {
      breadcrumbsKeys: [...usageBreadcrumbs],
      keywords: ["usage", "sync", "interval", "hours"],
    },
  ),
  buildControlDefinition(
    "control:usage-history-sync-apply-settings",
    BASIC_SETTINGS_TAB_IDS.AccountUsage,
    SETTINGS_ANCHORS.USAGE_HISTORY_APPLY_SETTINGS,
    "usageAnalytics:actions.applySettings",
    604,
    {
      breadcrumbsKeys: [...usageBreadcrumbs],
      keywords: ["usage", "sync", "apply", "save"],
    },
  ),
]
