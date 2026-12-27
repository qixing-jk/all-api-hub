import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import {
  buildControlDefinition,
  buildSectionDefinition,
  DEFAULT_BREADCRUMBS,
} from "~/features/OptionsSearch/registryHelpers"
import type { OptionsSearchItemDefinition } from "~/features/OptionsSearch/types"

const NOTIFICATIONS_TAB_ID = "notifications"

const NOTIFICATIONS_TAB_BREADCRUMBS = [
  ...DEFAULT_BREADCRUMBS,
  "settings:tabs.notifications",
]

const TASK_NOTIFICATION_SETUP_BREADCRUMBS = [
  ...NOTIFICATIONS_TAB_BREADCRUMBS,
  "settings:taskNotifications.groups.setup.title",
]

const TASK_NOTIFICATION_CHANNEL_BREADCRUMBS = [
  ...NOTIFICATIONS_TAB_BREADCRUMBS,
  "settings:taskNotifications.groups.channels.title",
]

const TELEGRAM_CHANNEL_BREADCRUMBS = [
  ...TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
  "settings:taskNotifications.channels.telegram.title",
]

const FEISHU_CHANNEL_BREADCRUMBS = [
  ...TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
  "settings:taskNotifications.channels.feishu.title",
]

const DINGTALK_CHANNEL_BREADCRUMBS = [
  ...TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
  "settings:taskNotifications.channels.dingtalk.title",
]

const WECOM_CHANNEL_BREADCRUMBS = [
  ...TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
  "settings:taskNotifications.channels.wecom.title",
]

const NTFY_CHANNEL_BREADCRUMBS = [
  ...TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
  "settings:taskNotifications.channels.ntfy.title",
]

const WEBHOOK_CHANNEL_BREADCRUMBS = [
  ...TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
  "settings:taskNotifications.channels.webhook.title",
]

const TASK_NOTIFICATION_TASK_BREADCRUMBS = [
  ...NOTIFICATIONS_TAB_BREADCRUMBS,
  "settings:taskNotifications.groups.tasks.title",
]

const TASK_NOTIFICATION_TASK_CONTROL_ORDER_START = 625

const TASK_NOTIFICATION_TASK_SEARCH_CONTROLS = [
  {
    searchId: "control:task-notifications-auto-checkin",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_AUTO_CHECKIN,
    labelKey: "settings:taskNotifications.tasks.autoCheckin",
    descriptionKey: "settings:taskNotifications.taskDescriptions.autoCheckin",
    keywords: ["notification", "auto checkin", "check-in"],
  },
  {
    searchId: "control:task-notifications-webdav-auto-sync",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_WEBDAV_AUTO_SYNC,
    labelKey: "settings:taskNotifications.tasks.webdavAutoSync",
    descriptionKey:
      "settings:taskNotifications.taskDescriptions.webdavAutoSync",
    keywords: ["notification", "webdav", "auto sync"],
  },
  {
    searchId: "control:task-notifications-managed-site-model-sync",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_MANAGED_SITE_MODEL_SYNC,
    labelKey: "settings:taskNotifications.tasks.managedSiteModelSync",
    descriptionKey:
      "settings:taskNotifications.taskDescriptions.managedSiteModelSync",
    keywords: ["notification", "model sync", "managed site"],
  },
  {
    searchId: "control:task-notifications-usage-history-sync",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_USAGE_HISTORY_SYNC,
    labelKey: "settings:taskNotifications.tasks.usageHistorySync",
    descriptionKey:
      "settings:taskNotifications.taskDescriptions.usageHistorySync",
    keywords: ["notification", "usage history", "sync"],
  },
  {
    searchId: "control:task-notifications-balance-history-capture",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_BALANCE_HISTORY_CAPTURE,
    labelKey: "settings:taskNotifications.tasks.balanceHistoryCapture",
    descriptionKey:
      "settings:taskNotifications.taskDescriptions.balanceHistoryCapture",
    keywords: ["notification", "balance history", "capture"],
  },
  {
    searchId: "control:task-notifications-credential-allowance",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CREDENTIAL_ALLOWANCE,
    labelKey: "settings:taskNotifications.tasks.credentialAllowance",
    descriptionKey:
      "settings:taskNotifications.taskDescriptions.credentialAllowance",
    keywords: [
      "notification",
      "credential",
      "allowance",
      "quota",
      "runway",
      "余量",
    ],
  },
  {
    searchId: "control:task-notifications-site-announcements",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_SITE_ANNOUNCEMENTS,
    labelKey: "settings:taskNotifications.siteAnnouncements.enable",
    descriptionKey: "settings:taskNotifications.siteAnnouncements.enableDesc",
    keywords: ["notification", "site announcement", "notice"],
  },
] as const

