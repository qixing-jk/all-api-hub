import { createInstance, type TFunction } from "i18next"
import { describe, expect, it } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES,
  CHECK_IN_EXECUTION_SKIP_REASONS,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES,
  CHECK_IN_SELECTION_MODES,
  CHECK_IN_SELECTION_STATUSES,
} from "~/constants/checkIn"
import { SUPPORTED_UI_LANGUAGES } from "~/constants/i18n"
import { SITE_TYPES } from "~/constants/siteType"
import {
  createCheckInRedetectionFeedback,
  getCheckInMethodPresentation,
  getCheckInRedetectionFeedbackPresentation,
  getCheckInSelectionPresentation,
} from "~/features/AccountManagement/components/AccountDialog/checkin/checkInPresentation"
import englishAccountDialog from "~/locales/en/accountDialog.json"
import englishAutoCheckin from "~/locales/en/autoCheckin.json"
import simplifiedChineseAutoCheckin from "~/locales/zh-CN/autoCheckin.json"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { inspectAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/inspection"
import {
  inspectCheckInMethods,
  mergeCheckInDiscoveryResults,
} from "~/services/checkin/autoCheckin/domain"
import { getCheckInMethodPresentationMetadata } from "~/services/checkin/autoCheckin/providers/registry"
import type { CheckInAccountState } from "~/types/checkIn"

const localizedDialogs = import.meta.glob<Record<string, unknown>>(
  "/src/locales/*/accountDialog.json",
  { eager: true, import: "default" },
)

const localizedMethods = import.meta.glob<Record<string, unknown>>(
  "/src/locales/*/autoCheckin.json",
  { eager: true, import: "default" },
)

const t = ((key: string, options?: Record<string, unknown>) =>
  key.startsWith("methods.sources.")
    ? englishAutoCheckin.methods.sources[
        key.slice(
          "methods.sources.".length,
        ) as keyof typeof englishAutoCheckin.methods.sources
      ]
    : options?.source
      ? `${key}:${options.source}`
      : options?.detail
        ? `${key}:${options.detail}`
        : options?.method
          ? `${key}:${options.method}`
          : options?.error
            ? `${key}:${options.error}`
            : options?.suggestedType
              ? `${key}:${options.storedType}->${options.suggestedType}`
              : key) as TFunction<"accountDialog">

const createAmbiguousState = (): CheckInAccountState => ({
  decision: {
    outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Ambiguous,
    methodIds: [
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn,
    ],
  },
  selectionState: {
    mode: CHECK_IN_SELECTION_MODES.Automatic,
    status: CHECK_IN_SELECTION_STATUSES.None,
  },
  choices: [
    {
      methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      detectionOutcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
      selected: false,
    },
    {
      methodId: AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn,
      detectionOutcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
      selected: false,
    },
  ],
  executionEligibility: {
    eligible: false,
    skipReason: CHECK_IN_EXECUTION_SKIP_REASONS.NoSelectedMethod,
  },
  rediscoveryRecommended: false,
})

describe("check-in presentation", () => {
  it.each([
    [
      "Invite a member to unlock check-in",
      "Invite a member to unlock check-in",
    ],
    [undefined, "messages.checkInRedetectDisabled"],
  ] as const)(
    "shows the resolved disabled method explanation (%s)",
    (availabilityMessage, title) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
      const config = createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: false,
      })
      const evidence = { source: "probe", observedAt: Date.now() } as const
      config.methodKnowledge.methods[methodId] = {
        detection: { outcome: "matched", evidence },
        status: {
          outcome: "known",
          availability: "disabled",
          availabilityMessage,
          evidence,
        },
      }
      const state = inspectCheckInMethods({
        config,
        candidateMethodIds: [methodId],
      })
      const feedback = createCheckInRedetectionFeedback({
        config,
        state,
        decision: state.decision,
        detections: {},
        saveRequired: true,
      })
      expect(
        getCheckInRedetectionFeedbackPresentation(t, feedback)?.title,
      ).toBe(title)
    },
  )
  it("shows the account eligibility explanation instead of claiming the site disabled check-in", () => {
    expect(
      getCheckInRedetectionFeedbackPresentation(t, {
        kind: "completed",
        decisionOutcome: "resolved",
        selectedMethodDisabled: true,
        selectedMethodUnavailableMessage:
          "签到未解锁：需邀请 5 人或兑换满 5 元",
        saveRequired: false,
        unknownReasons: [],
      }),
    ).toMatchObject({
      tone: "warning",
      title: "签到未解锁：需邀请 5 人或兑换满 5 元",
    })
  })
  it("reads method names from the shared check-in namespace independently of the form", async () => {
    const instance = createInstance()
    await instance.init({
      lng: "en",
      resources: {
        en: {
          autoCheckin: {
            methods: {
              daily: { name: "{{source}} shared method" },
              sources: { xingya: "Shared Xingya" },
            },
          },
        },
      },
    })
    const presentation = getCheckInMethodPresentation(
      instance.getFixedT("en", "accountDialog"),
      AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn,
    )
    expect(presentation.label).toBe("Shared Xingya shared method")
  })
  it.each(SUPPORTED_UI_LANGUAGES)(
    "resolves every registered method and source in %s",
    async (language) => {
      const instance = createInstance()
      const resources =
        localizedDialogs[`/src/locales/${language}/accountDialog.json`]
      const methods =
        localizedMethods[`/src/locales/${language}/autoCheckin.json`]
      if (!resources || !methods)
        throw new Error(`Missing locale fixture: ${language}`)
      await instance.init({
        lng: language,
        fallbackLng: false,
        resources: {
          [language]: {
            accountDialog: resources,
            autoCheckin: methods,
          },
        },
      })
      const translate = instance.getFixedT(language, "accountDialog")
      for (const methodId of Object.values(AUTO_CHECKIN_METHOD_IDS)) {
        const metadata = getCheckInMethodPresentationMetadata(methodId)
        const presentation = getCheckInMethodPresentation(translate, methodId)
        expect(instance.exists(`autoCheckin:${metadata.labelKey}`)).toBe(true)
        expect(presentation.label).not.toContain("form.")
        if (metadata.disclosureKey)
          expect(instance.exists(`autoCheckin:${metadata.disclosureKey}`)).toBe(
            true,
          )
        if (metadata.sourceName) expect(metadata.sourceNameKey).toBeDefined()
        if (metadata.sourceNameKey) {
          expect(instance.exists(`autoCheckin:${metadata.sourceNameKey}`)).toBe(
            true,
          )
          expect(presentation.label).toContain(
            translate(metadata.sourceNameKey, { ns: "autoCheckin" }),
          )
        }
      }
    },
  )
  it("localizes a fork source alongside the check-in label and disclosure", async () => {
    const instance = createInstance()
    await instance.init({
      lng: "en",
      resources: {
        en: {
          accountDialog: englishAccountDialog,
          autoCheckin: englishAutoCheckin,
        },
      },
    })
    const presentation = getCheckInMethodPresentation(
      instance.getFixedT("en", "accountDialog"),
      AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
    )
    expect(presentation.label).toContain("Genius Programmer Relay")
    expect(presentation.disclosure).toContain("Genius Programmer Relay")
    expect(presentation.label).not.toContain("天才程序员")
  })
  it.each([
    {
      language: "zh-CN",
      methods: simplifiedChineseAutoCheckin,
      label: "BizDecipher 每日免费礼物",
      disclosure: "仅领取每日免费礼物。消耗积分或余额的抽奖需在站内手动参与。",
    },
    {
      language: "en",
      methods: englishAutoCheckin,
      label: "BizDecipher daily free gift",
      disclosure:
        "Only claims the daily free gift. Draws that cost points or balance are available on the site.",
    },
  ])(
    "explains the BizDecipher gift and draw scope in $language",
    async ({ language, methods, label, disclosure }) => {
      const instance = createInstance()
      await instance.init({
        lng: language,
        fallbackLng: false,
        resources: {
          [language]: {
            autoCheckin: methods,
          },
        },
      })
      expect(
        getCheckInMethodPresentation(
          instance.getFixedT(language, "accountDialog"),
          AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
        ),
      ).toEqual({ label, disclosure })
    },
  )
  it("distinguishes the Xingya protocol from the generic daily method", () => {
    const generic = getCheckInMethodPresentation(
      t,
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
    )
    const xingya = getCheckInMethodPresentation(
      t,
      AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn,
    )
    expect(xingya.label).not.toBe(generic.label)
    expect(xingya.label).toBe("methods.daily.name:Xingya")
  })
  it("keeps an inconclusive probe visible instead of reporting an older disabled status", () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: false,
    })
    config.methodKnowledge.methods[methodId] = {
      detection: {
        outcome: "matched",
        evidence: { source: "probe", observedAt: 1 },
      },
      status: {
        outcome: "known",
        availability: "disabled",
        evidence: { source: "probe", observedAt: 1 },
      },
    }
    const feedback = createCheckInRedetectionFeedback({
      config,
      state: inspectAccountCheckIn({ config, siteType: SITE_TYPES.NEW_API }),
      decision: {
        outcome: "unknown",
        matchedMethodIds: [],
        unknownMethodIds: [methodId],
      },
      detections: {
        [methodId]: { outcome: "unknown", reason: "network", attemptedAt: 2 },
      },
      saveRequired: false,
    })
    expect(feedback.selectedMethodDisabled).toBe(false)
    expect(getCheckInRedetectionFeedbackPresentation(t, feedback)?.title).toBe(
      "messages.checkInRedetectUnknown",
    )
  })

  it("keeps an unsupported manual selection stale rather than unconfirmed", () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    const config = createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NEW_API,
      supported: true,
      automaticExecutionEnabled: true,
    })
    config.selection = { mode: CHECK_IN_SELECTION_MODES.Manual, methodId }
    const updated = mergeCheckInDiscoveryResults({
      config,
      candidateMethodIds: [methodId],
      detections: {
        [methodId]: {
          outcome: "unsupported",
          evidence: { source: "probe", observedAt: 200 },
        },
      },
      completedAt: 200,
    })
    const state = inspectAccountCheckIn({
      config: updated,
      siteType: SITE_TYPES.NEW_API,
    })

    expect(updated.selection).toEqual(config.selection)
    expect(state.executionEligibility.eligible).toBe(false)
    expect(
      getCheckInSelectionPresentation(t, state, updated.selection),
    ).toMatchObject({
      selectedMethodId: methodId,
      triggerLabel: "methods.generic.name",
      attentionMessage: "form.checkIn.selection.stale",
      redetectionHint: null,
    })
  })

  it.each(["automatic", "manual"] as const)(
    "marks a retained %s selection as unconfirmed after failed redetection",
    (mode) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
      const config = createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      })
      config.selection = { mode, methodId }
      const updated = mergeCheckInDiscoveryResults({
        config,
        candidateMethodIds: [methodId],
        detections: {
          [methodId]: {
            outcome: "unknown",
            reason: "permission_denied",
            attemptedAt: 200,
          },
        },
        completedAt: 200,
      })
      const state = inspectAccountCheckIn({
        config: updated,
        siteType: SITE_TYPES.NEW_API,
      })
      const presentation = getCheckInSelectionPresentation(
        t,
        state,
        updated.selection,
      )

      expect(updated.selection).toEqual(config.selection)
      expect(presentation.triggerLabel).toContain(
        "form.checkIn.method.needsConfirmation:methods.generic.name",
      )
      expect(presentation.attentionMessage).toBe(
        "form.checkIn.selection.unconfirmed",
      )
      expect(presentation.redetectionHint).toBeNull()
    },
  )

  it("discloses third-party method sources without changing official labels", () => {
    expect(
      getCheckInMethodPresentation(
        t,
        AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
      ),
    ).toEqual({
      label: "methods.generic.name",
      disclosure: null,
    })
    expect(
      getCheckInMethodPresentation(
        t,
        AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn,
      ),
    ).toEqual({
      label: "methods.daily.name:Sub2API Pro",
      disclosure: "methods.daily.description:Sub2API Pro",
    })
  })

  it("explains the visible login and browser-session effects of AgentRouter check-in", () => {
    expect(
      getCheckInMethodPresentation(
        t,
        AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
      ),
    ).toEqual({
      label: "methods.login.name:Agent Router",
      disclosure: "methods.login.description:Agent Router",
    })
  })

  it("keeps an ambiguous automatic selection actionable", () => {
    expect(
      getCheckInSelectionPresentation(t, createAmbiguousState(), {
        mode: CHECK_IN_SELECTION_MODES.Automatic,
      }),
    ).toMatchObject({
      selectedMethodId: undefined,
      description: null,
      triggerLabel:
        "form.checkIn.selection.automaticLabelWithDetail:form.checkIn.method.needsChoice",
      attentionMessage: "form.checkIn.selection.automaticNeedsChoice",
    })
  })

  it("joins classified unknown reasons and only asks to save a changed draft", () => {
    expect(
      getCheckInRedetectionFeedbackPresentation(t, {
        kind: "completed",
        decisionOutcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unknown,
        selectedMethodDisabled: false,
        saveRequired: false,
        unknownReasons: [
          CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Network,
          CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Timeout,
        ],
      }),
    ).toEqual({
      tone: "warning",
      title: "messages.checkInRedetectUnknown",
      description:
        "messages.checkInRedetectUnknownReasons.network messages.checkInRedetectUnknownReasons.timeout",
    })
  })

  it("keeps the save instruction alongside unknown reasons", () => {
    expect(
      getCheckInRedetectionFeedbackPresentation(t, {
        kind: "completed",
        decisionOutcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unknown,
        selectedMethodDisabled: false,
        saveRequired: true,
        unknownReasons: [CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Network],
      }),
    ).toEqual({
      tone: "warning",
      title: "messages.checkInRedetectUnknown",
      description:
        "messages.checkInRedetectSaveRequired messages.checkInRedetectUnknownReasons.network",
    })
  })

  it("points at the site type the site itself resolves to", () => {
    expect(
      getCheckInRedetectionFeedbackPresentation(t, {
        kind: "completed",
        decisionOutcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unknown,
        selectedMethodDisabled: false,
        saveRequired: false,
        unknownReasons: [CHECK_IN_METHOD_UNKNOWN_REASON_CODES.InvalidResponse],
        siteTypeSuggestion: {
          storedSiteType: SITE_TYPES.NEW_API,
          suggestedSiteType: SITE_TYPES.VELOERA,
        },
      }),
    ).toEqual({
      tone: "warning",
      title: "messages.checkInRedetectUnknown",
      description:
        "messages.checkInRedetectSiteTypeMismatch:new-api->Veloera messages.checkInRedetectUnknownReasons.invalid_response",
    })
  })

  it("does not repeat the site type suggestion once a method resolved", () => {
    expect(
      getCheckInRedetectionFeedbackPresentation(t, {
        kind: "completed",
        decisionOutcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved,
        selectedMethodDisabled: false,
        saveRequired: false,
        unknownReasons: [],
        siteTypeSuggestion: {
          storedSiteType: SITE_TYPES.NEW_API,
          suggestedSiteType: SITE_TYPES.VELOERA,
        },
      }),
    ).toEqual({
      tone: "success",
      title: "messages.checkInRedetectResolved",
    })
  })

  it("falls back when a failed redetection message is empty", () => {
    expect(
      getCheckInRedetectionFeedbackPresentation(t, {
        kind: "failed",
        reason: "operation",
        diagnostic: "  ",
      }),
    ).toEqual({
      tone: "destructive",
      title: "common:feedback.operationFailed:messages.checkInRedetectUnknown",
    })
  })
})
