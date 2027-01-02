import { EventEmitter } from "node:events"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { BrowserContext, TestInfo } from "@playwright/test"
import { afterEach, expect, it, vi } from "vitest"

import {
  installFeedbackProbe,
  startFeedbackDiagnostics,
} from "~~/e2e/utils/feedbackDiagnostics"

let output = ""
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  if (output) await rm(output, { recursive: true, force: true })
  output = ""
})

it("observes API results and failures without exposing request, account, URL or error payloads", async () => {
  const log = vi.spyOn(console, "debug").mockImplementation(() => {})
  const secret = "private-account-Bearer-secret"
  const tabPromise = Promise.resolve({
    id: 42,
    url: "https://github.com/private?token=" + secret,
  })
  const response = {
    success: false,
    presented: false,
    error: secret,
    account: { token: secret },
  }
  const responsePromise = Promise.resolve(response)
  const sendMessage = vi.fn((_message: unknown) => responsePromise)
  const create = vi.fn((_properties: unknown) => tabPromise)
  const updateError = new Error("No tab with id 42 " + secret)
  const runtimeListener = vi.fn()
  const chrome = {
    tabs: {
      create,
      update: vi.fn((_tabId: unknown) => {
        throw updateError
      }),
      sendMessage: vi.fn((_message: unknown) => responsePromise),
      onUpdated: { addListener: vi.fn() },
      onRemoved: { addListener: vi.fn() },
    },
    runtime: {
      sendMessage,
      onMessage: { addListener: runtimeListener },
    },
    storage: { session: { set: vi.fn(async (_values: unknown) => {}) } },
    alarms: { create: vi.fn(async () => {}), clear: vi.fn(async () => true) },
  }
  vi.stubGlobal("chrome", chrome)
  vi.stubGlobal("browser", chrome)
  vi.stubGlobal("__aahFeedbackProbeInstalled", undefined)
  installFeedbackProbe({
    scope: "background",
    openAction: "open",
    hintAction: "hint",
    dismissAction: "dismiss",
    hintPrefix: "hint:",
  })
  const properties = { url: "about:blank", account: secret }
  expect(chrome.tabs.create(properties as never)).toBe(tabPromise)
  expect(create).toHaveBeenCalledExactlyOnceWith(properties)
  await tabPromise
  expect(() => chrome.tabs.update(42 as never)).toThrow(updateError)
  expect(
    chrome.runtime.sendMessage({
      action: "open",
      url: secret,
      hint: { report: secret },
    } as never),
  ).toBe(responsePromise)
  expect(await responsePromise).toBe(response)
  await chrome.storage.session.set({
    "hint:42": { hint: { report: secret, feedback: secret } },
  } as never)
  await Promise.resolve()
  const receive = runtimeListener.mock.calls[0]?.[0]
  expect(
    receive(
      { action: "open", payload: secret },
      { tab: { id: 42, account: secret } },
    ),
  ).toBeUndefined()
  const rejection = new Error("message port closed " + secret)
  const rejected = Promise.reject(rejection)
  sendMessage.mockReturnValueOnce(rejected)
  expect(chrome.runtime.sendMessage({ action: "open" })).toBe(rejected)
  await expect(rejected).rejects.toBe(rejection)
  const recorded = log.mock.calls.map((call) => call[0]).join("\n")
  expect(recorded).toContain('"stage":"tab_create"')
  expect(recorded).toContain('"stage":"tab_update"')
  expect(recorded).toContain('"stage":"hint_store"')
  expect(recorded).toContain('"stage":"runtime_open"')
  expect(recorded).toContain('"success":false')
  expect(recorded).toContain('"errorKind":"tab_missing"')
  expect(recorded).toContain('"errorKind":"receiver_unavailable"')
  expect(recorded).not.toContain(secret)
  expect(recorded).not.toContain("https://")
  expect(recorded).not.toContain("account")
})

const targetTitle =
  "check-in feedback preserves account edits and exports clues at 1100px (zh-CN)"
const fixture = async (retry = 0) => {
  output ||= await mkdtemp(path.join(os.tmpdir(), "aah-feedback-diagnostics-"))
  const outputDir = path.join(
    output,
    retry === 0 ? "target-chromium" : "target-chromium-retry1",
  )
  const context = Object.assign(new EventEmitter(), {
    tracing: {
      start: vi.fn(async () => {}),
      stop: vi.fn(async (options?: { path?: string }) => {
        if (options?.path) await writeFile(options.path, "controlled trace")
      }),
    },
    addInitScript: vi.fn(async () => {}),
    serviceWorkers: vi.fn(() => [] as unknown[]),
    pages: () => [],
  })
  const info = {
    title: targetTitle,
    file: path.resolve("e2e/checkInFeedback.spec.ts"),
    project: { name: "chromium" },
    retry,
    status: "failed",
    expectedStatus: "passed",
    outputDir,
    attach: vi.fn(async () => {}),
  }
  vi.stubEnv("CI", "true")
  vi.stubEnv("AAH_E2E_TELEMETRY_DIR", "ci-telemetry")
  vi.stubEnv("AAH_E2E_TELEMETRY_CHROME", "116")
  vi.stubEnv("AAH_E2E_TELEMETRY_SHARD", "1")
  return { context, info }
}

