import type { LiveSuiteReport } from "./cdp/live-suites.mjs"

export type GptGodSuite =
  "all" | "probe" | "detection" | "onboarding" | "keys" | "checkin"

export interface GptGodRunnerOptions {
  suite: GptGodSuite
  /** Exact supported GPT-GOD console origin used for this live run. */
  consoleOrigin: string
  /** Claim today's daily check-in once through the extension (`--execute`). */
  execute: boolean
  /** Exercise disposable key writes (`--mutate`). */
  mutate: boolean
  /** Local JSON of the `EGG_SESS` cookie pair used to seed the dev profile. */
  sessionFile?: string
  expectedUserId?: string
  cdpUrl: string
  extensionPath: string
  evidenceDir: string
}

export function parseArgs(
  args: string[],
  env?: Record<string, string | undefined>,
): GptGodRunnerOptions
export function main(args?: string[]): Promise<LiveSuiteReport>
