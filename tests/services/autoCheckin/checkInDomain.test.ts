import { describe, expect, it } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  AUTOMATIC_CHECK_IN_DISCOVERY_COOLDOWN_MS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { normalizeCheckInConfigV7 } from "~/services/checkin/autoCheckin/configuration/configCodec"
import {
  inspectCheckInMethods,
  mergeCheckInDiscoveryResults,
  resolveCheckInSelectionPolicy,
  setCheckInSelection,
  shouldAutomaticallyDiscoverCheckIn,
} from "~/services/checkin/autoCheckin/domain"
import type {
  CheckInConfig,
  CheckInMethodDetection,
  CheckInMethodId,
} from "~/types/checkIn"
import { TURNSTILE_PRE_TRIGGER_KINDS } from "~/types/turnstile"

const NEW_API_METHOD_ID = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
const VELOERA_METHOD_ID = AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn
const ANYROUTER_METHOD_ID = AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn
const XINGYA_METHOD_ID = AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn

describe("check-in selection policy", () => {
  it("retains a native page path independently of API routes and external bookmarks", () => {
    const config = normalizeCheckInConfigV7({
      ...createConfig({}),
      nativePagePath: "/rewards?tab=daily#/claim",
      customCheckIn: { url: "https://welfare.example/" },
      routeOverrides: {
        [NEW_API_METHOD_ID]: {
          path: "/api/daily",
          source: "manual",
          observedAt: 1,
        },
      },
    })
    expect(config.nativePagePath).toBe("/rewards?tab=daily#/claim")
    expect(config.customCheckIn?.url).toBe("https://welfare.example/")
    expect(config.routeOverrides?.[NEW_API_METHOD_ID]?.path).toBe("/api/daily")
  })
  it.each([
    CHECK_IN_SELECTION_MODES.Manual,
    CHECK_IN_SELECTION_MODES.Automatic,
  ] as const)("limits %s recovery by selection authority", (mode) => {
    const policy = resolveCheckInSelectionPolicy(
      { mode, methodId: NEW_API_METHOD_ID },
      [NEW_API_METHOD_ID, VELOERA_METHOD_ID, NEW_API_METHOD_ID],
    )
    expect(policy.canReselect).toBe(mode === CHECK_IN_SELECTION_MODES.Automatic)
    expect(policy.discoveryMethodIds).toEqual(
      mode === CHECK_IN_SELECTION_MODES.Manual
        ? [NEW_API_METHOD_ID]
        : [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
    )
  })
  it("does not probe a fixed choice that no longer belongs to the site", () => {
    expect(
      resolveCheckInSelectionPolicy(
        { mode: CHECK_IN_SELECTION_MODES.Manual, methodId: NEW_API_METHOD_ID },
        [VELOERA_METHOD_ID],
      ).discoveryMethodIds,
    ).toEqual([])
  })
})

function createConfig(
  detections: Partial<Record<CheckInMethodId, CheckInMethodDetection>>,
): CheckInConfig {
  return {
    automaticExecutionEnabled: true,
    methodKnowledge: {
      methods: Object.fromEntries(
        Object.entries(detections).map(([methodId, detection]) => [
          methodId,
          { detection },
        ]),
      ),
    },
    selection: { mode: "automatic" as const },
  }
}

describe("inconclusive selected-method detection", () => {
  it.each(["matched", "unsupported"] as const)(
    "uses a later %s probe when inspecting an old record without normalizing it",
    (outcome) => {
      const config = createConfig({
        [NEW_API_METHOD_ID]: {
          outcome,
          evidence: { source: "probe", observedAt: 200 },
          lastUnknownAttempt: { reason: "timeout", attemptedAt: 100 },
        },
      })
      config.methodKnowledge.lastFullDiscoveryAt = 200
      const state = inspectCheckInMethods({
        config,
        candidateMethodIds: [NEW_API_METHOD_ID],
      })

      expect(state.choices[0]?.detectionOutcome).toBe(outcome)
      expect(state.rediscoveryRecommended).toBe(false)
    },
  )

  it.each(["legacy_migration", "compatibility_registration"] as const)(
    "retains a timeout alongside undated %s evidence",
    (source) => {
      const detection = {
        outcome: "matched",
        evidence: { source },
        lastUnknownAttempt: { reason: "timeout", attemptedAt: 100 },
      } as const
      const config = normalizeCheckInConfigV7(
        createConfig({ [NEW_API_METHOD_ID]: detection }),
      )
      expect(
        config.methodKnowledge.methods[NEW_API_METHOD_ID]?.detection,
      ).toEqual(detection)
      expect(
        inspectCheckInMethods({
          config,
          candidateMethodIds: [NEW_API_METHOD_ID],
        }).choices[0]?.detectionOutcome,
      ).toBe("unknown")
    },
  )

  it("reports timeout as waiting and allows a later automatic rediscovery", () => {
    const config = createConfig({
      [NEW_API_METHOD_ID]: {
        outcome: "unknown",
        reason: "timeout",
        attemptedAt: 100,
      },
    })
    config.selection = { mode: "automatic", methodId: NEW_API_METHOD_ID }
    const state = inspectCheckInMethods({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID],
    })
    expect(state.executionEligibility).toEqual({
      eligible: false,
      skipReason: "timeout",
    })
    expect(
      shouldAutomaticallyDiscoverCheckIn({
        config,
        candidateMethodIds: [NEW_API_METHOD_ID],
        now: AUTOMATIC_CHECK_IN_DISCOVERY_COOLDOWN_MS + 100,
      }),
    ).toBe(true)
  })
})

const matched: CheckInMethodDetection = {
  outcome: "matched",
  evidence: { source: "probe", observedAt: 100 },
}

const unsupported: CheckInMethodDetection = {
  outcome: "unsupported",
  evidence: { source: "probe", observedAt: 100 },
}

const unknown: CheckInMethodDetection = {
  outcome: "unknown",
  reason: "network",
  attemptedAt: 100,
}

