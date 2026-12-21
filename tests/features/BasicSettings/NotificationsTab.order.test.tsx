import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import NotificationsTab from "~/features/BasicSettings/components/tabs/Notifications/NotificationsTab"
import { userPreferences } from "~/services/preferences/userPreferences"
import { render, screen, waitFor } from "~~/tests/test-utils/render"

vi.mock(
  "~/features/BasicSettings/components/tabs/Notifications/TaskNotificationSettings",
  () => ({
    default: () => <section data-testid="task-notification-settings" />,
  }),
)

describe("NotificationsTab", () => {
  it("resets quiet verification reminders to the in-page channel", async () => {
    const user = userEvent.setup()
    render(<NotificationsTab />)
    const page = await screen.findByRole("switch", {
      name: /shieldTurnstileAssistPage/,
    })
    await user.click(page)
    await waitFor(() => expect(page).not.toBeChecked())
    const reset = screen.getByRole("button", { name: "common:actions.reset" })
    await user.click(reset)
    await waitFor(() => expect(page).toBeChecked())
    expect(reset).toBeDisabled()
    expect(
      (await userPreferences.getPreferences()).tempWindowFallback
        ?.turnstileAssistPresentation,
    ).toBe("page")
  })

  it("shows verification reminders and task notifications without site announcement polling settings", async () => {
    render(<NotificationsTab />)

    expect(
      await screen.findByRole("switch", { name: /shieldTurnstileAssistPage/ }),
    ).toBeChecked()
    expect(
      screen.getByRole("switch", { name: /shieldTurnstileAssistNotify/ }),
    ).not.toBeChecked()
    expect(screen.getByTestId("task-notification-settings")).toBeInTheDocument()
    expect(
      screen.queryByTestId("site-announcement-settings"),
    ).not.toBeInTheDocument()
  })
})
