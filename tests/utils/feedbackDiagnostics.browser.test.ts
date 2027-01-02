import { mkdtemp, readFile, rm } from "node:fs/promises"
import { createServer } from "node:http"
import os from "node:os"
import path from "node:path"
import { chromium, type TestInfo } from "@playwright/test"
import { expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { startFeedbackDiagnostics } from "~~/e2e/utils/feedbackDiagnostics"

it("records a real trace ZIP and serialized service-worker and page probes", async () => {
  const outputDir = await mkdtemp(path.join(os.tmpdir(), "aah-feedback-trace-"))
  const server = createServer((request, response) => {
    response.setHeader(
      "Content-Type",
      request.url === "/sw.js" ? "text/javascript" : "text/html",
    )
    response.end(
      request.url === "/sw.js"
        ? 'self.chrome = { runtime: { sendMessage: async () => ({ success: false, error: "PRIVATE" }) } }; self.addEventListener("install", () => self.skipWaiting()); self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));'
        : '<script>window.chrome = { runtime: { sendMessage: async () => ({ success: false, error: "PRIVATE" }) } }</script>',
    )
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (!address || typeof address === "string")
    throw new Error("Missing local server port")
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    browser = await chromium.launch({ headless: true })
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto("http://127.0.0.1:" + address.port)
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js")
      await navigator.serviceWorker.ready
    })
    vi.stubEnv("CI", "true")
    vi.stubEnv("AAH_E2E_TELEMETRY_DIR", "ci-telemetry")
    vi.stubEnv("AAH_E2E_TELEMETRY_CHROME", "116")
    vi.stubEnv("AAH_E2E_TELEMETRY_SHARD", "1")
    const attach = vi.fn(async () => {})
    const finish = await startFeedbackDiagnostics(context, {
      title:
        "check-in feedback preserves account edits and exports clues at 1100px (zh-CN)",
      file: path.resolve("e2e/checkInFeedback.spec.ts"),
      project: { name: "chromium" },
      retry: 0,
      workerIndex: 0,
      status: "failed",
      expectedStatus: "passed",
      outputDir,
      attach,
    } as unknown as TestInfo)
    await page.evaluate(
      (action) =>
        (globalThis as any).chrome.runtime.sendMessage({
          action,
          payload: "PRIVATE",
        }),
      RuntimeActionIds.OpenCheckInFeedbackIssue,
    )
    await context.serviceWorkers()[0]!.evaluate(
      (action) =>
        (globalThis as any).chrome.runtime.sendMessage({
          action,
          payload: "PRIVATE",
        }),
      RuntimeActionIds.OpenCheckInFeedbackIssue,
    )
    await finish()
    const events = await readFile(
      path.join(outputDir, "first-attempt-handoff.jsonl"),
      "utf8",
    )
    expect(events).toContain('"scope":"page"')
    expect(events).toContain('"scope":"background"')
    expect(events).toContain('"stage":"runtime_open"')
    expect(events).not.toContain("PRIVATE")
    expect(events).not.toContain("install_failed")
    expect(
      (await readFile(path.join(outputDir, "first-attempt-trace.zip")))
        .subarray(0, 2)
        .toString(),
    ).toBe("PK")
    expect(attach).toHaveBeenCalledWith("trace", expect.anything())
  } finally {
    vi.unstubAllEnvs()
    await browser?.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await rm(outputDir, { recursive: true, force: true })
  }
})