describe("check-in reset timezone of imported status", () => {
  it.each([
    {
      methodId: AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn,
      importedZone: "UTC",
      eligible: true,
    },
    {
      methodId: AUTO_CHECKIN_METHOD_IDS.ApiKeyCasaDailyCheckIn,
      importedZone: "UTC",
      eligible: true,
    },
    {
      methodId: NEW_API_METHOD_ID,
      importedZone: "Asia/Shanghai",
      eligible: false,
    },
    {
      methodId: AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn,
      importedZone: undefined,
      eligible: true,
    },
  ])("preserves the existing calendar for $methodId", (scenario) => {
    const { methodId, importedZone, eligible } = scenario
    const config = normalizeCheckInConfigV7({
      automaticExecutionEnabled: true,
      selection: { mode: "automatic", methodId },
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: matched,
            status: {
              outcome: "known",
              availability: "enabled",
              today: "checked",
              resetTimeZone: importedZone,
              evidence: {
                source: "probe",
                observedAt: Date.parse("2026-11-24T15:59:00Z"),
              },
            },
          },
        },
      },
    })

    const state = inspectCheckInMethods({
      config,
      candidateMethodIds: [methodId],
      now: Date.parse("2026-11-24T16:01:00Z"),
      timeZone: "UTC",
    })
    expect(state.executionEligibility.eligible).toBe(eligible)
    expect(config.methodKnowledge.methods[methodId]?.status).not.toHaveProperty(
      "resetTimeZone",
    )
  })
})

describe("automatic check-in discovery policy", () => {
  it.each([
    {
      name: "no selected method",
      selection: undefined,
      detection: undefined,
      expected: true,
    },
    {
      name: "an explicitly unsupported method",
      selection: NEW_API_METHOD_ID,
      detection: unsupported,
      expected: true,
    },
    {
      name: "a method removed from the candidate registry",
      selection: VELOERA_METHOD_ID,
      detection: matched,
      expected: true,
    },
    {
      name: "a usable selected method",
      selection: NEW_API_METHOD_ID,
      detection: matched,
      expected: false,
    },
    {
      name: "a selected method with unknown support",
      selection: NEW_API_METHOD_ID,
      detection: unknown,
      expected: true,
    },
    {
      name: "a selected method without detection evidence",
      selection: NEW_API_METHOD_ID,
      detection: undefined,
      expected: true,
    },
    {
      name: "a previously matched method whose latest probe failed",
      selection: NEW_API_METHOD_ID,
      detection: {
        ...matched,
        lastUnknownAttempt: { reason: "network", attemptedAt: 200 },
      } as CheckInMethodDetection,
      expected: false,
    },
  ])("handles $name without probing", ({ selection, detection, expected }) => {
    const config = createConfig(detection ? { [selection!]: detection } : {})
    config.selection = {
      mode: "automatic",
      ...(selection ? { methodId: selection } : {}),
    }

    expect(
      shouldAutomaticallyDiscoverCheckIn({
        config,
        candidateMethodIds: [NEW_API_METHOD_ID],
      }),
    ).toBe(expected)
  })

  it.each([
    { name: "disabled account", accountDisabled: true },
    { name: "disabled account check-in", automaticExecutionEnabled: false },
    {
      name: "disabled global check-in",
      globalAutomaticExecutionEnabled: false,
    },
    { name: "no registered candidate", candidateMethodIds: [] },
  ])("does not rediscover with $name", (testCase) => {
    const config = createConfig({ [NEW_API_METHOD_ID]: unsupported })
    config.selection = {
      mode: "automatic",
      methodId: NEW_API_METHOD_ID,
    }
    config.automaticExecutionEnabled =
      testCase.automaticExecutionEnabled ?? true

    expect(
      shouldAutomaticallyDiscoverCheckIn({
        config,
        accountDisabled: testCase.accountDisabled,
        globalAutomaticExecutionEnabled:
          testCase.globalAutomaticExecutionEnabled,
        candidateMethodIds: testCase.candidateMethodIds ?? [NEW_API_METHOD_ID],
      }),
    ).toBe(false)
  })

  it("probes an unseen registered replacement after cooldown without disturbing existing choices", () => {
    const config = createConfig({ [NEW_API_METHOD_ID]: matched })
    config.selection = { mode: "automatic", methodId: NEW_API_METHOD_ID }
    const replacement = AUTO_CHECKIN_METHOD_IDS.XmiaomDailyCheckIn
    const now = 100 + AUTOMATIC_CHECK_IN_DISCOVERY_COOLDOWN_MS
    const input = {
      config,
      candidateMethodIds: [NEW_API_METHOD_ID, replacement, XINGYA_METHOD_ID],
      now,
    }
    config.methodKnowledge.lastFullDiscoveryAt = 100
    expect(shouldAutomaticallyDiscoverCheckIn(input)).toBe(true)
    expect(shouldAutomaticallyDiscoverCheckIn({ ...input, now: now - 1 })).toBe(
      false,
    )
    expect(
      shouldAutomaticallyDiscoverCheckIn({ ...input, accountDisabled: true }),
    ).toBe(false)
    expect(
      shouldAutomaticallyDiscoverCheckIn({
        ...input,
        globalAutomaticExecutionEnabled: false,
      }),
    ).toBe(false)
    expect(
      shouldAutomaticallyDiscoverCheckIn({
        ...input,
        candidateMethodIds: [NEW_API_METHOD_ID, XINGYA_METHOD_ID],
      }),
    ).toBe(false)
    config.automaticExecutionEnabled = false
    expect(shouldAutomaticallyDiscoverCheckIn(input)).toBe(false)
    config.automaticExecutionEnabled = true
    config.selection = { mode: "manual", methodId: NEW_API_METHOD_ID }
    expect(shouldAutomaticallyDiscoverCheckIn(input)).toBe(false)
    config.selection = { mode: "automatic", methodId: NEW_API_METHOD_ID }
    config.routeOverrides = {
      [NEW_API_METHOD_ID]: {
        path: "/my-route",
        source: "manual",
        observedAt: 1,
      },
    }
    expect(shouldAutomaticallyDiscoverCheckIn(input)).toBe(false)
    delete config.routeOverrides
    const selected = config.methodKnowledge.methods[NEW_API_METHOD_ID]!
    selected.status = {
      outcome: "known",
      availability: "enabled",
      today: "checked",
      evidence: { source: "probe", observedAt: now },
    }
    expect(shouldAutomaticallyDiscoverCheckIn(input)).toBe(false)
    delete selected.status
    config.methodKnowledge.methods[replacement] = { detection: unsupported }
    expect(shouldAutomaticallyDiscoverCheckIn(input)).toBe(false)
  })

  it.each(["lastFullDiscoveryAt", "lastAutomaticDiscoveryAttemptAt"] as const)(
    "honors persisted %s at the exact cooldown boundary",
    (timestampField) => {
      const config = createConfig({})
      config.methodKnowledge[timestampField] = 100
      const inspect = (now: number) =>
        shouldAutomaticallyDiscoverCheckIn({
          config,
          candidateMethodIds: [NEW_API_METHOD_ID],
          now,
        })

      expect(inspect(99)).toBe(false)
      expect(inspect(100 + AUTOMATIC_CHECK_IN_DISCOVERY_COOLDOWN_MS - 1)).toBe(
        false,
      )
      expect(inspect(100 + AUTOMATIC_CHECK_IN_DISCOVERY_COOLDOWN_MS)).toBe(true)
    },
  )

  it("retains the latest attempt when normalizing and merging manual discovery", () => {
    const config = normalizeCheckInConfigV7({
      ...createConfig({}),
      methodKnowledge: { methods: {}, lastAutomaticDiscoveryAttemptAt: "250" },
    })
    const merged = mergeCheckInDiscoveryResults({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID],
      detections: { [NEW_API_METHOD_ID]: matched },
      completedAt: 300,
    })

    expect(merged.methodKnowledge).toMatchObject({
      lastAutomaticDiscoveryAttemptAt: 250,
      lastFullDiscoveryAt: 300,
    })
  })
})

