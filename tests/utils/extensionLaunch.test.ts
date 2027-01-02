import path from "node:path"
import { errors } from "@playwright/test"
import { describe, expect, it, vi } from "vitest"

import {
  buildExtensionLaunchOptions,
  launchExtensionContextWithStartupRetry,
} from "~~/e2e/utils/extensionLaunch"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

describe("buildExtensionLaunchOptions", () => {
  it("forces modern headless when running an explicit Chrome binary for extension E2E", () => {
    const options = buildExtensionLaunchOptions({
      extensionDir: "/repo/.output/chrome-mv3-e2e",
      headless: true,
      chromeExecutablePath: "/opt/chrome-116/chrome",
    })

    expect(options.args).toContain("--headless=new")
    expect(options.ignoreDefaultArgs).toContain("--headless")
    expect(options.ignoreDefaultArgs).toContain("--disable-extensions")
    expect(options.executablePath).toBe(path.resolve("/opt/chrome-116/chrome"))
    expect(options.channel).toBeUndefined()
  })

  it("keeps Playwright Chromium on its channel-based new headless path", () => {
    const options = buildExtensionLaunchOptions({
      extensionDir: "/repo/.output/chrome-mv3-e2e",
      headless: true,
    })

    expect(options.args).not.toContain("--headless=new")
    expect(options.ignoreDefaultArgs).not.toContain("--headless")
    expect(options.channel).toBe("chromium")
    expect(options.executablePath).toBeUndefined()
  })

  it("does not inject headless flags for headed debugging", () => {
    const options = buildExtensionLaunchOptions({
      extensionDir: "/repo/.output/chrome-mv3-e2e",
      headless: false,
      chromeExecutablePath: "/opt/chrome-116/chrome",
    })

    expect(options.args).not.toContain("--headless=new")
    expect(options.ignoreDefaultArgs).not.toContain("--headless")
    expect(options.executablePath).toBe(path.resolve("/opt/chrome-116/chrome"))
  })
})

