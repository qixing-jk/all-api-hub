import { act, fireEvent, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import TaskNotificationSettings from "~/features/BasicSettings/components/tabs/Notifications/TaskNotificationSettings"
import { TaskNotificationMessageTypes } from "~/services/notifications/messaging"
import { OPTIONAL_PERMISSION_IDS } from "~/services/permissions/permissionManager"
import { userPreferences } from "~/services/preferences/userPreferences"
import {
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_EVENTS,
  PRODUCT_ANALYTICS_PERMISSION_FAILURE_REASONS,
  PRODUCT_ANALYTICS_PERMISSION_IDS,
  PRODUCT_ANALYTICS_PERMISSION_OPERATIONS,
  PRODUCT_ANALYTICS_PERMISSION_OUTCOMES,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import { DEFAULT_SITE_ANNOUNCEMENT_PREFERENCES } from "~/types/siteAnnouncements"
import {
  DEFAULT_TASK_NOTIFICATION_PREFERENCES,
  TASK_NOTIFICATION_CHANNELS,
  TASK_NOTIFICATION_TASKS,
  type TaskNotificationPreferences,
} from "~/types/taskNotifications"
import {
  getDocsTaskNotificationsDingtalkUrl,
  getDocsTaskNotificationsFeishuUrl,
  getDocsTaskNotificationsNtfyUrl,
  getDocsTaskNotificationsWecomUrl,
} from "~/utils/navigation/docsLinks"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { render, screen, waitFor } from "~~/tests/test-utils/render"

const {
  loadPreferencesMock,
  hasPermissionMock,
  onOptionalPermissionsChangedMock,
  requestPermissionDetailedMock,
  sendTaskNotificationMessageMock,
  showResultToastMock,
  taskNotificationsMock,
  taskNotificationsVersionMock,
  trackProductAnalyticsEventMock,
  showUpdateToastMock,
  updateSiteAnnouncementNotificationsMock,
  updateTaskNotificationsMock,
} = vi.hoisted(() => ({
  loadPreferencesMock: vi.fn(),
  hasPermissionMock: vi.fn(),
  onOptionalPermissionsChangedMock: vi.fn(),
  requestPermissionDetailedMock: vi.fn(),
  sendTaskNotificationMessageMock: vi.fn(),
  showResultToastMock: vi.fn(),
  taskNotificationsMock: {
    current: undefined as TaskNotificationPreferences | undefined,
  },
  taskNotificationsVersionMock: { current: 1 },
  trackProductAnalyticsEventMock: vi.fn(),
  showUpdateToastMock: vi.fn(),
  updateSiteAnnouncementNotificationsMock: vi.fn(),
  updateTaskNotificationsMock: vi.fn(),
}))

const preferenceWriteSuccess = () => ({
  ok: true,
  preferences: {},
})

const preferenceWriteFailure = () => ({
  ok: false,
  reason: {
    type: "storage-error",
    error: new Error("save failed"),
  },
})

vi.mock("~/contexts/UserPreferencesContext", () => ({
  useUserPreferencesContext: () => ({
    loadPreferences: loadPreferencesMock,
    preferences: { lastUpdated: taskNotificationsVersionMock.current },
    siteAnnouncementNotifications: DEFAULT_SITE_ANNOUNCEMENT_PREFERENCES,
    taskNotifications:
      taskNotificationsMock.current ?? DEFAULT_TASK_NOTIFICATION_PREFERENCES,
    updateSiteAnnouncementNotifications:
      updateSiteAnnouncementNotificationsMock,
    updateTaskNotifications: updateTaskNotificationsMock,
  }),
}))

vi.mock("~/services/permissions/permissionManager", () => ({
  OPTIONAL_PERMISSION_IDS: {
    Notifications: "notifications",
  },
  hasPermission: hasPermissionMock,
  onOptionalPermissionsChanged: onOptionalPermissionsChangedMock,
  requestPermissionDetailed: requestPermissionDetailedMock,
}))

vi.mock("~/services/notifications/messaging", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/notifications/messaging")>()

  return {
    ...actual,
    sendTaskNotificationMessage: sendTaskNotificationMessageMock,
  }
})

vi.mock("~/utils/feedback/operationFeedback", () => ({
  showResultToast: (...args: unknown[]) => showResultToastMock(...args),
}))
vi.mock("~/utils/feedback/preferenceFeedback", () => ({
  showUpdateToast: (...args: unknown[]) => showUpdateToastMock(...args),
}))

vi.mock(
  "~/services/productAnalytics/runtime/dispatch",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/productAnalytics/runtime/dispatch")
      >()
    return {
      ...actual,
      trackProductAnalyticsEvent: trackProductAnalyticsEventMock,
    }
  },
)