describe("inspectCheckInMethods", () => {
  it.each([
    {
      name: "the site type has no registered candidates",
      candidateMethodIds: [],
      detections: {},
      expected: "no_provider",
    },
    {
      name: "the site type has a candidate awaiting selection",
      candidateMethodIds: [NEW_API_METHOD_ID],
      detections: {},
      expected: "no_selected_method",
    },
    {
      name: "all candidates are confirmed unsupported",
      candidateMethodIds: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      detections: {
        [NEW_API_METHOD_ID]: unsupported,
        [VELOERA_METHOD_ID]: unsupported,
      },
      expected: "no_available_method",
    },
  ])(
    "distinguishes missing provider support when $name",
    ({ candidateMethodIds, detections, expected }) => {
      expect(
        inspectCheckInMethods({
          config: createConfig(detections),
          candidateMethodIds,
        }).executionEligibility,
      ).toEqual({ eligible: false, skipReason: expected })
    },
  )

  it.each([
    {
      name: "no registered candidates",
      candidates: [],
      detections: {},
      expected: "unsupported",
    },
    {
      name: "every candidate is unsupported",
      candidates: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      detections: {
        [NEW_API_METHOD_ID]: unsupported,
        [VELOERA_METHOD_ID]: unsupported,
      },
      expected: "unsupported",
    },
    {
      name: "exactly one candidate is matched",
      candidates: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      detections: {
        [NEW_API_METHOD_ID]: matched,
        [VELOERA_METHOD_ID]: unsupported,
      },
      expected: "resolved",
    },
    {
      name: "multiple specific candidates are matched",
      candidates: [XINGYA_METHOD_ID, VELOERA_METHOD_ID],
      detections: {
        [XINGYA_METHOD_ID]: matched,
        [VELOERA_METHOD_ID]: matched,
      },
      expected: "ambiguous",
    },
    {
      name: "a match is incomplete while another candidate is unknown",
      candidates: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      detections: {
        [NEW_API_METHOD_ID]: matched,
        [VELOERA_METHOD_ID]: unknown,
      },
      expected: "unknown",
    },
    {
      name: "no candidate is matched and one is unknown",
      candidates: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      detections: {
        [NEW_API_METHOD_ID]: unsupported,
        [VELOERA_METHOD_ID]: unknown,
      },
      expected: "unknown",
    },
    {
      name: "a candidate entry is missing from otherwise definitive knowledge",
      candidates: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      detections: {
        [NEW_API_METHOD_ID]: matched,
      },
      expected: "unknown",
    },
    {
      name: "multiple matches remain ambiguous when another candidate is unknown",
      candidates: [XINGYA_METHOD_ID, VELOERA_METHOD_ID, ANYROUTER_METHOD_ID],
      detections: {
        [XINGYA_METHOD_ID]: matched,
        [VELOERA_METHOD_ID]: matched,
        [ANYROUTER_METHOD_ID]: unknown,
      },
      expected: "ambiguous",
    },
  ])("derives the complete Decision matrix: $name", (testCase) => {
    const state = inspectCheckInMethods({
      config: createConfig(testCase.detections),
      candidateMethodIds: testCase.candidates,
    })

    expect(state.decision.outcome).toBe(testCase.expected)
    if (state.decision.outcome === "resolved") {
      expect(state.decision.methodId).toBe(NEW_API_METHOD_ID)
    }
  })

  it("keeps an established selected match executable when an unrelated candidate is unknown", () => {
    const config = createConfig({
      [NEW_API_METHOD_ID]: matched,
      [VELOERA_METHOD_ID]: unknown,
    })
    config.selection = {
      mode: "automatic",
      methodId: NEW_API_METHOD_ID,
    }

    const state = inspectCheckInMethods({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
    })

    expect(state.decision.outcome).toBe("unknown")
    expect(state.selectionState).toEqual({
      mode: "automatic",
      status: "selected",
      methodId: NEW_API_METHOD_ID,
    })
    expect(state.executionEligibility).toEqual({
      eligible: true,
      methodId: NEW_API_METHOD_ID,
    })
    expect(state.rediscoveryRecommended).toBe(true)
    expect(state.choices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          methodId: NEW_API_METHOD_ID,
          selected: true,
          detectionOutcome: "matched",
        }),
        expect.objectContaining({
          methodId: VELOERA_METHOD_ID,
          selected: false,
          detectionOutcome: "unknown",
        }),
      ]),
    )
  })

  it("deduplicates candidates before deriving choices and Decision", () => {
    const state = inspectCheckInMethods({
      config: createConfig({ [NEW_API_METHOD_ID]: matched }),
      candidateMethodIds: [NEW_API_METHOD_ID, NEW_API_METHOD_ID],
    })

    expect(state.decision).toEqual({
      outcome: "resolved",
      methodId: NEW_API_METHOD_ID,
    })
    expect(state.choices).toHaveLength(1)
    expect(state.choices[0]?.methodId).toBe(NEW_API_METHOD_ID)
  })

  it("does not execute a syntax-safe selection that is unknown to this build", () => {
    const config = normalizeCheckInConfigV7({
      automaticExecutionEnabled: true,
      methodKnowledge: {
        methods: {
          "future-method:daily-checkin": {
            detection: matched,
          },
        },
      },
      selection: {
        mode: "manual",
        methodId: "future-method:daily-checkin",
      },
    })

    const state = inspectCheckInMethods({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID],
    })

    expect(state.selectionState).toEqual({
      mode: "manual",
      status: "stale",
      methodId: "future-method:daily-checkin",
      reason: "method_unavailable",
    })
    expect(state.executionEligibility).toEqual({
      eligible: false,
      skipReason: "method_unavailable",
    })
  })

  it("recommends rediscovery when legacy evidence has no full-discovery boundary", () => {
    const config = createConfig({
      [NEW_API_METHOD_ID]: {
        outcome: "matched",
        evidence: { source: "legacy_migration" },
      },
    })
    config.selection = {
      mode: "automatic",
      methodId: NEW_API_METHOD_ID,
    }

    const state = inspectCheckInMethods({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID],
    })

    expect(state.executionEligibility.eligible).toBe(true)
    expect(state.rediscoveryRecommended).toBe(true)
  })

  it("does not let migrated display status change legacy scheduler eligibility", () => {
    const config = createConfig({
      [NEW_API_METHOD_ID]: {
        outcome: "matched",
        evidence: { source: "legacy_migration" },
      },
    })
    config.selection = {
      mode: "automatic",
      methodId: NEW_API_METHOD_ID,
    }
    config.methodKnowledge.methods[NEW_API_METHOD_ID]!.status = {
      outcome: "known",
      today: "checked",
      evidence: { source: "legacy_migration" },
    }

    expect(
      inspectCheckInMethods({
        config,
        candidateMethodIds: [NEW_API_METHOD_ID],
      }).executionEligibility,
    ).toEqual({ eligible: true, methodId: NEW_API_METHOD_ID })
  })

  it.each(["probe", "execution"] as const)(
    "uses %s checked status only on the local day when it was observed",
    (source) => {
      const observedAt = Date.parse("2026-08-20T23:30:00.000Z")
      const config = createConfig({ [NEW_API_METHOD_ID]: matched })
      config.selection = {
        mode: "automatic",
        methodId: NEW_API_METHOD_ID,
      }
      config.methodKnowledge.methods[NEW_API_METHOD_ID]!.status = {
        outcome: "known",
        today: "checked",
        evidence: { source, observedAt },
      }

      expect(
        inspectCheckInMethods({
          config,
          candidateMethodIds: [NEW_API_METHOD_ID],
          now: Date.parse("2026-08-21T00:30:00.000Z"),
          timeZone: "Asia/Singapore",
        }).executionEligibility,
      ).toEqual({ eligible: false, skipReason: "already_checked" })

      expect(
        inspectCheckInMethods({
          config,
          candidateMethodIds: [NEW_API_METHOD_ID],
          now: Date.parse("2026-08-21T16:30:00.000Z"),
          timeZone: "Asia/Singapore",
        }).executionEligibility,
      ).toEqual({ eligible: true, methodId: NEW_API_METHOD_ID })
    },
  )

  it.each(["probe", "execution"] as const)(
    "expires ChatflowsAI %s status at Beijing noon, independently of the local day",
    (source) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn
      const config = createConfig({ [methodId]: matched })
      config.selection = { mode: "automatic", methodId }
      config.methodKnowledge.methods[methodId]!.status = {
        outcome: "known",
        today: "checked",
        evidence: { source, observedAt: Date.parse("2026-11-24T03:59:00Z") },
      }
      const inspect = (now: string) =>
        inspectCheckInMethods({
          config,
          candidateMethodIds: [methodId],
          now: Date.parse(now),
          timeZone: "Asia/Singapore",
        }).executionEligibility
      expect(inspect("2026-11-24T03:59:30Z")).toEqual({
        eligible: false,
        skipReason: "already_checked",
      })
      expect(inspect("2026-11-24T04:00:00Z")).toEqual({
        eligible: true,
        methodId,
      })
      expect(inspect("2026-11-24T04:01:00Z")).toEqual({
        eligible: true,
        methodId,
      })
    },
  )

  it("keeps a ChatflowsAI claim current across calendar midnight until noon", () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn
    const config = createConfig({ [methodId]: matched })
    config.selection = { mode: "automatic", methodId }
    config.methodKnowledge.methods[methodId]!.status = {
      outcome: "known",
      today: "checked",
      evidence: {
        source: "probe",
        observedAt: Date.parse("2026-11-23T06:12:16Z"),
      },
    }
    expect(
      inspectCheckInMethods({
        config,
        candidateMethodIds: [methodId],
        now: Date.parse("2026-11-24T03:59:00Z"),
        timeZone: "Asia/Singapore",
      }).executionEligibility,
    ).toEqual({ eligible: false, skipReason: "already_checked" })
  })

  it.each([
    {
      name: "account disabled",
      input: { accountDisabled: true },
      config: createConfig({ [NEW_API_METHOD_ID]: matched }),
      expected: "account_disabled",
    },
    {
      name: "global automatic execution disabled",
      input: { globalAutomaticExecutionEnabled: false },
      config: createConfig({ [NEW_API_METHOD_ID]: matched }),
      expected: "global_automatic_execution_disabled",
    },
    {
      name: "account automatic execution disabled",
      input: {},
      config: {
        ...createConfig({ [NEW_API_METHOD_ID]: matched }),
        automaticExecutionEnabled: false,
      },
      expected: "automatic_execution_disabled",
    },
    {
      name: "selected candidate has no definitive match",
      input: {},
      config: createConfig({ [NEW_API_METHOD_ID]: unknown }),
      expected: "method_not_matched",
    },
    {
      name: "selected candidate is unsupported",
      input: {},
      config: createConfig({ [NEW_API_METHOD_ID]: unsupported }),
      expected: "method_unsupported",
    },
    {
      name: "method disabled by the deployment",
      input: {},
      config: {
        ...createConfig({ [NEW_API_METHOD_ID]: matched }),
        methodKnowledge: {
          methods: {
            [NEW_API_METHOD_ID]: {
              detection: matched,
              status: {
                outcome: "known" as const,
                availability: "disabled" as const,
                evidence: { source: "probe" as const, observedAt: 100 },
              },
            },
          },
        },
      },
      expected: "method_disabled",
    },
    {
      name: "already checked today",
      input: {},
      config: {
        ...createConfig({ [NEW_API_METHOD_ID]: matched }),
        methodKnowledge: {
          methods: {
            [NEW_API_METHOD_ID]: {
              detection: matched,
              status: {
                outcome: "known" as const,
                today: "checked" as const,
                evidence: { source: "probe" as const, observedAt: 100 },
              },
            },
          },
        },
      },
      expected: "already_checked",
    },
  ])("derives the execution skip reason for $name", (testCase) => {
    testCase.config.selection = {
      mode: "automatic",
      methodId: NEW_API_METHOD_ID,
    }

    const state = inspectCheckInMethods({
      config: testCase.config,
      candidateMethodIds: [NEW_API_METHOD_ID],
      now: 100,
      timeZone: "UTC",
      ...testCase.input,
    })

    expect(state.executionEligibility).toEqual({
      eligible: false,
      skipReason: testCase.expected,
    })
  })
})

