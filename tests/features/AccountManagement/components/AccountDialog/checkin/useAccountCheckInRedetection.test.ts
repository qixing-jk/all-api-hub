// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { DIALOG_MODES } from "~/constants/dialogModes"
import { SITE_TYPES } from "~/constants/siteType"
import {
  getCheckInSelectionMigration,
  useAccountCheckInRedetection,
} from "~/features/AccountManagement/components/AccountDialog/checkin/useAccountCheckInRedetection"
import type { AccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/models"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import {
  inspectCheckInMethods,
  mergeCheckInDiscoveryResults,
} from "~/services/checkin/autoCheckin/domain"
import { AuthTypeEnum } from "~/types"

const { discoverDialogCheckInMethods, checkSiteTypeMismatch } = vi.hoisted(
  () => ({
    discoverDialogCheckInMethods: vi.fn(),
    checkSiteTypeMismatch: vi.fn(),
  }),
)

vi.mock(
  "~/features/AccountManagement/components/AccountDialog/checkin/checkInDiscovery",
  () => ({ discoverAccountDialogCheckInMethods: discoverDialogCheckInMethods }),
)
vi.mock(
  "~/services/siteDetection/siteTypeMismatch",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/siteDetection/siteTypeMismatch")
    >()),
    checkSiteTypeMismatch,
  }),
)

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

describe("useAccountCheckInRedetection", () => {
  it("returns no replacement feedback when discovery keeps the selected method", async () => {
    const discoveryConfig = config("automatic", previous, {
      [previous]: "matched",
    })
    const discovery = {
      config: discoveryConfig,
      decision: {
        outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved,
        methodId: previous,
      },
      detections: discoveryConfig.methodKnowledge.methods,
    }
    discoverDialogCheckInMethods.mockResolvedValueOnce({ discovery })
    const draft = {
      siteType: SITE_TYPES.SUB2API,
      authType: AuthTypeEnum.AccessToken,
      accessToken: "verified-token",
      cookieAuthSessionCookie: "",
      userId: "42",
      checkIn: config("automatic", previous, { [previous]: "matched" }),
    } as AccountDialogDraft
    const { result } = renderHook(() =>
      useAccountCheckInRedetection({
        accountId: "account-1",
        draft,
        url: "https://example.test",
        mode: DIALOG_MODES.EDIT,
        selectedSiteTypeRef: { current: SITE_TYPES.SUB2API },
        selectedSiteUrlRef: { current: "https://example.test" },
        discoveryBaseSelectionRef: { current: null },
        updateDraft: vi.fn((update) => update(draft)),
      }),
    )

    await act(async () => result.current.handleRedetectCheckInMethods())

    expect(result.current.checkInRedetectionFeedback).toMatchObject({
      kind: "completed",
      decisionOutcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved,
      selectedMethodDisabled: false,
    })
    expect(checkSiteTypeMismatch).not.toHaveBeenCalled()
  })

  it("discards a completed detection after the draft login is removed", async () => {
    const checkIn = config("automatic", previous, { [previous]: "matched" })
    discoverDialogCheckInMethods.mockResolvedValueOnce({
      discovery: {
        config: checkIn,
        decision: { outcome: "resolved", methodId: previous },
      },
    })
    const draft = {
      siteType: SITE_TYPES.NEW_API,
      authType: AuthTypeEnum.AccessToken,
      accessToken: "fixture",
      cookieAuthSessionCookie: "",
      userId: "42",
      checkIn,
      login: {
        methodId: "password",
        credentials: { username: "fixture", password: "fixture" },
      },
    } as AccountDialogDraft
    const url = "https://ai.xmiaom.com"
    const updateDraft = vi.fn()
    const { result, rerender } = renderHook(
      (current: AccountDialogDraft) =>
        useAccountCheckInRedetection({
          draft: current,
          url,
          mode: DIALOG_MODES.EDIT,
          selectedSiteTypeRef: { current: SITE_TYPES.NEW_API },
          selectedSiteUrlRef: { current: url },
          discoveryBaseSelectionRef: { current: null },
          updateDraft,
        }),
      { initialProps: draft },
    )
    let pending!: Promise<void>
    act(() => {
      pending = result.current.handleRedetectCheckInMethods()
    })
    rerender({ ...draft, login: undefined })
    await act(async () => {
      await pending
    })
    expect(updateDraft).not.toHaveBeenCalled()
    expect(result.current.checkInRedetectionFeedback).toBeNull()
  })

  it("returns automatic migration feedback after discovery confirms a replacement", async () => {
    const discoveryConfig = config("automatic", replacement, {
      [previous]: "unsupported",
      [replacement]: "matched",
    })
    const discovery = {
      config: discoveryConfig,
      decision: {
        outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved,
        methodId: replacement,
      },
      detections: discoveryConfig.methodKnowledge.methods,
    }
    discoverDialogCheckInMethods.mockResolvedValueOnce({ discovery })
    const draft = {
      siteType: SITE_TYPES.SUB2API,
      authType: AuthTypeEnum.AccessToken,
      accessToken: "verified-token",
      cookieAuthSessionCookie: "",
      userId: "42",
      checkIn: config("automatic", previous, { [previous]: "matched" }),
    } as AccountDialogDraft
    const updateDraft = vi.fn(
      (update: (current: AccountDialogDraft) => AccountDialogDraft) =>
        update(draft),
    )
    const discoveryBaseSelectionRef = { current: null }
    const { result } = renderHook(() =>
      useAccountCheckInRedetection({
        accountId: "account-1",
        draft,
        url: "https://example.test",
        mode: DIALOG_MODES.EDIT,
        selectedSiteTypeRef: { current: SITE_TYPES.SUB2API },
        selectedSiteUrlRef: { current: "https://example.test" },
        discoveryBaseSelectionRef,
        updateDraft,
      }),
    )

    await act(async () => result.current.handleRedetectCheckInMethods())

    expect(updateDraft).toHaveBeenCalledOnce()
    expect(result.current.checkInRedetectionFeedback).toMatchObject({
      selectionMigration: {
        previousMethodId: previous,
        replacementMethodIds: [replacement],
        automatic: true,
      },
    })
    expect(discoveryBaseSelectionRef.current).toBeNull()
    expect(checkSiteTypeMismatch).not.toHaveBeenCalled()
  })
})