describe("launchExtensionContextWithStartupRetry", () => {
  it("returns the first ready context without retrying", async () => {
    const firstContext = { close: vi.fn().mockResolvedValue(undefined) }
    const launch = vi.fn().mockResolvedValue(firstContext)
    const waitForReady = vi.fn().mockResolvedValue(undefined)
    const onRetry = vi.fn()

    await expect(
      launchExtensionContextWithStartupRetry({
        launch,
        onRetry,
        waitForReady,
      }),
    ).resolves.toBe(firstContext)

    expect(launch).toHaveBeenCalledOnce()
    expect(waitForReady).toHaveBeenCalledWith(firstContext, 1)
    expect(onRetry).not.toHaveBeenCalled()
  })

  it("does not retry non-timeout browser launch failures", async () => {
    const launchError = new Error("browser executable is unavailable")
    const launch = vi.fn().mockRejectedValue(launchError)
    const waitForReady = vi.fn()

    await expect(
      launchExtensionContextWithStartupRetry({ launch, waitForReady }),
    ).rejects.toBe(launchError)

    expect(launch).toHaveBeenCalledOnce()
    expect(waitForReady).not.toHaveBeenCalled()
  })

  it("recovers a timed-out browser launch before checking worker readiness", async () => {
    const launchError = new errors.TimeoutError("browser launch timed out")
    const context = { close: vi.fn().mockResolvedValue(undefined) }
    const launch = vi
      .fn()
      .mockRejectedValueOnce(launchError)
      .mockResolvedValueOnce(context)
    const waitForReady = vi.fn().mockResolvedValue(undefined)
    const onRetry = vi.fn()

    await expect(
      launchExtensionContextWithStartupRetry({ launch, waitForReady, onRetry }),
    ).resolves.toBe(context)
    expect(launch).toHaveBeenNthCalledWith(2, 2)
    expect(waitForReady).toHaveBeenCalledExactlyOnceWith(context, 2)
    expect(onRetry).toHaveBeenCalledExactlyOnceWith(launchError, 1)
    expect(context.close).not.toHaveBeenCalled()
  })

  it("preserves the second launch timeout without a third attempt", async () => {
    const finalError = new errors.TimeoutError("second launch timed out")
    const launch = vi
      .fn()
      .mockRejectedValueOnce(new errors.TimeoutError("first launch timed out"))
      .mockRejectedValueOnce(finalError)
    const waitForReady = vi.fn()
    const onRetry = vi.fn()

    await expect(
      launchExtensionContextWithStartupRetry({ launch, waitForReady, onRetry }),
    ).rejects.toBe(finalError)
    expect(launch).toHaveBeenCalledTimes(2)
    expect(waitForReady).not.toHaveBeenCalled()
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it("does not retry a timed-out launch when attempts reuse the profile", async () => {
    const launchError = new errors.TimeoutError("launch timed out")
    const launch = vi.fn().mockRejectedValue(launchError)
    const onRetry = vi.fn()

    await expect(
      launchExtensionContextWithStartupRetry({
        launch,
        waitForReady: async () => {},
        retryLaunchTimeouts: false,
        onRetry,
      }),
    ).rejects.toBe(launchError)
    expect(launch).toHaveBeenCalledOnce()
    expect(onRetry).not.toHaveBeenCalled()
  })

  it("labels every startup launch failure with its attempt", async () => {
    const firstError = new errors.TimeoutError("first launch timed out")
    const secondError = new errors.TimeoutError("second launch timed out")
    const failures: Array<{ attempt: number; error: unknown }> = []
    await expect(
      launchExtensionContextWithStartupRetry({
        launch: vi
          .fn()
          .mockRejectedValueOnce(firstError)
          .mockRejectedValueOnce(secondError),
        waitForReady: async () => {},
        onLaunchFailure: (error, attempt) => failures.push({ error, attempt }),
      }),
    ).rejects.toBe(secondError)
    expect(failures).toEqual([
      { error: firstError, attempt: 1 },
      { error: secondError, attempt: 2 },
    ])
  })

  it("shares the retry limit between launch and readiness failures", async () => {
    const context = { close: vi.fn().mockResolvedValue(undefined) }
    const launchError = new errors.TimeoutError("second launch timed out")
    const launch = vi
      .fn()
      .mockResolvedValueOnce(context)
      .mockRejectedValueOnce(launchError)
    const waitForReady = vi
      .fn()
      .mockRejectedValue(new Error("worker not ready"))

    await expect(
      launchExtensionContextWithStartupRetry({ launch, waitForReady }),
    ).rejects.toBe(launchError)
    expect(context.close).toHaveBeenCalledOnce()
    expect(launch).toHaveBeenCalledTimes(2)
    expect(waitForReady).toHaveBeenCalledOnce()
  })

  it("closes a context whose worker startup failed and retries once", async () => {
    const firstContext = { close: vi.fn().mockResolvedValue(undefined) }
    const secondContext = { close: vi.fn().mockResolvedValue(undefined) }
    const launch = vi
      .fn()
      .mockResolvedValueOnce(firstContext)
      .mockResolvedValueOnce(secondContext)
    const waitForReady = vi
      .fn()
      .mockRejectedValueOnce(new Error("worker startup timed out"))
      .mockResolvedValueOnce(undefined)
    const onRetry = vi.fn()

    await expect(
      launchExtensionContextWithStartupRetry({
        launch,
        onRetry,
        waitForReady,
        retryLaunchTimeouts: false,
      }),
    ).resolves.toBe(secondContext)

    expect(firstContext.close).toHaveBeenCalledOnce()
    expect(secondContext.close).not.toHaveBeenCalled()
    expect(launch).toHaveBeenCalledTimes(2)
    expect(onRetry).toHaveBeenCalledWith(
      expect.objectContaining({ message: "worker startup timed out" }),
      1,
    )
  })

  it("preserves the final readiness error after the bounded retry", async () => {
    const contexts = [
      { close: vi.fn().mockResolvedValue(undefined) },
      { close: vi.fn().mockResolvedValue(undefined) },
    ]
    const launch = vi
      .fn()
      .mockResolvedValueOnce(contexts[0])
      .mockResolvedValueOnce(contexts[1])
    const waitForReady = vi
      .fn()
      .mockRejectedValueOnce(new Error("first startup timed out"))
      .mockRejectedValueOnce(new Error("second startup timed out"))

    await expect(
      launchExtensionContextWithStartupRetry({ launch, waitForReady }),
    ).rejects.toThrow("second startup timed out")

    expect(atIndex(contexts, 0).close).toHaveBeenCalledOnce()
    expect(atIndex(contexts, 1).close).toHaveBeenCalledOnce()
    expect(launch).toHaveBeenCalledTimes(2)
  })

  it("reports readiness failures before cleanup on both attempts", async () => {
    const startupError = new Error("worker startup timed out")
    const onReadinessFailure = vi.fn()
    const context = {
      close: vi.fn(async () => {
        // Cleanup can outlive the test timeout, so diagnostics must already be
        // available even if this close never returns.
        expect(onReadinessFailure).toHaveBeenCalledTimes(
          context.close.mock.calls.length,
        )
        expect(onReadinessFailure).toHaveBeenLastCalledWith(
          startupError,
          context.close.mock.calls.length,
        )
      }),
    }

    await expect(
      launchExtensionContextWithStartupRetry({
        launch: async () => context,
        waitForReady: async () => {
          throw startupError
        },
        onReadinessFailure,
      }),
    ).rejects.toBe(startupError)
    expect(context.close).toHaveBeenCalledTimes(2)
  })

  it("records the real close boundary without counting synchronous telemetry", async () => {
    let timestamp = 100
    const now = vi.spyOn(performance, "now").mockImplementation(() => timestamp)
    const events: Array<Record<string, unknown>> = []
    const context = {
      close: vi.fn(async () => {
        timestamp += 17
      }),
    }

    await expect(
      launchExtensionContextWithStartupRetry({
        launch: async () => context,
        waitForReady: async () => {
          throw new Error("readiness failed")
        },
        onContextClose: (event) => {
          events.push(event)
          if (event.outcome === "start") timestamp += 37
        },
      }),
    ).rejects.toThrow("readiness failed")

    expect(events).toEqual([
      {
        attempt: 1,
        reason: "readiness_failure",
        outcome: "start",
      },
      {
        attempt: 1,
        reason: "readiness_failure",
        outcome: "returned",
        durationMs: 17,
      },
      {
        attempt: 2,
        reason: "readiness_failure",
        outcome: "start",
      },
      {
        attempt: 2,
        reason: "readiness_failure",
        outcome: "returned",
        durationMs: 17,
      },
    ])
    now.mockRestore()
  })

  it("records only a real close start while readiness cleanup is pending", async () => {
    let release!: () => void
    const events: Array<Record<string, unknown>> = []
    const context = {
      close: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            release = resolve
          }),
      ),
    }
    const startupError = new Error("readiness failed")
    const pending = launchExtensionContextWithStartupRetry({
      launch: async () => context,
      waitForReady: async (_context, attempt) => {
        if (attempt === 1) throw startupError
      },
      onContextClose: (event) => events.push(event),
    })

    await new Promise((resolve) => setImmediate(resolve))
    expect(events[0]).toEqual({
      attempt: 1,
      reason: "readiness_failure",
      outcome: "start",
    })
    release()
    await expect(pending).resolves.toBe(context)
  })

  it("does not record a close interval when launch never returns a context", async () => {
    const onContextClose = vi.fn()
    const launchError = new errors.TimeoutError("launch timed out")

    await expect(
      launchExtensionContextWithStartupRetry({
        launch: async () => {
          throw launchError
        },
        waitForReady: async () => {},
        onContextClose,
      }),
    ).rejects.toBe(launchError)

    expect(onContextClose).not.toHaveBeenCalled()
  })

  it("does not retry when the failed context cannot be closed", async () => {
    const closeError = new Error("context close failed")
    const context = { close: vi.fn().mockRejectedValue(closeError) }
    const launch = vi.fn().mockResolvedValue(context)
    const waitForReady = vi
      .fn()
      .mockRejectedValue(new Error("worker startup timed out"))

    await expect(
      launchExtensionContextWithStartupRetry({ launch, waitForReady }),
    ).rejects.toEqual(
      expect.objectContaining({
        errors: expect.arrayContaining([closeError]),
      }),
    )

    expect(launch).toHaveBeenCalledOnce()
    expect(context.close).toHaveBeenCalledOnce()
  })
})
