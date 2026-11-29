/** Stable report values shared by scenario execution and suite acceptance. */
export const UI_SCENARIO_STATUSES = {
  Passed: "passed",
  Failed: "failed",
  Blocked: "blocked",
  NotSelected: "not_selected",
  NotRun: "not_run",
}

/** A scenario satisfies the run when it passed or was outside the selection. */
export function isSuccessfulUiScenario({ status }) {
  return (
    status === UI_SCENARIO_STATUSES.Passed ||
    status === UI_SCENARIO_STATUSES.NotSelected
  )
}

/** Project detailed coverage into the live-suite result without relabeling blocked checks as failures. */
export function summarizeUiSuite(report) {
  if (
    report.scenarios.some(
      ({ status }) => status === UI_SCENARIO_STATUSES.Failed,
    )
  )
    return { ok: false }
  const gaps = report.scenarios.filter(
    (entry) => !isSuccessfulUiScenario(entry),
  )
  if (gaps.length)
    return {
      skipped: true,
      reason: gaps
        .map(
          ({ id, reason }) =>
            `${id}: ${reason || "Required coverage was not executed"}`,
        )
        .join("; "),
    }
  return { ok: true }
}

/** Keep only sanitized runner error messages and causal structure, never stacks or custom payloads. */
export function describeScenarioError(error, ancestors = new Set()) {
  if (ancestors.has(error)) return { message: "[Circular error]" }
  if (!(error instanceof Error))
    return { message: typeof error === "string" ? error : "Non-Error failure" }
  const next = new Set(ancestors).add(error)
  return {
    message: error.message,
    ...(error.cause !== undefined
      ? { cause: describeScenarioError(error.cause, next) }
      : {}),
    ...(error instanceof AggregateError
      ? {
          errors: error.errors.map((child) =>
            describeScenarioError(child, next),
          ),
        }
      : {}),
  }
}

/** A compact text view of the same safe error tree for logs and CLI failures. */
export function summarizeScenarioError(error) {
  const messages = []
  const visit = (entry) => {
    messages.push(entry.message)
    if (entry.cause) visit(entry.cause)
    entry.errors?.forEach(visit)
  }
  visit(error)
  return [...new Set(messages)].join("; ")
}

/** Reject invalid selection before browser navigation or other setup. */
export function validateUiScenarios(scenarios, selected) {
  const ids = new Set()
  for (const { id } of scenarios) {
    if (ids.has(id)) throw new Error(`Duplicate UI scenario: ${id}`)
    ids.add(id)
  }
  if (!selected.length) throw new Error("Select at least one UI scenario")
  for (const id of selected) {
    if (!ids.has(id)) throw new Error(`Unknown UI scenario: ${id}`)
  }
}

/** Execute selected UI scenarios and retain failures and omitted coverage. */
export async function runUiScenarios({
  scenarios,
  selected,
  continueOnFailure = false,
}) {
  validateUiScenarios(scenarios, selected)
  const results = []
  let failed = false
  for (const scenario of scenarios) {
    const result = { id: scenario.id, covers: scenario.covers }
    if (!selected.includes(scenario.id)) {
      results.push({
        ...result,
        status: UI_SCENARIO_STATUSES.NotSelected,
        durationMs: 0,
      })
      continue
    }
    if (failed && !continueOnFailure) {
      results.push({
        ...result,
        status: UI_SCENARIO_STATUSES.NotRun,
        durationMs: 0,
        reason: "An earlier scenario failed",
      })
      continue
    }
    const started = performance.now()
    try {
      const reason = scenario.prerequisite?.()
      if (reason) {
        results.push({
          ...result,
          status: UI_SCENARIO_STATUSES.Blocked,
          reason,
          durationMs: 0,
        })
        continue
      }
      const outcome = await scenario.run()
      if (outcome?.ok === false) {
        throw new Error(
          `UI scenario reported an unsuccessful result: ${scenario.id}`,
        )
      }
      if (outcome?.skipped) {
        results.push({
          ...result,
          status: UI_SCENARIO_STATUSES.Blocked,
          reason: outcome.reason || "Required checks were skipped",
          durationMs: Math.round(performance.now() - started),
        })
        continue
      }
      results.push({
        ...result,
        status: UI_SCENARIO_STATUSES.Passed,
        durationMs: Math.round(performance.now() - started),
      })
    } catch (error) {
      failed = true
      const failure = describeScenarioError(error)
      results.push({
        ...result,
        status: UI_SCENARIO_STATUSES.Failed,
        reason: summarizeScenarioError(failure),
        error: failure,
        durationMs: Math.round(performance.now() - started),
      })
    }
  }
  return {
    ok: results.every(isSuccessfulUiScenario),
    scenarios: results,
  }
}
