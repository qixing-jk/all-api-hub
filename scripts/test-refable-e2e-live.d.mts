import type { LiveSuiteReport } from "./cdp/live-suites.mjs"

export function main(args?: string[]): Promise<LiveSuiteReport>
export function parseArgs(args: string[]): {
  suite: string
  mutate: boolean
  cdpUrl: string
  extensionPath: string
  evidenceDir: string
  expectedUserId: string
  groupId?: string
}
