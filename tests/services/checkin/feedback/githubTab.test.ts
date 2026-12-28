import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import {
  CHECKIN_FEEDBACK_ISSUE_LIMITS,
  CHECKIN_FEEDBACK_ISSUE_TEMPLATE,
  CHECKIN_FEEDBACK_ISSUE_URL,
} from "~/services/checkin/feedback/githubIssue"
import {
  dismissCheckInFeedbackTabHint,
  openCheckInFeedbackIssueTab,
  setupCheckInFeedbackTabHints,
} from "~/services/checkin/feedback/githubTab"
import { CHECKIN_FEEDBACK_TAB_HINT_PREFIX } from "~/services/core/storageKeys"
import { createDeferred } from "~~/tests/test-utils/deferred"

const url = `${CHECKIN_FEEDBACK_ISSUE_URL}?template=${CHECKIN_FEEDBACK_ISSUE_TEMPLATE}`
const hint = {
  report: "Site and diagnostics",
  feedback: "diagnostics",
}
let values: Record<string, unknown>
let updated: (id: number, change: unknown, tab: unknown) => void
let removed: (id: number) => void
let cleanup: (() => void) | undefined
beforeEach(() => {
  values = {}
  vi.stubGlobal("browser", {
    alarms: {
      create: vi.fn(),
      clear: vi.fn(),
      onAlarm: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    tabs: {
      sendMessage: vi.fn().mockResolvedValue({ presented: true }),
      create: vi.fn().mockResolvedValue({ id: 73 }),
      update: vi.fn().mockImplementation(async () => {
        expect(Object.keys(values)).toHaveLength(1)
        return { id: 73, url }
      }),
      onUpdated: {
        addListener: vi.fn((fn) => {
          updated = fn
        }),
        removeListener: vi.fn(),
      },
      onRemoved: {
        addListener: vi.fn((fn) => {
          removed = fn
        }),
        removeListener: vi.fn(),
      },
    },
    storage: {
      session: {
        get: vi.fn(async (key: string) => ({ [key]: values[key] })),
        set: vi.fn(async (next) => {
          Object.assign(values, next)
        }),
        remove: vi.fn(async (key: string) => {
          delete values[key]
        }),
      },
    },
  })
})
afterEach(() => {
  cleanup?.()
  cleanup = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("GitHub feedback tab guidance", () => {
  it("rejects malformed URLs and missing tab IDs before arming guidance", async () => {
    await expect(openCheckInFeedbackIssueTab("invalid", hint)).rejects.toThrow(
      "Invalid feedback",
    )
    vi.mocked(browser.tabs.create).mockResolvedValueOnce({} as browser.tabs.Tab)
    await expect(openCheckInFeedbackIssueTab(url, hint)).rejects.toThrow(
      "not created",
    )
    expect(Object.keys(values)).toHaveLength(0)
    expect(browser.tabs.update).not.toHaveBeenCalled()
  })

  it("never delivers report text to another template, login, or an unrelated issue", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await expect(
      openCheckInFeedbackIssueTab(url + "&template=other", hint),
    ).rejects.toThrow()
    await openCheckInFeedbackIssueTab(url, hint)
    for (const other of [
      "https://github.com/login",
      url.replace(CHECKIN_FEEDBACK_ISSUE_TEMPLATE, "other.yml"),
    ]) {
      updated(73, { status: "complete" }, { url: other })
    }
    await vi.waitFor(() =>
      expect(browser.tabs.sendMessage).toHaveBeenCalledTimes(2),
    )
    expect(
      JSON.stringify(vi.mocked(browser.tabs.sendMessage).mock.calls),
    ).not.toContain("diagnostics")
  })

  it("reports unavailable delivery and expires an idle tab without another navigation", async () => {
    let alarm!: (args: { name: string }) => void
    const create = vi.fn()
    vi.stubGlobal("browser", {
      ...browser,
      alarms: {
        create,
        clear: vi.fn(),
        onAlarm: {
          addListener: (fn: typeof alarm) => {
            alarm = fn
          },
          removeListener: vi.fn(),
        },
      },
    })
    cleanup = setupCheckInFeedbackTabHints()
    vi.mocked(browser.tabs.sendMessage).mockRejectedValueOnce(
      new Error("Host access denied"),
    )
    const { delivery } = await openCheckInFeedbackIssueTab(url, hint)
    updated(73, { status: "complete" }, { url })
    await expect(delivery).resolves.toBe(false)
    expect(create).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ when: expect.any(Number) }),
    )
    alarm({ name: "unrelated" })
    expect(browser.storage.session.remove).not.toHaveBeenCalled()
    alarm({ name: create.mock.calls[0]![0] })
    await vi.waitFor(() => expect(Object.keys(values)).toHaveLength(0))
  })

  it("leaves a slow delivery unconfirmed and still fills when the page finishes loading", async () => {
    vi.useFakeTimers()
    try {
      cleanup = setupCheckInFeedbackTabHints()
      const { delivery } = await openCheckInFeedbackIssueTab(url, hint)
      await vi.advanceTimersByTimeAsync(
        CHECKIN_FEEDBACK_ISSUE_LIMITS.presentationTimeoutMs,
      )
      await expect(delivery).resolves.toBeUndefined()
      expect(Object.keys(values)).toHaveLength(1)
      updated(73, { status: "complete" }, { url })
      await vi.advanceTimersByTimeAsync(0)
      expect(browser.tabs.sendMessage).toHaveBeenCalledWith(
        73,
        expect.objectContaining({ hint: expect.objectContaining(hint) }),
        { frameId: 0 },
      )
    } finally {
      vi.useRealTimers()
    }
  })
  it("does not retain a report when its expiry cannot be scheduled", async () => {
    vi.stubGlobal("browser", { ...browser, alarms: undefined })
    cleanup = setupCheckInFeedbackTabHints()
    vi.mocked(browser.tabs.update).mockResolvedValueOnce({
      id: 73,
    } as browser.tabs.Tab)
    const { delivery } = await openCheckInFeedbackIssueTab(url, hint)
    expect(Object.keys(values)).toHaveLength(0)
    await expect(delivery).resolves.toBe(false)
    removed(73)
    expect(browser.storage.session.remove).toHaveBeenCalledOnce()
  })
  it("never stores the report before the expiry alarm is registered", async () => {
    const alarm = createDeferred<void>()
    vi.stubGlobal("browser", {
      ...browser,
      alarms: { ...browser.alarms, create: vi.fn(() => alarm.promise) },
    })
    const opening = openCheckInFeedbackIssueTab(url, hint)
    await vi.waitFor(() => expect(browser.alarms.create).toHaveBeenCalledOnce())
    expect(browser.storage.session.set).not.toHaveBeenCalled()
    alarm.resolve()
    await opening
    expect(Object.keys(values)).toHaveLength(1)
  })

  it.each(["alarm", "storage"])(
    "does not revive a dismissed report during %s setup",
    async (phase) => {
      cleanup = setupCheckInFeedbackTabHints()
      const gate = createDeferred<void>()
      if (phase === "alarm") {
        vi.stubGlobal("browser", {
          ...browser,
          alarms: { ...browser.alarms, create: vi.fn(() => gate.promise) },
        })
      } else {
        vi.mocked(browser.storage.session.set).mockImplementationOnce(
          async (next) => {
            await gate.promise
            Object.assign(values, next)
          },
        )
      }
      const opening = openCheckInFeedbackIssueTab(url, hint)
      await vi.waitFor(() =>
        expect(
          phase === "alarm"
            ? browser.alarms.create
            : browser.storage.session.set,
        ).toHaveBeenCalledOnce(),
      )
      if (phase === "alarm") await dismissCheckInFeedbackTabHint(73)
      else removed(73)
      gate.resolve()
      await expect(opening).rejects.toThrow("cancelled")
      expect(values).toEqual({})
      if (phase === "alarm")
        expect(browser.storage.session.set).not.toHaveBeenCalled()
      expect(browser.tabs.update).not.toHaveBeenCalled()
      expect(browser.alarms.clear).toHaveBeenCalled()
    },
  )

  it.each([1, 2])(
    "never replays an expired report after %i failed removals",
    async (failures) => {
      cleanup = setupCheckInFeedbackTabHints()
      await openCheckInFeedbackIssueTab(url, hint)
      const alarm = vi.mocked(browser.alarms.onAlarm.addListener).mock
        .calls[0]![0]
      vi.spyOn(Date, "now").mockReturnValue(
        Date.now() + CHECKIN_FEEDBACK_ISSUE_LIMITS.hintLifetimeMs + 1,
      )
      for (let attempt = 0; attempt < failures; attempt++) {
        vi.mocked(browser.storage.session.remove).mockRejectedValueOnce(
          new Error("unavailable"),
        )
      }
      await alarm({ name: Object.keys(values)[0]!, scheduledTime: Date.now() })
      expect(browser.storage.session.remove).toHaveBeenCalledTimes(2)
      if (failures === 1) expect(values).toEqual({})
      updated(73, { status: "complete" }, { url })
      await vi.waitFor(() => expect(values).toEqual({}))
      expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
    },
  )

  it("opens without storing the report if alarm creation fails", async () => {
    vi.mocked(browser.alarms.create).mockRejectedValueOnce(
      new Error("unavailable"),
    )
    vi.mocked(browser.tabs.update).mockResolvedValueOnce({
      id: 73,
    } as browser.tabs.Tab)
    const { delivery } = await openCheckInFeedbackIssueTab(url, hint)
    await expect(delivery).resolves.toBe(false)
    expect(browser.tabs.update).toHaveBeenCalledWith(73, { url, active: true })
    expect(browser.storage.session.set).not.toHaveBeenCalled()
    expect(values).toEqual({})
    expect(browser.alarms.clear).toHaveBeenCalledOnce()
  })

  it("recovers on a later update after a session read fails", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    const { delivery } = await openCheckInFeedbackIssueTab(url, hint)
    vi.mocked(browser.storage.session.get).mockRejectedValueOnce(
      new Error("unavailable"),
    )
    updated(73, { status: "complete" }, { url })
    await vi.waitFor(() =>
      expect(browser.storage.session.get).toHaveBeenCalledOnce(),
    )
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
    updated(73, { status: "complete" }, { url })
    await expect(delivery).resolves.toBe(true)
    expect(browser.tabs.sendMessage).toHaveBeenCalledOnce()
  })

  it("clears the armed hint when navigation fails", async () => {
    vi.mocked(browser.tabs.update).mockRejectedValueOnce(
      new Error("navigation failed"),
    )
    await expect(openCheckInFeedbackIssueTab(url, hint)).rejects.toThrow(
      "navigation failed",
    )
    expect(Object.keys(values)).toHaveLength(0)
  })

  it("ignores incomplete and initial blank updates and accepts composer URL changes", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await openCheckInFeedbackIssueTab(url, hint)
    updated(73, { url: "about:blank" }, {})
    updated(73, { status: "loading" }, { url })
    updated(73, { url }, { status: "loading" })
    updated(73, { status: "complete" }, {})
    updated(73, { url: "invalid" }, {})
    await Promise.resolve()
    expect(browser.storage.session.get).not.toHaveBeenCalled()
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
    updated(73, { url }, {})
    await vi.waitFor(() =>
      expect(browser.tabs.sendMessage).toHaveBeenCalledOnce(),
    )
  })

  it("retires a draft if a loading composer is replaced by a blank page", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await openCheckInFeedbackIssueTab(url, hint)
    updated(73, { url }, { status: "loading" })
    updated(73, { url: "about:blank" }, { status: "loading" })
    await vi.waitFor(() => expect(values).toEqual({}))
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
  })

  it("arms only the created tab before navigation and restores its hint after login", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await openCheckInFeedbackIssueTab(url, hint)
    expect(browser.tabs.create).toHaveBeenCalledWith(
      expect.objectContaining({ url: "about:blank", active: false }),
    )
    expect(browser.tabs.update).toHaveBeenCalledWith(73, { url, active: true })
    updated(73, { status: "complete" }, { url: "https://github.com/login" })
    updated(74, { status: "complete" }, { url })
    await vi.waitFor(() =>
      expect(browser.tabs.sendMessage).toHaveBeenCalledWith(
        73,
        expect.objectContaining({
          hint: expect.objectContaining({ withdraw: true }),
        }),
        { frameId: 0 },
      ),
    )
    vi.mocked(browser.tabs.sendMessage).mockClear()
    updated(73, { status: "complete" }, { url })
    await vi.waitFor(() =>
      expect(browser.tabs.sendMessage).toHaveBeenCalledWith(
        73,
        expect.objectContaining({
          action: RuntimeActionIds.ContentCheckInFeedbackHint,
        }),
        { frameId: 0 },
      ),
    )
  })
  it("retains tab guidance across worker restart and clears closed or expired tabs", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await openCheckInFeedbackIssueTab(url, hint)
    cleanup()
    cleanup = setupCheckInFeedbackTabHints()
    updated(73, { status: "complete" }, { url })
    await vi.waitFor(() =>
      expect(browser.tabs.sendMessage).toHaveBeenCalledOnce(),
    )
    removed(73)
    await vi.waitFor(() => expect(Object.keys(values)).toHaveLength(0))
    await openCheckInFeedbackIssueTab(url, hint)
    vi.spyOn(Date, "now").mockReturnValue(
      Date.now() + CHECKIN_FEEDBACK_ISSUE_LIMITS.hintLifetimeMs + 1,
    )
    updated(73, { status: "complete" }, { url })
    await vi.waitFor(() => expect(Object.keys(values)).toHaveLength(0))
    expect(browser.tabs.sendMessage).toHaveBeenCalledOnce()
  })

  it("keeps the tab usable if injection fails and retries on its next page update", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await openCheckInFeedbackIssueTab(url, hint)
    vi.mocked(browser.tabs.sendMessage).mockRejectedValueOnce(
      new Error("Host access denied"),
    )
    updated(73, { status: "complete" }, { url })
    await vi.waitFor(() =>
      expect(browser.tabs.sendMessage).toHaveBeenCalledOnce(),
    )
    expect(Object.keys(values)).toHaveLength(1)
    updated(73, { status: "complete" }, { url })
    await vi.waitFor(() =>
      expect(browser.tabs.sendMessage).toHaveBeenCalledTimes(2),
    )
  })

  it("rejects unrelated destinations and still navigates if session storage is unavailable", async () => {
    await expect(
      openCheckInFeedbackIssueTab("https://example.com/issues/new", hint),
    ).rejects.toThrow()
    expect(browser.tabs.create).not.toHaveBeenCalled()
    vi.mocked(browser.storage.session.set).mockRejectedValueOnce(
      new Error("unavailable"),
    )
    vi.mocked(browser.tabs.update).mockResolvedValueOnce({
      id: 73,
    } as browser.tabs.Tab)
    await openCheckInFeedbackIssueTab(url, hint)
    expect(browser.tabs.update).toHaveBeenCalledWith(73, { url, active: true })
  })
  it("blocks reload while a user dismissal is pending or fails", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await openCheckInFeedbackIssueTab(url, hint)
    let reject!: (error: Error) => void
    vi.mocked(browser.storage.session.remove).mockImplementationOnce(
      () =>
        new Promise<void>((_, fail) => {
          reject = fail
        }),
    )
    const dismissal = dismissCheckInFeedbackTabHint(73)
    updated(73, { status: "complete" }, { url })
    await new Promise((resolve) => setTimeout(resolve, 0))
    reject(new Error("storage unavailable"))
    await expect(dismissal).rejects.toThrow("storage unavailable")
    updated(73, { status: "complete" }, { url })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
    await dismissCheckInFeedbackTabHint(73)
    expect(Object.keys(values)).toHaveLength(0)
  })

  it("retires pending guidance even when storage cannot be read on navigation away", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await openCheckInFeedbackIssueTab(url, hint)
    vi.mocked(browser.storage.session.get).mockRejectedValueOnce(
      new Error("unavailable"),
    )
    updated(73, { url: "https://example.org/" }, {})
    await vi.waitFor(() => expect(values).toEqual({}))
    expect(browser.storage.session.get).not.toHaveBeenCalled()
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
  })

  it("removes the exact tab key on a failed navigation-away read after worker restart", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    values[`${CHECKIN_FEEDBACK_TAB_HINT_PREFIX}91`] = { hint }
    values[`${CHECKIN_FEEDBACK_TAB_HINT_PREFIX}92`] = { hint }
    vi.mocked(browser.storage.session.get).mockRejectedValueOnce(
      new Error("unavailable"),
    )
    updated(91, { url: "https://example.org/" }, {})
    await vi.waitFor(() =>
      expect(Object.keys(values)).toEqual([
        `${CHECKIN_FEEDBACK_TAB_HINT_PREFIX}92`,
      ]),
    )
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
  })

  it.each(["about:blank", url + "&site-url=another"])(
    "retires a draft before any fallible read when leaving the original composer for %s",
    async (destination) => {
      cleanup = setupCheckInFeedbackTabHints()
      const { delivery } = await openCheckInFeedbackIssueTab(url, hint)
      updated(73, { status: "complete" }, { url })
      await expect(delivery).resolves.toBe(true)
      vi.mocked(browser.tabs.sendMessage).mockClear()
      const read = vi.mocked(browser.storage.session.get)
      read.mockClear().mockRejectedValueOnce(new Error("unavailable"))
      updated(73, { url: destination }, { status: "loading" })
      await vi.waitFor(() => expect(values).toEqual({}))
      expect(read).not.toHaveBeenCalled()
      updated(73, { status: "complete" }, { url })
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(
        JSON.stringify(vi.mocked(browser.tabs.sendMessage).mock.calls),
      ).not.toContain("diagnostics")
    },
  )

  it("recovers the original form identity when a suspended worker resumes", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await openCheckInFeedbackIssueTab(url, hint)
    const key = `${CHECKIN_FEEDBACK_TAB_HINT_PREFIX}94`
    values[key] = values[`${CHECKIN_FEEDBACK_TAB_HINT_PREFIX}73`]
    updated(94, { status: "complete" }, { url })
    await vi.waitFor(() =>
      expect(browser.tabs.sendMessage).toHaveBeenCalledOnce(),
    )
    vi.mocked(browser.storage.session.get).mockClear()
    updated(94, { url: url + "&summary=different" }, {})
    await vi.waitFor(() => expect(values[key]).toBeUndefined())
    expect(browser.storage.session.get).not.toHaveBeenCalled()
  })

  it("allows reordered fields but retires a different prefilled report", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    const original = url + "&site-url=first&summary=one+two"
    const { delivery } = await openCheckInFeedbackIssueTab(original, hint)
    updated(73, { url: url + "&summary=one%20two&site-url=first#form" }, {})
    await expect(delivery).resolves.toBe(true)
    vi.mocked(browser.tabs.sendMessage).mockClear()
    updated(73, { url: url + "&summary=one%20two&site-url=second" }, {})
    updated(73, { url: original }, {})
    await vi.waitFor(() => expect(values).toEqual({}))
    expect(browser.tabs.sendMessage).toHaveBeenCalledExactlyOnceWith(
      73,
      expect.objectContaining({ hint: { withdraw: true } }),
      { frameId: 0 },
    )
  })

  it("does not restore a draft when a new form opens before removal finishes", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await openCheckInFeedbackIssueTab(url, hint)
    updated(73, { url: "https://github.com/qixing-jk/all-api-hub/issues" }, {})
    updated(73, { url }, {})
    await vi.waitFor(() => expect(Object.keys(values)).toHaveLength(0))
    expect(
      JSON.stringify(vi.mocked(browser.tabs.sendMessage).mock.calls),
    ).not.toContain("diagnostics")
  })
  it("does not send a stale composer update after a new navigation", async () => {
    cleanup = setupCheckInFeedbackTabHints()
    await openCheckInFeedbackIssueTab(url, hint)
    updated(73, { status: "complete" }, { url })
    updated(73, { url: "https://example.org/" }, { status: "loading" })
    await vi.waitFor(() => expect(values).toEqual({}))
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled()
  })

  it("cancels a pending retry when the user dismisses the notice", async () => {
    vi.useFakeTimers()
    try {
      cleanup = setupCheckInFeedbackTabHints()
      await openCheckInFeedbackIssueTab(url, hint)
      vi.mocked(browser.tabs.sendMessage).mockRejectedValueOnce(
        new Error("Receiving end does not exist"),
      )
      updated(73, { status: "complete" }, { url })
      await vi.advanceTimersByTimeAsync(10)
      await dismissCheckInFeedbackTabHint(73)
      await vi.advanceTimersByTimeAsync(1500)
      expect(browser.tabs.sendMessage).toHaveBeenCalledOnce()
      expect(values).toEqual({})
    } finally {
      vi.useRealTimers()
    }
  })
  it("does not retry a pending send into a different page after navigation", async () => {
    vi.useFakeTimers()
    try {
      cleanup = setupCheckInFeedbackTabHints()
      await openCheckInFeedbackIssueTab(url, hint)
      vi.mocked(browser.tabs.sendMessage).mockRejectedValueOnce(
        new Error("Receiving end does not exist"),
      )
      updated(73, { status: "complete" }, { url })
      await vi.advanceTimersByTimeAsync(10)
      updated(73, { url: "https://example.org/" }, { status: "loading" })
      await vi.advanceTimersByTimeAsync(1500)
      expect(browser.tabs.sendMessage).toHaveBeenCalledOnce()
      expect(Object.keys(values)).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })
  it.each([
    "https://github.com/qixing-jk/all-api-hub/issues",
    url.replace(CHECKIN_FEEDBACK_ISSUE_TEMPLATE, "other.yml"),
    "https://github.com/qixing-jk/all-api-hub/issues/123",
  ])(
    "retires a pending draft on leaving for %s, even if the same tab reopens the template",
    async (destination) => {
      cleanup = setupCheckInFeedbackTabHints()
      await openCheckInFeedbackIssueTab(url, hint)
      updated(73, { status: "complete" }, { url })
      await vi.waitFor(() =>
        expect(browser.tabs.sendMessage).toHaveBeenCalledOnce(),
      )
      updated(73, { status: "complete" }, { url: destination })
      await vi.waitFor(() => expect(Object.keys(values)).toHaveLength(0))
      await vi.waitFor(() =>
        expect(browser.tabs.sendMessage).toHaveBeenCalledTimes(2),
      )
      expect(browser.tabs.sendMessage).toHaveBeenLastCalledWith(
        73,
        expect.objectContaining({
          hint: expect.objectContaining({ withdraw: true }),
        }),
        { frameId: 0 },
      )
      updated(73, { status: "complete" }, { url })
      await vi.waitFor(() =>
        expect(browser.storage.session.get).toHaveBeenCalledTimes(2),
      )
      expect(browser.tabs.sendMessage).toHaveBeenCalledTimes(2)
    },
  )
})
