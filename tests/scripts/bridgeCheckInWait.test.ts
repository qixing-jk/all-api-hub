import { EventEmitter } from "node:events"
import type { BrowserContext, Worker } from "@playwright/test"
import { expect, it, vi } from "vitest"

import { Storage } from "@plasmohq/storage"

import { ApiError } from "~/services/apiTransport/errors"
import { assertNotProtectionResponse } from "~/services/apiTransport/response"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { createUserCommandProtectionBypassExecution } from "~/services/protectionBypass/client"
import { protectionBypassHistoryStorage } from "~/services/protectionBypass/historyStorage"
import { CHECKIN_RESULT_STATUS } from "~/types/autoCheckin"
import { observeCheckIn } from "~~/scripts/dev-bridge/checkInWait"

function simulation() {
  const context = new EventEmitter()
  const accountId = "private-id"
  const siteUrl = "https://private.invalid/path"
  const report = { stage: "checkin-trigger" }
  const click = vi.fn(async () => {})
  const readState = vi.fn()
  const onProgress = vi.fn()
  return {
    context: context as unknown as BrowserContext,
    worker: {} as Worker,
    accountId,
    siteUrl,
    report,
    click,
    readState,
    onProgress,
  }
}

it("keeps waiting for the matching fresh row after an absent, stale or mismatched result", async () => {
  const input = simulation()
  const row = {
    accountId: input.accountId,
    status: CHECKIN_RESULT_STATUS.SUCCESS,
    timestamp: Date.now() + 10000,
    rawMessage: "private-message",
  }
  input.readState
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({ row: { ...row, timestamp: 1 } })
    .mockResolvedValueOnce({ row: { ...row, accountId: "private-other" } })
    .mockResolvedValueOnce({ row })
  await observeCheckIn({ ...input, timeoutMs: 420000, onProgress: undefined })
  expect(input.click).toHaveBeenCalledTimes(1)
  expect(input.readState).toHaveBeenCalledTimes(4)
  expect(input.report).toEqual({
    stage: "checkin-result",
    checkIn: { status: "success" },
  })
})

it("reports only safe observations when a result times out, then detaches observers", async () => {
  const input = simulation()
  const events = input.context as unknown as EventEmitter
  input.click.mockImplementation(async () => {
    events.emit("page", { url: () => "https://private.invalid/login" })
    const request = (
      url: string,
      method = "GET",
      failed = false,
      source: Worker | null = null,
    ) => {
      const event = {
        url: () => url,
        method: () => method,
        serviceWorker: () => source,
      }
      events.emit("request", event)
      if (failed) events.emit("requestfailed", event)
    }
    request(
      "https://private.invalid/api/user/checkin?token=private",
      "GET",
      false,
      input.worker,
    )
    request("https://private.invalid/api/user/checkin", "POST")
    request("https://private.invalid/api/user/login", "POST")
    request("https://challenges.cloudflare.com/turnstile/private", "GET", true)
    request(
      "https://private.invalid.evil.invalid/api/user/checkin",
      "POST",
      true,
    )
    request("chrome-extension://private/path")
  })
  input.readState.mockResolvedValue({
    row: {
      accountId: input.accountId,
      timestamp: 1,
      rawMessage: "private",
    },
  })
  await expect(observeCheckIn({ ...input, timeoutMs: 80 })).rejects.toThrow()
  expect(input.click).toHaveBeenCalledTimes(1)
  expect(input.report).toEqual({
    stage: "checkin-result",
    checkInDiagnostics: {
      timeoutMs: 80,
      elapsedMs: expect.any(Number),
      timedOut: true,
      polls: expect.any(Number),
      rowState: "stale",
      protectionHistory: [],
      pagesOpened: 1,
      siteRequests: 3,
      siteFailures: 0,
      loginPosts: 1,
      checkInReads: 1,
      checkInPosts: 1,
      workerCheckInReads: 1,
      workerCheckInPosts: 0,
      turnstileRequests: 1,
      turnstileFailures: 1,
      otherOriginRequests: 1,
      otherOriginFailures: 1,
    },
  })
  expect(input.onProgress).toHaveBeenCalledWith(
    expect.objectContaining({ timeoutMs: 80, timedOut: false }),
  )
  expect(JSON.stringify(input.onProgress.mock.calls)).not.toContain("private")
  expect(events.eventNames()).toEqual([])
})

it("distinguishes a failed storage read from a timeout and defaults to 60 seconds", async () => {
  const input = simulation()
  input.readState.mockRejectedValue(new Error("private-read-error"))
  await expect(observeCheckIn(input)).rejects.toThrow()
  expect(input.report).toMatchObject({
    stage: "checkin-result",
    checkInDiagnostics: {
      timeoutMs: 60000,
      polls: 1,
      rowState: "read-error",
      timedOut: false,
    },
  })
  expect(JSON.stringify(input.report)).not.toContain("private")
  expect(input.report).not.toHaveProperty("checkIn")
})

