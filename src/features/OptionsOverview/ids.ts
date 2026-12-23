export const OPTIONS_OVERVIEW_WIDGET_IDS = {
  statusSummary: "statusSummary",
  unifiedApiGuidance: "unifiedApiGuidance",
  needsAttention: "needsAttention",
  automationOverview: "automationOverview",
  recentUsage: "recentUsage",
  actionCenter: "actionCenter",
} as const

export const OPTIONS_OVERVIEW_STATUS_CARD_IDS = {
  accounts: "accounts",
  profiles: "profiles",
  todayUsage: "todayUsage",
  attention: "attention",
} as const

export const OPTIONS_OVERVIEW_ATTENTION_CATEGORIES = {
  accounts: "accounts",
  credentials: "credentials",
  automation: "automation",
  data: "data",
} as const

export const OPTIONS_OVERVIEW_ATTENTION_KINDS = {
  accountUnhealthy: "accountUnhealthy",
  accountTempWindowIssue: "accountTempWindowIssue",
  accountsAllDisabled: "accountsAllDisabled",
  siteTypeUnknownGroup: "siteTypeUnknownGroup",
  siteTypeUnknown: "siteTypeUnknown",
  siteTypeMismatch: "siteTypeMismatch",
  checkInMethodUnresolved: "checkInMethodUnresolved",
  autoCheckinNeedsAttention: "autoCheckinNeedsAttention",
  autoCheckinGloballyDisabled: "autoCheckinGloballyDisabled",
  checkInReloginRequired: "checkInReloginRequired",
  checkInAccountDataMissing: "checkInAccountDataMissing",
  checkInPermissionDenied: "checkInPermissionDenied",
  usageRefreshPending: "usageRefreshPending",
  unreadSiteAnnouncements: "unreadSiteAnnouncements",
  addAccount: "addAccount",
  addProfile: "addProfile",
} as const

export const OPTIONS_OVERVIEW_CONFIGURATION_STATUSES = {
  configured: "configured",
  disabled: "disabled",
  needsSetup: "needs_setup",
  notApplicable: "not_applicable",
} as const

export const OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS = {
  autoCheckin: "autoCheckin",
  siteAnnouncements: "siteAnnouncements",
  managedSiteModelSync: "managedSiteModelSync",
  webdavAutoSync: "webdavAutoSync",
} as const

export const OPTIONS_OVERVIEW_AUTOMATION_STATUS_LABELS = {
  ready: "ready",
  success: "success",
  partial: "partial",
  failed: "failed",
  skipped: "skipped",
  notRun: "not_run",
  running: "running",
  unknown: "unknown",
  unsupported: "unsupported",
  limited: "limited",
  disabled: "disabled",
} as const

export const OPTIONS_OVERVIEW_AUTOMATION_SUMMARY_ROW_IDS = {
  lastRun: "lastRun",
  nextRun: "nextRun",
  nextRetry: "nextRetry",
  interval: "interval",
  records: "records",
  unread: "unread",
  lastChecked: "lastChecked",
  concurrency: "concurrency",
  allowedModels: "allowedModels",
  strategy: "strategy",
  domains: "domains",
  success: "success",
  failed: "failed",
  unsupported: "unsupported",
  skipped: "skipped",
} as const

export const OPTIONS_OVERVIEW_AUTOMATION_ACTION_IDS = {
  openAnnouncements: "openAnnouncements",
  openAnnouncementSettings: "openAnnouncementSettings",
  openManagedSiteModelSync: "openManagedSiteModelSync",
  openImportExport: "openImportExport",
} as const

export const OPTIONS_OVERVIEW_AUTOMATION_SUMMARY_VALUE_TYPES = {
  text: "text",
  datetime: "datetime",
} as const

export const OPTIONS_OVERVIEW_AUTO_CHECKIN_ACTION_IDS = {
  openAutoCheckin: "openAutoCheckin",
  retryFailed: "retryFailed",
} as const

export const OPTIONS_OVERVIEW_AUTO_CHECKIN_PANEL_STATUSES = {
  ready: "ready",
  success: "success",
  partial: "partial",
  failed: "failed",
  skipped: "skipped",
  disabled: "disabled",
  notRun: "not_run",
} as const

export const OPTIONS_OVERVIEW_ACTION_CENTER_ITEM_IDS = {
  accountFoundation: "accountFoundation",
  credentialAssets: "credentialAssets",
  automation: "automation",
  dataHistory: "dataHistory",
  backupSync: "backupSync",
  managedSite: "managedSite",
} as const

export const OPTIONS_OVERVIEW_CONFIGURATION_SUB_ITEM_IDS = {
  accounts: "accounts",
  apiProfiles: "apiProfiles",
  apiKeys: "apiKeys",
  autoCheckin: "autoCheckin",
  siteAnnouncements: "siteAnnouncements",
  usageAnalytics: "usageAnalytics",
  balanceHistory: "balanceHistory",
  webdavManual: "webdavManual",
  webdavAutoSync: "webdavAutoSync",
  managedSiteChannels: "managedSiteChannels",
  managedSiteModelSync: "managedSiteModelSync",
} as const
export const OPTIONS_OVERVIEW_SEVERITIES = {
  Error: "error",
  Warning: "warning",
  Info: "info",
  Success: "success",
} as const
