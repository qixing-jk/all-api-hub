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
  createCiTelemetrySession,
  recordTelemetryEvent,
  stableTelemetryId,
  telemetryEnabled,
} from "./ci-e2e-telemetry"

export const classifyResolvedChromeVersions = (
  first?: string,
  second?: string,
) => {
  if (
    !first ||
    !second ||
    first.trim() === "" ||
    second.trim() === "" ||
    first === "unknown" ||
    second === "unknown"
  ) {
    return "missing" as const
  }
  return first === second ? ("match" as const) : ("different" as const)
}

export default class CiE2eTelemetryReporter implements Reporter {
  private session: ReturnType<typeof createCiTelemetrySession> | undefined

  private testId(test: TestCase) {
    return stableTelemetryId(test.id)
  }

  private stepPhase(step: TestStep) {
    if (step.title === "Worker Cleanup") return "worker_teardown"
    if (step.title === "Before Hooks") return "before_hooks"
    if (step.title === "After Hooks") return "after_hooks"
    return step.category
  }

  onBegin(config: FullConfig) {
    if (!telemetryEnabled()) return
    this.session = createCiTelemetrySession(-1)
    this.session.start()
    this.session.event("run_start", {
      workers: config.workers,
      projects: config.projects.length,
      runId: process.env.AAH_E2E_TELEMETRY_RUN,
      runAttempt: process.env.AAH_E2E_TELEMETRY_ATTEMPT,
      diagnosticSha: process.env.AAH_E2E_TELEMETRY_SHA,
      chromeVersion: process.env.AAH_E2E_TELEMETRY_CHROME,
      resolvedChromeVersion: process.env.AAH_E2E_TELEMETRY_CHROME_RESOLVED,
      shard: process.env.AAH_E2E_TELEMETRY_SHARD,
      plannedRunnerImage: process.env.AAH_E2E_TELEMETRY_RUNNER_IMAGE,
      runnerPlan: process.env.AAH_E2E_TELEMETRY_RUNNER_PLAN,
      round: process.env.AAH_E2E_TELEMETRY_ROUND,
    })
  }

  onTestBegin(test: TestCase, result: TestResult) {
    if (!telemetryEnabled()) return
    recordTelemetryEvent(
      "test_begin",
      {
        testId: this.testId(test),
        retry: result.retry,
        workerIndex: result.workerIndex,
        file: test.location.file.split(/[\\/]/u).pop() ?? "unknown",
      },
      result.workerIndex,
    )
  }

  onStepBegin(test: TestCase, result: TestResult, step: TestStep) {
    if (!telemetryEnabled() || !["fixture", "hook"].includes(step.category))
      return
    recordTelemetryEvent(
      "step_begin",
      {
        testId: this.testId(test),
        retry: result.retry,
        category: step.category,
        phase: this.stepPhase(step),
        stepId: stableTelemetryId(step.category, step.title),
      },
      result.workerIndex,
    )
  }

  onStepEnd(test: TestCase, result: TestResult, step: TestStep) {
    if (!telemetryEnabled() || !["fixture", "hook"].includes(step.category))
      return
    recordTelemetryEvent(
      "step_end",
      {
        testId: this.testId(test),
        retry: result.retry,
        category: step.category,
        phase: this.stepPhase(step),
        stepId: stableTelemetryId(step.category, step.title),
        durationMs: step.duration,
      },
      result.workerIndex,
    )
  }

  onTestEnd(test: TestCase, result: TestResult) {
    if (!telemetryEnabled()) return
    recordTelemetryEvent(
      "test_end",
      {
        testId: this.testId(test),
        retry: result.retry,
        workerIndex: result.workerIndex,
        status: result.status,
        durationMs: result.duration,
      },
      result.workerIndex,
    )
  }

  onError(error: TestError, workerInfo?: WorkerInfo) {
    if (!telemetryEnabled()) return
    recordTelemetryEvent(
      "runner_error",
      {
        errorType: Object.prototype.toString.call(error.value).slice(8, -1),
        workerIndex: workerInfo?.workerIndex,
        parallelIndex: workerInfo?.parallelIndex,
        source: workerInfo ? "worker" : "unattributed",
      },
      workerInfo?.workerIndex,
    )
  }

  async onEnd(result: FullResult) {
    if (!this.session) return
    this.session.event("run_end", { status: result.status })
    await this.session.stop()
  }
}