describe("setCheckInSelection", () => {
  it("keeps a manual choice sticky and restores the uniquely resolved automatic choice", () => {
    const config = createConfig({
      [NEW_API_METHOD_ID]: matched,
      [VELOERA_METHOD_ID]: unsupported,
    })

    const manual = setCheckInSelection({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      selection: { mode: "manual", methodId: VELOERA_METHOD_ID },
    })
    expect(manual.selection).toEqual({
      mode: "manual",
      methodId: VELOERA_METHOD_ID,
    })

    const automatic = setCheckInSelection({
      config: manual,
      candidateMethodIds: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      selection: { mode: "automatic" as const },
    })
    expect(automatic.selection).toEqual({
      mode: "automatic",
      methodId: NEW_API_METHOD_ID,
    })
  })

  it("restores automatic mode without inventing a choice when Decision is incomplete", () => {
    const config = createConfig({
      [NEW_API_METHOD_ID]: matched,
      [VELOERA_METHOD_ID]: unknown,
    })
    config.selection = {
      mode: "manual",
      methodId: NEW_API_METHOD_ID,
    }

    const automatic = setCheckInSelection({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      selection: { mode: "automatic" as const },
    })

    expect(automatic.selection).toEqual({ mode: "automatic" })
  })
})

describe("mergeCheckInDiscoveryResults", () => {
  it("replaces prior evidence with authoritative results and clears an older unknown attempt", () => {
    const config = createConfig({
      [NEW_API_METHOD_ID]: {
        ...matched,
        lastUnknownAttempt: { reason: "timeout", attemptedAt: 110 },
      },
    })

    const merged = mergeCheckInDiscoveryResults({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID],
      detections: {
        [NEW_API_METHOD_ID]: {
          outcome: "unsupported",
          evidence: { source: "probe", observedAt: 200 },
        },
      },
      completedAt: 200,
    })

    expect(
      merged.methodKnowledge.methods[NEW_API_METHOD_ID]?.detection,
    ).toEqual({
      outcome: "unsupported",
      evidence: { source: "probe", observedAt: 200 },
    })
    expect(merged.methodKnowledge.lastFullDiscoveryAt).toBe(200)
  })

  it("retains definitive facts but pauses a generic fallback after unknown specific results", () => {
    const config = createConfig({
      [NEW_API_METHOD_ID]: matched,
      [VELOERA_METHOD_ID]: unsupported,
    })
    config.selection = {
      mode: "automatic",
      methodId: NEW_API_METHOD_ID,
    }

    const merged = mergeCheckInDiscoveryResults({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      detections: {
        [NEW_API_METHOD_ID]: {
          outcome: "unknown",
          reason: "network",
          attemptedAt: 300,
        },
      },
      completedAt: 300,
    })

    expect(
      merged.methodKnowledge.methods[NEW_API_METHOD_ID]?.detection,
    ).toEqual({
      ...matched,
      lastUnknownAttempt: { reason: "network", attemptedAt: 300 },
    })
    expect(
      merged.methodKnowledge.methods[VELOERA_METHOD_ID]?.detection,
    ).toEqual({
      ...unsupported,
      lastUnknownAttempt: {
        reason: "invalid_response",
        attemptedAt: 300,
      },
    })
    expect(merged.selection).toEqual({
      mode: "automatic",
    })
    expect(
      inspectCheckInMethods({
        config: merged,
        candidateMethodIds: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      }),
    ).toMatchObject({
      decision: { outcome: "unknown" },
      executionEligibility: {
        eligible: false,
        skipReason: "no_selected_method",
      },
    })
  })

  it("never replaces a manual selection and only reselects an unsupported automatic method", () => {
    const config = createConfig({
      [NEW_API_METHOD_ID]: matched,
      [VELOERA_METHOD_ID]: unsupported,
    })
    config.selection = {
      mode: "manual",
      methodId: NEW_API_METHOD_ID,
    }

    const detections = {
      [NEW_API_METHOD_ID]: unsupported,
      [VELOERA_METHOD_ID]: matched,
    }
    const manual = mergeCheckInDiscoveryResults({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      detections,
      completedAt: 400,
    })
    expect(manual.selection).toEqual({
      mode: "manual",
      methodId: NEW_API_METHOD_ID,
    })

    const automatic = mergeCheckInDiscoveryResults({
      config: {
        ...config,
        selection: { mode: "automatic", methodId: NEW_API_METHOD_ID },
      },
      candidateMethodIds: [NEW_API_METHOD_ID, VELOERA_METHOD_ID],
      detections,
      completedAt: 400,
    })
    expect(automatic.selection).toEqual({
      mode: "automatic",
      methodId: VELOERA_METHOD_ID,
    })
  })

  it("clears the automatic selection when no candidate supports check-in", () => {
    const config = createConfig({ [NEW_API_METHOD_ID]: matched })
    config.selection = { mode: "automatic", methodId: NEW_API_METHOD_ID }
    const merged = mergeCheckInDiscoveryResults({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID],
      detections: { [NEW_API_METHOD_ID]: unsupported },
      completedAt: 400,
    })
    expect(merged.selection).toEqual({ mode: "automatic" })
    expect(merged.automaticExecutionEnabled).toBe(
      config.automaticExecutionEnabled,
    )
    expect(
      inspectCheckInMethods({
        config: merged,
        candidateMethodIds: [NEW_API_METHOD_ID],
      }),
    ).toMatchObject({
      decision: { outcome: "unsupported" },
      selectionState: { status: "none" },
      executionEligibility: { eligible: false },
    })
  })

  it("reselects a resolved automatic method when the persisted method is no longer a candidate", () => {
    const config = createConfig({
      [NEW_API_METHOD_ID]: matched,
      [VELOERA_METHOD_ID]: matched,
    })
    config.selection = {
      mode: "automatic",
      methodId: VELOERA_METHOD_ID,
    }

    const merged = mergeCheckInDiscoveryResults({
      config,
      candidateMethodIds: [NEW_API_METHOD_ID],
      detections: { [NEW_API_METHOD_ID]: matched },
      completedAt: 450,
    })

    expect(merged.selection).toEqual({
      mode: "automatic",
      methodId: NEW_API_METHOD_ID,
    })
  })

  it("does not revoke a still-matched automatic selection when discovery becomes ambiguous", () => {
    const config = createConfig({
      [XINGYA_METHOD_ID]: matched,
      [VELOERA_METHOD_ID]: unsupported,
    })
    config.selection = {
      mode: "automatic",
      methodId: XINGYA_METHOD_ID,
    }

    const merged = mergeCheckInDiscoveryResults({
      config,
      candidateMethodIds: [XINGYA_METHOD_ID, VELOERA_METHOD_ID],
      detections: {
        [XINGYA_METHOD_ID]: matched,
        [VELOERA_METHOD_ID]: matched,
      },
      completedAt: 500,
    })

    expect(merged.selection).toEqual(config.selection)
    expect(
      inspectCheckInMethods({
        config: merged,
        candidateMethodIds: [XINGYA_METHOD_ID, VELOERA_METHOD_ID],
      }).executionEligibility,
    ).toEqual({ eligible: true, methodId: XINGYA_METHOD_ID })
  })
})

