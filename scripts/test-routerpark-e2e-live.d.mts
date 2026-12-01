import type { LiveSuiteReport } from "./cdp/live-suites.mjs"

export function main(args?: string[]): Promise<LiveSuiteReport>
export function parseArgs(args: string[]): {
  suite: string
  mutate: boolean
  execute: boolean
  extensionPath: string
  evidenceDir?: string
  cdp?: string
}
