import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { AuthTypeEnum } from "~/types"
import {
  CHECKIN_PAGE_ACTION_REASONS,
  CHECKIN_PAGE_ACTION_STATUSES,
  TURNSTILE_PRE_TRIGGER_KINDS,
} from "~/types/turnstile"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

import { advanceTempWindowTimersUntil } from "./advanceTempWindowTimers"
import { createTempPageTabFixture } from "./tempPageTabFixture"

const originalBrowser = (globalThis as any).browser

type RuntimeMessage = {
  action: string
  requestId?: string
  prepareOnly?: boolean
  prepareForAction?: string
  waitForVerificationBeforeClick?: boolean
}

function findLastCallIndex<T>(
  calls: T[],
  predicate: (call: T) => boolean,
): number {
  for (let index = calls.length - 1; index >= 0; index -= 1) {
    if (predicate(atIndex(calls, index))) return index
  }

  return -1
}

async function settleTempContextReadiness() {
  await Promise.resolve()
  await vi.advanceTimersByTimeAsync(500)
  await Promise.resolve()
  await vi.advanceTimersByTimeAsync(500)
}

describe("tempWindowPool native check-in page action", () => {
  let createTabMock: ReturnType<typeof vi.fn>
  let createWindowMock: ReturnType<typeof vi.fn>
  let hasWindowsApiMock: ReturnType<typeof vi.fn>
  let onTabRemovedMock: ReturnType<typeof vi.fn>
  let onWindowRemovedMock: ReturnType<typeof vi.fn>
  let sendMessageMock: ReturnType<
    typeof vi.fn<
      (
        tabId: number,
        message: RuntimeMessage,
      ) => Promise<Record<string, unknown> | undefined>
    >
  >
  let tabFixture: ReturnType<typeof createTempPageTabFixture<RuntimeMessage>>

  beforeEach(() => {
    vi.useFakeTimers()
    vi.resetModules()

    createTabMock = vi.fn().mockResolvedValue({ id: 701 })
    createWindowMock = vi.fn()
    hasWindowsApiMock = vi.fn(() => true)
    onTabRemovedMock = vi.fn(() => () => {})
    onWindowRemovedMock = vi.fn(() => () => {})
    sendMessageMock = vi.fn(async (_tabId: number, message: RuntimeMessage) => {
      switch (message.action) {
        case RuntimeActionIds.ContentShowShieldBypassUi:
          return undefined
        case RuntimeActionIds.ContentCheckCapGuard:
        case RuntimeActionIds.ContentCheckAliyunGuard:
        case RuntimeActionIds.ContentCheckCloudflareGuard:
          return { success: true, passed: true }
        case RuntimeActionIds.ContentGetUserFromLocalStorage:
          return {
            success: true,
            data: {
              userId: "target-user",
              identityVerified: true,
              user: { id: "target-user", username: "Target" },
              siteTypeHint: SITE_TYPES.NEW_API,
            },
          }
        case RuntimeActionIds.ContentTriggerCheckinPageAction:
          return {
            success: true,
            status: CHECKIN_PAGE_ACTION_STATUSES.Clicked,
            clicked: true,
            reason: CHECKIN_PAGE_ACTION_REASONS.Clicked,
            detection: {
              hasTurnstile: false,
              reasons: [],
              score: 0,
              title: "Check in",
              url: "https://example.invalid/console/personal",
            },
          }
        default:
          throw new Error(`Unexpected action: ${message.action}`)
      }
    })
    tabFixture = createTempPageTabFixture(
      vi.fn().mockResolvedValue({ status: "complete" }),
      vi.fn().mockResolvedValue(undefined),
      sendMessageMock,
    )
    ;(globalThis as any).browser = {
      storage: originalBrowser.storage,
      runtime: {
        getURL: vi.fn((path: string) => `chrome-extension://test/${path}`),
      },
      tabs: {
        ...tabFixture,
        query: vi.fn().mockResolvedValue([]),
      },
      windows: {
        get: vi.fn(),
        update: vi.fn().mockResolvedValue(undefined),
      },
    }

    vi.doMock("~/utils/browser/tabs", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("~/utils/browser/tabs")>()
      return {
        ...actual,
        createTab: createTabMock,
        onTabRemoved: onTabRemovedMock,
      }
    })
    vi.doMock("~/utils/browser/windows", async (importOriginal) => {
      const actual =
        await importOriginal<typeof import("~/utils/browser/windows")>()
      return {
        ...actual,
        createWindow: createWindowMock,
        hasWindowsAPI: hasWindowsApiMock,
        onWindowRemoved: onWindowRemovedMock,
      }
    })
    vi.doMock("~/services/preferences/userPreferences", () => ({
      DEFAULT_PREFERENCES: {
        tempWindowFallback: {
          tempContextMode: "tab",
        },
      },
      userPreferences: {
        getPreferences: vi.fn().mockResolvedValue({
          tempWindowFallback: {
            tempContextMode: "tab",
          },
        }),
      },
    }))
    vi.doMock("~/utils/i18n/core", () => ({
      t: vi.fn((key: string) => key),
    }))
  })

  afterEach(() => {
    ;(globalThis as any).browser = originalBrowser
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each([
    ["missing button", "target_not_found"],
    ["wrong request", "identity_missing"],
    ["switched account", "identity_mismatch"],
    ["revoked", "verification_continuation_disabled"],
    ["late message", "day_expired"],
    ["ready", "clicked"],
  ])(
    "guards a page-only action after waiting for the target (%s)",
    async (scenario, reason) => {
      const original = sendMessageMock.getMockImplementation()!
      const dispatchDeadlineAt = Date.now() + 60_000
      let prepared = false
      sendMessageMock.mockImplementation(async (tabId, message) => {
        if (message.action === RuntimeActionIds.ContentInspectCheckinPage)
          return { success: true, hasTarget: scenario !== "missing button" }
        if (message.prepareForAction) {
          prepared = true
          return {
            success: true,
            data: {
              userId:
                scenario === "switched account"
                  ? "someone-else"
                  : "target-user",
              identityVerified: true,
              preparedActionId:
                scenario === "wrong request"
                  ? "other"
                  : message.prepareForAction,
            },
          }
        }
        if (
          message.action === RuntimeActionIds.ContentTriggerCheckinPageAction &&
          scenario === "late message"
        )
          return { success: false, reason: "day_expired" }
        return original(tabId, message)
      })
      const { executeTempWindowCheckinPageAction } =
        await import("~/services/browsingContext/tempPage/checkinTask")
      const response = vi.fn()
      const task = executeTempWindowCheckinPageAction(
        {
          originUrl: "https://kakouai.top",
          pageUrl: "https://kakouai.top/welfare?tab=checkin",
          expectedUserId: "target-user",
          siteType: SITE_TYPES.SUB2API,
          requestId: "page-only",
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        true,
        response,
        undefined,
        {
          waitForTargetBeforeGuard: true,
          dispatchDeadlineAt,
          beforeNativePageAction: async () =>
            prepared && scenario === "revoked"
              ? "verification_continuation_disabled"
              : undefined,
        },
      )
      await vi.waitFor(() => expect(response).toHaveBeenCalled(), {
        timeout: 10_000,
      })
      await task
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ success: scenario === "ready", reason }),
      )
      const triggers = sendMessageMock.mock.calls
        .map(([, message]) => message)
        .filter(
          (message) =>
            message.action === RuntimeActionIds.ContentTriggerCheckinPageAction,
        )
      expect(triggers).toEqual(
        scenario === "ready" || scenario === "late message"
          ? [
              expect.objectContaining({
                requestId: "page-only",
                usePreparedIdentity: true,
                dispatchDeadlineAt,
              }),
            ]
          : [],
      )
    },
  )

  it("does not claim when admission is revoked during inline verification", async () => {
    const original = sendMessageMock.getMockImplementation()!
    let prepared = false
    sendMessageMock.mockImplementation(async (tabId, message) => {
      if (message.prepareOnly) {
        prepared = true
        return {
          success: true,
          clicked: false,
          preparedVerificationProviders: [],
        }
      }
      return original(tabId, message)
    })
    const { executeTempWindowCheckinPageAction } =
      await import("~/services/browsingContext/tempPage/checkinTask")
    const response = vi.fn()
    const beforeNativePageAction = vi.fn(async () =>
      prepared ? ("account_unavailable" as const) : undefined,
    )
    const task = executeTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/check-in",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.SUB2API,
        requestId: "revoked-during-verification",
        waitForVerificationBeforeClick: true,
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      true,
      response,
      undefined,
      { beforeNativePageAction },
    )
    await vi.waitFor(() => expect(response).toHaveBeenCalled(), {
      timeout: 10_000,
    })
    await task
    expect(beforeNativePageAction).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: "account_unavailable",
        success: false,
      }),
    )
    expect(
      sendMessageMock.mock.calls.filter(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentTriggerCheckinPageAction &&
          !message.prepareOnly,
      ),
    ).toHaveLength(0)
  })

  it("does not click when admission is revoked during the final identity read", async () => {
    const original = sendMessageMock.getMockImplementation()!
    const phases: string[] = []
    sendMessageMock.mockImplementation(async (tabId, message) => {
      if (message.prepareOnly) {
        return {
          success: true,
          clicked: false,
          preparedVerificationProviders: [],
        }
      }
      if (message.action === RuntimeActionIds.ContentInspectCheckinPage)
        return { success: true, hasTarget: true }
      if (
        message.action === RuntimeActionIds.ContentGetUserFromLocalStorage &&
        message.prepareForAction
      ) {
        phases.push("identity")
        return {
          success: true,
          data: {
            userId: "target-user",
            identityVerified: true,
            preparedActionId: message.prepareForAction,
          },
        }
      }
      return original(tabId, message)
    })
    const { executeTempWindowCheckinPageAction } =
      await import("~/services/browsingContext/tempPage/checkinTask")
    const response = vi.fn()
    const beforeNativePageAction = vi.fn(async () => {
      if (phases.includes("identity")) return "account_unavailable" as const
      phases.push("guard")
      return undefined
    })
    const task = executeTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/start",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "revoked-during-identity",
        waitForVerificationBeforeClick: true,
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin header button",
        },
      },
      true,
      response,
      undefined,
      { waitForTargetBeforeGuard: true, beforeNativePageAction },
    )
    await vi.waitFor(() => expect(response).toHaveBeenCalled(), {
      timeout: 10_000,
    })
    await task
    expect(beforeNativePageAction).toHaveBeenCalledTimes(2)
    expect(phases).toEqual(["guard", "identity"])
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        reason: "account_unavailable",
      }),
    )
    expect(
      sendMessageMock.mock.calls.filter(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentTriggerCheckinPageAction &&
          !message.prepareOnly,
      ),
    ).toHaveLength(0)
  })

  it.each(["identity_mismatch", "identity_missing"])(
    "preserves a final page identity rejection without replaying the claim (%s)",
    async (reason) => {
      const original = sendMessageMock.getMockImplementation()!
      const identity =
        reason === "identity_mismatch" ? { userId: "other" } : null
      sendMessageMock.mockImplementation(async (tabId, message) => {
        if (message.prepareOnly)
          return {
            success: true,
            clicked: false,
            preparedVerificationProviders: [],
          }
        return message.action ===
          RuntimeActionIds.ContentTriggerCheckinPageAction
          ? { success: false, reason, identity }
          : original(tabId, message)
      })
      const { handleTempWindowCheckinPageAction } =
        await import("./tempWindowPoolTestAdapter")
      const response = vi.fn()
      const task = handleTempWindowCheckinPageAction(
        {
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/check-in",
          expectedUserId: "target-user",
          siteType: SITE_TYPES.SUB2API,
          requestId: "final-identity-rejection",
          allowManualVerification: false,
          waitForVerificationBeforeClick: true,
        },
        response,
      )
      await vi.waitFor(() => expect(response).toHaveBeenCalled(), {
        timeout: 10_000,
      })
      await task
      expect(response).toHaveBeenCalledWith({
        success: false,
        reason,
        identity,
        expectedUserId: "target-user",
        pageUrl: "https://example.invalid/check-in",
      })
      const actions = sendMessageMock.mock.calls.filter(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentTriggerCheckinPageAction &&
          !message.prepareOnly,
      )
      expect(actions).toHaveLength(1)
      expect(actions[0]?.[1]).toMatchObject({
        allowManualVerification: false,
        expectedUserId: "target-user",
        siteType: SITE_TYPES.SUB2API,
        url: "https://example.invalid/check-in",
      })
    },
  )

  it.each([
    { preparation: undefined },
    {
      preparation: { success: false, error: "Verification page closed" },
      failure: { error: "Verification page closed" },
    },
    { preparation: { success: true, clicked: false } },
    {
      preparation: {
        success: true,
        clicked: false,
        preparedVerificationProviders: "turnstile",
      },
    },
    {
      preparation: {
        success: true,
        status: "error",
        clicked: false,
        reason: "verificationRequired",
        verification: { status: "required", provider: "turnstile" },
        detection: {
          hasTurnstile: true,
          score: 1,
          reasons: [],
          title: "",
          url: null,
        },
      },
      failure: {
        trigger: expect.objectContaining({
          verification: { status: "required", provider: "turnstile" },
        }),
      },
    },
  ])(
    "does not dispatch after failed inline preparation: %j",
    async ({ preparation, failure }) => {
      const original = sendMessageMock.getMockImplementation()!
      sendMessageMock.mockImplementation(async (tabId, message) =>
        message.prepareOnly ? preparation : original(tabId, message),
      )
      const { handleTempWindowCheckinPageAction } =
        await import("./tempWindowPoolTestAdapter")
      const response = vi.fn()
      const task = handleTempWindowCheckinPageAction(
        {
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/check-in",
          expectedUserId: "target-user",
          siteType: SITE_TYPES.SUB2API,
          requestId: "inline-preparation-failure",
          waitForVerificationBeforeClick: true,
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.waitFor(() => expect(response).toHaveBeenCalled(), {
        timeout: 10_000,
      })
      await task
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          reason: "trigger_failed",
          success: false,
          pageUrl: "https://example.invalid/check-in",
          ...failure,
        }),
      )
      expect(
        sendMessageMock.mock.calls.filter(
          ([, message]) =>
            message.action ===
              RuntimeActionIds.ContentTriggerCheckinPageAction &&
            !message.prepareOnly,
        ),
      ).toHaveLength(0)
    },
  )

  it.each(["target-user", "another-user", null])(
    "requires current identity and forwards prepared verification to the inline click (%s)",
    async (pageUser) => {
      let identities = 0
      const original = sendMessageMock.getMockImplementation()!
      sendMessageMock.mockImplementation(async (tabId, message) => {
        if (message.prepareOnly)
          return {
            success: true,
            clicked: false,
            preparedVerificationProviders: ["turnstile"],
          }
        if (message.action === RuntimeActionIds.ContentGetUserFromLocalStorage)
          identities++
        if (
          message.action === RuntimeActionIds.ContentTriggerCheckinPageAction &&
          pageUser !== "target-user"
        )
          return {
            success: false,
            reason: pageUser ? "identity_mismatch" : "identity_missing",
            identity: pageUser ? { userId: pageUser } : null,
          }
        return original(tabId, message)
      })
      const { handleTempWindowCheckinPageAction } =
        await import("./tempWindowPoolTestAdapter")
      const response = vi.fn()
      const task = handleTempWindowCheckinPageAction(
        {
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/check-in",
          expectedUserId: "target-user",
          siteType: SITE_TYPES.SUB2API,
          requestId: "inline-identity",
          waitForVerificationBeforeClick: true,
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.waitFor(() => expect(response).toHaveBeenCalled(), {
        timeout: 10_000,
      })
      await task
      expect(identities).toBe(1)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          success: pageUser === "target-user",
          reason:
            pageUser === "target-user"
              ? "clicked"
              : pageUser
                ? "identity_mismatch"
                : "identity_missing",
        }),
      )
      const actions = sendMessageMock.mock.calls.filter(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentTriggerCheckinPageAction,
      )
      expect(actions.filter(([, message]) => message.prepareOnly)).toHaveLength(
        1,
      )
      expect(
        actions.filter(([, message]) => !message.prepareOnly),
      ).toHaveLength(1)
      expect(
        actions.find(([, message]) => !message.prepareOnly)?.[1],
      ).toMatchObject({
        expectedUserId: "target-user",
        preparedVerificationProviders: ["turnstile"],
      })
    },
  )

  it.each([
    { pageUser: "target-user", direct: false },
    { pageUser: "another-user", direct: false },
    { pageUser: "target-user", direct: true },
  ])(
    "rechecks identity only after navigating to a discovered page ($pageUser, direct: $direct)",
    async ({ pageUser, direct }) => {
      let inspections = 0
      let identities = 0
      const original = sendMessageMock.getMockImplementation()!
      sendMessageMock.mockImplementation(async (tabId, message) => {
        if (message.action === RuntimeActionIds.ContentInspectCheckinPage) {
          inspections++
          return {
            success: true,
            hasTarget: direct || inspections > 1,
            candidates: !direct && inspections === 1 ? ["/rewards/daily"] : [],
          }
        }
        if (
          message.action === RuntimeActionIds.ContentGetUserFromLocalStorage &&
          ++identities > 1
        )
          return {
            success: true,
            data: { userId: pageUser, identityVerified: true },
          }
        return original(tabId, message)
      })
      const { handleTempWindowCheckinPageAction } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
      const sendResponse = vi.fn()
      const request = handleTempWindowCheckinPageAction(
        {
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/console/personal",
          expectedUserId: "target-user",
          siteType: SITE_TYPES.NEW_API,
          requestId: "req-discovery",
          discoverCheckInPage: true,
          trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
        },
        sendResponse,
      )
      await advanceTempWindowTimersUntil(
        () => sendResponse.mock.calls.length > 0,
        10_000,
      )
      expect(sendResponse).toHaveBeenCalled()
      await request
      expect(identities).toBe(direct ? 1 : 2)
      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          success: pageUser === "target-user",
          ...(direct
            ? {}
            : { pageUrl: "https://example.invalid/rewards/daily" }),
          reason: pageUser === "target-user" ? "clicked" : "identity_mismatch",
        }),
      )
      const clicks = sendMessageMock.mock.calls.filter(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentTriggerCheckinPageAction,
      )
      expect(clicks).toHaveLength(pageUser === "target-user" ? 1 : 0)
    },
  )

  it("rechecks identity after a stale learned page returns to the original destination", async () => {
    let inspections = 0
    let identities = 0
    const original = sendMessageMock.getMockImplementation()!
    sendMessageMock.mockImplementation(async (tabId, message) => {
      if (message.action === RuntimeActionIds.ContentInspectCheckinPage)
        return { success: true, hasTarget: ++inspections > 1, candidates: [] }
      if (
        message.action === RuntimeActionIds.ContentGetUserFromLocalStorage &&
        ++identities > 1
      )
        return {
          success: true,
          data: { userId: "another-user", identityVerified: true },
        }
      return original(tabId, message)
    })
    const { handleTempWindowCheckinPageAction } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const sendResponse = vi.fn()
    const request = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/personal",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "req-stale-learned",
        discoverCheckInPage: true,
        learnedPagePath: "/old",
        trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      },
      sendResponse,
    )
    await advanceTempWindowTimersUntil(
      () => sendResponse.mock.calls.length > 0,
      10_000,
    )
    expect(sendResponse).toHaveBeenCalled()
    await request
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, reason: "identity_mismatch" }),
    )
    expect(
      sendMessageMock.mock.calls.filter(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentTriggerCheckinPageAction,
      ),
    ).toHaveLength(0)
  })

  it("does not dispatch a click when source scanning cannot verify a unique page", async () => {
    const original = sendMessageMock.getMockImplementation()!
    sendMessageMock.mockImplementation(async (tabId, message) => {
      if (message.action === RuntimeActionIds.ContentInspectCheckinPage)
        return { success: true, hasTarget: false, candidates: [] }
      if (message.action === RuntimeActionIds.ContentCheckinFeedbackScan)
        return {
          success: true,
          data: {
            status: "partial",
            pageCandidates: [{ path: "/daily", sources: ["script"] }],
          },
        }
      return original(tabId, message)
    })
    const { handleTempWindowCheckinPageAction } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const reply = vi.fn()
    const pending = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/profile",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "req-incomplete-scan",
        discoverCheckInPage: true,
      },
      reply,
    )
    await advanceTempWindowTimersUntil(
      () => reply.mock.calls.length > 0,
      10_000,
    )
    expect(reply).toHaveBeenCalled()
    await pending
    expect(reply).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ success: false, reason: "target_not_found" }),
    )
    expect(sendMessageMock).not.toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({
        action: RuntimeActionIds.ContentTriggerCheckinPageAction,
      }),
    )
  })

  it("refuses invalid native page action requests before opening a context", async () => {
    const { handleTempWindowCheckinPageAction } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    await handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
      },
      sendResponse,
    )

    expect(createTabMock).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      reason: "invalid_request",
      error: "messages:background.invalidFetchRequest",
    })
  })

  it.each([
    undefined,
    { status: "required", provider: "image" },
    { status: "completed", provider: "turnstile" },
  ])(
    "resolves page identity and forwards verification %j",
    async (verification) => {
      const sendMessage = sendMessageMock.getMockImplementation()!
      sendMessageMock.mockImplementation(
        async (tabId: number, message: RuntimeMessage) => {
          const result = await sendMessage(tabId, message)
          return message.action ===
            RuntimeActionIds.ContentTriggerCheckinPageAction
            ? { ...result, ...(verification ? { verification } : {}) }
            : result
        },
      )
      const { handleTempWindowCheckinPageAction } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

      const sendResponse = vi.fn()
      const request = handleTempWindowCheckinPageAction(
        {
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/console/personal",
          expectedUserId: "target-user",
          siteType: SITE_TYPES.NEW_API,
          requestId: "req-native-match",
          authType: AuthTypeEnum.AccessToken,
          trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
        },
        sendResponse,
      )

      await settleTempContextReadiness()
      await request

      // The post-click flow already verified identity in this document.
      const triggerCall = sendMessageMock.mock.calls.find(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentTriggerCheckinPageAction,
      )
      expect(triggerCall?.[1]).not.toHaveProperty("expectedUserId")
      expect(sendMessageMock).toHaveBeenCalledWith(
        701,
        expect.objectContaining({
          action: RuntimeActionIds.ContentGetUserFromLocalStorage,
          url: "https://example.invalid/console/personal",
          siteType: SITE_TYPES.NEW_API,
          verifyIdentity: true,
          requireFreshIdentity: true,
        }),
      )
      expect(sendMessageMock).toHaveBeenCalledWith(
        701,
        expect.objectContaining({
          action: RuntimeActionIds.ContentTriggerCheckinPageAction,
          requestId: "req-native-match",
          trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
        }),
      )
      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          reason: "clicked",
          identity: {
            userId: "target-user",
            user: { id: "target-user", username: "Target" },
            siteTypeHint: SITE_TYPES.NEW_API,
          },
          trigger: expect.objectContaining({
            status: CHECKIN_PAGE_ACTION_STATUSES.Clicked,
            clicked: true,
          }),
        }),
      )
      const forwarded = sendResponse.mock.calls[0]?.[0]?.trigger
      if (verification) expect(forwarded.verification).toEqual(verification)
      else expect(forwarded).not.toHaveProperty("verification")
    },
  )

  it("does not click when a matching stored identity is unverified", async () => {
    const original = sendMessageMock.getMockImplementation()!
    sendMessageMock.mockImplementation(async (tabId, message) => {
      if (message.action === RuntimeActionIds.ContentGetUserFromLocalStorage)
        return { success: true, data: { userId: "target-user" } }
      return original(tabId, message)
    })
    const { handleTempWindowCheckinPageAction } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
    const sendResponse = vi.fn()
    const pending = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/profile",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      },
      sendResponse,
    )
    await settleTempContextReadiness()
    await pending
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        reason: "identity_missing",
      }),
    )
    expect(
      sendMessageMock.mock.calls.filter(
        ([, message]) =>
          message.action === RuntimeActionIds.ContentTriggerCheckinPageAction,
      ),
    ).toHaveLength(0)
  })

  it("does not click when page identity is missing", async () => {
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: RuntimeMessage) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentGetUserFromLocalStorage:
            return { success: false, error: "not logged in" }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowCheckinPageAction } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/personal",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "req-native-missing-identity",
      },
      sendResponse,
    )

    await settleTempContextReadiness()
    await request

    expect(sendMessageMock).not.toHaveBeenCalledWith(
      701,
      expect.objectContaining({
        action: RuntimeActionIds.ContentTriggerCheckinPageAction,
      }),
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      reason: "identity_missing",
      identity: null,
    })
  })

  it("does not click when page identity lookup rejects", async () => {
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: RuntimeMessage) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentGetUserFromLocalStorage:
            throw new Error("identity runtime unavailable")
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowCheckinPageAction } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/personal",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "req-native-identity-rejects",
      },
      sendResponse,
    )

    await settleTempContextReadiness()
    await request

    expect(sendMessageMock).not.toHaveBeenCalledWith(
      701,
      expect.objectContaining({
        action: RuntimeActionIds.ContentTriggerCheckinPageAction,
      }),
    )
    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      reason: "identity_missing",
      identity: null,
    })
  })

  it("does not click when page identity differs from the target account", async () => {
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: RuntimeMessage) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentGetUserFromLocalStorage:
            return {
              success: true,
              data: {
                userId: "other-user",
                identityVerified: true,
                user: { id: "other-user" },
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowCheckinPageAction } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/personal",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "req-native-mismatch",
      },
      sendResponse,
    )

    await settleTempContextReadiness()
    await request

    expect(sendResponse).toHaveBeenCalledWith({
      success: false,
      reason: "identity_mismatch",
      identity: {
        userId: "other-user",
        user: { id: "other-user" },
      },
      expectedUserId: "target-user",
    })
  })

  it("maps a content trigger target miss without treating it as success", async () => {
    sendMessageMock.mockImplementation(
      async (_tabId: number, message: RuntimeMessage) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentGetUserFromLocalStorage:
            return {
              success: true,
              data: {
                userId: "target-user",
                identityVerified: true,
                user: { id: "target-user" },
              },
            }
          case RuntimeActionIds.ContentTriggerCheckinPageAction:
            return {
              success: true,
              status: "target_not_found",
              clicked: false,
              reason: "noTarget",
              detection: {
                hasTurnstile: false,
                reasons: [],
                score: 0,
                title: "Check in",
                url: "https://example.invalid/console/personal",
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const { handleTempWindowCheckinPageAction } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const sendResponse = vi.fn()
    const request = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/personal",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "req-native-target-missing",
      },
      sendResponse,
    )

    await settleTempContextReadiness()
    await request

    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        reason: "target_not_found",
        trigger: expect.objectContaining({
          status: "target_not_found",
          clicked: false,
        }),
      }),
    )
  })

  it("navigates a reused context back to the requested page before triggering", async () => {
    const {
      handleTempWindowCheckinPageAction,
      handleTempWindowTurnstileFetch,
    } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstRequest = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/personal",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "req-native-reuse-first",
      },
      vi.fn(),
    )
    await settleTempContextReadiness()
    await firstRequest

    sendMessageMock.mockImplementation(
      async (_tabId: number, message: RuntimeMessage) => {
        switch (message.action) {
          case RuntimeActionIds.ContentShowShieldBypassUi:
            return undefined
          case RuntimeActionIds.ContentCheckCapGuard:
          case RuntimeActionIds.ContentCheckAliyunGuard:
          case RuntimeActionIds.ContentCheckCloudflareGuard:
            return { success: true, passed: true }
          case RuntimeActionIds.ContentWaitForTurnstileToken:
            return {
              success: true,
              status: "token_obtained",
              token: "turnstile-token",
              detection: {
                hasTurnstile: true,
                reasons: ["widget"],
                score: 1,
                title: "Challenge",
                url: "https://example.invalid/console/challenge",
              },
            }
          case RuntimeActionIds.ContentPerformTempWindowFetch:
            return { success: true, data: { ok: true } }
          case RuntimeActionIds.ContentGetUserFromLocalStorage:
            return {
              success: true,
              data: {
                userId: "target-user",
                identityVerified: true,
                user: { id: "target-user" },
              },
            }
          case RuntimeActionIds.ContentTriggerCheckinPageAction:
            return {
              success: true,
              status: CHECKIN_PAGE_ACTION_STATUSES.Clicked,
              clicked: true,
              reason: CHECKIN_PAGE_ACTION_REASONS.Clicked,
              detection: {
                hasTurnstile: false,
                reasons: [],
                score: 0,
                title: "Check in",
                url: "https://example.invalid/console/personal",
              },
            }
          default:
            throw new Error(`Unexpected action: ${message.action}`)
        }
      },
    )

    const turnstileResponse = vi.fn()
    const turnstileRequest = handleTempWindowTurnstileFetch(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/challenge",
        fetchUrl: "https://example.invalid/api/checkin",
        fetchOptions: { method: "POST" },
        requestId: "req-native-reuse-turnstile",
      },
      turnstileResponse,
    )
    await settleTempContextReadiness()
    await turnstileRequest

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/personal",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "req-native-reuse-second",
      },
      secondResponse,
    )
    await settleTempContextReadiness()
    await secondRequest

    expect((globalThis as any).browser.tabs.update).toHaveBeenCalledWith(701, {
      url: "https://example.invalid/console/challenge",
    })
    expect((globalThis as any).browser.tabs.update).toHaveBeenCalledWith(701, {
      url: "https://example.invalid/console/personal",
    })

    const personalNavigationIndex = findLastCallIndex(
      (globalThis as any).browser.tabs.update.mock.calls,
      ([, updateInfo]: [number, { url?: string }]) =>
        updateInfo.url === "https://example.invalid/console/personal",
    )
    const identityLookupIndex = findLastCallIndex(
      sendMessageMock.mock.calls,
      (call) => {
        const message = call[1] as RuntimeMessage | undefined
        return (
          message?.action === RuntimeActionIds.ContentGetUserFromLocalStorage &&
          message.requestId === undefined
        )
      },
    )

    expect(personalNavigationIndex).toBeGreaterThan(-1)
    expect(identityLookupIndex).toBeGreaterThan(-1)
    expect(personalNavigationIndex).toBeLessThan(identityLookupIndex)
    expect(secondResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        reason: "clicked",
      }),
    )
  })

  it("verifies the live tab url before reusing a cached temp context page", async () => {
    const { handleTempWindowCheckinPageAction } =
      await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

    const firstRequest = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/personal",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "req-native-live-url-first",
      },
      vi.fn(),
    )
    await settleTempContextReadiness()
    await firstRequest

    tabFixture.setDocument(701, "about:blank")

    const secondResponse = vi.fn()
    const secondRequest = handleTempWindowCheckinPageAction(
      {
        originUrl: "https://example.invalid",
        pageUrl: "https://example.invalid/console/personal",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.NEW_API,
        requestId: "req-native-live-url-second",
      },
      secondResponse,
    )
    await settleTempContextReadiness()
    await secondRequest

    expect((globalThis as any).browser.tabs.update).toHaveBeenCalledWith(701, {
      url: "https://example.invalid/console/personal",
    })
    expect(secondResponse).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        reason: "clicked",
      }),
    )
  })

  it.each([
    {
      status: CHECKIN_PAGE_ACTION_STATUSES.Throttled,
      reason: CHECKIN_PAGE_ACTION_REASONS.Throttled,
      expectedReason: "throttled",
    },
    {
      status: CHECKIN_PAGE_ACTION_STATUSES.Error,
      reason: CHECKIN_PAGE_ACTION_REASONS.VerificationRequired,
      expectedReason: "trigger_failed",
    },
  ])(
    "maps a $status content action without treating it as success",
    async ({ status, reason, expectedReason }) => {
      sendMessageMock.mockImplementation(
        async (_tabId: number, message: RuntimeMessage) => {
          switch (message.action) {
            case RuntimeActionIds.ContentShowShieldBypassUi:
              return undefined
            case RuntimeActionIds.ContentCheckCapGuard:
            case RuntimeActionIds.ContentCheckAliyunGuard:
            case RuntimeActionIds.ContentCheckCloudflareGuard:
              return { success: true, passed: true }
            case RuntimeActionIds.ContentGetUserFromLocalStorage:
              return {
                success: true,
                data: {
                  userId: "target-user",
                  identityVerified: true,
                  user: { id: "target-user" },
                },
              }
            case RuntimeActionIds.ContentTriggerCheckinPageAction:
              return {
                success: true,
                status,
                clicked: false,
                reason,
                detection: {
                  hasTurnstile: false,
                  reasons: [],
                  score: 0,
                  title: "Check in",
                  url: "https://example.invalid/console/personal",
                },
              }
            default:
              throw new Error(`Unexpected action: ${message.action}`)
          }
        },
      )

      const { handleTempWindowCheckinPageAction } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")

      const sendResponse = vi.fn()
      const request = handleTempWindowCheckinPageAction(
        {
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/console/personal",
          expectedUserId: "target-user",
          siteType: SITE_TYPES.NEW_API,
          requestId: `req-native-${status}`,
        },
        sendResponse,
      )

      await settleTempContextReadiness()
      await request

      expect(sendResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          reason: expectedReason,
          trigger: expect.objectContaining({
            status,
            reason,
            clicked: false,
          }),
        }),
      )
    },
  )

  it.each([
    {
      reply: "missing",
      error: "No response from temp window fetch",
      unconfirmed: true,
    },
    { reply: "rejected", error: "content trigger failed", unconfirmed: false },
    {
      reply: "disconnected",
      error: "Content context closed",
      unconfirmed: true,
    },
    {
      reply: "preparation disconnected",
      error: "Preparation context closed",
      unconfirmed: false,
    },
  ])(
    "reports a $reply final action reply without replaying the click",
    async ({ reply, error, unconfirmed }) => {
      const sendMessage = sendMessageMock.getMockImplementation()!
      sendMessageMock.mockImplementation(async (tabId, message) => {
        if (message.action !== RuntimeActionIds.ContentTriggerCheckinPageAction)
          return sendMessage(tabId, message)
        if (reply === "disconnected" || message.prepareOnly)
          throw new Error(error)
        if (reply === "rejected") return { success: false, error }
        return undefined
      })
      const { handleTempWindowCheckinPageAction } =
        await import("~~/tests/entrypoints/background/tempWindowPoolTestAdapter")
      const response = vi.fn()
      const request = handleTempWindowCheckinPageAction(
        {
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/console/personal",
          expectedUserId: "target-user",
          siteType: SITE_TYPES.NEW_API,
          requestId: `req-native-trigger-${reply}`,
          waitForVerificationBeforeClick: reply === "preparation disconnected",
        },
        response,
      )

      await settleTempContextReadiness()
      await request

      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          reason: "trigger_failed",
          error,
        }),
      )
      expect(response.mock.calls[0]?.[0]?.clickUnconfirmed).toBe(
        unconfirmed ? true : undefined,
      )
      expect(
        sendMessageMock.mock.calls.filter(
          ([, message]) =>
            message.action ===
              RuntimeActionIds.ContentTriggerCheckinPageAction &&
            !message.prepareOnly,
        ),
      ).toHaveLength(reply === "preparation disconnected" ? 0 : 1)
    },
  )
})
