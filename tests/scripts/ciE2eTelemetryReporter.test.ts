import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type {
  FullConfig,
  FullResult,
  TestError,
  WorkerInfo,
} from "@playwright/test/reporter"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let output = ""

beforeEach(async () => {
  output = await mkdtemp(path.join(os.tmpdir(), "aah-telemetry-reporter-"))
  vi.stubEnv("CI", "true")
  vi.stubEnv("AAH_E2E_TELEMETRY_DIR", output)
  vi.resetModules()
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(output, { recursive: true, force: true })
})

describe("CI E2E telemetry reporter", () => {
  it.each([
    ["147.0.7727.117", "147.0.7727.117", "match"],
    ["147.0.7727.117", "148.0.7778.178", "different"],
    ["unknown", "147.0.7727.117", "missing"],
    ["", "", "missing"],
  ])(
    "classifies resolved Chrome versions %s and %s",
    async (first, second, expected) => {
      const { classifyResolvedChromeVersions } =
        await import("../../scripts/ci-e2e-telemetry-reporter")
      expect(classifyResolvedChromeVersions(first, second)).toBe(expected)
    },
  )

  it("records the planned runner assignment and crossover round", async () => {
    vi.stubEnv("AAH_E2E_TELEMETRY_RUNNER_IMAGE", "ubuntu-24.04")
    vi.stubEnv("AAH_E2E_TELEMETRY_RUNNER_PLAN", "crossover-1")
    vi.stubEnv("AAH_E2E_TELEMETRY_ROUND", "round-1")
    vi.stubEnv("AAH_E2E_TELEMETRY_CHROME_RESOLVED", "147.0.7727.117")
    const { default: Reporter } =
      await import("../../scripts/ci-e2e-telemetry-reporter")
    const reporter = new Reporter()
    reporter.onBegin({ workers: 2, projects: [] } as unknown as FullConfig)
    await reporter.onEnd({ status: "passed" } as FullResult)
    const lines = (await readFile(path.join(output, "runner.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(lines).toContainEqual(
      expect.objectContaining({
        event: "run_start",
        plannedRunnerImage: "ubuntu-24.04",
        runnerPlan: "crossover-1",
        round: "round-1",
        resolvedChromeVersion: "147.0.7727.117",
      }),
    )
  })

  it("attributes teardown errors only when Playwright supplies WorkerInfo", async () => {
    const { default: Reporter } =
      await import("../../scripts/ci-e2e-telemetry-reporter")
    const reporter = new Reporter()
    reporter.onBegin({ workers: 2, projects: [] } as unknown as FullConfig)
    reporter.onError(
      { message: "private worker teardown" } as TestError,
      { workerIndex: 3, parallelIndex: 1 } as WorkerInfo,
    )
    reporter.onError({ message: "private process error" } as TestError)
    await reporter.onEnd({ status: "timedout" } as FullResult)

    const workerLines = (
      await readFile(path.join(output, "worker-3.jsonl"), "utf8")
    )
      .trim()
      .split("\n")
    const runnerLines = (
      await readFile(path.join(output, "runner.jsonl"), "utf8")
    )
      .trim()
      .split("\n")
    const worker = workerLines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    )
    const runner = runnerLines.map(
      (line) => JSON.parse(line) as Record<string, unknown>,
    )
    expect(worker).toContainEqual(
      expect.objectContaining({
        event: "runner_error",
        source: "worker",
        workerIndex: 3,
        parallelIndex: 1,
      }),
    )
    expect(runner).toContainEqual(
      expect.objectContaining({
        event: "runner_error",
        source: "unattributed",
      }),
    )
    expect(JSON.stringify([...worker, ...runner])).not.toContain("private")
  })
})