describe("normalizeCheckInConfigV7", () => {
  const hold = CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiHold
  it.each([
    [{ messageKey: hold }, { messageKey: hold }],
    [{ messageKey: "autoCheckin:unknown" }, undefined],
    ["   ", undefined],
    [hold, hold],
  ])(
    "keeps known restriction keys separate from literal notices (%j)",
    (availabilityMessage, expected) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn
      const config = normalizeCheckInConfigV7({
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: matched,
              status: {
                outcome: "known",
                availability: "disabled",
                availabilityMessage,
                evidence: { source: "probe", observedAt: 100 },
              },
            },
          },
        },
      })
      const status = config.methodKnowledge.methods[methodId]?.status
      expect(status).toMatchObject({
        outcome: "known",
        availability: "disabled",
      })
      if (expected === undefined)
        expect(status).not.toHaveProperty("availabilityMessage")
      else expect(status).toHaveProperty("availabilityMessage", expected)
    },
  )

  it("keeps an imported disabled campaign with no recognized end reason undated", () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn
    const config = normalizeCheckInConfigV7({
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: matched,
            status: {
              outcome: "known",
              availability: "disabled",
              campaignEnd: "unknown",
              evidence: { source: "probe", observedAt: 100 },
            },
          },
        },
      },
    })
    const status = config.methodKnowledge.methods[methodId]?.status
    expect(status).toMatchObject({ outcome: "known", availability: "disabled" })
    expect(status).not.toHaveProperty("campaignEnd")
    expect(status).not.toHaveProperty("today")
  })

  it.each([
    [AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn, "2026-12-17", true],
    [AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn, "2026-12-17", true],
    [AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn, "2026-12-17", true],
    [AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn, "2026-02-30", false],
    [NEW_API_METHOD_ID, "2026-12-17", false],
  ] as const)(
    "keeps only verified date formats for the last known status of %s (%s)",
    (methodId, periodKey, retain) => {
      const normalized = normalizeCheckInConfigV7({
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: {
                outcome: "matched",
                evidence: { source: "probe", observedAt: 10 },
              },
              status: {
                outcome: "unknown",
                reason: "invalid_response",
                attemptedAt: 20,
                lastKnown: {
                  outcome: "known",
                  today: "checked",
                  evidence: { source: "execution", observedAt: 15, periodKey },
                },
              },
            },
          },
        },
      })
      expect(
        normalized.methodKnowledge.methods[methodId]?.status,
      ).toHaveProperty("lastKnown.evidence", {
        source: "execution",
        observedAt: 15,
        ...(retain ? { periodKey } : {}),
      })
    },
  )

  it("retains a storage-safe opaque selection ID but drops unknown knowledge keys", () => {
    const rawMethods = JSON.parse(`{
      "future-method:daily-checkin": {
        "detection": {
          "outcome": "matched",
          "evidence": { "source": "legacy_migration" }
        }
      },
      "__proto__": {
        "detection": {
          "outcome": "matched",
          "evidence": { "source": "legacy_migration" }
        }
      },
      "missing-namespace": {
        "detection": {
          "outcome": "matched",
          "evidence": { "source": "legacy_migration" }
        }
      },
      "Uppercase:daily-checkin": {
        "detection": {
          "outcome": "matched",
          "evidence": { "source": "legacy_migration" }
        }
      }
    }`)

    const normalized = normalizeCheckInConfigV7({
      automaticExecutionEnabled: true,
      methodKnowledge: { methods: rawMethods },
      selection: {
        mode: "manual",
        methodId: "future-method:daily-checkin",
      },
    })

    expect(Object.keys(normalized.methodKnowledge.methods)).toEqual([])
    expect(Object.getPrototypeOf(normalized.methodKnowledge.methods)).toBeNull()
    expect(normalized.selection).toEqual({
      mode: "manual",
      methodId: "future-method:daily-checkin",
    })
  })

  it("does not turn a malformed selection mode into an automatic choice", () => {
    const normalized = normalizeCheckInConfigV7({
      automaticExecutionEnabled: true,
      methodKnowledge: {
        methods: {
          [NEW_API_METHOD_ID]: { detection: matched },
        },
      },
      selection: { mode: "corrupt", methodId: NEW_API_METHOD_ID },
    })

    expect(normalized.selection).toEqual({ mode: "automatic" })
    expect(
      inspectCheckInMethods({
        config: normalized,
        candidateMethodIds: [NEW_API_METHOD_ID],
      }).executionEligibility,
    ).toEqual({ eligible: false, skipReason: "no_selected_method" })
  })

  it("drops an invalid custom check-in record that has no canonical fields", () => {
    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" },
      customCheckIn: { url: 123, unsupportedField: true },
    })

    expect(normalized.customCheckIn).toBeUndefined()
  })

  it("keeps the account-level page-assistance override and the verification metadata", () => {
    const normalized = normalizeCheckInConfigV7({
      automaticExecutionEnabled: false,
      continueWhenVerificationRequired: true,
      methodKnowledge: {
        methods: {
          [NEW_API_METHOD_ID]: {
            detection: matched,
            status: {
              outcome: "known",
              availability: "enabled",
              today: "not_checked",
              requiresManualVerification: true,
              evidence: { source: "probe", observedAt: 200 },
            },
          },
        },
      },
      selection: { mode: "automatic" },
    })

    expect(normalized.continueWhenVerificationRequired).toBe(true)
    expect(
      normalized.methodKnowledge.methods[NEW_API_METHOD_ID]?.status,
    ).toEqual({
      outcome: "known",
      availability: "enabled",
      today: "not_checked",
      requiresManualVerification: true,
      evidence: { source: "probe", observedAt: 200 },
    })
  })

  it("ignores a non-boolean page-assistance override", () => {
    const normalized = normalizeCheckInConfigV7({
      continueWhenVerificationRequired: "yes",
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" },
    })

    expect(normalized.continueWhenVerificationRequired).toBeUndefined()
  })

  it.each([
    {
      turnstilePreTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
      expected: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
    },
    {
      turnstilePreTrigger: {
        kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        positivePattern: "claim",
        negativePattern: "claimed",
        candidateSelector: "#claim",
        throttle: { maxAttempts: 2, minIntervalMs: 300 },
      },
      expected: {
        kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
        positivePattern: "claim",
        negativePattern: "claimed",
        candidateSelector: "#claim",
        throttle: { maxAttempts: 2, minIntervalMs: 300 },
      },
    },
    {
      turnstilePreTrigger: {
        kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickText,
        positivePattern: "check in",
        negativePattern: "checked in",
        candidateSelector: "button",
        label: "daily check-in",
      },
      expected: {
        kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickText,
        positivePattern: "check in",
        negativePattern: "checked in",
        candidateSelector: "button",
        label: "daily check-in",
      },
    },
  ])(
    "normalizes valid custom Turnstile trigger %#",
    ({ turnstilePreTrigger, expected }) => {
      const normalized = normalizeCheckInConfigV7({
        methodKnowledge: { methods: {} },
        selection: { mode: "automatic" as const },
        customCheckIn: { turnstilePreTrigger },
      })

      expect(normalized.customCheckIn?.turnstilePreTrigger).toEqual(expected)
    },
  )

  it.each([
    { kind: "unknown" },
    { kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector },
    { kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickText, positivePattern: 12 },
  ])("rejects malformed custom Turnstile trigger %#", (turnstilePreTrigger) => {
    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" as const },
      customCheckIn: {
        url: "https://checkin.example.invalid",
        turnstilePreTrigger,
      },
    })

    expect(normalized.customCheckIn).toEqual({
      url: "https://checkin.example.invalid",
    })
  })

  it("normalizes bounded Turnstile throttle values", () => {
    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" as const },
      customCheckIn: {
        turnstilePreTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#check-in",
          label: 10,
          throttle: {
            maxAttempts: -1,
            minIntervalMs: 250,
          },
        },
      },
    })

    expect(normalized.customCheckIn?.turnstilePreTrigger).toEqual({
      kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
      selector: "#check-in",
      throttle: { minIntervalMs: 250 },
    })
  })

  it.each([
    "__proto__",
    "constructor",
    "prototype",
    "missing-namespace",
    "Uppercase:daily-checkin",
    `${"a".repeat(127)}:b`,
  ])("rejects malformed method map key %s", (invalidMethodId) => {
    const methods = Object.create(null) as Record<string, unknown>
    methods[invalidMethodId] = {
      detection: {
        outcome: "matched",
        evidence: { source: "legacy_migration" },
      },
    }

    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: { methods },
      selection: { mode: "automatic" as const },
    })

    expect(Object.keys(normalized.methodKnowledge.methods)).toHaveLength(0)
  })

  it.each([
    {
      name: "coerces finite persisted timestamps",
      detection: {
        outcome: "matched",
        evidence: { source: "probe", observedAt: "120" },
      },
      status: {
        outcome: "known",
        availability: "invalid",
        today: "checked",
        evidence: { source: "execution", observedAt: "121" },
      },
      expectedDetection: {
        outcome: "matched",
        evidence: { source: "probe", observedAt: 120 },
      },
      expectedStatus: {
        outcome: "known",
        today: "checked",
        evidence: { source: "execution", observedAt: 121 },
      },
    },
    {
      name: "bounds unknown reasons to the controlled vocabulary",
      detection: {
        outcome: "unknown",
        reason: "raw_backend_message",
        attemptedAt: 130,
      },
      status: {
        outcome: "unknown",
        reason: "raw_backend_message",
        attemptedAt: 131,
      },
      expectedDetection: {
        outcome: "unknown",
        reason: "invalid_response",
        attemptedAt: 130,
      },
      expectedStatus: {
        outcome: "unknown",
        reason: "invalid_response",
        attemptedAt: 131,
      },
    },
    {
      name: "drops invalid legacy timestamps and calendar day keys",
      detection: {
        outcome: "matched",
        evidence: { source: "legacy_migration" },
      },
      status: {
        outcome: "known",
        today: "not_checked",
        evidence: {
          source: "legacy_migration",
          legacyObservedAt: Number.POSITIVE_INFINITY,
          legacyDayKey: "2026-02-30",
        },
      },
      expectedDetection: {
        outcome: "matched",
        evidence: { source: "legacy_migration" },
      },
      expectedStatus: {
        outcome: "known",
        today: "not_checked",
        evidence: { source: "legacy_migration" },
      },
    },
  ])("$name", (testCase) => {
    const normalized = normalizeCheckInConfigV7({
      automaticExecutionEnabled: true,
      methodKnowledge: {
        methods: {
          [NEW_API_METHOD_ID]: {
            detection: testCase.detection,
            status: testCase.status,
          },
        },
        lastFullDiscoveryAt: "140",
      },
      selection: { mode: "automatic", methodId: NEW_API_METHOD_ID },
    })

    expect(
      normalized.methodKnowledge.methods[NEW_API_METHOD_ID]?.detection,
    ).toEqual(testCase.expectedDetection)
    expect(
      normalized.methodKnowledge.methods[NEW_API_METHOD_ID]?.status,
    ).toEqual(testCase.expectedStatus)
    expect(normalized.methodKnowledge.lastFullDiscoveryAt).toBe(140)
  })

  it("drops an empty Turnstile throttle after validating every bound", () => {
    const normalized = normalizeCheckInConfigV7({
      customCheckIn: {
        turnstilePreTrigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
          throttle: {
            maxAttempts: -1,
            minIntervalMs: Number.POSITIVE_INFINITY,
          },
        },
      },
    })

    expect(normalized.customCheckIn?.turnstilePreTrigger).toEqual({
      kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
    })
  })

  it("normalizes unsupported evidence with a valid later unknown attempt", () => {
    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: {
        methods: {
          [NEW_API_METHOD_ID]: {
            detection: {
              outcome: "unsupported",
              evidence: { source: "probe", observedAt: "200" },
              lastUnknownAttempt: {
                reason: "timeout",
                attemptedAt: "201",
              },
            },
          },
        },
      },
    })

    expect(
      normalized.methodKnowledge.methods[NEW_API_METHOD_ID]?.detection,
    ).toEqual({
      outcome: "unsupported",
      evidence: { source: "probe", observedAt: 200 },
      lastUnknownAttempt: { reason: "timeout", attemptedAt: 201 },
    })
  })

  it("drops an invalid later unknown attempt without losing valid evidence", () => {
    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: {
        methods: {
          [NEW_API_METHOD_ID]: {
            detection: {
              outcome: "unsupported",
              evidence: { source: "probe", observedAt: 200 },
              lastUnknownAttempt: {
                reason: "timeout",
                attemptedAt: -1,
              },
            },
          },
        },
      },
    })

    expect(
      normalized.methodKnowledge.methods[NEW_API_METHOD_ID]?.detection,
    ).toEqual({
      outcome: "unsupported",
      evidence: { source: "probe", observedAt: 200 },
    })
  })

  it.each([
    { outcome: "corrupt", evidence: {} },
    {
      outcome: "unsupported",
      evidence: { source: "legacy_migration" },
    },
    {
      outcome: "unsupported",
      evidence: { source: "probe", observedAt: -1 },
    },
    {
      outcome: "matched",
      evidence: { source: "unrecognized" },
    },
  ])("drops malformed detection evidence %#", (detection) => {
    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: {
        methods: {
          [NEW_API_METHOD_ID]: { detection },
        },
      },
    })

    expect(normalized.methodKnowledge.methods).not.toHaveProperty(
      NEW_API_METHOD_ID,
    )
  })

  it.each([
    { outcome: "corrupt", evidence: {} },
    {
      outcome: "known",
      availability: "enabled",
      today: "corrupt",
      evidence: { source: "unrecognized" },
    },
  ])("drops malformed method status %#", (status) => {
    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: {
        methods: {
          [NEW_API_METHOD_ID]: {
            detection: matched,
            status,
          },
        },
      },
    })

    expect(
      normalized.methodKnowledge.methods[NEW_API_METHOD_ID]?.detection,
    ).toEqual(matched)
    expect(
      normalized.methodKnowledge.methods[NEW_API_METHOD_ID]?.status,
    ).toBeUndefined()
  })

  it("treats malformed method containers as empty knowledge", () => {
    expect(
      normalizeCheckInConfigV7({ methodKnowledge: [] }).methodKnowledge.methods,
    ).toEqual({})
    expect(
      normalizeCheckInConfigV7({ methodKnowledge: { methods: [] } })
        .methodKnowledge.methods,
    ).toEqual({})
  })

  it("round-trips the last confirmed result independently from the latest failed query", () => {
    const lastKnown = {
      outcome: "known",
      today: "checked",
      evidence: { source: "execution", observedAt: 100 },
    }
    const config = normalizeCheckInConfigV7({
      methodKnowledge: {
        methods: {
          [NEW_API_METHOD_ID]: {
            detection: matched,
            status: {
              outcome: "unknown",
              reason: "network",
              attemptedAt: 200,
              lastKnown,
            },
          },
        },
      },
    })
    expect(config.methodKnowledge.methods[NEW_API_METHOD_ID]?.status).toEqual({
      outcome: "unknown",
      reason: "network",
      attemptedAt: 200,
      lastKnown,
    })
    expect(normalizeCheckInConfigV7(config)).toEqual(config)
    const malformed = normalizeCheckInConfigV7({
      methodKnowledge: {
        methods: {
          [NEW_API_METHOD_ID]: {
            detection: matched,
            status: {
              outcome: "unknown",
              reason: "network",
              attemptedAt: 200,
              lastKnown: { outcome: "unknown", attemptedAt: 100, lastKnown },
            },
          },
        },
      },
    })
    expect(
      malformed.methodKnowledge.methods[NEW_API_METHOD_ID]?.status,
    ).not.toHaveProperty("lastKnown")
  })

  it("is deterministic and idempotent", () => {
    const input = {
      automaticExecutionEnabled: true,
      methodKnowledge: {
        methods: {
          [NEW_API_METHOD_ID]: { detection: matched },
        },
        lastFullDiscoveryAt: 150,
      },
      selection: { mode: "automatic", methodId: NEW_API_METHOD_ID },
    }

    const first = normalizeCheckInConfigV7(input)
    const second = normalizeCheckInConfigV7(input)

    expect(second).toEqual(first)
    expect(normalizeCheckInConfigV7(first)).toEqual(first)
  })

  it("retains a usable route override for a registered method", () => {
    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" as const },
      routeOverrides: {
        [NEW_API_METHOD_ID]: {
          path: "/api/user/daily-9f3k",
          source: "manual",
          observedAt: 300,
        },
      },
    })

    expect(normalized.routeOverrides).toEqual({
      [NEW_API_METHOD_ID]: {
        path: "/api/user/daily-9f3k",
        source: "manual",
        observedAt: 300,
      },
    })
  })

  it.each([
    {
      name: "an absolute URL",
      override: {
        path: "https://evil.example.invalid/checkin",
        source: "manual",
        observedAt: 300,
      },
    },
    {
      name: "a relative path",
      override: {
        path: "api/user/checkin",
        source: "manual",
        observedAt: 300,
      },
    },
    {
      name: "an unknown source",
      override: {
        path: "/api/user/checkin",
        source: "imported",
        observedAt: 300,
      },
    },
    {
      name: "a missing timestamp",
      override: { path: "/api/user/checkin", source: "manual" },
    },
  ])("drops a route override with $name", ({ override }) => {
    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" as const },
      routeOverrides: { [NEW_API_METHOD_ID]: override },
    })

    expect(normalized.routeOverrides).toBeUndefined()
  })

  it("drops route overrides for methods this build does not register", () => {
    const normalized = normalizeCheckInConfigV7({
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" as const },
      routeOverrides: {
        "future-method:daily-checkin": {
          path: "/api/user/checkin",
          source: "manual",
          observedAt: 300,
        },
      },
    })

    expect(normalized.routeOverrides).toBeUndefined()
  })
})