it("retains the first failure beside its own events and leaves automatic retry tracing untouched", async () => {
  const first = await fixture()
  const finishFirst = await startFeedbackDiagnostics(
    first.context as unknown as BrowserContext,
    first.info as unknown as TestInfo,
  )
  await finishFirst()
  expect(first.context.tracing.start).toHaveBeenCalledOnce()
  const firstTrace = path.join(first.info.outputDir, "first-attempt-trace.zip")
  expect(await readFile(firstTrace, "utf8")).toBe("controlled trace")
  // Playwright recognizes this attachment name as an openable trace in HTML.
  expect(first.info.attach).toHaveBeenCalledWith("trace", {
    path: firstTrace,
    contentType: "application/zip",
  })

  const retry = await fixture(1)
  const finishRetry = await startFeedbackDiagnostics(
    retry.context as unknown as BrowserContext,
    retry.info as unknown as TestInfo,
  )
  const retryTrace = path.join(retry.info.outputDir, "trace.zip")
  await writeFile(retryTrace, "automatic retry trace")
  await finishRetry()
  expect(retry.context.tracing.start).not.toHaveBeenCalled()
  expect(retry.context.tracing.stop).not.toHaveBeenCalled()
  expect(await readFile(retryTrace, "utf8")).toBe("automatic retry trace")
  expect(await readFile(firstTrace, "utf8")).toBe("controlled trace")
  for (const [attempt, filename] of [
    [first, "first-attempt-handoff.jsonl"],
    [retry, "retry-1-handoff.jsonl"],
  ] as const) {
    const events = await readFile(
      path.join(attempt.info.outputDir, filename),
      "utf8",
    )
    expect(events).toContain('"event":"diagnostic_start"')
    expect(events).toContain('"retry":' + attempt.info.retry)
  }
})

it.each([
  ["local execution", { CI: "" }],
  ["other Chrome", { AAH_E2E_TELEMETRY_CHROME: "120" }],
  ["other shard", { AAH_E2E_TELEMETRY_SHARD: "2" }],
  ["telemetry disabled", { AAH_E2E_TELEMETRY_DIR: "" }],
  ["real accounts", { AAH_E2E_REAL_SITE_CATEGORY: "account" }],
  ["saved profile", { AAH_E2E_USER_DATA_DIR: "private-profile" }],
] as const)("adds no recording for %s", async (_name, env) => {
  const { context, info } = await fixture()
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  const finish = await startFeedbackDiagnostics(
    context as unknown as BrowserContext,
    info as unknown as TestInfo,
  )
  await finish()
  expect(context.tracing.start).not.toHaveBeenCalled()
  expect(context.addInitScript).not.toHaveBeenCalled()
  expect(context.eventNames()).toEqual([])
})

it("limits recording to the exact reviewed test and discards a passing first trace", async () => {
  const { context, info } = await fixture()
  const finishOther = await startFeedbackDiagnostics(
    context as unknown as BrowserContext,
    {
      ...info,
      title: targetTitle.replace("1100", "390"),
    } as unknown as TestInfo,
  )
  await finishOther()
  expect(context.tracing.start).not.toHaveBeenCalled()
  info.status = "passed"
  const finish = await startFeedbackDiagnostics(
    context as unknown as BrowserContext,
    info as unknown as TestInfo,
  )
  await finish()
  expect(context.tracing.stop).toHaveBeenCalledWith({ path: undefined })
  expect(info.attach).not.toHaveBeenCalledWith("trace", expect.anything())
})

it("attaches sanitized page and service-worker handoffs, including worker closure", async () => {
  const { context, info } = await fixture()
  const worker = Object.assign(new EventEmitter(), {
    url: () => "chrome-extension://test/background.js",
    evaluate: vi.fn(async () => {}),
  })
  context.serviceWorkers.mockReturnValue([worker])
  const finish = await startFeedbackDiagnostics(
    context as unknown as BrowserContext,
    info as unknown as TestInfo,
  )
  expect(context.addInitScript).toHaveBeenCalledOnce()
  expect(worker.evaluate).toHaveBeenCalledOnce()
  const text =
    "[aah-feedback-diagnostic]" +
    JSON.stringify({
      scope: "page",
      stage: "runtime_open",
      phase: "resolved",
      success: false,
      error: "SECRET",
      account: { token: "SECRET" },
      url: "https://private?secret=SECRET",
    })
  context.emit("console", { text: () => text, worker: () => null })
  worker.emit("console", { text: () => text })
  worker.emit("close")
  await finish()
  const content = await readFile(
    path.join(info.outputDir, "first-attempt-handoff.jsonl"),
    "utf8",
  )
  expect(content).toContain('"event":"runtime_handoff"')
  expect(content).toContain('"scope":"background"')
  expect(content).toContain('"event":"service_worker_closed"')
  expect(content).not.toContain("SECRET")
  expect(content).not.toContain("https://")
  expect(context.listenerCount("console")).toBe(0)
  expect(worker.listenerCount("console")).toBe(0)
})

it("keeps a trace failure from replacing the test failure and still saves events", async () => {
  const { context, info } = await fixture()
  context.tracing.stop.mockRejectedValue(new Error("private-error"))
  const finish = await startFeedbackDiagnostics(
    context as unknown as BrowserContext,
    info as unknown as TestInfo,
  )
  await expect(finish()).resolves.toBeUndefined()
  const content = await readFile(
    path.join(info.outputDir, "first-attempt-handoff.jsonl"),
    "utf8",
  )
  expect(content).toContain('"event":"trace_stop_failed"')
  expect(content).not.toContain("private-error")
})
