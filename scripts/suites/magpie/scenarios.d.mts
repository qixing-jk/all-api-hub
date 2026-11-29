import type {
  LiveSuiteEnvironment,
  LiveSuiteReport,
} from "../../cdp/live-suites.mjs"

export function runMagpieScenarios(options: {
  suite: string
  hasUpstream: boolean
  evidenceParent?: string
  environment?: LiveSuiteEnvironment
  run(id: string): Promise<void>
}): Promise<LiveSuiteReport>
