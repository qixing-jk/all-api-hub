import type { runUiScenarios, UiScenario } from "./ui-scenarios.mjs"

export type LiveSuiteReport = Awaited<ReturnType<typeof runUiScenarios>> & {
  suite: string
  selected: string[]
  allSelected: boolean
  startedAt: string
  finishedAt: string
  reportFile: string
  environment: LiveSuiteEnvironment & { worktree: string }
}

export interface LiveSuiteEnvironment {
  cdpUrl?: string
  targetUrl?: string
  extensionId?: string
  extensionPath?: string
}

export function runLiveSuites(options: {
  suite: string
  suites: Array<
    Omit<UiScenario, "run"> & {
      run(context: { evidenceDir: string }): ReturnType<UiScenario["run"]>
    }
  >
  /** Parent directory; each invocation creates a separate run directory. */
  evidenceDir?: string
  prepareRunDirectory?(evidenceDir: string): void | Promise<void>
  environment?: LiveSuiteEnvironment
}): Promise<LiveSuiteReport>
