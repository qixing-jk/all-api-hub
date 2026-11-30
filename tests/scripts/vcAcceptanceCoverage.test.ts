import { expect, it } from "vitest"

import { UI_SCENARIO_STATUSES as statuses } from "~~/scripts/cdp/ui-scenarios.mjs"
import {
  VC_ACCEPTANCE_CASES as cases,
  getVcAcceptanceCases,
  summarizeVcAcceptanceCoverage,
} from "~~/scripts/suites/vcCoverage"

it("keeps the passing VC checks when a same-day prior claim blocks fresh coverage", () => {
  const coverage = summarizeVcAcceptanceCoverage(true, {
    [cases.Onboarding]: { status: statuses.Passed },
    [cases.Claim]: { status: statuses.Blocked, reason: "Already checked in" },
    [cases.RepeatNoPost]: { status: statuses.Passed },
    [cases.Cleanup]: { status: statuses.Passed },
  })
  expect(coverage).toEqual(
    expect.arrayContaining([
      { id: "onboarding", status: "passed" },
      { id: "claim", status: "blocked", reason: "Already checked in" },
      { id: "repeat-no-post", status: "passed" },
      { id: "cleanup", status: "passed" },
    ]),
  )
  expect(coverage.some(({ id }) => id === cases.NativeReadback)).toBe(false)
})

it("retains both an execution failure and an independent cleanup failure", () => {
  expect(
    summarizeVcAcceptanceCoverage(
      false,
      {
        [cases.Onboarding]: { status: statuses.Passed },
        [cases.Cleanup]: {
          status: statuses.Failed,
          reason: "Temporary account remains",
        },
      },
      "Status response unavailable",
    ),
  ).toEqual([
    { id: "onboarding", status: "passed" },
    {
      id: "discovery",
      status: "failed",
      reason: "Status response unavailable",
    },
    { id: "cleanup", status: "failed", reason: "Temporary account remains" },
  ])
})

it("does not report success if the runner fails after the declared checks", () => {
  const observed = Object.fromEntries(
    getVcAcceptanceCases(false).map((id) => [id, { status: statuses.Passed }]),
  )
  expect(
    summarizeVcAcceptanceCoverage(false, observed, "Late evidence failure"),
  ).toContainEqual({
    id: "evidence",
    status: "failed",
    reason: "Late evidence failure",
  })
})
