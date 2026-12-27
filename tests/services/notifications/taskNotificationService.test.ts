import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import * as headerTransport from "~/services/apiTransport/headerOverrides"
import {
  __resetTaskNotificationServiceForTesting,
  initializeTaskNotificationService,
  notifyTaskResult,
  resolveTaskNotificationTestMessage,
} from "~/services/notifications/taskNotificationService"
import {
  DEFAULT_TASK_NOTIFICATION_PREFERENCES,
  getTaskNotificationId,
  getTaskNotificationStatusFromCounts,
  parseTaskNotificationId,
  TASK_NOTIFICATION_CHANNELS,
  TASK_NOTIFICATION_STATUSES,
  TASK_NOTIFICATION_TASKS,
} from "~/types/taskNotifications"

const {
  clearNotificationMock,
  createNotificationMock,
  fetchMock,
  getPreferencesMock,
  getPreferencesStrictMock,
  hasNotificationsAPIMock,
  hasPermissionMock,
  onNotificationClickedMock,
  openOrFocusOptionsMenuItemMock,
} = vi.hoisted(() => ({
  clearNotificationMock: vi.fn(),
  createNotificationMock: vi.fn(),
  fetchMock: vi.fn(),
  getPreferencesMock: vi.fn(),
  getPreferencesStrictMock: vi.fn(),
  hasNotificationsAPIMock: vi.fn(),
  hasPermissionMock: vi.fn(),
  onNotificationClickedMock: vi.fn(),
  openOrFocusOptionsMenuItemMock: vi.fn(),
}))

vi.mock("~/services/preferences/userPreferences", () => ({
  userPreferences: {
    getPreferences: getPreferencesMock,
    getPreferencesStrict: getPreferencesStrictMock,
  },
}))

vi.mock("~/services/permissions/permissionManager", () => ({
  OPTIONAL_PERMISSION_IDS: {
    Notifications: "notifications",
  },
  hasPermission: hasPermissionMock,
}))

vi.mock("~/utils/browser/notifications", () => ({
  clearNotification: clearNotificationMock,
  createNotification: createNotificationMock,
  hasNotificationsAPI: hasNotificationsAPIMock,
  onNotificationClicked: onNotificationClickedMock,
}))

vi.mock("~/utils/navigation/optionsPage", () => ({
  openOrFocusOptionsMenuItem: openOrFocusOptionsMenuItemMock,
}))

const translationCalls: Array<{
  key: string
  options?: Record<string, unknown>
}> = []

vi.mock("~/utils/i18n/core", () => ({
  t: vi.fn((key: string, options?: Record<string, unknown>) => {
    translationCalls.push({ key, options })
    if (key.endsWith(".countsWithAutoCheckinCategories")) {
      return `total ${options?.total} success ${options?.success} already checked ${options?.alreadyChecked} failed ${options?.failed} pending ${options?.uncertain} skipped ${options?.skipped}`
    }

    if (key.endsWith(".counts")) {
      return `total ${options?.total} success ${options?.success} failed ${options?.failed} skipped ${options?.skipped}`
    }

    if (typeof options?.task === "string") {
      return `${key}:${options.task}`
    }

    if (key === "settings:taskNotifications.channels.telegram.title") {
      return "Telegram Bot"
    }

    if (key === "settings:taskNotifications.channels.feishu.title") {
      return "Feishu Bot"
    }

    if (key === "settings:taskNotifications.channels.dingtalk.title") {
      return "DingTalk Bot"
    }

    if (key === "settings:taskNotifications.channels.wecom.title") {
      return "WeCom Bot"
    }

    if (key === "settings:taskNotifications.channels.ntfy.title") {
      return "ntfy"
    }

    if (key === "settings:taskNotifications.channels.webhook.title") {
      return "Generic webhook"
    }

    if (key === "settings:taskNotifications.test.httpErrorWithDetail") {
      return `${options?.label} returned HTTP ${options?.status}: ${options?.detail}`
    }

    if (key === "settings:taskNotifications.test.httpError") {
      return `${options?.label} returned HTTP ${options?.status}`
    }

    return key
  }),
}))

