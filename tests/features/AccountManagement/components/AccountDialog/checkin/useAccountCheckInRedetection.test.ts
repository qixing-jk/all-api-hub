import { describe, expect, it } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { getCheckInSelectionMigration } from "~/features/AccountManagement/components/AccountDialog/checkin/useAccountCheckInRedetection"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import {
  inspectCheckInMethods,
  mergeCheckInDiscoveryResults,
} from "~/services/checkin/autoCheckin/domain"

const previous = AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn
const replacement = AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn

function config(
  mode: "automatic" | "manual",
  selected: string,
  outcomes: Record<string, "matched" | "unsupported">,
) {
  const result = createCompatibilityCheckInConfig({
    siteType: SITE_TYPES.SUB2API,
    supported: true,
    automaticExecutionEnabled: true,
  })
  result.selection = { mode, methodId: selected as never }
  result.methodKnowledge.methods = Object.fromEntries(
    Object.entries(outcomes).map(([methodId, outcome]) => [
      methodId,
      {
        detection: {
          outcome,
          evidence: { source: "probe", observedAt: 2 },
        },
      },
    ]),
  )
  return result
}

const input = {
  siteType: SITE_TYPES.SUB2API,
  siteUrl: "https://example.test",
}

describe("getCheckInSelectionMigration", () => {
  it("keeps a valid manual selection when discovery is ambiguous", () => {
    expect(
      getCheckInSelectionMigration({
        ...input,
        baseSelection: {
          mode: CHECK_IN_SELECTION_MODES.Manual,
          methodId: previous,
        },
        config: config("manual", previous, {
          [previous]: "matched",
          [replacement]: "matched",
        }),
        decision: {
          outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous,
          methodIds: [previous, replacement],
        },
      }),
    ).toBeUndefined()
  })

  it("offers one explicit replacement for a stale manual choice", () => {
    expect(
      getCheckInSelectionMigration({
        ...input,
        baseSelection: {
          mode: CHECK_IN_SELECTION_MODES.Manual,
          methodId: previous,
        },
        config: config("manual", previous, {
          [previous]: "unsupported",
          [replacement]: "matched",
        }),
        decision: {
          outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved,
          methodId: replacement,
        },
      }),
    ).toMatchObject({
      previousMethodId: previous,
      replacementMethodIds: [replacement],
      automatic: false,
    })
  })

  it("keeps all explicit replacements for a stale manual choice", () => {
    const secondReplacement = AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn
    expect(
      getCheckInSelectionMigration({
        ...input,
        baseSelection: {
          mode: CHECK_IN_SELECTION_MODES.Manual,
          methodId: previous,
        },
        config: config("manual", previous, {
          [previous]: "unsupported",
          [replacement]: "matched",
          [secondReplacement]: "matched",
        }),
        decision: {
          outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous,
          methodIds: [replacement, secondReplacement],
        },
      }),
    ).toMatchObject({
      automatic: false,
      replacementMethodIds: [replacement, secondReplacement],
    })
  })

  it("marks a single automatic replacement only after the selection changed", () => {
    expect(
      getCheckInSelectionMigration({
        ...input,
        baseSelection: {
          mode: CHECK_IN_SELECTION_MODES.Automatic,
          methodId: previous,
        },
        config: config("automatic", replacement, {
          [previous]: "unsupported",
          [replacement]: "matched",
        }),
        decision: {
          outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved,
          methodId: replacement,
        },
      }),
    ).toMatchObject({ automatic: true, replacementMethodIds: [replacement] })
  })

  it("requires explicit selection buttons when automatic discovery is ambiguous", () => {
    expect(
      getCheckInSelectionMigration({
        ...input,
        baseSelection: {
          mode: CHECK_IN_SELECTION_MODES.Automatic,
          methodId: previous,
        },
        config: config("automatic", previous, {
          [previous]: "unsupported",
          [replacement]: "matched",
        }),
        decision: {
          outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous,
          methodIds: [replacement, previous],
        },
      }),
    ).toMatchObject({
      automatic: false,
      replacementMethodIds: [replacement, previous],
    })
  })
  it("retains the old automatic method as a migration baseline after ambiguous merge clears it", () => {
    const secondReplacement = AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn
    const baseSelection = {
      mode: CHECK_IN_SELECTION_MODES.Automatic,
      methodId: previous,
    } as const
    const merged = mergeCheckInDiscoveryResults({
      config: config("automatic", previous, { [previous]: "unsupported" }),
      candidateMethodIds: [previous, replacement, secondReplacement],
      detections: {
        [previous]: {
          outcome: "unsupported",
          evidence: { source: "probe", observedAt: 3 },
        },
        [replacement]: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 3 },
        },
        [secondReplacement]: {
          outcome: "matched",
          evidence: { source: "probe", observedAt: 3 },
        },
      },
      completedAt: 3,
    })
    const decision = inspectCheckInMethods({
      config: merged,
      candidateMethodIds: [previous, replacement, secondReplacement],
    }).decision
    expect(merged.selection).toEqual({
      mode: CHECK_IN_SELECTION_MODES.Automatic,
    })
    expect(decision).toEqual({
      outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous,
      methodIds: [replacement, secondReplacement],
    })
    expect(
      getCheckInSelectionMigration({
        ...input,
        baseSelection,
        config: merged,
        decision,
      }),
    ).toMatchObject({
      automatic: false,
      previousMethodId: previous,
      replacementMethodIds: [replacement, secondReplacement],
    })
  })
})
