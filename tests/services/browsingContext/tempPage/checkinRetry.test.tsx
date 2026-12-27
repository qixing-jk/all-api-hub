import { afterEach, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { handleTriggerCheckinPageAction } from "~/entrypoints/content/messageHandlers/handlers/checkinPage"
import * as identity from "~/services/accountBrowserSession/identityVerification"
import { executeTempWindowCheckinPageAction } from "~/services/browsingContext/tempPage/checkinTask"
import { tempWindowBackgroundRuntime } from "~/services/browsingContext/tempPage/runtime"
import * as verification from "~/services/checkin/pageVerification"
import { TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS as reasons } from "~/types/tempWindowFetch"
import { PAGE_VERIFICATION_STATUSES } from "~/types/turnstile"

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.replaceChildren()
})

const sessions = [
  { user: "96", reason: reasons.IdentityMismatch },
  { user: null, reason: reasons.IdentityMissing },
  { user: "82", reason: reasons.Clicked },
]

it.each(
  sessions.flatMap((session) => [
    { ...session, missed: 0 },
    { ...session, missed: 2 },
  ]),
)(
  "checks user $user at delivery after dashboard rendering ($missed missed messages)",
  async ({ user, reason, missed }) => {
    vi.useFakeTimers()
    const url = "https://ai.xmiaom.com/dashboard/overview"
    const click = vi.fn()
    let currentUser: string | null = "82"
    const verify = vi
      .spyOn(identity, "verifyAccountBrowserIdentity")
      .mockImplementation(async () => currentUser)
    vi.spyOn(verification, "waitForPageVerification").mockResolvedValue({
      status: PAGE_VERIFICATION_STATUSES.NotPresent,
    })
    vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockResolvedValue({
      tabId: 123,
      ownerWindowId: undefined,
      navigate: vi.fn(),
      inspect: vi.fn(),
      release: vi.fn(),
    })
    vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(
      undefined,
    )
    const expectedUsers: (string | undefined)[] = []
    vi.spyOn(browser.tabs, "sendMessage").mockImplementation(
      async (_, message) => {
        if (message.action === RuntimeActionIds.ContentGetUserFromLocalStorage)
          return {
            success: true,
            data: { identityVerified: true, userId: currentUser },
          }
        if (message.action === RuntimeActionIds.ContentInspectCheckinPage) {
          // The same dashboard finishes rendering after the initial check.
          if (!missed) currentUser = user
          const button = document.createElement("button")
          button.textContent = "Check in now"
          button.addEventListener("click", click)
          document.body.replaceChildren(button)
          return {
            success: true,
            hasTarget: true,
            pageUrl: url,
            candidates: [],
          }
        }
        if (message.action !== RuntimeActionIds.ContentTriggerCheckinPageAction)
          throw new Error("Unexpected tab message")
        expectedUsers.push(message.expectedUserId)
        if (expectedUsers.length <= missed) {
          currentUser = user
          throw new Error(
            "Could not establish connection. Receiving end does not exist.",
          )
        }
        return new Promise((resolve) =>
          handleTriggerCheckinPageAction(message, resolve),
        )
      },
    )
    const reply = vi.fn()
    const task = executeTempWindowCheckinPageAction(
      {
        originUrl: new URL(url).origin,
        pageUrl: url,
        siteType: SITE_TYPES.NEW_API,
        expectedUserId: "82",
        discoverCheckInPage: true,
      },
      true,
      reply,
      undefined,
      {
        recheckNativePageActionOnRetry: true,
        beforeNativePageAction: async () => undefined,
      },
    )
    await vi.advanceTimersByTimeAsync(1200)
    await task
    expect(click).toHaveBeenCalledTimes(user === "82" ? 1 : 0)
    expect(expectedUsers).toEqual(Array(missed + 1).fill("82"))
    expect(verify).toHaveBeenCalledExactlyOnceWith({
      siteType: SITE_TYPES.NEW_API,
      url,
      fresh: true,
    })
    expect(reply).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ reason }),
    )
  },
)