describe("taskNotificationService", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    translationCalls.length = 0
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("browser", {
      runtime: {
        getURL: (path: string) => `moz-extension://test/${path}`,
      },
    })
    __resetTaskNotificationServiceForTesting()
    getPreferencesMock.mockResolvedValue({
      taskNotifications: DEFAULT_TASK_NOTIFICATION_PREFERENCES,
    })
    getPreferencesStrictMock
      .mockReset()
      .mockImplementation(() => getPreferencesMock())
    hasNotificationsAPIMock.mockReturnValue(true)
    hasPermissionMock.mockResolvedValue(true)
    createNotificationMock.mockResolvedValue(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.AutoCheckin),
    )
    clearNotificationMock.mockResolvedValue(true)
    onNotificationClickedMock.mockReturnValue(vi.fn())
    openOrFocusOptionsMenuItemMock.mockResolvedValue(undefined)
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        code: 0,
        data: {},
        msg: "success",
      }),
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("skips notifications when the global switch is disabled", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        enabled: false,
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(false)

    expect(createNotificationMock).not.toHaveBeenCalled()
  })

  it("skips only the disabled task switch", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        tasks: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.tasks,
          webdavAutoSync: false,
        },
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.WebdavAutoSync,
        status: TASK_NOTIFICATION_STATUSES.Failure,
      }),
    ).resolves.toBe(false)

    expect(createNotificationMock).not.toHaveBeenCalled()
  })

  it("uses the default task switch when stored task preferences omit a task", async () => {
    const {
      [TASK_NOTIFICATION_TASKS.AutoCheckin]: _autoCheckin,
      ...legacyTasks
    } = DEFAULT_TASK_NOTIFICATION_PREFERENCES.tasks
    void _autoCheckin
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        tasks:
          legacyTasks as typeof DEFAULT_TASK_NOTIFICATION_PREFERENCES.tasks,
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).toHaveBeenCalledWith(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.AutoCheckin),
      expect.objectContaining({
        title:
          "settings:taskNotifications.notification.title.success:settings:taskNotifications.tasks.autoCheckin",
      }),
    )
  })

  it("skips cleanly when permission is not granted", async () => {
    hasPermissionMock.mockResolvedValueOnce(false)

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(false)

    expect(hasPermissionMock).toHaveBeenCalledWith("notifications")
    expect(createNotificationMock).not.toHaveBeenCalled()
  })

  it("does not throw when the notifications API is unavailable", async () => {
    hasNotificationsAPIMock.mockReturnValueOnce(false)

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(false)

    expect(hasPermissionMock).not.toHaveBeenCalled()
    expect(createNotificationMock).not.toHaveBeenCalled()
  })

  it("returns false without throwing when notification creation fails", async () => {
    createNotificationMock.mockResolvedValueOnce(null)

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Failure,
      }),
    ).resolves.toBe(false)
  })

  it("creates localized task result notifications with stable task IDs", async () => {
    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.PartialSuccess,
        counts: {
          total: 4,
          success: 1,
          alreadyChecked: 1,
          failed: 1,
          uncertain: 1,
        },
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).toHaveBeenCalledWith(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.AutoCheckin),
      expect.objectContaining({
        type: "basic",
        iconUrl: "moz-extension://test/icons/128.png",
        isClickable: true,
        title:
          "settings:taskNotifications.notification.title.partialSuccess:settings:taskNotifications.tasks.autoCheckin",
        message:
          "settings:taskNotifications.notification.body.partialSuccess:settings:taskNotifications.tasks.autoCheckin total 4 success 1 already checked 1 failed 1 pending 1 skipped 0",
      }),
    )
  })

  it("preserves all-skipped model-sync content and counts in browser and webhook delivery", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Webhook]: {
            enabled: true,
            url: "https://hooks.example.com/model-sync?skipped={skipped}",
          },
        },
      },
    })
    const payload = {
      task: TASK_NOTIFICATION_TASKS.ManagedSiteModelSync,
      status: TASK_NOTIFICATION_STATUSES.Success,
      counts: { total: 3, success: 0, failed: 0, skipped: 3 },
      title: "Model sync: all channels skipped",
      message: "No models were fetched or updated.",
    }
    await expect(notifyTaskResult(payload)).resolves.toBe(true)
    const expectedContent = {
      title: payload.title,
      message: `${payload.message} total 3 success 0 failed 0 skipped 3`,
    }
    expect(createNotificationMock).toHaveBeenCalledWith(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.ManagedSiteModelSync),
      expect.objectContaining(expectedContent),
    )
    expect(fetchMock).toHaveBeenCalledWith(
      "https://hooks.example.com/model-sync?skipped=3",
      expect.objectContaining({
        body: JSON.stringify({
          source: "all-api-hub",
          ...expectedContent,
          task: payload.task,
          status: payload.status,
          counts: payload.counts,
        }),
      }),
    )
  })

  it("omits counts text when no finite counts are provided", async () => {
    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
        counts: {
          total: Number.NaN,
          success: Number.POSITIVE_INFINITY,
        },
      }),
    ).resolves.toBe(true)

    expect(
      translationCalls.some(
        ({ key }) => key === "settings:taskNotifications.notification.counts",
      ),
    ).toBe(false)
    expect(createNotificationMock).toHaveBeenCalledWith(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.AutoCheckin),
      expect.objectContaining({
        message:
          "settings:taskNotifications.notification.body.success:settings:taskNotifications.tasks.autoCheckin",
      }),
    )
  })

  it("falls back to the localized body when the custom message is blank", async () => {
    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
        message: "   ",
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).toHaveBeenCalledWith(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.AutoCheckin),
      expect.objectContaining({
        message:
          "settings:taskNotifications.notification.body.success:settings:taskNotifications.tasks.autoCheckin",
      }),
    )
  })

  it("uses a custom localized title when provided", async () => {
    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.SiteAnnouncements,
        status: TASK_NOTIFICATION_STATUSES.Success,
        title: "Example has new announcements",
        message: "Hello",
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).toHaveBeenCalledWith(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.SiteAnnouncements),
      expect.objectContaining({
        title: "Example has new announcements",
        message: "Hello",
      }),
    )
  })

  it("uses default task switch values when stored preferences predate newer task keys", async () => {
    const { siteAnnouncements: _siteAnnouncements, ...legacyTasks } =
      DEFAULT_TASK_NOTIFICATION_PREFERENCES.tasks

    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        enabled: true,
        tasks: legacyTasks,
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.SiteAnnouncements,
        status: TASK_NOTIFICATION_STATUSES.Success,
        title: "Example has new announcements",
        message: "Hello",
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).toHaveBeenCalledWith(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.SiteAnnouncements),
      expect.objectContaining({
        title: "Example has new announcements",
      }),
    )
  })

  it("sends Telegram notifications when browser notification permission is missing", async () => {
    hasPermissionMock.mockResolvedValueOnce(false)
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Telegram]: {
            enabled: true,
            botToken: "123456:telegram-token",
            chatId: "-1001234567890",
          },
        },
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.telegram.org/bot123456%3Atelegram-token/sendMessage",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("-1001234567890"),
      }),
    )
  })

  it("posts generic webhook notifications with task metadata", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Webhook]: {
            enabled: true,
            url: "https://hooks.example.com/all-api-hub",
          },
        },
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.WebdavAutoSync,
        status: TASK_NOTIFICATION_STATUSES.Failure,
        counts: {
          total: 2,
          success: 1,
          failed: 1,
        },
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://hooks.example.com/all-api-hub",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: expect.stringContaining('"task":"webdavAutoSync"'),
      }),
    )
  })

  it("renders generic webhook URL templates for Bark-style endpoints", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Webhook]: {
            enabled: true,
            url: "https://api.day.app/device-key/{title}/{message}?group={task}&status={status}&total={total}&success={success}&failed={failed}&skipped={skipped}",
          },
        },
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.WebdavAutoSync,
        status: TASK_NOTIFICATION_STATUSES.PartialSuccess,
        counts: {
          total: 4,
          success: 2,
          failed: 1,
        },
        title: "All API Hub 测试通知",
        message: "同步完成 2/4",
      }),
    ).resolves.toBe(true)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.day.app/device-key/All%20API%20Hub%20%E6%B5%8B%E8%AF%95%E9%80%9A%E7%9F%A5/%E5%90%8C%E6%AD%A5%E5%AE%8C%E6%88%90%202%2F4%20total%204%20success%202%20failed%201%20skipped%200?group=webdavAutoSync&status=partial_success&total=4&success=2&failed=1&skipped=",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining('"status":"partial_success"'),
      }),
    )
  })

  it("renders URL-encoded generic webhook placeholders", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Webhook]: {
            enabled: true,
            url: "https://api.day.app/device-key/%7Btitle%7D/%7Bmessage%7D%20and%20%7Bstatus%7D",
          },
        },
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
        title: "All API Hub test",
        message: "Webhook template",
      }),
    ).resolves.toBe(true)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.day.app/device-key/All%20API%20Hub%20test/Webhook%20template%20and%20success",
      expect.objectContaining({
        method: "POST",
      }),
    )
  })

  it("sends Feishu custom bot notifications", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey: "feishu-webhook-key",
          },
        },
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://open.feishu.cn/open-apis/bot/v2/hook/feishu-webhook-key",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: expect.stringContaining('"msg_type":"text"'),
      }),
    )
  })

  it("uses the full Feishu webhook URL when one is configured", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey:
              "https://open.feishu.cn/open-apis/bot/v2/hook/full-feishu-webhook-key",
          },
        },
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://open.feishu.cn/open-apis/bot/v2/hook/full-feishu-webhook-key",
      expect.objectContaining({
        method: "POST",
      }),
    )
  })

  it("uses configured HTTP Feishu webhook URLs as-is", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey:
              "http://open.feishu.test/open-apis/bot/v2/hook/local-feishu-webhook-key",
          },
        },
      },
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    expect(fetchMock).toHaveBeenCalledWith(
      "http://open.feishu.test/open-apis/bot/v2/hook/local-feishu-webhook-key",
      expect.objectContaining({
        method: "POST",
      }),
    )
  })

  it("sends DingTalk custom bot notifications", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
            enabled: true,
            webhookKey: "dingtalk-access-token",
            secret: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        errcode: 0,
        errmsg: "ok",
      }),
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://oapi.dingtalk.com/robot/send?access_token=dingtalk-access-token",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json;charset=utf-8",
        },
        body: JSON.stringify({
          msgtype: "text",
          text: {
            content:
              "settings:taskNotifications.notification.title.success:settings:taskNotifications.tasks.autoCheckin\nsettings:taskNotifications.notification.body.success:settings:taskNotifications.tasks.autoCheckin",
          },
          at: {
            isAtAll: false,
          },
        }),
      }),
    )
  })

  it("adds DingTalk signature parameters when a signing secret is configured", async () => {
    const timestamp = "1710000000000"
    const secret = "SECtestsecret"
    vi.spyOn(Date, "now").mockReturnValue(Number(timestamp))
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
            enabled: true,
            webhookKey:
              "https://oapi.dingtalk.com/robot/send?access_token=full-dingtalk-access-token",
            secret,
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        errcode: 0,
        errmsg: "ok",
      }),
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit]
    const parsedUrl = new URL(url)
    expect(parsedUrl.origin + parsedUrl.pathname).toBe(
      "https://oapi.dingtalk.com/robot/send",
    )
    expect(parsedUrl.searchParams.get("access_token")).toBe(
      "full-dingtalk-access-token",
    )
    expect(parsedUrl.searchParams.get("timestamp")).toBe(timestamp)
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    )
    const signature = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(`${timestamp}\n${secret}`),
    )
    const expectedSign = btoa(String.fromCharCode(...new Uint8Array(signature)))
    expect(parsedUrl.searchParams.get("sign")).toBe(expectedSign)
  })

  it("sends WeCom group bot notifications", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Wecom]: {
            enabled: true,
            webhookKey: "wecom-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        errcode: 0,
        errmsg: "ok",
      }),
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=wecom-webhook-key",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: expect.stringContaining('"msgtype":"text"'),
      }),
    )
  })

  it("uses the full WeCom webhook URL when one is configured", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Wecom]: {
            enabled: true,
            webhookKey:
              "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=full-wecom-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        errcode: 0,
        errmsg: "ok",
      }),
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=full-wecom-webhook-key",
      expect.objectContaining({
        method: "POST",
      }),
    )
  })

  it("sends ntfy notifications to a full topic URL", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
            enabled: true,
            topicUrl: "https://ntfy.example.com/all-api-hub",
            accessToken: "ntfy-token",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://ntfy.example.com/all-api-hub",
      expect.objectContaining({
        method: "POST",
        headers: {
          Title:
            "settings:taskNotifications.notification.title.success:settings:taskNotifications.tasks.autoCheckin",
          Priority: "default",
          Tags: "bell",
          Authorization: "Bearer ntfy-token",
        },
        body: expect.stringContaining(
          "settings:taskNotifications.notification.body.success",
        ),
      }),
    )
  })

  it("sends ntfy notifications to an ntfy.sh topic name", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
            enabled: true,
            topicUrl: "all-api-hub-topic",
            accessToken: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(true)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://ntfy.sh/all-api-hub-topic",
      expect.objectContaining({
        headers: {
          Title:
            "settings:taskNotifications.notification.title.success:settings:taskNotifications.tasks.autoCheckin",
          Priority: "default",
          Tags: "bell",
        },
      }),
    )
  })

  it("RFC 2047 encodes non-ASCII ntfy title headers for browser fetch", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
            enabled: true,
            topicUrl: "https://ntfy.sh/all-api-hub-topic",
            accessToken: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
        title: "自动签到完成",
        message: "测试内容",
      }),
    ).resolves.toBe(true)

    expect(fetchMock).toHaveBeenCalledWith(
      "https://ntfy.sh/all-api-hub-topic",
      expect.objectContaining({
        headers: expect.objectContaining({
          Title: "=?UTF-8?B?6Ieq5Yqo562+5Yiw5a6M5oiQ?=",
        }),
        body: "测试内容",
      }),
    )
  })

  it("returns false when webhook delivery responds with non-OK", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Browser]: {
            enabled: false,
          },
          [TASK_NOTIFICATION_CHANNELS.Webhook]: {
            enabled: true,
            url: "https://hooks.example.com/all-api-hub",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      headers: {
        get: () => "text/plain",
      },
      text: async () => "internal error",
    })

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.WebdavAutoSync,
        status: TASK_NOTIFICATION_STATUSES.Failure,
      }),
    ).resolves.toBe(false)

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://hooks.example.com/all-api-hub",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining('"status":"failure"'),
      }),
    )
  })

  it("returns false when loading preferences throws", async () => {
    getPreferencesMock.mockRejectedValueOnce(new Error("prefs failed"))

    await expect(
      notifyTaskResult({
        task: TASK_NOTIFICATION_TASKS.AutoCheckin,
        status: TASK_NOTIFICATION_STATUSES.Success,
      }),
    ).resolves.toBe(false)

    expect(createNotificationMock).not.toHaveBeenCalled()
  })

  it("opens the mapped settings page when a task notification is clicked", async () => {
    onNotificationClickedMock.mockReturnValueOnce(vi.fn())

    initializeTaskNotificationService()
    const handler = onNotificationClickedMock.mock.calls[0]?.[0] as
      ((notificationId: string) => void | Promise<void>) | undefined
    if (!handler) {
      throw new Error("Expected notification click handler to be registered")
    }

    await handler(getTaskNotificationId(TASK_NOTIFICATION_TASKS.WebdavAutoSync))

    expect(openOrFocusOptionsMenuItemMock).toHaveBeenCalledWith(
      MENU_ITEM_IDS.BASIC,
      { tab: "dataBackup", anchor: "webdav-auto-sync" },
    )
    expect(clearNotificationMock).toHaveBeenCalledWith(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.WebdavAutoSync),
    )
  })

  it("opens the site announcements page when a site announcement task notification is clicked", async () => {
    initializeTaskNotificationService()
    const handler = onNotificationClickedMock.mock.calls[0]?.[0] as
      ((notificationId: string) => void | Promise<void>) | undefined
    if (!handler) {
      throw new Error("Expected notification click handler to be registered")
    }

    await handler(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.SiteAnnouncements),
    )

    expect(openOrFocusOptionsMenuItemMock).toHaveBeenCalledWith(
      MENU_ITEM_IDS.SITE_ANNOUNCEMENTS,
      undefined,
    )
    expect(clearNotificationMock).toHaveBeenCalledWith(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.SiteAnnouncements),
    )
  })

  it("handles test notification runtime messages", async () => {
    const response = await resolveTaskNotificationTestMessage({})

    expect(createNotificationMock).toHaveBeenCalledWith(
      getTaskNotificationId(TASK_NOTIFICATION_TASKS.AutoCheckin),
      expect.objectContaining({
        title: "settings:taskNotifications.test.title",
        message: "settings:taskNotifications.test.message",
      }),
    )
    expect(response).toEqual({ success: true, data: undefined })
  })

  it("does not require the auto-check-in task switch for test notification runtime messages", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        tasks: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.tasks,
          [TASK_NOTIFICATION_TASKS.AutoCheckin]: false,
        },
      },
    })

    const response = await resolveTaskNotificationTestMessage({})

    expect(createNotificationMock).toHaveBeenCalled()
    expect(response).toEqual({ success: true, data: undefined })
  })

  it("handles channel-specific test notification runtime messages", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Telegram]: {
            enabled: true,
            botToken: "telegram-token",
            chatId: "123456789",
          },
        },
      },
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Telegram,
    })

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.telegram.org/bottelegram-token/sendMessage",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("123456789"),
      }),
    )
    expect(response).toEqual({ success: true, data: undefined })
  })

  it("handles Feishu channel-specific test notification runtime messages", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey: "feishu-webhook-key",
          },
        },
      },
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Feishu,
    })

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://open.feishu.cn/open-apis/bot/v2/hook/feishu-webhook-key",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("settings:taskNotifications.test.title"),
      }),
    )
    expect(response).toEqual({ success: true, data: undefined })
  })

  it("handles DingTalk channel-specific test notification runtime messages", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
            enabled: true,
            webhookKey: "dingtalk-access-token",
            secret: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        errcode: 0,
        errmsg: "ok",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Dingtalk,
    })

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://oapi.dingtalk.com/robot/send?access_token=dingtalk-access-token",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("settings:taskNotifications.test.title"),
      }),
    )
    expect(response).toEqual({ success: true, data: undefined })
  })

  it("handles WeCom channel-specific test notification runtime messages", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Wecom]: {
            enabled: true,
            webhookKey: "wecom-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        errcode: 0,
        errmsg: "ok",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Wecom,
    })

    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=wecom-webhook-key",
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining("settings:taskNotifications.test.title"),
      }),
    )
    expect(response).toEqual({ success: true, data: undefined })
  })

  it("returns Telegram API response descriptions for channel-specific tests", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Telegram]: {
            enabled: true,
            botToken: "telegram-token",
            chatId: "telegram-bot",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        ok: false,
        error_code: 403,
        description: "Forbidden: the bot can't send messages to the bot",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Telegram,
    })

    expect(response).toEqual({
      success: false,
      error:
        "Telegram Bot returned HTTP 403: Forbidden: the bot can't send messages to the bot",
    })
  })

  it("returns webhook response text for channel-specific tests", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Webhook]: {
            enabled: true,
            url: "https://hooks.example.com/all-api-hub",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 502,
      headers: {
        get: () => "text/plain",
      },
      text: async () => "bad gateway",
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Webhook,
    })

    expect(response).toEqual({
      success: false,
      error: "Generic webhook returned HTTP 502: bad gateway",
    })
  })

  it("returns Feishu response details for channel-specific tests", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey: "feishu-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        code: 9499,
        msg: "Bad Request",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Feishu,
    })

    expect(response).toEqual({
      success: false,
      error: "Feishu Bot returned HTTP 400: Bad Request",
    })
  })

  it("treats Feishu business error responses as channel-specific test failures", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey: "invalid-feishu-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        code: 19001,
        data: {},
        msg: "param invalid: incoming webhook access token invalid",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Feishu,
    })

    expect(response).toEqual({
      success: false,
      error:
        "Feishu Bot returned HTTP 200: param invalid: incoming webhook access token invalid",
    })
  })

  it("treats WeCom business error responses as channel-specific test failures", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Wecom]: {
            enabled: true,
            webhookKey: "invalid-wecom-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        errcode: 93000,
        errmsg: "invalid webhook url",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Wecom,
    })

    expect(response).toEqual({
      success: false,
      error: "WeCom Bot returned HTTP 200: invalid webhook url",
    })
  })

  it("falls back to an HTTP status when WeCom error response JSON cannot be read", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Wecom]: {
            enabled: true,
            webhookKey: "wecom-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      headers: {
        get: () => "application/json",
      },
      json: async () => {
        throw new Error("invalid json")
      },
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Wecom,
    })

    expect(response).toEqual({
      success: false,
      error: "WeCom Bot returned HTTP 500",
    })
  })

  it("treats DingTalk business error responses as channel-specific test failures", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
            enabled: true,
            webhookKey: "invalid-dingtalk-access-token",
            secret: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        errcode: 310000,
        errmsg: "keywords not in content",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Dingtalk,
    })

    expect(response).toEqual({
      success: false,
      error: "DingTalk Bot returned HTTP 200: keywords not in content",
    })
  })

  it("surfaces DingTalk msgtype validation failures from channel-specific tests", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
            enabled: true,
            webhookKey: "dingtalk-access-token",
            secret: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        errcode: 300001,
        errmsg: "msgtype  is null",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Dingtalk,
    })

    expect(fetchMock).toHaveBeenCalledWith(
      "https://oapi.dingtalk.com/robot/send?access_token=dingtalk-access-token",
      expect.objectContaining({
        body: expect.stringContaining('"msgtype":"text"'),
      }),
    )
    expect(response).toEqual({
      success: false,
      error: "DingTalk Bot returned HTTP 200: msgtype  is null",
    })
  })

  it("accepts DingTalk success responses with errcode returned as a string", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
            enabled: true,
            webhookKey: "dingtalk-access-token",
            secret: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        errcode: "0",
        errmsg: "ok",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Dingtalk,
    })

    expect(response).toEqual({ success: true, data: undefined })
  })

  it("treats unparseable DingTalk errcode values as channel-specific failures", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
            enabled: true,
            webhookKey: "dingtalk-access-token",
            secret: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        errcode: "not-a-number",
        errmsg: "",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Dingtalk,
    })

    expect(response).toEqual({
      success: false,
      error: "DingTalk Bot returned HTTP 200",
    })
  })

  it("treats DingTalk responses without errcode as channel-specific failures", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
            enabled: true,
            webhookKey: "dingtalk-access-token",
            secret: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        errmsg: "missing errcode",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Dingtalk,
    })

    expect(response).toEqual({
      success: false,
      error: "DingTalk Bot returned HTTP 200: missing errcode",
    })
  })

  it("falls back to an HTTP status when DingTalk error response JSON cannot be read", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
            enabled: true,
            webhookKey: "dingtalk-access-token",
            secret: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      headers: {
        get: () => "application/json",
      },
      json: async () => {
        throw new Error("invalid json")
      },
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Dingtalk,
    })

    expect(response).toEqual({
      success: false,
      error: "DingTalk Bot returned HTTP 400",
    })
  })

  it("accepts Feishu success responses with StatusCode and code set to zero", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey: "feishu-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        StatusCode: 0,
        StatusMessage: "success",
        code: 0,
        data: {},
        msg: "success",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Feishu,
    })

    expect(response).toEqual({ success: true, data: undefined })
  })

  it("uses legacy Feishu StatusMessage details when msg is unavailable", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey: "feishu-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        StatusCode: 9499,
        StatusMessage: "legacy bad request",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Feishu,
    })

    expect(response).toEqual({
      success: false,
      error: "Feishu Bot returned HTTP 400: legacy bad request",
    })
  })

  it("falls back to an HTTP status when Feishu response JSON cannot be read", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey: "feishu-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: () => "application/json",
      },
      json: async () => {
        throw new Error("invalid json")
      },
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Feishu,
    })

    expect(response).toEqual({
      success: false,
      error: "Feishu Bot returned HTTP 200",
    })
  })

  it("prioritizes Feishu code over legacy StatusCode when judging business success", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey: "invalid-feishu-webhook-key",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        StatusCode: 0,
        StatusMessage: "success",
        code: 19001,
        data: {},
        msg: "param invalid: incoming webhook access token invalid",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Feishu,
    })

    expect(response).toEqual({
      success: false,
      error:
        "Feishu Bot returned HTTP 200: param invalid: incoming webhook access token invalid",
    })
  })

  it("falls back to an HTTP status when JSON response details are blank", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Telegram]: {
            enabled: true,
            botToken: "telegram-token",
            chatId: "telegram-bot",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        description: "   ",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Telegram,
    })

    expect(response).toEqual({
      success: false,
      error: "Telegram Bot returned HTTP 429",
    })
  })

  it("falls back to a localized HTTP status when response details cannot be read", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Telegram]: {
            enabled: true,
            botToken: "telegram-token",
            chatId: "telegram-bot",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 429,
      headers: {
        get: () => "application/json",
      },
      json: async () => {
        throw new Error("invalid json")
      },
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Telegram,
    })

    expect(response).toEqual({
      success: false,
      error: "Telegram Bot returned HTTP 429",
    })
  })

  it("returns ntfy response details for channel-specific tests", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
            enabled: true,
            topicUrl: "https://ntfy.example.com/private-topic",
            accessToken: "invalid-token",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      headers: {
        get: () => "application/json",
      },
      json: async () => ({
        error: "unauthorized",
      }),
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Ntfy,
    })

    expect(response).toEqual({
      success: false,
      error: "ntfy returned HTTP 401: unauthorized",
    })
  })

  it("normalizes ntfy host and topic inputs without an explicit scheme", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
            enabled: true,
            topicUrl: "ntfy.example.com/all-api-hub-topic",
            accessToken: "",
          },
        },
      },
    })
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Ntfy,
    })

    expect(fetchMock).toHaveBeenCalledWith(
      "https://ntfy.example.com/all-api-hub-topic",
      expect.objectContaining({
        method: "POST",
      }),
    )
    expect(response).toEqual({ success: true, data: undefined })
  })

  it("rejects ntfy server URLs without a topic path", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
            enabled: true,
            topicUrl: "https://ntfy.example.com/",
            accessToken: "",
          },
        },
      },
    })

    const response = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Ntfy,
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(response).toEqual({
      success: false,
      error: "settings:taskNotifications.test.ntfyInvalidUrl",
    })
  })

  it("reports disabled or unavailable channel-specific test notifications", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Webhook]: {
            enabled: false,
            url: "https://hooks.example.com/all-api-hub",
          },
        },
      },
    })

    const disabledChannelResponse = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Webhook,
    })

    expect(disabledChannelResponse).toEqual({
      success: false,
      error: "settings:taskNotifications.test.channelDisabled",
    })

    hasNotificationsAPIMock.mockReturnValueOnce(false)

    const unavailableBrowserResponse = await resolveTaskNotificationTestMessage(
      { channel: TASK_NOTIFICATION_CHANNELS.Browser },
    )

    expect(unavailableBrowserResponse).toEqual({
      success: false,
      error: "settings:taskNotifications.test.browserFailed",
    })
  })

  it("validates missing and invalid third-party channel configuration", async () => {
    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Telegram]: {
            enabled: true,
            botToken: "",
            chatId: "telegram-bot",
          },
        },
      },
    })

    const missingTelegramResponse = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Telegram,
    })

    expect(missingTelegramResponse).toEqual({
      success: false,
      error: "settings:taskNotifications.test.telegramMissingConfig",
    })

    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Webhook]: {
            enabled: true,
            url: "",
          },
        },
      },
    })

    const missingWebhookResponse = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Webhook,
    })

    expect(missingWebhookResponse).toEqual({
      success: false,
      error: "settings:taskNotifications.test.webhookMissingConfig",
    })

    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Feishu]: {
            enabled: true,
            webhookKey: "",
          },
        },
      },
    })

    const missingFeishuResponse = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Feishu,
    })

    expect(missingFeishuResponse).toEqual({
      success: false,
      error: "settings:taskNotifications.test.feishuMissingConfig",
    })

    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
            enabled: true,
            webhookKey: "",
            secret: "",
          },
        },
      },
    })

    const missingDingtalkResponse = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Dingtalk,
    })

    expect(missingDingtalkResponse).toEqual({
      success: false,
      error: "settings:taskNotifications.test.dingtalkMissingConfig",
    })

    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Wecom]: {
            enabled: true,
            webhookKey: "",
          },
        },
      },
    })

    const missingWecomResponse = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Wecom,
    })

    expect(missingWecomResponse).toEqual({
      success: false,
      error: "settings:taskNotifications.test.wecomMissingConfig",
    })

    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
            enabled: true,
            topicUrl: "",
            accessToken: "",
          },
        },
      },
    })

    const missingNtfyResponse = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Ntfy,
    })

    expect(missingNtfyResponse).toEqual({
      success: false,
      error: "settings:taskNotifications.test.ntfyMissingConfig",
    })

    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
            enabled: true,
            topicUrl: "ftp://ntfy.example.com/all-api-hub",
            accessToken: "",
          },
        },
      },
    })

    const invalidNtfyResponse = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Ntfy,
    })

    expect(invalidNtfyResponse).toEqual({
      success: false,
      error: "settings:taskNotifications.test.ntfyInvalidUrl",
    })

    getPreferencesMock.mockResolvedValueOnce({
      taskNotifications: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        channels: {
          ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
          [TASK_NOTIFICATION_CHANNELS.Webhook]: {
            enabled: true,
            url: "ftp://hooks.example.com/all-api-hub",
          },
        },
      },
    })

    const invalidWebhookResponse = await resolveTaskNotificationTestMessage({
      channel: TASK_NOTIFICATION_CHANNELS.Webhook,
    })

    expect(invalidWebhookResponse).toEqual({
      success: false,
      error: "settings:taskNotifications.test.webhookInvalidUrl",
    })
  })

  it("ignores invalid notification ids when handling clicks", async () => {
    onNotificationClickedMock.mockReturnValueOnce(undefined)
    initializeTaskNotificationService()
    const handler = onNotificationClickedMock.mock.calls[0]?.[0] as
      ((notificationId: string) => void | Promise<void>) | undefined

    if (!handler) {
      throw new Error("Expected notification click handler to be registered")
    }

    await handler("all-api-hub:task:unknown")

    expect(openOrFocusOptionsMenuItemMock).not.toHaveBeenCalled()
    expect(clearNotificationMock).not.toHaveBeenCalled()
  })

  it("swallows notification click handler failures", async () => {
    openOrFocusOptionsMenuItemMock.mockRejectedValueOnce(
      new Error("open failed"),
    )

    initializeTaskNotificationService()
    const handler = onNotificationClickedMock.mock.calls[0]?.[0] as
      ((notificationId: string) => void | Promise<void>) | undefined

    if (!handler) {
      throw new Error("Expected notification click handler to be registered")
    }

    await handler(getTaskNotificationId(TASK_NOTIFICATION_TASKS.AutoCheckin))
    await Promise.resolve()

    expect(clearNotificationMock).not.toHaveBeenCalled()
  })

  it("does not register the click listener twice", () => {
    initializeTaskNotificationService()
    initializeTaskNotificationService()

    expect(onNotificationClickedMock).toHaveBeenCalledTimes(1)
  })

  it("parses only valid notification ids and derives failure status", () => {
    expect(parseTaskNotificationId("all-api-hub:task:unknown")).toBeNull()
    expect(parseTaskNotificationId("wrong-prefix:autoCheckin")).toBeNull()
    expect(
      getTaskNotificationStatusFromCounts({
        successCount: 0,
        failedCount: 2,
      }),
    ).toBe(TASK_NOTIFICATION_STATUSES.Failure)
  })
  const credentialAlert = {
    task: TASK_NOTIFICATION_TASKS.CredentialAllowance,
    status: TASK_NOTIFICATION_STATUSES.Success,
    title: "Work credential",
    message: "Low quota",
  } as const

  it.each([true, false])(
    "checks the first credential destination after loading preferences (browser %s)",
    async (browser) => {
      const prefs = structuredClone(DEFAULT_TASK_NOTIFICATION_PREFERENCES)
      prefs.channels.browser.enabled = browser
      prefs.channels.webhook = {
        enabled: true,
        url: "https://hooks.example.com/first",
      }
      let current = true
      getPreferencesMock.mockImplementation(async () => {
        current = false
        return { taskNotifications: prefs }
      })
      expect(
        await notifyTaskResult(credentialAlert, {
          isCurrent: async () => current,
        }),
      ).toBe(false)
      expect(createNotificationMock).not.toHaveBeenCalled()
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it.each(["disable", "unrelated", "repeated"])(
    "rechecks settings changes during credential delivery (%s)",
    async (change) => {
      const prefs = structuredClone(DEFAULT_TASK_NOTIFICATION_PREFERENCES)
      prefs.channels.browser.enabled = false
      prefs.channels.webhook = {
        enabled: true,
        url: "https://hooks.example.com/first",
      }
      getPreferencesMock.mockImplementation(async () => ({
        taskNotifications: structuredClone(prefs),
      }))
      const addListener = vi.fn()
      const removeListener = vi.fn()
      vi.stubGlobal("browser", {
        storage: { onChanged: { addListener, removeListener } },
      })
      let checks = 0
      const sent = await notifyTaskResult(credentialAlert, {
        isCurrent: async () => {
          checks++
          if (change === "disable") prefs.tasks.credentialAllowance = false
          const listener = addListener.mock.lastCall?.[0]
          listener({ other_key: {} }, "local")
          listener({ user_preferences: {} }, "sync")
          if (checks === 1 || change === "repeated")
            listener({ user_preferences: {} }, "local")
          return true
        },
      })
      expect(sent).toBe(change === "unrelated")
      expect(fetchMock).toHaveBeenCalledTimes(change === "unrelated" ? 1 : 0)
      expect(removeListener).toHaveBeenCalledWith(
        addListener.mock.lastCall?.[0],
      )
    },
  )

  it.each(["initial", "recheck"])(
    "skips credential alerts on a failed %s preference read",
    async (stage) => {
      if (stage === "recheck")
        getPreferencesStrictMock.mockResolvedValueOnce({
          taskNotifications: DEFAULT_TASK_NOTIFICATION_PREFERENCES,
        })
      getPreferencesStrictMock.mockRejectedValueOnce(
        new Error("Unreadable settings"),
      )
      await expect(notifyTaskResult(credentialAlert)).resolves.toBe(false)
      expect(createNotificationMock).not.toHaveBeenCalled()
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("rechecks healthy network channels after the browser preference check fails", async () => {
    const prefs = structuredClone(DEFAULT_TASK_NOTIFICATION_PREFERENCES)
    prefs.channels.webhook = {
      enabled: true,
      url: "https://hooks.example.com/next",
    }
    getPreferencesStrictMock
      .mockResolvedValueOnce({ taskNotifications: prefs })
      .mockRejectedValueOnce(new Error("Unreadable browser preferences"))
      .mockResolvedValueOnce({ taskNotifications: prefs })
    await expect(notifyTaskResult(credentialAlert)).resolves.toBe(true)
    expect(createNotificationMock).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it.each(["destination", "profile", "unchanged"])(
    "rechecks credential notifications when the transport queue clears (%s)",
    async (change) => {
      const prefs = structuredClone(DEFAULT_TASK_NOTIFICATION_PREFERENCES)
      prefs.channels.browser.enabled = false
      prefs.channels.webhook = {
        enabled: true,
        url: "https://hooks.example.com/first",
      }
      getPreferencesMock.mockImplementation(async () => ({
        taskNotifications: structuredClone(prefs),
      }))
      let current = true
      const transport = headerTransport.fetchWithHeaderOverrides
      const queued = vi
        .spyOn(headerTransport, "fetchWithHeaderOverrides")
        .mockImplementationOnce(async (...args) => {
          if (change === "destination") prefs.channels.webhook.enabled = false
          if (change === "profile") current = false
          return transport(...args)
        })
      await expect(
        notifyTaskResult(credentialAlert, { isCurrent: async () => current }),
      ).resolves.toBe(change === "unchanged")
      expect(queued).toHaveBeenCalledOnce()
      expect(fetchMock).toHaveBeenCalledTimes(change === "unchanged" ? 1 : 0)
    },
  )

  it("aborts a stalled Feishu response body and continues to the next channel", async () => {
    const prefs = structuredClone(DEFAULT_TASK_NOTIFICATION_PREFERENCES)
    prefs.channels.browser.enabled = false
    prefs.channels.feishu = { enabled: true, webhookKey: "demo" }
    prefs.channels.webhook = {
      enabled: true,
      url: "https://hooks.example.com/next",
    }
    getPreferencesMock.mockResolvedValue({ taskNotifications: prefs })
    const json = vi.fn(() => new Promise(() => {}))
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json })
    vi.useFakeTimers()
    try {
      const delivery = notifyTaskResult(credentialAlert)
      await vi.advanceTimersByTimeAsync(30_001)
      expect(json).toHaveBeenCalledOnce()
      expect(fetchMock.mock.calls[0]?.[1].signal?.aborted).toBe(true)
      await expect(delivery).resolves.toBe(true)
      expect(fetchMock.mock.calls[1]?.[0]).toBe(prefs.channels.webhook.url)
    } finally {
      vi.useRealTimers()
    }
  })

  it("aborts stalled Telegram credential alerts and continues to the next channel", async () => {
    const prefs = structuredClone(DEFAULT_TASK_NOTIFICATION_PREFERENCES)
    prefs.channels.browser.enabled = false
    prefs.channels.telegram = {
      enabled: true,
      botToken: "demo",
      chatId: "test",
    }
    prefs.channels.webhook = {
      enabled: true,
      url: "https://hooks.example.com/next",
    }
    getPreferencesMock.mockResolvedValue({ taskNotifications: prefs })
    fetchMock.mockImplementationOnce(() => new Promise(() => {}))
    vi.useFakeTimers()
    try {
      const delivery = notifyTaskResult(credentialAlert)
      await vi.advanceTimersByTimeAsync(30_001)
      expect(fetchMock.mock.calls[0]?.[1].signal?.aborted).toBe(true)
      await expect(delivery).resolves.toBe(true)
      expect(fetchMock.mock.calls[1]?.[0]).toBe(prefs.channels.webhook.url)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    "task",
    "destination",
    "url",
    "replaced",
    "duringRead",
    "unchanged",
  ])(
    "rechecks credential delivery after a pending browser notification (%s)",
    async (change) => {
      const task = TASK_NOTIFICATION_TASKS.CredentialAllowance
      const prefs = structuredClone(DEFAULT_TASK_NOTIFICATION_PREFERENCES)
      prefs.channels.webhook = {
        enabled: true,
        url: "https://hooks.example.com/first",
      }
      let current = true
      getPreferencesMock.mockImplementation(async () => {
        if (change === "duringRead" && createNotificationMock.mock.calls.length)
          current = false
        return { taskNotifications: structuredClone(prefs) }
      })
      createNotificationMock.mockImplementationOnce(async () => {
        if (change === "replaced") current = false
        if (change === "task") prefs.tasks[task] = false
        if (change === "destination") prefs.channels.webhook.enabled = false
        if (change === "url")
          prefs.channels.webhook.url = "https://hooks.example.com/other"
        return getTaskNotificationId(task)
      })
      expect(
        await notifyTaskResult(
          {
            task,
            status: TASK_NOTIFICATION_STATUSES.Success,
            title: "Work credential",
            message: "Low quota",
          },
          { isCurrent: async () => current },
        ),
      ).toBe(true)
      expect(createNotificationMock).toHaveBeenCalledOnce()
      expect(fetchMock).toHaveBeenCalledTimes(change === "unchanged" ? 1 : 0)
    },
  )

  it("gives successive credential notifications separate clickable slots", () => {
    const task = TASK_NOTIFICATION_TASKS.CredentialAllowance
    const first = getTaskNotificationId(task)
    const second = getTaskNotificationId(task)
    expect(first).not.toBe(second)
    expect(parseTaskNotificationId(first)).toBe(task)
    expect(parseTaskNotificationId(second)).toBe(task)
  })
})
