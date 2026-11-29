import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import { createCdpRunDirectory } from "./run-directory.mjs"
import {
  describeScenarioError,
  isSuccessfulUiScenario,
  runUiScenarios,
  summarizeScenarioError,
  UI_SCENARIO_STATUSES,
  validateUiScenarios,
} from "./ui-scenarios.mjs"

/** Validate case identity and retain explicit gaps for every declared outcome. */
function normalizeCoverage(definition, reported) {
  const byId = new Map()
  for (const item of reported) {
    if (!definition.covers.includes(item.id) || byId.has(item.id))
      throw new Error(`Invalid coverage case: ${definition.id}/${item.id}`)
    if (
      ![
        UI_SCENARIO_STATUSES.Passed,
        UI_SCENARIO_STATUSES.Failed,
        UI_SCENARIO_STATUSES.Blocked,
        UI_SCENARIO_STATUSES.NotRun,
      ].includes(item.status)
    )
      throw new Error(`Invalid coverage status: ${item.status}`)
    byId.set(item.id, item)
  }
  return definition.covers.map((id) => {
    const item = byId.get(id)
    return item
      ? {
          id,
          status: item.status,
          ...(item.reason ? { reason: item.reason } : {}),
        }
      : {
          id,
          status: UI_SCENARIO_STATUSES.NotRun,
          reason: "No case result reported",
        }
  })
}

/** Lifecycle completion is independent from individual scenario results. */
const LIVE_SUITE_LIFECYCLE_STATUSES = {
  Pending: "pending",
  Passed: "passed",
  Failed: "failed",
}

/**
 * Aggregate independent live suites without mistaking partial execution for full acceptance.
 * Callbacks must restore their owned resources before returning or throwing.
 * Return { ok: false } for failure or { skipped: true, reason } for incomplete checks.
 * Reports deliberately omit raw callback payloads, which may contain credentials.
 */
export async function runLiveSuites({
  suite,
  suites,
  feature,
  scenario = `cdp-${suite}`,
  evidenceDir,
  outputDirectory,
  validateRunDirectory,
  prepareRunDirectory,
  environment = {},
  deferCompletion = false,
}) {
  const selected = suite === "all" ? suites.map(({ id }) => id) : [suite]
  validateUiScenarios(suites, selected)
  const startedAt = new Date().toISOString()
  let setupFailure
  let runDirectory
  try {
    const output = await createCdpRunDirectory(feature, scenario, {
      parent: evidenceDir ?? (feature ? undefined : os.tmpdir()),
      directory: outputDirectory,
    })
    await validateRunDirectory?.(output)
    runDirectory = output
    await prepareRunDirectory?.(runDirectory)
  } catch (error) {
    setupFailure =
      (error instanceof Error && error.message.trim()) ||
      "Run evidence setup failed"
    runDirectory ??= await createCdpRunDirectory(
      undefined,
      "cdp-setup-failed",
      {
        parent: os.tmpdir(),
      },
    )
  }
  const coverage = new Map()
  const { scenarios } = await runUiScenarios({
    scenarios: suites.map((definition) => ({
      ...definition,
      prerequisite: () => setupFailure || definition.prerequisite?.(),
      run: async () => {
        const outcome = await definition.run({ evidenceDir: runDirectory })
        if (outcome?.coverage)
          coverage.set(
            definition.id,
            normalizeCoverage(definition, outcome.coverage),
          )
        return outcome
      },
    })),
    selected,
    continueOnFailure: true,
  })
  for (const result of scenarios) {
    const cases = coverage.get(result.id)
    if (!cases) continue
    result.coverage = cases
    const gaps = cases.filter(
      ({ status }) => status !== UI_SCENARIO_STATUSES.Passed,
    )
    if (gaps.length && result.status !== UI_SCENARIO_STATUSES.Failed) {
      result.status = gaps.some(
        ({ status }) => status === UI_SCENARIO_STATUSES.Failed,
      )
        ? UI_SCENARIO_STATUSES.Failed
        : UI_SCENARIO_STATUSES.Blocked
      result.reason = gaps
        .map(({ id, reason }) => `${id}: ${reason || "Incomplete"}`)
        .join("; ")
    }
  }
  const report = {
    suite,
    selected,
    allSelected: selected.length === suites.length,
    startedAt,
    ok: false,
    scenarios,
    environment: { worktree: process.cwd(), ...environment },
    finishedAt: new Date().toISOString(),
  }
  const reportFile = path.join(runDirectory, "report.json")
  report.reportFile = reportFile
  if (deferCompletion) {
    report.lifecycle = { status: LIVE_SUITE_LIFECYCLE_STATUSES.Pending }
    await fs.writeFile(reportFile, JSON.stringify(report, null, 2), {
      flag: "wx",
    })
    return report
  }
  return finalizeLiveSuiteReport(report)
}

/** Finalize the existing run only after the caller releases its owned resources. */
export async function finalizeLiveSuiteReport(report, lifecycleError) {
  const completingPendingReport =
    report.lifecycle?.status === LIVE_SUITE_LIFECYCLE_STATUSES.Pending
  const hasLifecycleError = lifecycleError !== undefined
  const failure = hasLifecycleError
    ? describeScenarioError(lifecycleError)
    : undefined
  if (report.lifecycle || hasLifecycleError)
    report.lifecycle = hasLifecycleError
      ? {
          status: LIVE_SUITE_LIFECYCLE_STATUSES.Failed,
          reason: summarizeScenarioError(failure),
          error: failure,
        }
      : { status: LIVE_SUITE_LIFECYCLE_STATUSES.Passed }
  report.ok =
    !hasLifecycleError && report.scenarios.every(isSuccessfulUiScenario)
  report.finishedAt = new Date().toISOString()
  const reportFile = report.reportFile
  await fs.writeFile(reportFile, JSON.stringify(report, null, 2), {
    flag: completingPendingReport ? "w" : "wx",
  })
  console.log(JSON.stringify(report, null, 2))
  if (!report.ok) {
    const gaps = report.scenarios.filter(
      (entry) => !isSuccessfulUiScenario(entry),
    )
    const scenarioError = gaps.length
      ? new Error(
          `Live acceptance incomplete: ${gaps.map(({ id, status, reason }) => `${id} (${status}): ${reason}`).join(", ")}; report: ${reportFile}`,
        )
      : undefined
    const error =
      scenarioError && hasLifecycleError
        ? new AggregateError(
            [scenarioError, lifecycleError],
            `${scenarioError.message}; lifecycle: ${report.lifecycle.reason}`,
          )
        : (scenarioError ??
          new Error(
            `Live acceptance cleanup failed: ${report.lifecycle.reason}; report: ${reportFile}`,
            { cause: lifecycleError },
          ))
    // Callers distinguish an executed assertion failure from coverage that was
    // never exercised (missing prerequisite / unselected suite).
    error.report = report
    error.reportFile = reportFile
    error.incompleteOnly =
      !hasLifecycleError &&
      !report.scenarios.some(
        ({ status }) => status === UI_SCENARIO_STATUSES.Failed,
      )
    throw error
  }
  return report
}