const TASK_NOTIFICATION_CREDENTIAL_SEARCH_CONTROLS = [
  {
    searchId: "control:task-notifications-telegram-bot-token",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_TELEGRAM_BOT_TOKEN,
    labelKey: "settings:taskNotifications.channels.telegram.botToken",
    breadcrumbsKeys: TELEGRAM_CHANNEL_BREADCRUMBS,
    keywords: ["notification", "telegram", "bot token"],
  },
  {
    searchId: "control:task-notifications-telegram-chat-id",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_TELEGRAM_CHAT_ID,
    labelKey: "settings:taskNotifications.channels.telegram.chatId",
    breadcrumbsKeys: TELEGRAM_CHANNEL_BREADCRUMBS,
    keywords: ["notification", "telegram", "chat id"],
  },
  {
    searchId: "control:task-notifications-feishu-webhook-key",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_FEISHU_WEBHOOK_KEY,
    labelKey: "settings:taskNotifications.channels.feishu.webhookKey",
    breadcrumbsKeys: FEISHU_CHANNEL_BREADCRUMBS,
    keywords: ["notification", "feishu", "lark", "webhook key"],
  },
  {
    searchId: "control:task-notifications-dingtalk-webhook-key",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_DINGTALK_WEBHOOK_KEY,
    labelKey: "settings:taskNotifications.channels.dingtalk.webhookKey",
    breadcrumbsKeys: DINGTALK_CHANNEL_BREADCRUMBS,
    keywords: ["notification", "dingtalk", "钉钉", "webhook key"],
  },
  {
    searchId: "control:task-notifications-dingtalk-secret",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_DINGTALK_SECRET,
    labelKey: "settings:taskNotifications.channels.dingtalk.secret",
    breadcrumbsKeys: DINGTALK_CHANNEL_BREADCRUMBS,
    keywords: ["notification", "dingtalk", "钉钉", "secret"],
  },
  {
    searchId: "control:task-notifications-wecom-webhook-key",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_WECOM_WEBHOOK_KEY,
    labelKey: "settings:taskNotifications.channels.wecom.webhookKey",
    breadcrumbsKeys: WECOM_CHANNEL_BREADCRUMBS,
    keywords: [
      "notification",
      "wecom",
      "wechat work",
      "企业微信",
      "webhook key",
    ],
  },
  {
    searchId: "control:task-notifications-ntfy-topic-url",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_NTFY_TOPIC_URL,
    labelKey: "settings:taskNotifications.channels.ntfy.topicUrl",
    breadcrumbsKeys: NTFY_CHANNEL_BREADCRUMBS,
    keywords: ["notification", "ntfy", "topic url", "push"],
  },
  {
    searchId: "control:task-notifications-ntfy-access-token",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_NTFY_ACCESS_TOKEN,
    labelKey: "settings:taskNotifications.channels.ntfy.accessToken",
    breadcrumbsKeys: NTFY_CHANNEL_BREADCRUMBS,
    keywords: ["notification", "ntfy", "access token"],
  },
  {
    searchId: "control:task-notifications-webhook-url",
    targetId: SETTINGS_ANCHORS.TASK_NOTIFICATIONS_WEBHOOK_URL,
    labelKey: "settings:taskNotifications.channels.webhook.url",
    breadcrumbsKeys: WEBHOOK_CHANNEL_BREADCRUMBS,
    keywords: ["notification", "webhook", "url", "http"],
  },
] as const

export const notificationsSearchSections: OptionsSearchItemDefinition[] = [
  buildSectionDefinition(
    "section:verification-reminders",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.SHIELD_TURNSTILE_ASSIST,
    "settings:refresh.shieldTurnstileAssistTitle",
    302,
    {
      descriptionKey: "settings:refresh.shieldTurnstileAssistDesc",
      keywords: ["turnstile", "notification", "login", "check-in", "captcha"],
      keywordKeys: [
        "common:actions.reset",
        "settings:refresh.shieldTurnstileAssistNotify",
        "settings:refresh.shieldTurnstileAssistPage",
        "settings:refresh.turnstileNotificationEnable",
        "settings:refresh.turnstileNotificationManage",
      ],
    },
  ),
  buildSectionDefinition(
    "section:task-notifications",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATIONS,
    "settings:taskNotifications.groups.setup.title",
    303,
    {
      keywordKeys: ["common:actions.reset"],
      descriptionKey: "settings:taskNotifications.groups.setup.description",
      keywords: ["notification", "scheduled task", "alarm"],
    },
  ),
  buildSectionDefinition(
    "section:task-notification-channels",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATION_CHANNELS,
    "settings:taskNotifications.groups.channels.title",
    304,
    {
      keywordKeys: ["common:actions.reset"],
      descriptionKey: "settings:taskNotifications.groups.channels.description",
      keywords: [
        "notification",
        "channel",
        "delivery",
        "telegram",
        "feishu",
        "lark",
        "dingtalk",
        "钉钉",
        "wecom",
        "企业微信",
        "ntfy",
        "webhook",
      ],
    },
  ),
  buildSectionDefinition(
    "section:task-notification-events",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATION_EVENTS,
    "settings:taskNotifications.groups.tasks.title",
    305,
    {
      keywordKeys: ["common:actions.reset"],
      descriptionKey: "settings:taskNotifications.groups.tasks.description",
      keywords: ["notification", "task", "scheduled task", "event"],
    },
  ),
]

