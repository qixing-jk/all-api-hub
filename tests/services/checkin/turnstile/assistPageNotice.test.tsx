import { afterEach, expect, it, vi } from "vitest"

import { LOGIN_VERIFICATION_REASONS } from "~/constants/browserLogin"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { showTurnstileAssistPageNotice } from "~/services/checkin/turnstile/assistPageNotice"

const { send } = vi.hoisted(() => ({
  send: vi.fn(),
}))
vi.mock("~/utils/browser/runtimeMessages", () => ({ sendRuntimeMessage: send }))
afterEach(() => vi.restoreAllMocks())
const message = {
  action: RuntimeActionIds.TurnstileAssistPageNotice,
  requestId: "request",
} as const
it("opens the check-in verification context after login has completed", () => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
  vi.spyOn(document, "hasFocus").mockReturnValue(true)
  const notify = { info: vi.fn(), dismiss: vi.fn() }
  showTurnstileAssistPageNotice({ ...message, reason: "check-in" }, notify)
  expect(notify.info.mock.calls[0]![1].action.label).toBe(
    "shieldBypass:notification.openVerification",
  )
})

it("identifies the extension and links directly to reminder settings without opening verification", async () => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
  vi.spyOn(document, "hasFocus").mockReturnValue(true)
  const notify = { info: vi.fn(), dismiss: vi.fn() }
  showTurnstileAssistPageNotice(message, notify)
  const options = notify.info.mock.calls[0]![1]
  expect(options.title).toBeTruthy()
  send.mockResolvedValue({ success: true })
  await options.secondaryAction.onClick()
  expect(send).toHaveBeenLastCalledWith({
    action: RuntimeActionIds.OpenSettingsTurnstileAssist,
  })
  send.mockResolvedValue({ success: false })
  await expect(options.secondaryAction.onClick()).rejects.toThrow()
})

it("does not claim delivery on hidden or unfocused pages", () => {
  const notify = { info: vi.fn(), dismiss: vi.fn() }
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
  expect(showTurnstileAssistPageNotice(message, notify)).toBe(false)
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
  vi.spyOn(document, "hasFocus").mockReturnValue(false)
  expect(showTurnstileAssistPageNotice(message, notify)).toBe(false)
  expect(notify.info).not.toHaveBeenCalled()
})

it.each([undefined, { presented: false }])(
  "provides an action for the live request and removes ended reminders even on hidden pages",
  async (response) => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
    vi.spyOn(document, "hasFocus").mockReturnValue(true)
    const notify = { info: vi.fn(), dismiss: vi.fn() }
    expect(showTurnstileAssistPageNotice(message, notify)).toBe(true)
    send.mockResolvedValue(response)
    await notify.info.mock.calls[0]![1].action.onClick()
    expect(send).toHaveBeenCalledWith({
      action: RuntimeActionIds.TurnstileAssistOpen,
      requestId: "request",
    })
    expect(notify.dismiss).toHaveBeenCalledWith("turnstile-assist:request")
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden")
    expect(
      showTurnstileAssistPageNotice({ ...message, dismiss: true }, notify),
    ).toBe(true)
  },
)

it("distinguishes a refused focus from a finished verification", async () => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
  vi.spyOn(document, "hasFocus").mockReturnValue(true)
  const notify = { info: vi.fn(), dismiss: vi.fn() }
  showTurnstileAssistPageNotice(message, notify)
  send.mockResolvedValue({ presented: false, reason: "focus_failed" })
  await notify.info.mock.calls[0]![1].action.onClick()
  expect(notify.info).toHaveBeenLastCalledWith(
    "shieldBypass:notification.loginFocusFailed",
    { duration: 5000 },
  )
})

it("rejects invalid or blank request IDs", () => {
  const notify = { info: vi.fn(), dismiss: vi.fn() }
  expect(
    showTurnstileAssistPageNotice(
      { action: RuntimeActionIds.TurnstileAssistPageNotice, requestId: "" },
      notify,
    ),
  ).toBe(false)
  expect(
    showTurnstileAssistPageNotice(
      { action: RuntimeActionIds.TurnstileAssistPageNotice, requestId: "   " },
      notify,
    ),
  ).toBe(false)
  expect(
    showTurnstileAssistPageNotice(
      {
        action: RuntimeActionIds.TurnstileAssistPageNotice,
        requestId: null as any,
      },
      notify,
    ),
  ).toBe(false)
})

it.each(["login-session", "login"] as const)(
  "offers the native login action with reason %s",
  (reason) => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
    vi.spyOn(document, "hasFocus").mockReturnValue(true)
    const notify = { info: vi.fn(), dismiss: vi.fn() }
    expect(showTurnstileAssistPageNotice({ ...message, reason }, notify)).toBe(
      true,
    )
    const [body, options] = notify.info.mock.calls[0]!
    expect(body).toBe(
      reason === "login-session"
        ? "shieldBypass:notification.loginSessionBody"
        : "shieldBypass:notification.loginAssistBody",
    )
    expect(options.action.label).toBe("shieldBypass:notification.openLogin")
  },
)

it.each([true, false])(
  "labels and limits authorization reminders to the remaining window (check-in %s)",
  (checkIn) => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
    vi.spyOn(document, "hasFocus").mockReturnValue(true)
    vi.spyOn(Date, "now").mockReturnValue(1000)
    const notify = { info: vi.fn(), dismiss: vi.fn() }
    const request = {
      ...message,
      reason: LOGIN_VERIFICATION_REASONS.Login,
      authorization: {
        account: "alice",
        site: "AgentRouter",
        provider: "Linux DO",
        deadline: 16000,
        checkIn,
      },
    } as const
    expect(showTurnstileAssistPageNotice(request, notify)).toBe(true)
    expect(notify.info).toHaveBeenCalledWith(
      "shieldBypass:notification.authorizationBody",
      expect.objectContaining({
        title: checkIn
          ? "shieldBypass:notification.checkInAuthorization"
          : "shieldBypass:notification.loginAuthorization",
        position: "top-center",
        duration: 15000,
        banner: true,
        style: expect.objectContaining({ alignItems: "flex-start" }),
      }),
    )
    vi.mocked(Date.now).mockReturnValue(16001)
    expect(showTurnstileAssistPageNotice(request, notify)).toBe(false)
  },
)
