import type { EvidenceProvenance } from "./evidence-provenance.mjs"
import type {
  runUiScenarios,
  ScenarioErrorDescription,
  UI_SCENARIO_STATUSES,
  UiScenario,
  UiScenarioStatus,
} from "./ui-scenarios.mjs"

declare const LIVE_SUITE_LIFECYCLE_STATUSES: {
  readonly Pending: "pending"
  readonly Passed: "passed"
  readonly Failed: "failed"
}

export interface LiveCoverageResult {
  id: string
  status: Exclude<UiScenarioStatus, typeof UI_SCENARIO_STATUSES.NotSelected>
  reason?: string
}

export interface LiveSuiteOutcome {
  ok?: boolean
  skipped?: boolean
  reason?: string
  coverage?: LiveCoverageResult[]
}

export interface LiveSuite extends Omit<UiScenario, "run"> {
  run(context: { evidenceDir: string }): Promise<void | LiveSuiteOutcome>
}

type UiScenarioReport = Awaited<ReturnType<typeof runUiScenarios>>

export type LiveSuiteReport = Omit<UiScenarioReport, "scenarios"> & {
  scenarios: Array<
    UiScenarioReport["scenarios"][number] & { coverage?: LiveCoverageResult[] }
  >
  suite: string
  selected: string[]
  allSelected: boolean
  startedAt: string
  finishedAt: string
  reportFile: string
  environment: LiveSuiteEnvironment & { worktree: string }
  lifecycle?: {
    status: (typeof LIVE_SUITE_LIFECYCLE_STATUSES)[keyof typeof LIVE_SUITE_LIFECYCLE_STATUSES]
    reason?: string
    error?: ScenarioErrorDescription
  }
}

export interface LiveSuiteEnvironment {
  cdpUrl?: string
  targetUrl?: string
  extensionId?: string
  extensionPath?: string
  provenance?: EvidenceProvenance
}

export function runLiveSuites(options: {
  suite: string
  suites: LiveSuite[]
  /** Parent directory; each invocation creates a separate run directory. */
  evidenceDir?: string
  prepareRunDirectory?(evidenceDir: string): void | Promise<void>
  environment?: LiveSuiteEnvironment
  /** Persist a pending report; caller must finalize after its outer cleanup. */
  deferCompletion?: boolean
}): Promise<LiveSuiteReport>

export function finalizeLiveSuiteReport(
  report: LiveSuiteReport,
  lifecycleError?: unknown,
): Promise<LiveSuiteReport>