describe("TaskNotificationSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    hasPermissionMock.mockResolvedValue(false)
    onOptionalPermissionsChangedMock.mockReturnValue(() => {})
    requestPermissionDetailedMock.mockResolvedValue({ success: true })
    sendTaskNotificationMessageMock.mockResolvedValue({ success: true })
    taskNotificationsMock.current = structuredClone(
      DEFAULT_TASK_NOTIFICATION_PREFERENCES,
    )
    taskNotificationsVersionMock.current = 1
    updateSiteAnnouncementNotificationsMock.mockResolvedValue(true)
    updateTaskNotificationsMock.mockResolvedValue(preferenceWriteSuccess())
  })

  it("resets notification enablement without changing delivery channels", async () => {
    taskNotificationsMock.current!.enabled = false
    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    fireEvent.click(
      within(
        document.getElementById(SETTINGS_ANCHORS.TASK_NOTIFICATIONS)!,
      ).getByRole("button", { name: "common:actions.reset" }),
    )
    await waitFor(() =>
      expect(updateTaskNotificationsMock).toHaveBeenCalledExactlyOnceWith({
        enabled: DEFAULT_TASK_NOTIFICATION_PREFERENCES.enabled,
      }),
    )
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("resets task events and announcement delivery together then reloads preferences", async () => {
    taskNotificationsMock.current!.tasks.autoCheckin = false
    const save = vi
      .spyOn(userPreferences, "savePreferencesWithResult")
      .mockResolvedValueOnce({ ok: true } as any)
    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    fireEvent.click(
      within(
        document.getElementById(SETTINGS_ANCHORS.TASK_NOTIFICATION_EVENTS)!,
      ).getByRole("button", { name: "common:actions.reset" }),
    )
    await waitFor(() => expect(loadPreferencesMock).toHaveBeenCalledOnce())
    expect(save).toHaveBeenCalledExactlyOnceWith({
      taskNotifications: { tasks: DEFAULT_TASK_NOTIFICATION_PREFERENCES.tasks },
      siteAnnouncementNotifications: {
        notificationEnabled:
          DEFAULT_SITE_ANNOUNCEMENT_PREFERENCES.notificationEnabled,
      },
    })
    save.mockRestore()
  })

  it("confirms clearing channel credentials and resets only channels", async () => {
    const user = userEvent.setup()
    taskNotificationsMock.current!.channels.webhook.url =
      "https://example.com/hook"
    taskNotificationsMock.current!.tasks.autoCheckin = false
    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const reset = within(
      document.getElementById(SETTINGS_ANCHORS.TASK_NOTIFICATION_CHANNELS)!,
    ).getByRole("button", { name: "common:actions.reset" })
    const webhookInput = screen.getByDisplayValue("https://example.com/hook")
    await user.click(reset)
    expect(updateTaskNotificationsMock).not.toHaveBeenCalled()
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "common:actions.cancel",
      }),
    )
    expect(updateTaskNotificationsMock).not.toHaveBeenCalled()
    await user.click(reset)
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "common:actions.reset",
      }),
    )
    expect(updateTaskNotificationsMock).toHaveBeenCalledExactlyOnceWith({
      channels: DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
    })
    expect(updateSiteAnnouncementNotificationsMock).not.toHaveBeenCalled()
    expect(webhookInput).toHaveValue(
      DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels.webhook.url,
    )
  })

  it("renders permission controls and requests notification permission", async () => {
    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    expect(
      await screen.findByText("settings:taskNotifications.permission.request"),
    ).toBeInTheDocument()
    screen
      .getAllByRole("button", {
        name: "settings:taskNotifications.test.action",
      })
      .forEach((button) => expect(button).toBeDisabled())

    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:taskNotifications.permission.request",
      }),
    )

    await waitFor(() => {
      expect(requestPermissionDetailedMock).toHaveBeenCalledWith(
        OPTIONAL_PERMISSION_IDS.Notifications,
      )
    })

    expect(showResultToastMock).toHaveBeenCalledWith({
      success: true,
      successFallback: "settings:taskNotifications.permission.requestSuccess",
      errorFallback: "settings:taskNotifications.permission.requestFailed",
    })
    expect(trackProductAnalyticsEventMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_EVENTS.PermissionResult,
      {
        permission_id: PRODUCT_ANALYTICS_PERMISSION_IDS.Notifications,
        result: PRODUCT_ANALYTICS_RESULTS.Success,
        operation: PRODUCT_ANALYTICS_PERMISSION_OPERATIONS.Request,
        outcome: PRODUCT_ANALYTICS_PERMISSION_OUTCOMES.Granted,
        was_granted_before: false,
        was_granted_after: true,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      },
    )
  })

  it("uses container-width responsive layout for notification row actions", async () => {
    const { container } = render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const permissionRequestButton = await screen.findByRole("button", {
      name: "settings:taskNotifications.permission.request",
    })
    const actionBar = permissionRequestButton.parentElement?.parentElement
    const rowHeader = actionBar?.parentElement

    expect(rowHeader).toHaveClass(
      "flex-col",
      "[@container(min-width:42rem)]:flex-row",
      "[@container(min-width:42rem)]:items-center",
      "[@container(min-width:42rem)]:justify-between",
    )
    expect(actionBar).toHaveClass(
      "w-full",
      "flex-wrap",
      "justify-end",
      "[@container(min-width:42rem)]:w-auto",
      "[@container(min-width:42rem)]:shrink-0",
    )

    const taskRow = container.querySelector("#task-notifications-autoCheckin")
    const taskContent = taskRow?.querySelector(
      '[data-slot="notification-setting-content"]',
    )
    const taskActions = taskRow?.querySelector(
      '[data-slot="notification-setting-actions"]',
    )

    expect(taskContent).toHaveClass(
      "has-[>[data-slot=notification-setting-actions]>[data-slot=switch]]:flex-row",
      "has-[>[data-slot=notification-setting-actions]>[data-slot=switch]]:items-center",
      "has-[>[data-slot=notification-setting-actions]>[data-slot=switch]]:justify-between",
    )
    expect(taskActions).toHaveClass(
      "has-[>[data-slot=switch]]:w-auto",
      "has-[>[data-slot=switch]]:shrink-0",
    )
  })

  it("tracks denied notification permission requests as failures", async () => {
    requestPermissionDetailedMock.mockResolvedValueOnce({ success: false })

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:taskNotifications.permission.request",
      }),
    )

    await waitFor(() => {
      expect(showResultToastMock).toHaveBeenCalledWith({
        success: false,
        successFallback: "settings:taskNotifications.permission.requestSuccess",
        errorFallback: "settings:taskNotifications.permission.requestFailed",
      })
    })
    expect(trackProductAnalyticsEventMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_EVENTS.PermissionResult,
      {
        permission_id: PRODUCT_ANALYTICS_PERMISSION_IDS.Notifications,
        result: PRODUCT_ANALYTICS_RESULTS.Failure,
        operation: PRODUCT_ANALYTICS_PERMISSION_OPERATIONS.Request,
        outcome: PRODUCT_ANALYTICS_PERMISSION_OUTCOMES.Denied,
        failure_reason: PRODUCT_ANALYTICS_PERMISSION_FAILURE_REASONS.UserDenied,
        was_granted_before: false,
        was_granted_after: false,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      },
    )
  })

  it("tracks notification permission API exceptions as request failures", async () => {
    requestPermissionDetailedMock.mockResolvedValueOnce({
      success: false,
      failureReason: "api_exception",
    })

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:taskNotifications.permission.request",
      }),
    )

    await waitFor(() => {
      expect(showResultToastMock).toHaveBeenCalledWith({
        success: false,
        successFallback: "settings:taskNotifications.permission.requestSuccess",
        errorFallback: "settings:taskNotifications.permission.requestFailed",
      })
    })
    expect(trackProductAnalyticsEventMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_EVENTS.PermissionResult,
      {
        permission_id: PRODUCT_ANALYTICS_PERMISSION_IDS.Notifications,
        result: PRODUCT_ANALYTICS_RESULTS.Failure,
        operation: PRODUCT_ANALYTICS_PERMISSION_OPERATIONS.Request,
        outcome: PRODUCT_ANALYTICS_PERMISSION_OUTCOMES.ApiError,
        failure_reason:
          PRODUCT_ANALYTICS_PERMISSION_FAILURE_REASONS.ApiException,
        was_granted_before: false,
        was_granted_after: false,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      },
    )
  })

  it("handles rejected notification permission requests without rethrowing", async () => {
    requestPermissionDetailedMock.mockRejectedValueOnce(
      new Error("permission request rejected"),
    )

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:taskNotifications.permission.request",
      }),
    )

    await waitFor(() => {
      expect(showResultToastMock).toHaveBeenCalledWith({
        success: false,
        successFallback: "settings:taskNotifications.permission.requestSuccess",
        errorFallback: "settings:taskNotifications.permission.requestFailed",
      })
    })
    expect(hasPermissionMock).toHaveBeenCalledTimes(2)
    expect(trackProductAnalyticsEventMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_EVENTS.PermissionResult,
      {
        permission_id: PRODUCT_ANALYTICS_PERMISSION_IDS.Notifications,
        result: PRODUCT_ANALYTICS_RESULTS.Failure,
        operation: PRODUCT_ANALYTICS_PERMISSION_OPERATIONS.Request,
        outcome: PRODUCT_ANALYTICS_PERMISSION_OUTCOMES.ApiError,
        failure_reason:
          PRODUCT_ANALYTICS_PERMISSION_FAILURE_REASONS.ApiException,
        was_granted_before: false,
        was_granted_after: false,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      },
    )
  })

  it("refreshes permission status when optional permissions change", async () => {
    let permissionsChangedHandler: (() => void | Promise<void>) | undefined
    hasPermissionMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    onOptionalPermissionsChangedMock.mockImplementation((handler) => {
      permissionsChangedHandler = handler
      return () => {}
    })

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    expect(
      await screen.findByText("settings:taskNotifications.permission.request"),
    ).toBeInTheDocument()

    await act(async () => {
      await permissionsChangedHandler?.()
    })

    await waitFor(() => {
      expect(
        screen.queryByText("settings:taskNotifications.permission.request"),
      ).not.toBeInTheDocument()
    })
  })

  it("sends a browser test notification and reports runtime failures", async () => {
    hasPermissionMock.mockResolvedValue(true)
    sendTaskNotificationMessageMock
      .mockResolvedValueOnce({ success: true })
      .mockRejectedValueOnce(new Error("runtime failed"))

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await screen.findByText("settings:taskNotifications.channels.browser.title")
    const browserChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_BROWSER,
    )
    if (!browserChannel) {
      throw new Error("Expected browser channel settings row")
    }
    const testButton = within(browserChannel).getByRole("button", {
      name: "settings:taskNotifications.test.action",
    })

    fireEvent.click(testButton)

    await waitFor(() => {
      expect(sendTaskNotificationMessageMock).toHaveBeenCalledWith(
        TaskNotificationMessageTypes.Test,
        { channel: TASK_NOTIFICATION_CHANNELS.Browser },
      )
    })

    expect(showResultToastMock).toHaveBeenCalledWith({
      success: true,
      message: undefined,
      successFallback: "settings:taskNotifications.test.sent",
      errorFallback: "settings:taskNotifications.test.failed",
    })

    fireEvent.click(testButton)

    await waitFor(() => {
      expect(showResultToastMock).toHaveBeenCalledWith({
        success: false,
        message: "runtime failed",
        errorFallback: "settings:taskNotifications.test.failed",
      })
    })
  })

  it("surfaces resolved browser test notification failures", async () => {
    hasPermissionMock.mockResolvedValue(true)
    sendTaskNotificationMessageMock.mockResolvedValueOnce({
      success: false,
      error: "delivery failed",
    })

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await screen.findByText("settings:taskNotifications.channels.browser.title")
    const browserChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_BROWSER,
    )
    if (!browserChannel) {
      throw new Error("Expected browser channel settings row")
    }
    const testButton = within(browserChannel).getByRole("button", {
      name: "settings:taskNotifications.test.action",
    })

    fireEvent.click(testButton)

    await waitFor(() => {
      expect(showResultToastMock).toHaveBeenCalledWith({
        success: false,
        message: "delivery failed",
        successFallback: "settings:taskNotifications.test.sent",
        errorFallback: "settings:taskNotifications.test.failed",
      })
    })
  })

  it("sends Telegram and webhook test notifications through their own channels", async () => {
    hasPermissionMock.mockResolvedValue(false)
    taskNotificationsMock.current = {
      ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
      channels: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
        [TASK_NOTIFICATION_CHANNELS.Telegram]: {
          enabled: true,
          botToken: "telegram-token",
          chatId: "-1001234567890",
        },
        [TASK_NOTIFICATION_CHANNELS.Feishu]: {
          enabled: true,
          webhookKey: "feishu-webhook-key",
        },
        [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
          enabled: true,
          webhookKey: "dingtalk-access-token",
          secret: "SECdingtalk-secret",
        },
        [TASK_NOTIFICATION_CHANNELS.Wecom]: {
          enabled: true,
          webhookKey: "wecom-webhook-key",
        },
        [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
          enabled: true,
          topicUrl: "https://ntfy.sh/all-api-hub",
          accessToken: "ntfy-token",
        },
        [TASK_NOTIFICATION_CHANNELS.Webhook]: {
          enabled: true,
          url: "https://hooks.example.com/all-api-hub",
        },
      },
    }

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await screen.findByText(
      "settings:taskNotifications.channels.telegram.title",
    )
    const telegramChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_TELEGRAM,
    )
    const feishuChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_FEISHU,
    )
    const dingtalkChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_DINGTALK,
    )
    const wecomChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WECOM,
    )
    const ntfyChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_NTFY,
    )
    const webhookChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WEBHOOK,
    )
    if (
      !telegramChannel ||
      !feishuChannel ||
      !dingtalkChannel ||
      !wecomChannel ||
      !ntfyChannel ||
      !webhookChannel
    ) {
      throw new Error("Expected third-party channel settings rows")
    }

    const botTokenInput = within(telegramChannel).getByLabelText(
      "settings:taskNotifications.channels.telegram.botToken",
    )
    expect(botTokenInput).toHaveAttribute("type", "password")

    fireEvent.click(
      within(telegramChannel).getByRole("button", {
        name: "keyManagement:actions.showKey",
      }),
    )
    expect(botTokenInput).toHaveAttribute("type", "text")

    fireEvent.click(
      within(telegramChannel).getByRole("button", {
        name: "settings:taskNotifications.test.action",
      }),
    )

    await waitFor(() => {
      expect(sendTaskNotificationMessageMock).toHaveBeenCalledWith(
        TaskNotificationMessageTypes.Test,
        { channel: TASK_NOTIFICATION_CHANNELS.Telegram },
      )
    })

    const webhookKeyInput = within(feishuChannel).getByLabelText(
      "settings:taskNotifications.channels.feishu.webhookKey",
    )
    expect(webhookKeyInput).toHaveAttribute("type", "password")
    expect(
      within(feishuChannel).getByRole("link", {
        name: "settings:taskNotifications.channels.feishu.docsLink",
      }),
    ).toHaveAttribute("href", getDocsTaskNotificationsFeishuUrl("en"))

    fireEvent.click(
      within(feishuChannel).getByRole("button", {
        name: "keyManagement:actions.showKey",
      }),
    )
    expect(webhookKeyInput).toHaveAttribute("type", "text")

    fireEvent.click(
      within(feishuChannel).getByRole("button", {
        name: "settings:taskNotifications.test.action",
      }),
    )

    await waitFor(() => {
      expect(sendTaskNotificationMessageMock).toHaveBeenCalledWith(
        TaskNotificationMessageTypes.Test,
        { channel: TASK_NOTIFICATION_CHANNELS.Feishu },
      )
    })

    const dingtalkWebhookKeyInput = within(dingtalkChannel).getByLabelText(
      "settings:taskNotifications.channels.dingtalk.webhookKey",
    )
    const dingtalkSecretInput = within(dingtalkChannel).getByLabelText(
      "settings:taskNotifications.channels.dingtalk.secret",
    )
    expect(dingtalkWebhookKeyInput).toHaveAttribute("type", "password")
    expect(dingtalkSecretInput).toHaveAttribute("type", "password")
    expect(
      within(dingtalkChannel).getByRole("link", {
        name: "settings:taskNotifications.channels.dingtalk.docsLink",
      }),
    ).toHaveAttribute("href", getDocsTaskNotificationsDingtalkUrl("en"))

    fireEvent.click(
      atIndex(
        within(dingtalkChannel).getAllByRole("button", {
          name: "keyManagement:actions.showKey",
        }),
        0,
      ),
    )
    expect(dingtalkWebhookKeyInput).toHaveAttribute("type", "text")

    fireEvent.click(
      within(dingtalkChannel).getByRole("button", {
        name: "settings:taskNotifications.test.action",
      }),
    )

    await waitFor(() => {
      expect(sendTaskNotificationMessageMock).toHaveBeenCalledWith(
        TaskNotificationMessageTypes.Test,
        { channel: TASK_NOTIFICATION_CHANNELS.Dingtalk },
      )
    })

    const wecomWebhookKeyInput = within(wecomChannel).getByLabelText(
      "settings:taskNotifications.channels.wecom.webhookKey",
    )
    expect(wecomWebhookKeyInput).toHaveAttribute("type", "password")
    expect(
      within(wecomChannel).getByRole("link", {
        name: "settings:taskNotifications.channels.wecom.docsLink",
      }),
    ).toHaveAttribute("href", getDocsTaskNotificationsWecomUrl("en"))

    fireEvent.click(
      within(wecomChannel).getByRole("button", {
        name: "keyManagement:actions.showKey",
      }),
    )
    expect(wecomWebhookKeyInput).toHaveAttribute("type", "text")

    fireEvent.click(
      within(wecomChannel).getByRole("button", {
        name: "settings:taskNotifications.test.action",
      }),
    )

    await waitFor(() => {
      expect(sendTaskNotificationMessageMock).toHaveBeenCalledWith(
        TaskNotificationMessageTypes.Test,
        { channel: TASK_NOTIFICATION_CHANNELS.Wecom },
      )
    })

    const ntfyAccessTokenInput = within(ntfyChannel).getByLabelText(
      "settings:taskNotifications.channels.ntfy.accessToken",
    )
    expect(ntfyAccessTokenInput).toHaveAttribute("type", "password")
    expect(
      within(ntfyChannel).getByRole("link", {
        name: "settings:taskNotifications.channels.ntfy.docsLink",
      }),
    ).toHaveAttribute("href", getDocsTaskNotificationsNtfyUrl("en"))

    fireEvent.click(
      within(ntfyChannel).getByRole("button", {
        name: "keyManagement:actions.showKey",
      }),
    )
    expect(ntfyAccessTokenInput).toHaveAttribute("type", "text")

    fireEvent.click(
      within(ntfyChannel).getByRole("button", {
        name: "settings:taskNotifications.test.action",
      }),
    )

    await waitFor(() => {
      expect(sendTaskNotificationMessageMock).toHaveBeenCalledWith(
        TaskNotificationMessageTypes.Test,
        { channel: TASK_NOTIFICATION_CHANNELS.Ntfy },
      )
    })

    fireEvent.click(
      within(webhookChannel).getByRole("button", {
        name: "settings:taskNotifications.test.action",
      }),
    )

    await waitFor(() => {
      expect(sendTaskNotificationMessageMock).toHaveBeenCalledWith(
        TaskNotificationMessageTypes.Test,
        { channel: TASK_NOTIFICATION_CHANNELS.Webhook },
      )
    })

    expect(
      within(webhookChannel).getByText(
        "settings:taskNotifications.channels.webhook.urlDescription",
      ),
    ).toBeInTheDocument()
  })

  it("keeps multi-field channel docs links inline while spacing helper copy from inputs", async () => {
    hasPermissionMock.mockResolvedValue(true)

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const dingtalkChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_DINGTALK,
    )
    const ntfyChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_NTFY,
    )
    if (!dingtalkChannel || !ntfyChannel) {
      throw new Error("Expected multi-field channel settings rows")
    }

    const dingtalkDocsLink = await within(dingtalkChannel).findByRole("link", {
      name: "settings:taskNotifications.channels.dingtalk.docsLink",
    })
    const dingtalkHelperCopy = within(dingtalkChannel).getByText(
      /settings:taskNotifications\.channels\.dingtalk\.webhookKeyDescription/,
    )
    const ntfyDocsLink = await within(ntfyChannel).findByRole("link", {
      name: "settings:taskNotifications.channels.ntfy.docsLink",
    })
    const ntfyHelperCopy = within(ntfyChannel).getByText(
      /settings:taskNotifications\.channels\.ntfy\.topicUrlDescription/,
    )

    expect(dingtalkHelperCopy.parentElement).toHaveClass("space-y-density-3")
    expect(dingtalkHelperCopy).toHaveClass("leading-relaxed")
    expect(dingtalkDocsLink.parentElement).toBe(dingtalkHelperCopy)
    expect(ntfyHelperCopy.parentElement).toHaveClass("space-y-density-3")
    expect(ntfyHelperCopy).toHaveClass("leading-relaxed")
    expect(ntfyDocsLink.parentElement).toBe(ntfyHelperCopy)
  })

  // Toggles seven channels and commits nine channel drafts in one case. CI measures
  // this at 8.8-15.9s depending on runner contention, so it needs more than the
  // global 15s budget; the ceiling is still low enough to catch a real hang.
  it("updates channel switches and saves trimmed third-party channel drafts", async () => {
    hasPermissionMock.mockResolvedValue(true)
    taskNotificationsMock.current = {
      ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
      channels: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
        [TASK_NOTIFICATION_CHANNELS.Telegram]: {
          enabled: true,
          botToken: "telegram-token",
          chatId: "-1001234567890",
        },
        [TASK_NOTIFICATION_CHANNELS.Feishu]: {
          enabled: true,
          webhookKey: "feishu-webhook-key",
        },
        [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
          enabled: true,
          webhookKey: "dingtalk-access-token",
          secret: "SECdingtalk-secret",
        },
        [TASK_NOTIFICATION_CHANNELS.Wecom]: {
          enabled: true,
          webhookKey: "wecom-webhook-key",
        },
        [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
          enabled: true,
          topicUrl: "https://ntfy.sh/all-api-hub",
          accessToken: "ntfy-token",
        },
        [TASK_NOTIFICATION_CHANNELS.Webhook]: {
          enabled: true,
          url: "https://hooks.example.com/all-api-hub",
        },
      },
    }

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await screen.findByText("settings:taskNotifications.channels.browser.title")
    const browserChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_BROWSER,
    )
    const telegramChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_TELEGRAM,
    )
    const feishuChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_FEISHU,
    )
    const dingtalkChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_DINGTALK,
    )
    const wecomChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WECOM,
    )
    const ntfyChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_NTFY,
    )
    const webhookChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WEBHOOK,
    )
    if (
      !browserChannel ||
      !telegramChannel ||
      !feishuChannel ||
      !dingtalkChannel ||
      !wecomChannel ||
      !ntfyChannel ||
      !webhookChannel
    ) {
      throw new Error("Expected channel settings rows")
    }

    fireEvent.click(within(browserChannel).getByRole("switch"))
    fireEvent.click(within(telegramChannel).getByRole("switch"))
    fireEvent.click(within(feishuChannel).getByRole("switch"))
    fireEvent.click(within(dingtalkChannel).getByRole("switch"))
    fireEvent.click(within(wecomChannel).getByRole("switch"))
    fireEvent.click(within(ntfyChannel).getByRole("switch"))
    fireEvent.click(within(webhookChannel).getByRole("switch"))

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Browser]: expect.objectContaining({
            enabled: false,
          }),
        }),
      })
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Telegram]: expect.objectContaining({
            enabled: false,
          }),
        }),
      })
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Webhook]: expect.objectContaining({
            enabled: false,
          }),
        }),
      })
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Feishu]: expect.objectContaining({
            enabled: false,
          }),
        }),
      })
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: expect.objectContaining({
            enabled: false,
          }),
        }),
      })
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Wecom]: expect.objectContaining({
            enabled: false,
          }),
        }),
      })
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: expect.objectContaining({
            enabled: false,
          }),
        }),
      })
    })

    updateTaskNotificationsMock.mockClear()
    const botTokenInput = within(telegramChannel).getByLabelText(
      "settings:taskNotifications.channels.telegram.botToken",
    )
    const chatIdInput = within(telegramChannel).getByLabelText(
      "settings:taskNotifications.channels.telegram.chatId",
    )
    const feishuWebhookKeyInput = within(feishuChannel).getByLabelText(
      "settings:taskNotifications.channels.feishu.webhookKey",
    )
    const dingtalkWebhookKeyInput = within(dingtalkChannel).getByLabelText(
      "settings:taskNotifications.channels.dingtalk.webhookKey",
    )
    const dingtalkSecretInput = within(dingtalkChannel).getByLabelText(
      "settings:taskNotifications.channels.dingtalk.secret",
    )
    const wecomWebhookKeyInput = within(wecomChannel).getByLabelText(
      "settings:taskNotifications.channels.wecom.webhookKey",
    )
    const ntfyTopicUrlInput = within(ntfyChannel).getByLabelText(
      "settings:taskNotifications.channels.ntfy.topicUrl",
    )
    const ntfyAccessTokenInput = within(ntfyChannel).getByLabelText(
      "settings:taskNotifications.channels.ntfy.accessToken",
    )
    const webhookUrlInput = within(webhookChannel).getByLabelText(
      "settings:taskNotifications.channels.webhook.url",
    )

    fireEvent.change(botTokenInput, {
      target: { value: "  next-telegram-token  " },
    })
    fireEvent.blur(botTokenInput)

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Telegram]: expect.objectContaining({
            botToken: "next-telegram-token",
            chatId: "-1001234567890",
          }),
        }),
      })
    })

    fireEvent.change(chatIdInput, {
      target: { value: "  -1009876543210  " },
    })
    fireEvent.blur(chatIdInput)

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Telegram]: expect.objectContaining({
            botToken: "next-telegram-token",
            chatId: "-1009876543210",
          }),
        }),
      })
    })

    fireEvent.change(feishuWebhookKeyInput, {
      target: { value: "  next-feishu-key  " },
    })
    fireEvent.blur(feishuWebhookKeyInput)

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Feishu]: expect.objectContaining({
            webhookKey: "next-feishu-key",
          }),
        }),
      })
    })

    fireEvent.change(dingtalkWebhookKeyInput, {
      target: { value: "  next-dingtalk-token  " },
    })
    fireEvent.blur(dingtalkWebhookKeyInput)

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: expect.objectContaining({
            webhookKey: "next-dingtalk-token",
            secret: "SECdingtalk-secret",
          }),
        }),
      })
    })

    fireEvent.change(dingtalkSecretInput, {
      target: { value: "  SECnext-dingtalk-secret  " },
    })
    fireEvent.blur(dingtalkSecretInput)

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Dingtalk]: expect.objectContaining({
            webhookKey: "next-dingtalk-token",
            secret: "SECnext-dingtalk-secret",
          }),
        }),
      })
    })

    fireEvent.change(wecomWebhookKeyInput, {
      target: { value: "  next-wecom-key  " },
    })
    fireEvent.blur(wecomWebhookKeyInput)

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Wecom]: expect.objectContaining({
            webhookKey: "next-wecom-key",
          }),
        }),
      })
    })

    fireEvent.change(ntfyTopicUrlInput, {
      target: { value: "  https://ntfy.sh/next-topic  " },
    })
    fireEvent.blur(ntfyTopicUrlInput)

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: expect.objectContaining({
            topicUrl: "https://ntfy.sh/next-topic",
            accessToken: "ntfy-token",
          }),
        }),
      })
    })

    fireEvent.change(ntfyAccessTokenInput, {
      target: { value: "  next-ntfy-token  " },
    })
    fireEvent.blur(ntfyAccessTokenInput)

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Ntfy]: expect.objectContaining({
            topicUrl: "https://ntfy.sh/next-topic",
            accessToken: "next-ntfy-token",
          }),
        }),
      })
    })

    fireEvent.change(webhookUrlInput, {
      target: { value: "  https://hooks.example.com/next  " },
    })
    fireEvent.blur(webhookUrlInput)

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Webhook]: expect.objectContaining({
            url: "https://hooks.example.com/next",
          }),
        }),
      })
    })
  }, 30_000)

  it("saves the current webhook draft before sending a test notification", async () => {
    taskNotificationsMock.current = {
      ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
      channels: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
        [TASK_NOTIFICATION_CHANNELS.Webhook]: {
          enabled: true,
          url: "https://hooks.example.com/old",
        },
      },
    }

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await screen.findByText("settings:taskNotifications.channels.webhook.title")
    const webhookChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WEBHOOK,
    )
    if (!webhookChannel) {
      throw new Error("Expected webhook channel settings row")
    }

    fireEvent.change(
      within(webhookChannel).getByLabelText(
        "settings:taskNotifications.channels.webhook.url",
      ),
      {
        target: {
          value: "  https://api.day.app/key/{title}/{message} and {status}  ",
        },
      },
    )
    fireEvent.click(
      within(webhookChannel).getByRole("button", {
        name: "settings:taskNotifications.test.action",
      }),
    )

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Webhook]: expect.objectContaining({
            url: "https://api.day.app/key/{title}/{message} and {status}",
          }),
        }),
      })
      expect(sendTaskNotificationMessageMock).toHaveBeenCalledWith(
        TaskNotificationMessageTypes.Test,
        { channel: TASK_NOTIFICATION_CHANNELS.Webhook },
      )
    })

    expect(
      updateTaskNotificationsMock.mock.invocationCallOrder[0],
    ).toBeLessThan(
      atIndex(sendTaskNotificationMessageMock.mock.invocationCallOrder, 0),
    )
  })

  it("does not send a webhook test notification when saving the draft fails", async () => {
    updateTaskNotificationsMock.mockResolvedValueOnce(preferenceWriteFailure())
    taskNotificationsMock.current = {
      ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
      channels: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
        [TASK_NOTIFICATION_CHANNELS.Webhook]: {
          enabled: true,
          url: "https://hooks.example.com/old",
        },
      },
    }

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await screen.findByText("settings:taskNotifications.channels.webhook.title")
    const webhookChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WEBHOOK,
    )
    if (!webhookChannel) {
      throw new Error("Expected webhook channel settings row")
    }

    fireEvent.change(
      within(webhookChannel).getByLabelText(
        "settings:taskNotifications.channels.webhook.url",
      ),
      {
        target: {
          value: "https://hooks.example.com/next",
        },
      },
    )
    fireEvent.click(
      within(webhookChannel).getByRole("button", {
        name: "settings:taskNotifications.test.action",
      }),
    )

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        channels: expect.objectContaining({
          [TASK_NOTIFICATION_CHANNELS.Webhook]: expect.objectContaining({
            url: "https://hooks.example.com/next",
          }),
        }),
      })
      expect(showResultToastMock).toHaveBeenCalledWith({
        success: false,
        message: "settings:messages.saveSettingsFailed",
        errorFallback: "settings:taskNotifications.test.failed",
      })
    })

    expect(sendTaskNotificationMessageMock).not.toHaveBeenCalled()
  })

  it("keeps a dirty channel draft while clean channel values refresh", async () => {
    taskNotificationsMock.current = {
      ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
      channels: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
        [TASK_NOTIFICATION_CHANNELS.Telegram]: {
          enabled: true,
          botToken: "saved-token",
          chatId: "saved-chat",
        },
        [TASK_NOTIFICATION_CHANNELS.Webhook]: {
          enabled: true,
          url: "https://hooks.example.invalid/old",
        },
      },
    }

    const { rerender } = render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const telegramInput = await screen.findByLabelText(
      "settings:taskNotifications.channels.telegram.botToken",
    )
    const webhookInput = screen.getByLabelText(
      "settings:taskNotifications.channels.webhook.url",
    )

    fireEvent.change(telegramInput, { target: { value: "local draft" } })
    taskNotificationsMock.current = {
      ...taskNotificationsMock.current,
      channels: {
        ...taskNotificationsMock.current.channels,
        [TASK_NOTIFICATION_CHANNELS.Webhook]: {
          enabled: true,
          url: "https://hooks.example.invalid/refreshed",
        },
      },
    }
    taskNotificationsVersionMock.current = 2
    rerender(<TaskNotificationSettings />)

    expect(telegramInput).toHaveValue("local draft")
    await waitFor(() => {
      expect(webhookInput).toHaveValue(
        "https://hooks.example.invalid/refreshed",
      )
    })
  })

  it("deduplicates blur and test-triggered saves for the same channel draft", async () => {
    const write = createDeferred<ReturnType<typeof preferenceWriteSuccess>>()
    updateTaskNotificationsMock.mockReturnValueOnce(write.promise)
    taskNotificationsMock.current = {
      ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
      channels: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
        [TASK_NOTIFICATION_CHANNELS.Webhook]: {
          enabled: true,
          url: "",
        },
      },
    }

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const webhookChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WEBHOOK,
    )
    if (!webhookChannel) {
      throw new Error("Expected webhook channel settings row")
    }
    const webhookInput = within(webhookChannel).getByLabelText(
      "settings:taskNotifications.channels.webhook.url",
    )
    const testButton = within(webhookChannel).getByRole("button", {
      name: "settings:taskNotifications.test.action",
    })

    fireEvent.change(webhookInput, {
      target: { value: "https://hooks.example.invalid/test" },
    })
    expect(testButton).toBeEnabled()
    fireEvent.click(testButton)

    expect(updateTaskNotificationsMock).toHaveBeenCalledTimes(1)
    expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
      channels: {
        [TASK_NOTIFICATION_CHANNELS.Webhook]: {
          url: "https://hooks.example.invalid/test",
        },
      },
    })

    await act(async () => {
      write.resolve(preferenceWriteSuccess())
      await write.promise
    })
    await waitFor(() => {
      expect(sendTaskNotificationMessageMock).toHaveBeenCalledWith(
        TaskNotificationMessageTypes.Test,
        { channel: TASK_NOTIFICATION_CHANNELS.Webhook },
      )
    })
    expect(updateTaskNotificationsMock).toHaveBeenCalledTimes(1)
  })

  it("does not save unchanged third-party channel drafts", async () => {
    taskNotificationsMock.current = {
      ...DEFAULT_TASK_NOTIFICATION_PREFERENCES,
      channels: {
        ...DEFAULT_TASK_NOTIFICATION_PREFERENCES.channels,
        [TASK_NOTIFICATION_CHANNELS.Telegram]: {
          enabled: true,
          botToken: "telegram-token",
          chatId: "-1001234567890",
        },
        [TASK_NOTIFICATION_CHANNELS.Feishu]: {
          enabled: true,
          webhookKey: "feishu-webhook-key",
        },
        [TASK_NOTIFICATION_CHANNELS.Dingtalk]: {
          enabled: true,
          webhookKey: "dingtalk-access-token",
          secret: "SECdingtalk-secret",
        },
        [TASK_NOTIFICATION_CHANNELS.Wecom]: {
          enabled: true,
          webhookKey: "wecom-webhook-key",
        },
        [TASK_NOTIFICATION_CHANNELS.Ntfy]: {
          enabled: true,
          topicUrl: "https://ntfy.sh/all-api-hub",
          accessToken: "ntfy-token",
        },
        [TASK_NOTIFICATION_CHANNELS.Webhook]: {
          enabled: true,
          url: "https://hooks.example.com/all-api-hub",
        },
      },
    }

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await screen.findByText(
      "settings:taskNotifications.channels.telegram.title",
    )
    const telegramChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_TELEGRAM,
    )
    const feishuChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_FEISHU,
    )
    const dingtalkChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_DINGTALK,
    )
    const wecomChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WECOM,
    )
    const ntfyChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_NTFY,
    )
    const webhookChannel = document.getElementById(
      SETTINGS_ANCHORS.TASK_NOTIFICATIONS_CHANNEL_WEBHOOK,
    )
    if (
      !telegramChannel ||
      !feishuChannel ||
      !dingtalkChannel ||
      !wecomChannel ||
      !ntfyChannel ||
      !webhookChannel
    ) {
      throw new Error("Expected third-party channel settings rows")
    }

    await act(async () => {
      fireEvent.blur(
        within(telegramChannel).getByLabelText(
          "settings:taskNotifications.channels.telegram.botToken",
        ),
      )
      fireEvent.blur(
        within(telegramChannel).getByLabelText(
          "settings:taskNotifications.channels.telegram.chatId",
        ),
      )
      fireEvent.blur(
        within(feishuChannel).getByLabelText(
          "settings:taskNotifications.channels.feishu.webhookKey",
        ),
      )
      fireEvent.blur(
        within(dingtalkChannel).getByLabelText(
          "settings:taskNotifications.channels.dingtalk.webhookKey",
        ),
      )
      fireEvent.blur(
        within(dingtalkChannel).getByLabelText(
          "settings:taskNotifications.channels.dingtalk.secret",
        ),
      )
      fireEvent.blur(
        within(wecomChannel).getByLabelText(
          "settings:taskNotifications.channels.wecom.webhookKey",
        ),
      )
      fireEvent.blur(
        within(ntfyChannel).getByLabelText(
          "settings:taskNotifications.channels.ntfy.topicUrl",
        ),
      )
      fireEvent.blur(
        within(ntfyChannel).getByLabelText(
          "settings:taskNotifications.channels.ntfy.accessToken",
        ),
      )
      fireEvent.blur(
        within(webhookChannel).getByLabelText(
          "settings:taskNotifications.channels.webhook.url",
        ),
      )
    })

    expect(updateTaskNotificationsMock).not.toHaveBeenCalled()
  })

  it("updates the global switch, announcement switch, and per-task switch through the preferences context", async () => {
    hasPermissionMock.mockResolvedValue(true)

    render(<TaskNotificationSettings />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const globalTaskNotifications = (
      await screen.findByText("settings:taskNotifications.enable")
    ).closest(`[id="${SETTINGS_ANCHORS.TASK_NOTIFICATIONS_ENABLED}"]`)
    const globalSwitch = globalTaskNotifications?.querySelector(
      '[role="switch"]',
    ) as HTMLElement | null
    const autoCheckinTask = screen
      .getByText("settings:taskNotifications.tasks.autoCheckin")
      .closest(`[id="${SETTINGS_ANCHORS.TASK_NOTIFICATIONS_AUTO_CHECKIN}"]`)
    const autoCheckinSwitch = autoCheckinTask?.querySelector(
      '[role="switch"]',
    ) as HTMLElement | null
    const siteAnnouncementNotifications = screen
      .getByText("settings:taskNotifications.siteAnnouncements.enable")
      .closest(
        `[id="${SETTINGS_ANCHORS.TASK_NOTIFICATIONS_SITE_ANNOUNCEMENTS}"]`,
      )
    const siteAnnouncementSwitch = siteAnnouncementNotifications?.querySelector(
      '[role="switch"]',
    ) as HTMLElement | null

    expect(
      screen.getByRole("switch", {
        name: "settings:taskNotifications.tasks.credentialAllowance",
      }),
    ).toBeInTheDocument()
    expect(globalSwitch).not.toBeNull()
    expect(autoCheckinSwitch).not.toBeNull()
    expect(siteAnnouncementSwitch).not.toBeNull()

    fireEvent.click(globalSwitch!)
    fireEvent.click(autoCheckinSwitch!)
    fireEvent.click(siteAnnouncementSwitch!)

    await waitFor(() => {
      expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
        enabled: false,
      })
    })

    expect(updateTaskNotificationsMock).toHaveBeenCalledWith({
      tasks: {
        [TASK_NOTIFICATION_TASKS.AutoCheckin]: false,
      },
    })
    expect(updateSiteAnnouncementNotificationsMock).toHaveBeenCalledWith({
      notificationEnabled: false,
    })
    expect(showUpdateToastMock).toHaveBeenCalledWith(
      expect.objectContaining({ ok: true }),
      "settings:taskNotifications.enable",
    )
    expect(showUpdateToastMock).toHaveBeenCalledWith(
      expect.objectContaining({ ok: true }),
      "settings:taskNotifications.tasksLabel",
    )
    expect(showUpdateToastMock).toHaveBeenCalledWith(
      true,
      "settings:taskNotifications.siteAnnouncements.enable",
    )
  })
})
