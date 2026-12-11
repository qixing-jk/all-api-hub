/** Commands exchanged by the smoke runner, loopback server and trial probe. */
export const SMOKE_COMMAND = {
  Run: "run",
  PrepareUi: "ci-ui-fixture",
} as const

export type SmokeCommand = (typeof SMOKE_COMMAND)[keyof typeof SMOKE_COMMAND]

export const FIXTURE_REPORT_ROOT = "http://localhost:41672/safari1669native"
