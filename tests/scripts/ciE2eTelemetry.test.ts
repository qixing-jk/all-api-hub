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
    session.setPhase("browser_launch")
    await vi.advanceTimersByTimeAsync(30_000)
    session.setPhase("test_body")
    session.event("browser_context_close_start")
    session.stop("fixture_complete")
    const rows = await events("worker-2.jsonl")
    expect(
      rows.some(
        (row) =>
          row.event === "worker_heartbeat" &&
          row.testId === stableTelemetryId("test-id") &&
          row.phase === "browser_launch" &&
          row.lastActivePhase === "browser_launch",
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
    await new Promise((resolve) => setImmediate(resolve))
    const rows = await events("runner.jsonl")
    expect(rows.at(-1)).toMatchObject({
      event: "runner_session_end",
      reason: "forced_exit",
    })
    expect(rows.some((row) => row.event === "process_snapshot")).toBe(false)
  })
})
