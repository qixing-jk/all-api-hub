import type { BrowserContext, Worker } from "@playwright/test"

import type { LiveSuiteOutcome, LiveSuiteReport } from "./cdp/live-suites.mjs"

export interface MidcodeSuiteOutcome extends LiveSuiteOutcome {
  detail?: Record<string, unknown>
}

export interface MidcodeSuiteContext {
  context: BrowserContext
  extensionId: string
  serviceWorker: Worker
  evidenceDir: string
  repoRoot: string
  accountId?: string
  onboardingOutcome?: MidcodeSuiteOutcome
}

export interface MidcodeSuiteDefinition {
  covers: string[]
  run: (options: MidcodeSuiteContext) => Promise<MidcodeSuiteOutcome | void>
}

export const SUITE_RUNNERS: Record<string, MidcodeSuiteDefinition>

export function parseArgs(args: string[]): {
  suite: string
  extensionPath: string
  cdpUrl: string
}

export function main(args?: string[]): Promise<LiveSuiteReport>
