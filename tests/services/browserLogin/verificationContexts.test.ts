import { afterEach, expect, it, vi } from "vitest"

import {
  clearAuthorizationNotice,
  LOGIN_NOTICE_PORT,
  registerLoginVerificationContext,
  requestLoginVerificationAssist,
} from "~/services/browserLogin/verificationContexts"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it.each(["opened", "expired", "disconnected", "dismissed", "quiet"])(
  "only acknowledges an open while the page owns a live authorization (%s)",
  async (mode) => {
    vi.useFakeTimers()
    const port = {
      onMessage: { addListener: vi.fn() },
      onDisconnect: { addListener: vi.fn() },
      postMessage: vi.fn(),
      disconnect: vi.fn(),
    }
    const connect = vi.fn(() => port)
    vi.stubGlobal("browser", { runtime: { connect } })
    const onOpened = vi.fn()
    const authorization = {
      account: "member",
      provider: "GitHub",
      site: "Site",
      deadline: Date.now() + 45_000,
      checkIn: false,
    }
    const id = "recovery"
    await expect(requestLoginVerificationAssist(id)).resolves.toBe(false)
    expect(connect).not.toHaveBeenCalled()
    const dispose = registerLoginVerificationContext(id, {
      tabId: 4,
      ownerWindowId: 7,
      authorization,
      onOpened,
    })
    try {
      const delivered = requestLoginVerificationAssist(id)
      expect(connect).toHaveBeenCalledWith({ name: LOGIN_NOTICE_PORT })
      expect(port.postMessage).toHaveBeenCalledWith({
        tabId: 4,
        ownerWindowId: 7,
        authorization,
      })
      const receive = port.onMessage.addListener.mock.calls[0]![0]
      const disconnected = port.onDisconnect.addListener.mock.calls[0]![0]
      receive({ presented: mode !== "quiet" })
      await expect(delivered).resolves.toBe(mode !== "quiet")
      if (mode === "quiet") expect(port.disconnect).toHaveBeenCalledOnce()
      else {
        await vi.advanceTimersByTimeAsync(20_000)
        expect(port.postMessage).toHaveBeenCalledWith({ keepAlive: true })
        if (mode === "disconnected") disconnected()
        if (mode === "dismissed") clearAuthorizationNotice(id)
        if (mode === "expired") await vi.advanceTimersByTimeAsync(25_000)
      }
      receive({ opened: true })
      if (mode === "opened") {
        expect(onOpened).toHaveBeenCalledOnce()
        expect(port.postMessage).toHaveBeenLastCalledWith({ accepted: true })
        disconnected()
      } else {
        expect(onOpened).not.toHaveBeenCalled()
        expect(port.postMessage).not.toHaveBeenCalledWith({ accepted: true })
      }
      port.postMessage.mockClear()
      await vi.advanceTimersByTimeAsync(21_000)
      expect(port.postMessage).not.toHaveBeenCalled()
    } finally {
      dispose()
    }
  },
)
