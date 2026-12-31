import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { test as base, expect as baseExpect, chromium } from "@playwright/test"

import {
  stubBackgroundRemoteFeeds,
  stubCommunityRemoteCatalog,
  stubSponsorRemoteCatalog,
} from "~~/e2e/utils/commonUserFlows"
import { getE2eExtensionDirName } from "~~/e2e/utils/e2eBuildVariants"
import {
  assertBuiltExtensionExists,
  getExtensionIdFromServiceWorker,
  getExtensionServiceWorker,
  resolveExtensionServiceWorkerTimeoutMs,
} from "~~/e2e/utils/extension"
import {
  buildExtensionLaunchOptions,
  closeContextIfPresentWithTelemetry,
  launchExtensionContextWithStartupRetry,
  type ExtensionContextCloseEvent,
} from "~~/e2e/utils/extensionLaunch"
import { removeTemporaryExtensionProfile } from "~~/e2e/utils/extensionProfile"
import {
  createCiTelemetrySession,
  stableTelemetryId,
} from "~~/scripts/ci-e2e-telemetry"

type ExtensionFixtures = {
  extensionId: string
  extensionDir: string
  isolatedProfile: boolean
}

export const test = base.extend<ExtensionFixtures>({
  isolatedProfile: [false, { option: true }],
  extensionDir: async ({ browserName }, run) => {
    void browserName
    const extensionDir = process.env.AAH_EXTENSION_DIR
      ? path.resolve(process.cwd(), process.env.AAH_EXTENSION_DIR)
      : path.resolve(process.cwd(), ".output", getE2eExtensionDirName())
    await assertBuiltExtensionExists(extensionDir)
    await run(extensionDir)
  },

  context: async (
    {
      contextOptions,
      deviceScaleFactor,
      extensionDir,
      isolatedProfile,
      locale,
      timezoneId,
      viewport,
    },
    run,
    testInfo,
  ) => {
    const telemetry = createCiTelemetrySession(testInfo.workerIndex)
    const headless = testInfo.project.use.headless ?? true
    const reusableUserDataDir =
      !isolatedProfile && process.env.AAH_E2E_USER_DATA_DIR
        ? path.resolve(process.cwd(), process.env.AAH_E2E_USER_DATA_DIR)
        : null
    const temporaryUserDataDirs: string[] = []

    const chromeExecutablePath = process.env.AAH_E2E_CHROME_EXECUTABLE_PATH
    const extensionServiceWorkerTimeoutMs =
      resolveExtensionServiceWorkerTimeoutMs(
        process.env.AAH_E2E_EXTENSION_STARTUP_TIMEOUT_MS,
      )
    const launchOptions = buildExtensionLaunchOptions({
      extensionDir,
      headless,
      chromeExecutablePath,
    })
    const originalTestTimeoutMs = testInfo.timeout

    // Preserve unlimited timeouts while extending finite test-body budgets for
    // two attempts, each with a browser-launch and service-worker budget.
    if (originalTestTimeoutMs > 0) {
      testInfo.setTimeout(
        originalTestTimeoutMs + extensionServiceWorkerTimeoutMs * 4,
      )
    }

    let context:
      Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined
    let contextAttempt: number | undefined
    const onContextClose = (event: ExtensionContextCloseEvent) => {
      if (event.outcome === "start") {
        telemetry.event("context_close_start", {
          attempt: event.attempt,
          reason: event.reason,
        })
      } else if (event.outcome === "returned") {
        telemetry.event("context_close_end", {
          attempt: event.attempt,
          reason: event.reason,
          durationMs: event.durationMs,
        })
      } else {
        telemetry.event("context_close_error", {
          attempt: event.attempt,
          reason: event.reason,
          durationMs: event.durationMs,
          errorType: event.errorType,
        })
      }
    }

    telemetry.setStage("fixture_setup", {
      testId: stableTelemetryId(testInfo.testId),
      retry: testInfo.retry,
      project: testInfo.project.name,
    })
    telemetry.start()

    try {
      const startupStartedAt = Date.now()
      telemetry.setStage("browser_launch")

      context = await launchExtensionContextWithStartupRetry({
        launch: async (attempt) => {
          telemetry.setStage("browser_launch", {
            testId: stableTelemetryId(testInfo.testId),
            retry: testInfo.retry,
          })
          telemetry.event("browser_launch_attempt", { attempt })
          const userDataDir =
            reusableUserDataDir ??
            (await fs.mkdtemp(
              path.join(
                os.tmpdir(),
                `all-api-hub-e2e-${testInfo.workerIndex}-${attempt}-`,
              ),
            ))

          if (!reusableUserDataDir) {
            temporaryUserDataDirs.push(userDataDir)
          }

          const launchedContext = await chromium.launchPersistentContext(
            userDataDir,
            {
              ...contextOptions,
              ...launchOptions,
              // Bound the launch itself so its timeout can reach the retry helper
              // before the enclosing fixture/test timeout aborts the worker.
              timeout: extensionServiceWorkerTimeoutMs,
              deviceScaleFactor,
              locale,
              timezoneId,
              viewport,
            },
          )
          contextAttempt = attempt
          telemetry.event("browser_context_open", {
            attempt,
            pageCount: launchedContext.pages().length,
          })
          launchedContext.on("page", () => {
            telemetry.event("browser_page_open", {
              pageCount: launchedContext.pages().length,
            })
          })
          launchedContext.on("close", () => {
            telemetry.event("browser_context_closed")
          })
          telemetry.sample("context_open")
          return launchedContext
        },
        // A timed-out launch exposes no context/process to await. Even a missing
        // lock file can precede Chromium acquiring the profile during startup.
        retryLaunchTimeouts: !reusableUserDataDir,
        waitForReady: async (candidateContext) => {
          telemetry.setStage("fixture_readiness")
          await Promise.all([
            stubBackgroundRemoteFeeds(candidateContext),
            stubSponsorRemoteCatalog(candidateContext),
            stubCommunityRemoteCatalog(candidateContext),
            getExtensionServiceWorker(candidateContext, {
              timeoutMs: extensionServiceWorkerTimeoutMs,
            }),
          ])
        },
        onReadinessFailure: (error, attempt) => {
          telemetry.event("browser_readiness_failure", {
            attempt,
            errorType: error instanceof Error ? error.name : typeof error,
          })
          console.warn(
            `Extension service-worker readiness failed on attempt ${attempt}; closing browser context`,
            error,
          )
        },
        onRetry: (error, attempt) => {
          telemetry.event("browser_startup_retry", {
            attempt,
            errorType: error instanceof Error ? error.name : typeof error,
          })
          console.warn(
            `Extension startup failed on attempt ${attempt}; retrying browser context startup`,
            error,
          )
        },
        onContextClose,
      })

      if (originalTestTimeoutMs > 0) {
        testInfo.setTimeout(
          originalTestTimeoutMs + (Date.now() - startupStartedAt),
        )
      }

      telemetry.setStage("test_body", {
        testId: stableTelemetryId(testInfo.testId),
        retry: testInfo.retry,
      })
      await run(context)
    } finally {
      telemetry.setStage("fixture_cleanup", {
        testId: stableTelemetryId(testInfo.testId),
        retry: testInfo.retry,
        contextOpen: Boolean(context),
      })
      try {
        const closed = await closeContextIfPresentWithTelemetry(
          context,
          contextAttempt,
          "fixture_cleanup",
          onContextClose,
        )
        if (closed) {
          telemetry.sample("context_closed")
        }
      } catch (error) {
        console.warn("Failed to close persistent context", error)
      }

      telemetry.setStage("profile_cleanup")
      telemetry.sample("profile_cleanup")
      for (const userDataDir of temporaryUserDataDirs) {
        try {
          await removeTemporaryExtensionProfile(userDataDir)
        } catch (error) {
          console.warn(`Failed to remove userDataDir '${userDataDir}'`, error)
        }
      }
      await telemetry.stop()
    }
  },
  extensionId: async ({ context }, run) => {
    const extensionId = await getExtensionIdFromServiceWorker(context)
    await run(extensionId)
  },
})

export const expect = baseExpect
