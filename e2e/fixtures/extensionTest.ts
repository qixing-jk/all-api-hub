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
  closeContextWithTelemetry,
  launchExtensionContextWithStartupRetry,
} from "~~/e2e/utils/extensionLaunch"
import { removeTemporaryExtensionProfile } from "~~/e2e/utils/extensionProfile"
import { startFeedbackDiagnostics } from "~~/e2e/utils/feedbackDiagnostics"
import { createWorkerTelemetrySession } from "~~/scripts/ci-e2e-telemetry"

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
    const telemetrySession = createWorkerTelemetrySession({
      workerIndex: testInfo.workerIndex,
      testId: testInfo.testId,
      retry: testInfo.retry,
      file: path.basename(testInfo.file),
      project: testInfo.project.name,
    })
    telemetrySession.start()

    // Preserve unlimited timeouts while extending finite test-body budgets for
    // two attempts, each with a browser-launch and service-worker budget.
    if (originalTestTimeoutMs > 0) {
      testInfo.setTimeout(
        originalTestTimeoutMs + extensionServiceWorkerTimeoutMs * 4,
      )
    }

    let context:
      Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined
    let contextLaunchAttempt: number | undefined
    let finishFeedbackDiagnostics: (() => Promise<void>) | undefined

    try {
      const startupStartedAt = Date.now()

      context = await launchExtensionContextWithStartupRetry({
        launch: async (attempt) => {
          contextLaunchAttempt = attempt
          telemetrySession.setPhase("browser_launch", { attempt })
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
          telemetrySession.event("browser_launch_returned", { attempt })
          return launchedContext
        },
        // A timed-out launch exposes no context/process to await. Even a missing
        // lock file can precede Chromium acquiring the profile during startup.
        retryLaunchTimeouts: !reusableUserDataDir,
        waitForReady: async (candidateContext, attempt) => {
          telemetrySession.setPhase("fixture_ready", { attempt })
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
          telemetrySession.event("browser_readiness_failure", {
            attempt,
            errorType: Object.prototype.toString.call(error).slice(8, -1),
          })
          console.warn(
            `Extension service-worker readiness failed on attempt ${attempt}; closing browser context`,
            error,
          )
        },
        onLaunchFailure: (error, attempt) => {
          telemetrySession.event("browser_launch_failure", {
            attempt,
            errorType: Object.prototype.toString.call(error).slice(8, -1),
          })
        },
        onRetry: (error, attempt) => {
          telemetrySession.event("browser_retry", {
            attempt,
            errorType: Object.prototype.toString.call(error).slice(8, -1),
          })
          console.warn(
            `Extension startup failed on attempt ${attempt}; retrying browser context startup`,
            error,
          )
        },
        onContextClose: (event) =>
          telemetrySession.event(`context_close_${event.outcome}`, event),
      })

      if (originalTestTimeoutMs > 0) {
        testInfo.setTimeout(
          originalTestTimeoutMs + (Date.now() - startupStartedAt),
        )
      }

      telemetrySession.setPhase("test_body")
      context.on("close", () =>
        telemetrySession.event("browser_context_closed"),
      )
      finishFeedbackDiagnostics = await startFeedbackDiagnostics(
        context,
        testInfo,
      )
      await run(context)
    } finally {
      telemetrySession.setPhase("fixture_teardown")
      await finishFeedbackDiagnostics?.()
      try {
        await closeContextWithTelemetry(
          context,
          contextLaunchAttempt,
          "fixture_teardown",
          (event) =>
            telemetrySession.event(`context_close_${event.outcome}`, event),
        )
      } catch (error) {
        console.warn("Failed to close persistent context", error)
      }

      for (const userDataDir of temporaryUserDataDirs) {
        try {
          await removeTemporaryExtensionProfile(userDataDir)
        } catch (error) {
          console.warn(`Failed to remove userDataDir '${userDataDir}'`, error)
        }
      }
      await telemetrySession.stop("fixture_complete")
    }
  },
  extensionId: async ({ context }, run) => {
    const extensionId = await getExtensionIdFromServiceWorker(context)
    await run(extensionId)
  },
})

export const expect = baseExpect
