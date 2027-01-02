import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let output = ""
beforeEach(async () => {
  output = await mkdtemp(path.join(os.tmpdir(), "aah-telemetry-"))
  vi.stubEnv("CI", "true")
  vi.stubEnv("AAH_E2E_TELEMETRY_DIR", output)
  vi.resetModules()
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
  await rm(output, { recursive: true, force: true })
})
const events = async (file: string) =>
  (await readFile(path.join(output, file), "utf8"))
    .trim()
    .split(/\r?\n/u)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>)
describe("CI E2E telemetry", () => {
  it("bounds stalled writes and cancellation flushes while preserving the final summary", async () => {
    const { createBoundedTelemetryWriter } =
      await import("../../scripts/ci-e2e-telemetry")
    const written: string[] = []
    let releaseFirst!: () => void
    let activeAppends = 0
    let maximumActiveAppends = 0
    const writer = createBoundedTelemetryWriter({
      maxRecords: 5,
      maxBytes: 8192,
      append: (line) => {
        activeAppends += 1
        maximumActiveAppends = Math.max(maximumActiveAppends, activeAppends)
        if (written.length === 0) {
          return new Promise<void>((resolve) => {
            releaseFirst = () => {
              written.push(line)
              activeAppends -= 1
              resolve()
            }
          })
        }
        written.push(line)
        activeAppends -= 1
        return Promise.resolve()
      },
    })

    writer.enqueue("worker_phase", { phase: "fixture_setup" })
    await Promise.resolve()
    let maximumRetainedRecords = 0
    let maximumRetainedBytes = 0
    for (let index = 0; index < 100; index += 1) {
      writer.enqueue("worker_heartbeat", { marker: "x".repeat(160), index })
      const stats = writer.stats()
      maximumRetainedRecords = Math.max(
        maximumRetainedRecords,
        stats.retainedRecords,
      )
      maximumRetainedBytes = Math.max(maximumRetainedBytes, stats.retainedBytes)
    }
    writer.enqueue("runner_error", {
      status: "f".repeat(10_000),
      message: "private detail",
    })
    writer.enqueue("runner_signal", { signal: "SIGTERM" })
    writer.enqueue("run_end", { status: "timedout" })
    writer.enqueue("worker_session_end", { reason: "cancelled" })
    const beforeRelease = writer.stats()
    expect(beforeRelease.droppedRecords).toBeGreaterThan(0)
    expect(beforeRelease.coalescedCritical).toBeGreaterThan(0)
    expect(maximumRetainedRecords).toBeLessThanOrEqual(beforeRelease.maxRecords)
    expect(maximumRetainedBytes).toBeLessThanOrEqual(beforeRelease.maxBytes)
    expect(beforeRelease.retainedRecords).toBeLessThanOrEqual(
      beforeRelease.maxRecords,
    )
    expect(beforeRelease.retainedBytes).toBeLessThanOrEqual(
      beforeRelease.maxBytes,
    )
    expect(maximumActiveAppends).toBe(1)

    const pendingFlushes = Array.from({ length: 24 }, () => writer.flush(5))
    expect(writer.stats().pendingFlushWaiters).toBe(8)
    const cancelledFlushes = await Promise.all(pendingFlushes)
    expect(cancelledFlushes.every((stats) => stats.flushTimedOut)).toBe(true)
    expect(writer.stats().pendingFlushWaiters).toBe(0)
    releaseFirst()
    await expect(writer.flush(1000)).resolves.toMatchObject({
      flushTimedOut: false,
      retainedRecords: 1,
    })

    const rows = written.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    )
    const summary = rows.find(
      (row) => row.event === "telemetry_overflow_summary",
    )
    expect(summary).toMatchObject({
      overflow: true,
      droppedRecords: cancelledFlushes[0]?.droppedRecords,
      coalescedCritical: cancelledFlushes[0]?.coalescedCritical,
      phase: "fixture_setup",
      lastFailureEvent: "runner_error",
      lastSignal: {
        event: "runner_signal",
        fields: { signal: "SIGTERM" },
      },
      lastTerminalEvent: "worker_session_end",
      reason: "cancelled",
    })
    expect(JSON.stringify(summary)).not.toContain("private detail")
    expect(Buffer.byteLength(JSON.stringify(summary)) + 1).toBeLessThanOrEqual(
      4096,
    )
  })

  it("refreshes the terminal summary when cancellation arrives during its append", async () => {
    const { createBoundedTelemetryWriter } =
      await import("../../scripts/ci-e2e-telemetry")
    const written: Record<string, unknown>[] = []
    let releaseSummary!: () => void
    let notifySummaryStarted!: () => void
    const summaryStarted = new Promise<void>((resolve) => {
      notifySummaryStarted = resolve
    })
    let stallSummary = true
    const writer = createBoundedTelemetryWriter({
      maxRecords: 4,
      maxBytes: 8192,
      append: (line) => {
        const row = JSON.parse(line) as Record<string, unknown>
        if (row.event === "telemetry_overflow_summary" && stallSummary) {
          stallSummary = false
          notifySummaryStarted()
          return new Promise<void>((resolve) => {
            releaseSummary = () => {
              written.push(row)
              resolve()
            }
          })
        }
        written.push(row)
        return Promise.resolve()
      },
    })

    writer.enqueue("runner_error", { message: "x".repeat(10_000) })
    await summaryStarted
    writer.enqueue("run_end", { status: "timedout" })
    writer.enqueue("worker_session_end", {
      reason: "cancelled_after_summary_started",
    })
    const timedOut = await writer.flush(5)
    expect(timedOut.flushTimedOut).toBe(true)
    expect(timedOut.retainedRecords).toBeLessThanOrEqual(timedOut.maxRecords)
    expect(timedOut.retainedBytes).toBeLessThanOrEqual(timedOut.maxBytes)

    releaseSummary()
    await expect(writer.flush(1000)).resolves.toMatchObject({
      flushTimedOut: false,
    })
    const finalSummary = written
      .filter((row) => row.event === "telemetry_overflow_summary")
      .at(-1)
    expect(finalSummary).toMatchObject({
      lastFailureEvent: "runner_error",
      lastTerminalEvent: "worker_session_end",
      reason: "cancelled_after_summary_started",
      droppedRecords: timedOut.droppedRecords,
    })
  })

  it("retries a rejected terminal summary on the next flush after storage recovers", async () => {
    const { createBoundedTelemetryWriter } =
      await import("../../scripts/ci-e2e-telemetry")
    let rejectNextSummary = true
    const attempted: Record<string, unknown>[] = []
    const persisted: Record<string, unknown>[] = []
    const writer = createBoundedTelemetryWriter({
      maxRecords: 4,
      maxBytes: 8192,
      append: (line) => {
        const row = JSON.parse(line) as Record<string, unknown>
        if (row.event === "telemetry_overflow_summary") {
          attempted.push(row)
          if (rejectNextSummary) {
            rejectNextSummary = false
            return Promise.reject(new Error("transient storage error"))
          }
        }
        persisted.push(row)
        return Promise.resolve()
      },
    })

    writer.enqueue("runner_error", {
      status: "failed",
      message: "x".repeat(10_000),
    })
    writer.enqueue("worker_session_end", { reason: "timeout" })
    const firstFlush = await writer.flush(1000)
    expect(firstFlush).toMatchObject({
      flushTimedOut: false,
      summaryPending: true,
      summaryRetryDeferred: true,
      droppedRecords: 2,
      failedWrites: 1,
    })
    expect(
      persisted.some((row) => row.event === "telemetry_overflow_summary"),
    ).toBe(false)

    const recoveredFlush = await writer.flush(1000)
    expect(recoveredFlush).toMatchObject({
      flushTimedOut: false,
      summaryPending: false,
      summaryRetryDeferred: false,
      droppedRecords: 2,
      failedWrites: 1,
    })
    const summaries = persisted.filter(
      (row) => row.event === "telemetry_overflow_summary",
    )
    expect(attempted).toHaveLength(2)
    expect(summaries).toHaveLength(1)
    expect(summaries[0]).toMatchObject({
      overflow: true,
      droppedRecords: 2,
      lastFailureEvent: "runner_error",
      lastTerminalEvent: "worker_session_end",
      reason: "timeout",
      failedWrites: 1,
    })
  })

  it("keeps persistent summary rejection pending without retry loops or flush hangs", async () => {
    const { createBoundedTelemetryWriter } =
      await import("../../scripts/ci-e2e-telemetry")
    let attempts = 0
    const writer = createBoundedTelemetryWriter({
      maxRecords: 3,
      maxBytes: 8192,
      append: (line) => {
        if (
          (JSON.parse(line) as Record<string, unknown>).event ===
          "telemetry_overflow_summary"
        ) {
          attempts += 1
          return Promise.reject(new Error("storage unavailable"))
        }
        return Promise.resolve()
      },
    })
    writer.enqueue("runner_error", { message: "x".repeat(10_000) })
    await new Promise((resolve) => setImmediate(resolve))
    const afterInitialFailure = writer.stats()
    expect(afterInitialFailure).toMatchObject({
      summaryPending: true,
      summaryRetryDeferred: true,
      failedWrites: 1,
    })
    const retryStart = attempts

    const firstFlush = await writer.flush(50)
    expect(firstFlush.flushTimedOut).toBe(false)
    expect(firstFlush.summaryPending).toBe(true)
    expect(firstFlush.summaryRetryDeferred).toBe(true)
    expect(attempts - retryStart).toBe(1)

    const secondRetryStart = attempts
    const secondFlush = await writer.flush(50)
    expect(secondFlush.flushTimedOut).toBe(false)
    expect(secondFlush.summaryPending).toBe(true)
    expect(secondFlush.summaryRetryDeferred).toBe(true)
    expect(attempts - secondRetryStart).toBe(1)
    expect(secondFlush.failedWrites).toBe(3)
  })

  it("keeps worker lifecycle phase and last-active state", async () => {
    vi.useFakeTimers()
    const { createWorkerTelemetrySession, stableTelemetryId } =
      await import("../../scripts/ci-e2e-telemetry")
    const session = createWorkerTelemetrySession(
      { workerIndex: 2, testId: "test-id", retry: 1, project: "chromium" },
      30_000,
      async () => ({
        available: true,
        selfPid: 1,
        totalChildren: 0,
        truncated: false,
        processes: [],
      }),
    )
    session.start()
    session.setPhase("browser_launch", { attempt: 2 })
    await vi.advanceTimersByTimeAsync(30_000)
    session.setPhase("test_body")
    session.event("browser_context_close_start")
    session.stop("fixture_complete")
    const { flushTelemetry } = await import("../../scripts/ci-e2e-telemetry")
    await flushTelemetry()
    const rows = await events("worker-2.jsonl")
    expect(
      rows.some(
        (row) =>
          row.event === "worker_heartbeat" &&
          row.testId === stableTelemetryId("test-id") &&
          row.phase === "browser_launch" &&
          row.lastActivePhase === "browser_launch" &&
          row.attempt === 2,
      ),
    ).toBe(true)
    expect(rows.at(-2)).toMatchObject({
      event: "browser_context_close_start",
      phase: "test_body",
      lastActivePhase: "test_body",
    })
    expect(rows.at(-1)).toMatchObject({
      event: "worker_session_end",
      reason: "fixture_complete",
    })
  })
  it("parses bounded descendant PID, PPID, CPU, and RSS data", async () => {
    const { parseProcessTable } = await import("../../scripts/ci-e2e-telemetry")
    const snapshot = parseProcessTable(
      "41 1 S 00:32 0.0 2048 node\n42 41 Sl 00:31 12.5 40960 chrome\n43 42 S 00:30 0.5 1024 chrome\n44 41 R 00:00 0.0 512 ps\n45 999 S 00:10 1.0 4096 unrelated",
      41,
      1,
      44,
    )
    expect(snapshot).toMatchObject({
      available: true,
      selfPid: 41,
      totalChildren: 2,
      truncated: true,
      processes: [
        {
          pid: 42,
          ppid: 41,
          cpuPercent: 12.5,
          rssKb: 40960,
          processName: "chrome",
        },
      ],
    })
    expect(JSON.stringify(snapshot)).not.toContain("unrelated")
  })
  it("drops a delayed runner sample after stop", async () => {
    let release!: (value: {
      available: boolean
      selfPid: number
      totalChildren: number
      truncated: boolean
      processes: never[]
    }) => void
    const { createRunnerTelemetrySession } =
      await import("../../scripts/ci-e2e-telemetry")
    const session = createRunnerTelemetrySession(
      () =>
        new Promise((resolve) => {
          release = resolve
        }),
      30_000,
    )
    session.start()
    await Promise.resolve()
    session.stop("forced_exit")
    release({
      available: true,
      selfPid: 1,
      totalChildren: 0,
      truncated: false,
      processes: [],
    })
    const { flushTelemetry } = await import("../../scripts/ci-e2e-telemetry")
    await flushTelemetry()
    await new Promise((resolve) => setImmediate(resolve))
    const rows = await events("runner.jsonl")
    expect(rows.at(-1)).toMatchObject({
      event: "runner_session_end",
      reason: "forced_exit",
    })
    expect(rows.some((row) => row.event === "process_snapshot")).toBe(false)
  })
  it("does not sample or write when telemetry is disabled", async () => {
    vi.stubEnv("AAH_E2E_TELEMETRY_DIR", "")
    vi.resetModules()
    const { createWorkerTelemetrySession, telemetryEnabled } =
      await import("../../scripts/ci-e2e-telemetry")
    let samples = 0
    const session = createWorkerTelemetrySession(
      { workerIndex: 1, testId: "disabled", retry: 0 },
      1,
      async () => {
        samples += 1
        return {
          available: true,
          selfPid: 1,
          totalChildren: 0,
          truncated: false,
          processes: [],
        }
      },
    )
    session.start()
    await new Promise((resolve) => setTimeout(resolve, 5))
    session.stop("disabled")
    expect(telemetryEnabled()).toBe(false)
    expect(samples).toBe(0)
  })
  it("drops a delayed worker sample after fixture teardown", async () => {
    let release!: (value: {
      available: boolean
      selfPid: number
      totalChildren: number
      truncated: boolean
      processes: never[]
    }) => void
    const { createWorkerTelemetrySession, flushTelemetry } =
      await import("../../scripts/ci-e2e-telemetry")
    const session = createWorkerTelemetrySession(
      { workerIndex: 4, testId: "late-worker", retry: 0 },
      30_000,
      () =>
        new Promise((resolve) => {
          release = resolve
        }),
    )
    session.start()
    await Promise.resolve()
    session.stop("fixture_complete")
    release({
      available: true,
      selfPid: 1,
      totalChildren: 0,
      truncated: false,
      processes: [],
    })
    await flushTelemetry()
    const rows = await events("worker-4.jsonl")
    expect(rows.some((row) => row.event === "worker_heartbeat")).toBe(false)
  })
  it("keeps worker samples deferred and flushes them through the bounded queue", async () => {
    const { flushTelemetry, recordTelemetryEvent } =
      await import("../../scripts/ci-e2e-telemetry")
    expect(
      recordTelemetryEvent("deferred_write", { marker: "ok" }),
    ).toBeUndefined()
    expect(
      await readFile(path.join(output, "runner.jsonl"), "utf8").catch(() => ""),
    ).toBe("")
    await flushTelemetry()
    expect((await events("runner.jsonl"))[0]).toMatchObject({
      event: "deferred_write",
    })
  })
  it("retains telemetry artifacts on workflow cancellation when the runner survives", async () => {
    const workflow = await readFile(
      path.resolve(process.cwd(), ".github/workflows/e2e-browser-compat.yml"),
      "utf8",
    )
    expect(workflow).toContain("if: $" + "{{ always() }}")
    expect(workflow).toContain("ci-telemetry/")
    expect(workflow).toContain("hard runner termination")
  })
})