export const notificationsSearchControls: OptionsSearchItemDefinition[] = [
  buildControlDefinition(
    "control:task-notifications-enabled",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATIONS_ENABLED,
    "settings:taskNotifications.enable",
    607,
    {
      descriptionKey: "settings:taskNotifications.enableDesc",
      breadcrumbsKeys: TASK_NOTIFICATION_SETUP_BREADCRUMBS,
      keywords: ["notification", "scheduled task", "background task"],
    },
  ),
  buildControlDefinition(
    "control:task-notifications-channel-browser",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_BROWSER,
    "settings:taskNotifications.channels.browser.title",
    608,
    {
      descriptionKey: "settings:taskNotifications.channels.browser.description",
      breadcrumbsKeys: TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
      keywords: ["notification", "browser", "system notification"],
    },
  ),
  buildControlDefinition(
    "control:task-notifications-permission",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATIONS_PERMISSION,
    "settings:taskNotifications.permission.title",
    609,
    {
      descriptionKey: "settings:taskNotifications.permission.description",
      breadcrumbsKeys: TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
      keywords: ["notification", "permission", "system notification"],
    },
  ),
  buildControlDefinition(
    "control:task-notifications-channel-telegram",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_TELEGRAM,
    "settings:taskNotifications.channels.telegram.title",
    610,
    {
      descriptionKey:
        "settings:taskNotifications.channels.telegram.description",
      breadcrumbsKeys: TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
      keywords: ["notification", "telegram", "bot"],
    },
  ),
  buildControlDefinition(
    "control:task-notifications-channel-feishu",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_FEISHU,
    "settings:taskNotifications.channels.feishu.title",
    611,
    {
      descriptionKey: "settings:taskNotifications.channels.feishu.description",
      breadcrumbsKeys: TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
      keywords: ["notification", "feishu", "lark", "bot"],
    },
  ),
  buildControlDefinition(
    "control:task-notifications-channel-dingtalk",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_DINGTALK,
    "settings:taskNotifications.channels.dingtalk.title",
    612,
    {
      descriptionKey:
        "settings:taskNotifications.channels.dingtalk.description",
      breadcrumbsKeys: TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
      keywords: ["notification", "dingtalk", "钉钉", "bot"],
    },
  ),
  buildControlDefinition(
    "control:task-notifications-channel-wecom",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WECOM,
    "settings:taskNotifications.channels.wecom.title",
    613,
    {
      descriptionKey: "settings:taskNotifications.channels.wecom.description",
      breadcrumbsKeys: TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
      keywords: ["notification", "wecom", "wechat work", "企业微信", "bot"],
    },
  ),
  buildControlDefinition(
    "control:task-notifications-channel-ntfy",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_NTFY,
    "settings:taskNotifications.channels.ntfy.title",
    614,
    {
      descriptionKey: "settings:taskNotifications.channels.ntfy.description",
      breadcrumbsKeys: TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
      keywords: ["notification", "ntfy", "push", "topic"],
    },
  ),
  buildControlDefinition(
    "control:task-notifications-channel-webhook",
    NOTIFICATIONS_TAB_ID,
    SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WEBHOOK,
    "settings:taskNotifications.channels.webhook.title",
    615,
    {
      descriptionKey: "settings:taskNotifications.channels.webhook.description",
      breadcrumbsKeys: TASK_NOTIFICATION_CHANNEL_BREADCRUMBS,
      keywords: ["notification", "webhook", "http"],
    },
  ),
  ...TASK_NOTIFICATION_CREDENTIAL_SEARCH_CONTROLS.map((definition, index) =>
    buildControlDefinition(
      definition.searchId,
      NOTIFICATIONS_TAB_ID,
      definition.targetId,
      definition.labelKey,
      616 + index,
      {
        breadcrumbsKeys: [...definition.breadcrumbsKeys],
        keywords: [...definition.keywords],
      },
    ),
  ),
  ...TASK_NOTIFICATION_TASK_SEARCH_CONTROLS.map((definition, index) =>
    buildControlDefinition(
      definition.searchId,
      NOTIFICATIONS_TAB_ID,
      definition.targetId,
      definition.labelKey,
      TASK_NOTIFICATION_TASK_CONTROL_ORDER_START + index,
      {
        descriptionKey: definition.descriptionKey,
        breadcrumbsKeys: TASK_NOTIFICATION_TASK_BREADCRUMBS,
        keywords: [...definition.keywords],
      },
    ),
  ),
]
