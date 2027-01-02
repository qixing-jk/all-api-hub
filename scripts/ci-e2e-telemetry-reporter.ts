import type {
  FullConfig,
  FullResult,
  Reporter,
  TestCase,
  TestError,
  TestResult,
  TestStep,
  WorkerInfo,
} from "@playwright/test/reporter"

import {
  createRunnerTelemetrySession,
  flushTelemetry,
  installRunnerTerminationHandlers,
  recordTelemetryEvent,
  stableTelemetryId,
  telemetryEnabled,
} from "./ci-e2e-telemetry"

export default class CiE2eTelemetryReporter implements Reporter {
  private session: ReturnType<typeof createRunnerTelemetrySession> | undefined
  private disposeTermination: (() => void) | undefined
  onBegin(config: FullConfig) {
    if (!telemetryEnabled()) return
    this.session = createRunnerTelemetrySession()
    this.session.start()
    this.disposeTermination = installRunnerTerminationHandlers(
      async (signal) => {
        recordTelemetryEvent("runner_signal", { signal })
        await this.session?.stop("signal_" + signal)
        return flushTelemetry(500)
      },
    )
    recordTelemetryEvent("run_start", {
      workers: config.workers,
      projects: config.projects.length,
      runId: process.env.GITHUB_RUN_ID,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT,
      sha: process.env.GITHUB_SHA,
      chrome: process.env.AAH_E2E_TELEMETRY_CHROME,
      chromeRequested: process.env.AAH_E2E_TELEMETRY_CHROME,
      chromeResolved: process.env.AAH_E2E_TELEMETRY_CHROME_RESOLVED,
      chromePath: process.env.AAH_E2E_CHROME_EXECUTABLE_PATH,
      runnerOs: process.env.AAH_E2E_RUNNER_OS,
      runnerArch: process.env.AAH_E2E_RUNNER_ARCH,
      runnerName: process.env.AAH_E2E_RUNNER_NAME,
      runnerImage: process.env.AAH_E2E_RUNNER_IMAGE,
      shard: process.env.AAH_E2E_TELEMETRY_SHARD,
    })
  }
  onTestBegin(test: TestCase, result: TestResult) {
    if (!telemetryEnabled()) return
    recordTelemetryEvent("test_begin", {
      testId: stableTelemetryId(test.id),
      retry: result.retry,
      workerIndex: result.workerIndex,
      file: test.location.file.split(/[\\/]/u).pop(),
      project: test.parent.project()?.name,
    })
  }
  onStepBegin(test: TestCase, result: TestResult, step: TestStep) {
    if (!telemetryEnabled() || !["fixture", "hook"].includes(step.category))
      return
    recordTelemetryEvent("fixture_phase_begin", {
      testId: stableTelemetryId(test.id),
      retry: result.retry,
      workerIndex: result.workerIndex,
      category: step.category,
      phase: step.title,
    })
  }
  onStepEnd(test: TestCase, result: TestResult, step: TestStep) {
    if (!telemetryEnabled() || !["fixture", "hook"].includes(step.category))
      return
    recordTelemetryEvent("fixture_phase_end", {
      testId: stableTelemetryId(test.id),
      retry: result.retry,
      workerIndex: result.workerIndex,
      category: step.category,
      phase: step.title,
      durationMs: step.duration,
    })
  }
  onTestEnd(test: TestCase, result: TestResult) {
    if (!telemetryEnabled()) return
    recordTelemetryEvent("test_end", {
      testId: stableTelemetryId(test.id),
      retry: result.retry,
      workerIndex: result.workerIndex,
      status: result.status,
      durationMs: result.duration,
    })
  }
  onError(error: TestError, workerInfo?: WorkerInfo) {
    if (!telemetryEnabled()) return
    recordTelemetryEvent("runner_error", {
      errorType: Object.prototype.toString.call(error.value).slice(8, -1),
      workerIndex: workerInfo?.workerIndex,
      parallelIndex: workerInfo?.parallelIndex,
      source: workerInfo ? "worker" : "unattributed",
    })
  }
  async onEnd(result: FullResult) {
    if (!this.session) return
    if (result.status === "timedout" || result.status === "interrupted")
      await this.session.finalSample(`global_${result.status}`, 500)
    recordTelemetryEvent("run_end", { status: result.status })
    await this.session.stop(result.status)
    await flushTelemetry(500)
    this.disposeTermination?.()
    this.disposeTermination = undefined
  }
}
