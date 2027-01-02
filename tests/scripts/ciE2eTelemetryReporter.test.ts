import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type {
  FullConfig,
  FullResult,
  TestCase,
  TestResult,
  TestStep,
  WorkerInfo,
} from "@playwright/test/reporter"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let output = ""
beforeEach(async () => {
  output = await mkdtemp(path.join(os.tmpdir(), "aah-reporter-"))
  vi.stubEnv("CI", "true")
  vi.stubEnv("AAH_E2E_TELEMETRY_DIR", output)
  vi.stubEnv("AAH_E2E_TELEMETRY_CHROME", "stable")
  vi.stubEnv(
    "AAH_E2E_TELEMETRY_CHROME_RESOLVED",
    "Google Chrome 159.0.8154.112",
  )
  vi.stubEnv("AAH_E2E_CHROME_EXECUTABLE_PATH", "/opt/chrome/chrome")
  vi.stubEnv("AAH_E2E_RUNNER_OS", "Linux")
  vi.stubEnv("AAH_E2E_RUNNER_ARCH", "X64")
  vi.stubEnv("AAH_E2E_RUNNER_NAME", "GitHub Actions 7")
  vi.stubEnv("AAH_E2E_RUNNER_IMAGE", "Linux-X64-GitHub Actions 7")
  vi.resetModules()
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(output, { recursive: true, force: true })
})
describe("CI E2E telemetry reporter", () => {
  it("uses one test id for test, fixture and error lifecycle records", async () => {
    const { default: Reporter } =
      await import("../../scripts/ci-e2e-telemetry-reporter")
    const { stableTelemetryId } = await import("../../scripts/ci-e2e-telemetry")
    const reporter = new Reporter()
    const test = {
      id: "test-id",
      location: { file: "sample.spec.ts" },
      parent: { project: () => ({ name: "chromium" }) },
    } as unknown as TestCase
    const result = {
      retry: 1,
      workerIndex: 2,
      status: "passed",
      duration: 12,
    } as unknown as TestResult
    reporter.onBegin({ workers: 2, projects: [] } as unknown as FullConfig)
    reporter.onTestBegin(test, result)
    reporter.onStepBegin(test, result, {
      category: "fixture",
      title: 'Fixture "context"',
    } as unknown as TestStep)
    reporter.onStepEnd(test, result, {
      category: "fixture",
      title: 'Fixture "context"',
      duration: 3,
    } as unknown as TestStep)
    reporter.onTestEnd(test, result)
    reporter.onError(
      { value: new Error("private") } as never,
      { workerIndex: 2, parallelIndex: 0 } as unknown as WorkerInfo,
    )
    await reporter.onEnd({ status: "timedout" } as unknown as FullResult)
    const rows = (await readFile(path.join(output, "runner.jsonl"), "utf8"))
      .trim()
      .split(/\r?\n/u)
      .map((line) => JSON.parse(line) as Record<string, unknown>)
    const testRows = rows.filter((row) => row.testId)
    expect(
      testRows.every((row) => row.testId === stableTelemetryId("test-id")),
    ).toBe(true)
    expect(rows).toContainEqual(
      expect.objectContaining({
        event: "runner_error",
        source: "worker",
        workerIndex: 2,
      }),
    )
    expect(JSON.stringify(rows)).not.toContain("private")
    expect(rows).toContainEqual(
      expect.objectContaining({
        event: "run_start",
        chromeRequested: "stable",
        chromeResolved: "Google Chrome 159.0.8154.112",
        chromePath: "/opt/chrome/chrome",
        runnerImage: "Linux-X64-GitHub Actions 7",
      }),
    )
  })
  it("records a signal before forwarding it after the terminal flush", async () => {
    const {
      installRunnerTerminationHandlers,
      recordTelemetryEvent,
      flushTelemetry,
    } = await import("../../scripts/ci-e2e-telemetry")
    const listeners = new Map<string, () => void>()
    const calls: string[] = []
    const target = {
      pid: 7,
      once: (signal: string, listener: () => void) =>
        listeners.set(signal, listener),
      removeListener: (signal: string) => listeners.delete(signal),
      kill: (_pid: number, signal: string) => {
        calls.push(`killed:${signal}`)
        return true
      },
    }
    installRunnerTerminationHandlers(async (signal) => {
      recordTelemetryEvent("runner_signal", { signal })
      await flushTelemetry()
      calls.push(`flushed:${signal}`)
    }, target)
    listeners.get("SIGTERM")?.()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(calls).toEqual(["flushed:SIGTERM", "killed:SIGTERM"])
    expect(listeners.has("SIGTERM")).toBe(false)
  })
})
