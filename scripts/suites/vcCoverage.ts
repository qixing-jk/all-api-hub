import type { LiveCoverageResult } from "../cdp/live-suites.mjs"
import { UI_SCENARIO_STATUSES } from "../cdp/ui-scenarios.mjs"

/** Stable IDs shared by the runner, report inventory and coverage projection. */
export const VC_ACCEPTANCE_CASES = {
  Onboarding: "onboarding",
  Discovery: "discovery",
  SaveReopen: "save-reopen",
  Redetection: "redetection",
  Claim: "claim",
  RepeatNoPost: "repeat-no-post",
  NativeReadback: "native-readback",
  AwardDisplay: "award-display",
  ReadOnly: "read-only",
  Evidence: "evidence",
  Cleanup: "cleanup",
} as const

type VcAcceptanceCase =
  (typeof VC_ACCEPTANCE_CASES)[keyof typeof VC_ACCEPTANCE_CASES]
type VcAcceptanceObservations = Partial<
  Record<VcAcceptanceCase, Omit<LiveCoverageResult, "id">>
>

/** List the checks promised by the selected VC acceptance mode. */
export function getVcAcceptanceCases(execute: boolean): VcAcceptanceCase[] {
  return [
    VC_ACCEPTANCE_CASES.Onboarding,
    VC_ACCEPTANCE_CASES.Discovery,
    VC_ACCEPTANCE_CASES.SaveReopen,
    VC_ACCEPTANCE_CASES.Redetection,
    ...(execute
      ? [
          VC_ACCEPTANCE_CASES.Claim,
          VC_ACCEPTANCE_CASES.RepeatNoPost,
          VC_ACCEPTANCE_CASES.NativeReadback,
          VC_ACCEPTANCE_CASES.AwardDisplay,
        ]
      : [VC_ACCEPTANCE_CASES.ReadOnly]),
    VC_ACCEPTANCE_CASES.Evidence,
    VC_ACCEPTANCE_CASES.Cleanup,
  ]
}

/** Report the checks that ran. The shared harness labels the remaining checks. */
export function summarizeVcAcceptanceCoverage(
  execute: boolean,
  observed: VcAcceptanceObservations,
  failure?: string,
): LiveCoverageResult[] {
  const cases = getVcAcceptanceCases(execute)
  const failedCase = failure
    ? (cases.find(
        (id) => id !== VC_ACCEPTANCE_CASES.Cleanup && !observed[id],
      ) ?? VC_ACCEPTANCE_CASES.Evidence)
    : undefined
  return cases.flatMap((id) => {
    if (id === failedCase)
      return [{ id, status: UI_SCENARIO_STATUSES.Failed, reason: failure }]
    const item = observed[id]
    return item ? [{ id, ...item }] : []
  })
}
