import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"

import {
  closeContextIfPresentWithTelemetry,
  closeContextWithTelemetry,
  launchExtensionContextWithStartupRetry,
  type ExtensionContextCloseEvent,
} from "../../e2e/utils/extensionLaunch"

type FakeContext = { close: () => Promise<void> }

const fakeContext = (
  close: () => Promise<void> = async () => undefined,
): FakeContext => ({
  close,
})

describe("CI E2E telemetry lifecycle", () => {
  it("starts close duration after the start event has been emitted", async () => {
    const now = vi.spyOn(Date, "now")
    let timestamp = 100
    now.mockImplementation(() => timestamp)
    const events: ExtensionContextCloseEvent[] = []
    await closeContextWithTelemetry(
      {
        close: async () => {
          timestamp += 17
        },
      },
      1,
      "fixture_cleanup",
      (event) => {
        events.push(event)
        if (event.outcome === "start") timestamp += 37
      },
    )
    expect(events[1]).toMatchObject({ outcome: "returned", durationMs: 17 })
    now.mockRestore()
  })

  it("records readiness retry closes and preserves the successful attempt", async () => {
    const events: Array<Record<string, unknown>> = []
    const first = fakeContext()
    const second = fakeContext()
    const result = await launchExtensionContextWithStartupRetry({
      launch: async (attempt) => (attempt === 1 ? first : second),
      waitForReady: async (_context, attempt) => {
        if (attempt === 1) throw new Error("first readiness failure")
      },
      onContextClose: (event) => events.push(event),
    })

    expect(result).toBe(second)
    expect(
      events.map(({ attempt, reason, outcome }) => ({
        attempt,
        reason,
        outcome,
      })),
    ).toEqual([
      { attempt: 1, reason: "readiness_failure", outcome: "start" },
      { attempt: 1, reason: "readiness_failure", outcome: "returned" },
    ])
  })

  it("records both failed startup closes and keeps the second error", async () => {
    const events: Array<Record<string, unknown>> = []
    const firstError = new Error("first readiness failure")
    const secondError = new Error("second readiness failure")
    let thrown: unknown
    try {
      await launchExtensionContextWithStartupRetry({
        launch: async () => fakeContext(),
        waitForReady: async (_context, attempt) => {
          throw attempt === 1 ? firstError : secondError
        },
        onContextClose: (event) => events.push(event),
      })
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBe(secondError)
    expect(events.filter((event) => event.outcome === "start")).toHaveLength(2)
    expect(events.filter((event) => event.outcome === "returned")).toHaveLength(
      2,
    )
  })

  it("records only close start while close hangs and records a thrown close", async () => {
    let release!: () => void
    const hanging = fakeContext(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    const events: Array<Record<string, unknown>> = []
    const pending = launchExtensionContextWithStartupRetry({
      launch: async () => hanging,
      waitForReady: async () => {
        throw new Error("readiness failure")
      },
      onContextClose: (event) => events.push(event),
    })
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(events).toEqual([
      { attempt: 1, reason: "readiness_failure", outcome: "start" },
    ])
    void release
    void pending

    const closeError = new Error("close failure")
    const closeEvents: Array<Record<string, unknown>> = []
    let thrown: unknown
    try {
      await launchExtensionContextWithStartupRetry({
        launch: async () =>
          fakeContext(async () => {
            throw closeError
          }),
        waitForReady: async () => {
          throw new Error("readiness failure")
        },
        onContextClose: (event) => closeEvents.push(event),
      })
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(AggregateError)
    expect(closeEvents[1]).toMatchObject({
      outcome: "threw",
      errorType: "Error",
    })
  })

  it("does not create a close interval without a context", async () => {
    const callback = vi.fn()
    await expect(
      closeContextIfPresentWithTelemetry(
        undefined,
        undefined,
        "fixture_cleanup",
        callback,
      ),
    ).resolves.toBe(false)
    expect(callback).not.toHaveBeenCalled()
  })

  it("drops delayed snapshots after stop and keeps session owners separate", async () => {
    const previousCi = process.env.CI
    const previousDir = process.env.AAH_E2E_TELEMETRY_DIR
    const output = await mkdtemp(
      path.join(os.tmpdir(), "all-api-hub-telemetry-test-"),
    )
    try {
      process.env.CI = "true"
      process.env.AAH_E2E_TELEMETRY_DIR = output
      vi.resetModules()
      const { createCiTelemetrySessionWithSnapshotter } =
        await import("../../scripts/ci-e2e-telemetry")
      let release!: (value: {
        available: boolean
        selfPid: number
        children: []
        childCount: number
      }) => void
      const oldSession = createCiTelemetrySessionWithSnapshotter(
        2,
        () =>
          new Promise((resolve) => {
            release = resolve
          }),
      )
      oldSession.setStage("old_test", { testId: "old", retry: 0 })
      oldSession.start()
      await new Promise((resolve) => setTimeout(resolve, 5))
      await oldSession.stop()

      const nextSession = createCiTelemetrySessionWithSnapshotter(
        2,
        async () => ({
          available: true,
          selfPid: 2,
          children: [],
          childCount: 0,
        }),
      )
      nextSession.setStage("new_test", { testId: "new", retry: 1 })
      nextSession.start()
      await new Promise((resolve) => setTimeout(resolve, 5))
      release({ available: true, selfPid: 1, children: [], childCount: 0 })
      await new Promise((resolve) => setTimeout(resolve, 10))
      await nextSession.stop()

      const events = (
        await readFile(path.join(output, "worker-2.jsonl"), "utf8")
      )
        .trim()
        .split(/\r?\n/u)
        .map((line) => JSON.parse(line) as Record<string, unknown>)
      expect(
        events.some(
          (event) => event.event === "heartbeat" && event.testId === "old",
        ),
      ).toBe(false)
      expect(
        events.some(
          (event) =>
            event.event === "heartbeat" &&
            event.testId === "new" &&
            event.retry === 1,
        ),
      ).toBe(true)
      expect(events.at(-1)).toMatchObject({
        event: "session_end",
        testId: "new",
        retry: 1,
      })
    } finally {
      if (previousCi === undefined) delete process.env.CI
      else process.env.CI = previousCi
      if (previousDir === undefined) delete process.env.AAH_E2E_TELEMETRY_DIR
      else process.env.AAH_E2E_TELEMETRY_DIR = previousDir
      await rm(output, { recursive: true, force: true })
    }
  })
})