it("does not infer an outcome or poll after a click failure", async () => {
  const input = simulation()
  input.click.mockRejectedValue(new Error("private-click"))
  await expect(observeCheckIn(input)).rejects.toThrow()
  expect(input.report).toMatchObject({
    stage: "checkin-trigger",
    checkInDiagnostics: { polls: 0, rowState: "unread", timedOut: false },
  })
  expect(input.readState).not.toHaveBeenCalled()
  expect(input.onProgress).not.toHaveBeenCalled()
  expect((input.context as unknown as EventEmitter).eventNames()).toEqual([])
})

it("counts observed claim requests without treating them as successful results", async () => {
  const input = simulation()
  const events = input.context as unknown as EventEmitter
  input.click.mockImplementation(async () => {
    for (const path of ["checkin", "sign_in"]) {
      const event = {
        url: () =>
          "https://private.invalid/api/user/" + path + "?proof=private",
        method: () => "POST",
        serviceWorker: () => input.worker,
      }
      events.emit("request", event)
      events.emit("requestfailed", event)
    }
  })
  input.readState.mockResolvedValue({})
  await expect(observeCheckIn({ ...input, timeoutMs: 80 })).rejects.toThrow()
  expect(input.report).toMatchObject({
    checkInDiagnostics: {
      checkInPosts: 2,
      workerCheckInPosts: 2,
      siteFailures: 2,
      rowState: "missing",
      timedOut: true,
    },
  })
  expect(input.report).not.toHaveProperty("checkIn")
  expect(JSON.stringify(input.report)).not.toContain("private")
})

it("keeps the extension's classified primary challenge and pending fallback on timeout", async () => {
  const input = simulation()
  const storage = new Storage({ area: "local" })
  input.click.mockImplementation(async () => {
    try {
      assertNotProtectionResponse(
        '<html><meta name="aliyun_waf_aa" content="private"></html>',
        200,
      )
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      await protectionBypassHistoryStorage.start({
        execution: createUserCommandProtectionBypassExecution(
          "manual_checkin",
          "options",
        ),
        task: {
          kind: "api_fallback_fetch",
          params: {
            originUrl: input.siteUrl,
            fetchUrl: input.siteUrl,
            fetchOptions: { method: "GET" },
            fallbackDiagnostic: {
              code: error.code,
              statusCode: error.statusCode,
            },
          },
        },
      })
    }
  })
  input.readState.mockImplementation(async () => ({
    history: await storage.get(STORAGE_KEYS.PROTECTION_BYPASS_HISTORY),
  }))
  await expect(observeCheckIn({ ...input, timeoutMs: 300 })).rejects.toThrow()
  expect(input.report).toMatchObject({
    checkInDiagnostics: {
      timedOut: true,
      protectionHistory: [
        {
          taskKind: "api_fallback_fetch",
          method: "GET",
          status: "started",
          fallbackDiagnostic: { code: "ROBOT_CHALLENGE", statusCode: 200 },
        },
      ],
    },
  })
  expect(input.report).not.toHaveProperty("checkIn")
  expect(JSON.stringify(input.report)).not.toContain("private")
})

it("reports only the extension's current manual check-in recovery history with the provider result", async () => {
  const input = simulation()
  const execution = {
    version: 2,
    kind: "user_command",
    command: "manual_checkin",
    surface: "options",
  }
  const entry = {
    execution,
    origin: "https://private.invalid",
    startedAt: Date.now() + 1,
    taskKind: "api_fallback_fetch",
    method: "POST",
    status: "completed",
    contextMode: "tab",
    fallbackDiagnostic: {
      code: "ROBOT_CHALLENGE",
      statusCode: 200,
      body: "private",
    },
    httpStatus: 200,
    id: "private-task",
    errorCode: "private",
  }
  input.readState.mockImplementation(async () => {
    const current = { ...entry, startedAt: Date.now() }
    return {
      row: {
        accountId: input.accountId,
        timestamp: Date.now(),
        status: "failed",
        rawMessage: "private",
      },
      history: JSON.stringify({
        version: 1,
        entries: [
          current,
          { ...current, origin: "https://other.invalid" },
          { ...current, startedAt: 1 },
          {
            ...current,
            execution: { ...execution, command: "refresh_account" },
          },
          { ...current, execution: { ...execution, surface: "popup" } },
          { ...current, taskKind: "private" },
          {
            ...current,
            method: "GET",
            status: "denied",
            fallbackDiagnostic: { code: "HTTP_403", statusCode: 403 },
            contextMode: undefined,
            httpStatus: undefined,
          },
        ],
      }),
    }
  })
  await observeCheckIn(input)
  expect(input.report).toMatchObject({
    checkIn: { status: "failed" },
    checkInDiagnostics: {
      rowState: "fresh",
      protectionHistory: [
        {
          taskKind: "api_fallback_fetch",
          method: "POST",
          status: "completed",
          contextMode: "tab",
          fallbackDiagnostic: { code: "ROBOT_CHALLENGE", statusCode: 200 },
          httpStatus: 200,
        },
        {
          taskKind: "api_fallback_fetch",
          method: "GET",
          status: "denied",
          fallbackDiagnostic: { code: "HTTP_403", statusCode: 403 },
        },
      ],
    },
  })
  expect(JSON.stringify(input.report)).not.toContain("private")
})
