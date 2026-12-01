import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { TempWindowFallbackReminderGate } from "~/features/AccountManagement/components/TempWindowFallbackReminderGate"
import { TEMP_WINDOW_HEALTH_STATUS_CODES } from "~/types"

const {
  accountDataState,
  tempWindowFallbackState,
  getTempWindowFallbackBlockStatusMock,
  reminderPreferenceState,
  updateTempWindowFallbackReminderMock,
} = vi.hoisted(() => ({
  accountDataState: {
    displayData: [] as any[],
  },
  tempWindowFallbackState: {
    enabled: true,
    automaticFeatureBypass: {
      account_refresh: true,
      balance_history: true,
      checkin: true,
      redemption_assist: true,
      ldoh_site_lookup: true,
      key_management: true,
      model_list: true,
      managed_site_channels: true,
      managed_site_model_sync: true,
    },
    tempContextMode: "composite",
  },
  getTempWindowFallbackBlockStatusMock: vi.fn(),
  reminderPreferenceState: {
    dismissed: false,
  },
  updateTempWindowFallbackReminderMock: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("~/contexts/UserPreferencesContext", () => ({
  useUserPreferencesContext: () => ({
    tempWindowFallback: tempWindowFallbackState,
    tempWindowFallbackReminder: reminderPreferenceState,
    updateTempWindowFallbackReminder: (...args: unknown[]) =>
      updateTempWindowFallbackReminderMock(...args),
  }),
}))

vi.mock("~/utils/browser/tempWindowFetch", () => ({
  getTempWindowFallbackBlockStatus: (...args: unknown[]) =>
    getTempWindowFallbackBlockStatusMock(...args),
}))

vi.mock("~/features/AccountManagement/data/AccountDataContext", () => ({
  useAccountDataContext: () => ({
    displayData: accountDataState.displayData,
  }),
}))

vi.mock(
  "~/features/AccountManagement/components/TempWindowFallbackReminderDialog",
  () => ({
    TempWindowFallbackReminderDialog: ({
      isOpen,
      issue,
      onClose,
      onNeverRemind,
    }: {
      isOpen: boolean
      issue: { accountName: string; settingsTab: string }
      onClose: () => void
      onNeverRemind: () => Promise<void> | void
    }) => (
      <section
        data-testid="temp-window-fallback-reminder"
        data-account-name={issue.accountName}
        data-open={String(isOpen)}
        data-settings-tab={issue.settingsTab}
      >
        <button type="button" onClick={onClose}>
          close reminder
        </button>
        <button
          type="button"
          onClick={() => {
            void onNeverRemind()
          }}
        >
          never remind
        </button>
      </section>
    ),
  }),
)

describe("TempWindowFallbackReminderGate", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    accountDataState.displayData = []
    tempWindowFallbackState.enabled = true
    tempWindowFallbackState.automaticFeatureBypass = {
      account_refresh: true,
      balance_history: true,
      checkin: true,
      redemption_assist: true,
      ldoh_site_lookup: true,
      key_management: true,
      model_list: true,
      managed_site_channels: true,
      managed_site_model_sync: true,
    }
    reminderPreferenceState.dismissed = false
    getTempWindowFallbackBlockStatusMock.mockResolvedValue({
      kind: "available",
      code: null,
      reason: null,
    })
  })

  it("renders nothing when there is no temp-window fallback issue", () => {
    render(<TempWindowFallbackReminderGate />)

    expect(
      screen.queryByTestId("temp-window-fallback-reminder"),
    ).not.toBeInTheDocument()
  })

  it("does not check settings or render a reminder for invalid invocation context", async () => {
    accountDataState.displayData = [
      {
        id: "acc-invalid",
        name: "Retry locally",
        health: {
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.POLICY_CONTEXT_INVALID,
        },
      },
    ]

    render(<TempWindowFallbackReminderGate />)

    await waitFor(() => {
      expect(getTempWindowFallbackBlockStatusMock).not.toHaveBeenCalled()
      expect(
        screen.queryByTestId("temp-window-fallback-reminder"),
      ).not.toBeInTheDocument()
    })
  })

  it("ignores an invalid invocation-context result from the shared fallback gate", async () => {
    accountDataState.displayData = [
      {
        id: "acc-disabled",
        name: "Stale issue",
        health: {
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
        },
      },
    ]
    getTempWindowFallbackBlockStatusMock.mockResolvedValue({
      kind: "blocked",
      code: TEMP_WINDOW_HEALTH_STATUS_CODES.POLICY_CONTEXT_INVALID,
      reason: "missing_execution",
    })

    render(<TempWindowFallbackReminderGate />)

    await waitFor(() => {
      expect(
        screen.queryByTestId("temp-window-fallback-reminder"),
      ).not.toBeInTheDocument()
    })
  })

  it("renders nothing for a stale disabled issue when the shared fallback gate reports no current block", async () => {
    accountDataState.displayData = [
      {
        id: "acc-1",
        name: "Relay",
        health: {
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
        },
      },
    ]

    render(<TempWindowFallbackReminderGate />)

    await waitFor(() => {
      expect(
        screen.queryByTestId("temp-window-fallback-reminder"),
      ).not.toBeInTheDocument()
    })
  })

  it("opens once for the first disabled issue when the shared fallback gate reports disabled and stays unmounted after the user dismisses it in the same session", async () => {
    accountDataState.displayData = [
      {
        id: "acc-1",
        name: "Relay",
        health: {
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
        },
      },
    ]
    getTempWindowFallbackBlockStatusMock.mockResolvedValue({
      kind: "blocked",
      code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
      reason: "master_disabled",
    })

    const { rerender } = render(<TempWindowFallbackReminderGate />)

    expect(
      await screen.findByTestId("temp-window-fallback-reminder"),
    ).toHaveAttribute("data-account-name", "Relay")
    expect(
      await screen.findByTestId("temp-window-fallback-reminder"),
    ).toHaveAttribute("data-settings-tab", "refresh")
    await waitFor(() => {
      expect(
        screen.getByTestId("temp-window-fallback-reminder"),
      ).toHaveAttribute("data-open", "true")
    })

    fireEvent.click(screen.getByRole("button", { name: "close reminder" }))

    await waitFor(() => {
      expect(
        screen.queryByTestId("temp-window-fallback-reminder"),
      ).not.toBeInTheDocument()
    })

    rerender(<TempWindowFallbackReminderGate />)

    await waitFor(() => {
      expect(
        screen.queryByTestId("temp-window-fallback-reminder"),
      ).not.toBeInTheDocument()
    })
  })

  it("renders nothing for a stale permission issue when the shared fallback gate reports disabled instead", async () => {
    accountDataState.displayData = [
      {
        id: "acc-3",
        name: "Relay",
        health: {
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED,
        },
      },
    ]
    getTempWindowFallbackBlockStatusMock.mockResolvedValue({
      kind: "blocked",
      code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
      reason: "master_disabled",
    })

    render(<TempWindowFallbackReminderGate />)

    await waitFor(() => {
      expect(
        screen.queryByTestId("temp-window-fallback-reminder"),
      ).not.toBeInTheDocument()
    })
  })

  it("does not keep showing a stale reminder while a new block check is pending", async () => {
    accountDataState.displayData = [
      {
        id: "acc-4",
        name: "Relay",
        health: {
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
        },
      },
    ]
    tempWindowFallbackState.enabled = false

    let resolveSecondCheck:
      | ((value: { kind: "available"; code: null; reason: null }) => void)
      | undefined

    getTempWindowFallbackBlockStatusMock
      .mockResolvedValueOnce({
        kind: "blocked",
        code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
        reason: "master_disabled",
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecondCheck = resolve
          }),
      )

    const { rerender } = render(<TempWindowFallbackReminderGate />)

    expect(
      await screen.findByTestId("temp-window-fallback-reminder"),
    ).toHaveAttribute("data-open", "true")

    tempWindowFallbackState.enabled = true
    rerender(<TempWindowFallbackReminderGate />)

    await waitFor(() => {
      expect(
        screen.queryByTestId("temp-window-fallback-reminder"),
      ).not.toBeInTheDocument()
    })

    resolveSecondCheck?.({
      kind: "available",
      code: null,
      reason: null,
    })

    await waitFor(() => {
      expect(
        screen.queryByTestId("temp-window-fallback-reminder"),
      ).not.toBeInTheDocument()
    })
  })

  it("keeps the dialog unmounted when the reminder is already dismissed and still persists the never-remind action once re-enabled", async () => {
    accountDataState.displayData = [
      {
        id: "acc-2",
        name: "Permission blocked",
        health: {
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED,
        },
      },
    ]
    reminderPreferenceState.dismissed = true
    getTempWindowFallbackBlockStatusMock.mockResolvedValue({
      kind: "blocked",
      code: TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED,
      reason: "permission_required",
    })

    const { rerender } = render(<TempWindowFallbackReminderGate />)

    await waitFor(() => {
      expect(
        screen.queryByTestId("temp-window-fallback-reminder"),
      ).not.toBeInTheDocument()
    })

    reminderPreferenceState.dismissed = false
    rerender(<TempWindowFallbackReminderGate />)

    expect(
      await screen.findByTestId("temp-window-fallback-reminder"),
    ).toHaveAttribute("data-settings-tab", "permissions")
    fireEvent.click(await screen.findByRole("button", { name: "never remind" }))

    await waitFor(() => {
      expect(updateTempWindowFallbackReminderMock).toHaveBeenCalledWith({
        dismissed: true,
      })
    })
  })
})
