import userEvent from "@testing-library/user-event"
import { useState, type ComponentProps } from "react"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { AccountCheckInSection } from "~/features/AccountManagement/components/AccountDialog/checkin/AccountCheckInSection"
import { createCheckInRedetectionFeedback } from "~/features/AccountManagement/components/AccountDialog/checkin/checkInPresentation"
import enAccountDialog from "~/locales/en/accountDialog.json"
import enAutoCheckin from "~/locales/en/autoCheckin.json"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { inspectCheckInMethods } from "~/services/checkin/autoCheckin/domain"
import type { CheckInMethodId } from "~/types/checkIn"
import { testI18n } from "~~/tests/test-utils/i18n"
import { act, render, screen } from "~~/tests/test-utils/render"

type SectionProps = ComponentProps<typeof AccountCheckInSection>

const originalMethod = AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn
const firstReplacement = AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn
const nextReplacement = AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn

/** Supplies discovered alternatives through the account section's public props. */
function migrationProps(
  previousMethodId: CheckInMethodId = originalMethod,
  replacementMethodId: CheckInMethodId = firstReplacement,
  automatic = false,
): SectionProps {
  const checkIn = createCompatibilityCheckInConfig({
    siteType: SITE_TYPES.SUB2API,
    supported: true,
    automaticExecutionEnabled: false,
  })
  checkIn.selection = automatic
    ? { mode: "automatic" }
    : { mode: "manual", methodId: previousMethodId }
  checkIn.methodKnowledge.methods = Object.fromEntries(
    [originalMethod, firstReplacement, nextReplacement].map((methodId) => [
      methodId,
      {
        detection: {
          outcome: methodId === previousMethodId ? "unsupported" : "matched",
          evidence: { source: "probe", observedAt: 2 },
        },
      },
    ]),
  )
  return {
    checkIn,
    siteType: SITE_TYPES.SUB2API,
    siteUrl: "https://example.test",
    onCheckInChange: vi.fn(),
    onCheckInSelectionChange: vi.fn(),
    onRedetectCheckInMethods: vi.fn(),
    isRedetectingCheckInMethods: false,
    checkInRedetectionFeedback: {
      kind: "completed",
      decisionOutcome: "resolved",
      selectedMethodDisabled: false,
      saveRequired: true,
      unknownReasons: [],
      selectionMigration: {
        previousMethodId,
        replacementMethodIds: [replacementMethodId],
        automatic,
      },
    },
  }
}

/** Applies account-section edits as the owning draft would. */
function Editor({ initialProps }: { initialProps: SectionProps }) {
  const [checkIn, setCheckIn] = useState(initialProps.checkIn)
  return (
    <AccountCheckInSection
      {...initialProps}
      checkIn={checkIn}
      onCheckInChange={setCheckIn}
      onCheckInSelectionChange={setCheckIn}
    />
  )
}

describe("check-in method replacement feedback", () => {
  beforeAll(() => {
    testI18n.addResourceBundle(
      "en",
      "accountDialog",
      enAccountDialog,
      true,
      true,
    )
    testI18n.addResourceBundle("en", "autoCheckin", enAutoCheckin, true, true)
  })

  afterAll(() => {
    testI18n.removeResourceBundle("en", "accountDialog")
    testI18n.removeResourceBundle("en", "autoCheckin")
  })

  it("shows pending detection before a new Kakou account has a method", async () => {
    render(
      <AccountCheckInSection
        {...migrationProps()}
        siteUrl="https://kakouai.com"
        checkInRedetectionFeedback={null}
        checkIn={{
          automaticExecutionEnabled: true,
          selection: { mode: "automatic" },
          methodKnowledge: { methods: {} },
        }}
      />,
    )
    expect(
      await screen.findByText(
        enAccountDialog.form.checkIn.selection.automaticPending,
      ),
    ).toBeVisible()
    expect(
      screen.queryByText(enAutoCheckin.skipReasons.device_claimed_today),
    ).toBeNull()
  })

  const fullBalance = {
    methodId: AUTO_CHECKIN_METHOD_IDS.OpenMindsDailyCheckIn,
    siteUrl: "https://openminds.one",
    status: { dailyBalanceFull: true },
    hint: /Your daily balance is full/,
  }
  it.each([
    { ...fullBalance, draft: false },
    { ...fullBalance, draft: true },
    {
      methodId: AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn,
      siteUrl: "https://kakouai.top",
      status: { deviceClaimedToday: true },
      hint: /This device has already claimed/,
      draft: false,
    },
  ])(
    "expires the $methodId hint in an idle editor at Shanghai midnight (draft notice: $draft)",
    async ({ methodId, siteUrl, status, hint, draft }) => {
      const observedAt = Date.parse("2026-12-21T23:59:00+08:00")
      const evidence = {
        source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
        observedAt,
      } as const
      const props: SectionProps = {
        ...migrationProps(),
        siteUrl,
        checkIn: {
          automaticExecutionEnabled: false,
          selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
                  evidence,
                },
                status: {
                  outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
                  availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
                  today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
                  ...status,
                  evidence,
                },
              },
            },
          },
        },
        checkInRedetectionFeedback: null,
      }
      vi.useFakeTimers()
      vi.setSystemTime(observedAt)
      try {
        if (draft) {
          const state = inspectCheckInMethods({
            config: props.checkIn,
            candidateMethodIds: [methodId],
          })
          props.checkInRedetectionFeedback = createCheckInRedetectionFeedback({
            config: props.checkIn,
            state,
            decision: state.decision,
            saveRequired: true,
            detections: {},
          })
          expect(props.checkInRedetectionFeedback.dailyBalanceFull).toBe(true)
        }
        render(<AccountCheckInSection {...props} />)
        await act(async () => {
          await vi.advanceTimersByTimeAsync(59_999)
        })
        expect(screen.getByText(hint)).toBeVisible()
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1)
        })
        expect(screen.queryByText(hint)).toBeNull()
        if (draft)
          expect(
            screen.getByText(
              enAccountDialog.messages.checkInRedetectSaveRequired,
            ),
          ).toBeVisible()
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("explains the Beijing reset before starting a campaign and shows its end once after detection", async () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn
    const props = migrationProps(methodId)
    props.siteUrl = "https://api.wuxiankeneng.top"
    props.checkInRedetectionFeedback = null
    const evidence = { source: "probe", observedAt: Date.now() } as const
    const detection = { outcome: "matched", evidence } as const
    props.checkIn.methodKnowledge.methods = { [methodId]: { detection } }
    const view = render(<AccountCheckInSection {...props} />)
    expect(await screen.findByText(/once per account/)).toHaveTextContent(
      /automatic check-in window.*Beijing midnight/i,
    )

    const checkIn = structuredClone(props.checkIn)
    checkIn.methodKnowledge.methods[methodId] = {
      detection,
      status: {
        outcome: "known",
        availability: "disabled",
        campaignEnd: "missed",
        evidence,
      },
    }
    const state = inspectCheckInMethods({
      config: checkIn,
      candidateMethodIds: [methodId],
    })
    const feedback = createCheckInRedetectionFeedback({
      config: checkIn,
      state,
      decision: state.decision,
      saveRequired: true,
      detections: {},
    })
    view.rerender(
      <AccountCheckInSection
        {...props}
        checkIn={checkIn}
        checkInRedetectionFeedback={feedback}
      />,
    )
    expect(
      screen.getByText(enAutoCheckin.methods.wuxiankeneng.missed),
    ).toBeVisible()
    expect(
      screen.getByText(enAutoCheckin.methods.wuxiankeneng.ended),
    ).toBeVisible()
    expect(screen.queryByText(/once per account/)).toBeNull()
  })

  function infistarProps(methodId: CheckInMethodId): SectionProps {
    return {
      ...migrationProps(methodId),
      siteUrl: "https://infistar.cc",
      siteType: SITE_TYPES.NEW_API,
    }
  }

  it.each([
    ["manual", false],
    ["checked", false],
    ["exhausted", false],
    ["exhausted", true],
  ] as const)(
    "expires %s in the open Rewards Center editor including its notice (resume %s)",
    async (reason, resume) => {
      const observedAt = Date.parse("2026-12-31T23:59:59+08:00")
      const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
      const props = infistarProps(methodId)
      const evidence = { source: "probe", observedAt } as const
      props.checkIn.methodKnowledge.methods = {
        [methodId]: {
          detection: {
            outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
            evidence,
          },
          status: {
            outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
            availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
            evidence,
            today: reason === "checked" ? "checked" : "not_checked",
            availabilityMessage: {
              messageKey: `autoCheckin:methods.infistar.${reason}`,
            },
          },
        },
      }
      vi.useFakeTimers()
      vi.setSystemTime(observedAt)
      try {
        const state = inspectCheckInMethods({
          config: props.checkIn,
          candidateMethodIds: [methodId],
        })
        props.checkInRedetectionFeedback = createCheckInRedetectionFeedback({
          config: props.checkIn,
          state,
          decision: state.decision,
          saveRequired: true,
          detections: {},
        })
        render(<AccountCheckInSection {...props} />)
        await act(async () => {
          await vi.advanceTimersByTimeAsync(999)
        })
        const hint = enAutoCheckin.methods.infistar[reason]
        expect(screen.getByText(hint)).toBeVisible()
        await act(async () => {
          if (resume) {
            vi.setSystemTime(observedAt + 1000)
            window.dispatchEvent(new Event("focus"))
          } else {
            await vi.advanceTimersByTimeAsync(1)
          }
        })
        expect(screen.queryByText(hint)).toBeNull()
        expect(
          screen.queryByText(
            enAccountDialog.form.checkIn.automatic.pausedBySiteDesc,
          ),
        ).toBeNull()
        expect(
          screen.getByText(
            enAccountDialog.messages.checkInRedetectSaveRequired,
          ),
        ).toBeVisible()
        expect(
          screen.queryByText(enAccountDialog.form.checkIn.status.disabled),
        ).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it.each([
    CHECK_IN_SELECTION_MODES.Automatic,
    CHECK_IN_SELECTION_MODES.Manual,
  ] as const)(
    "clears the %s selection warning only after a newer manual reward read",
    async (mode) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
      const props = infistarProps(methodId)
      const attemptedAt = Date.now() - 1
      props.checkInRedetectionFeedback = null
      props.checkIn.selection = { mode, methodId }
      const display = (observedAt: number) => (
        <AccountCheckInSection
          {...props}
          checkIn={{
            ...props.checkIn,
            methodKnowledge: {
              methods: {
                [methodId]: {
                  detection: {
                    outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
                    evidence: { source: "probe", observedAt: attemptedAt - 1 },
                    lastUnknownAttempt: { reason: "timeout", attemptedAt },
                  },
                  status: {
                    outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
                    availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
                    today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
                    evidence: { source: "probe", observedAt },
                    availabilityMessage: {
                      messageKey:
                        CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual,
                    },
                  },
                },
              },
            },
          }}
        />
      )
      const { rerender } = render(display(attemptedAt))
      expect(
        await screen.findByText(
          /Site support for the selected method is unconfirmed/,
        ),
      ).toBeVisible()
      expect(
        screen.queryByText(enAutoCheckin.methods.infistar.manual),
      ).toBeNull()
      rerender(display(attemptedAt + 1))
      expect(
        screen.getByText(enAutoCheckin.methods.infistar.manual),
      ).toBeVisible()
      expect(screen.queryAllByText(/unconfirmed/i)).toHaveLength(0)
    },
  )

  it("hides a prior manual offer when re-detection itself fails", async () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
    const props = infistarProps(methodId)
    const evidence = { source: "probe", observedAt: Date.now() } as const
    props.checkIn.methodKnowledge.methods = {
      [methodId]: {
        detection: {
          outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
          evidence,
        },
        status: {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
          today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
          evidence,
          availabilityMessage: {
            messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual,
          },
        },
      },
    }
    props.checkInRedetectionFeedback = {
      kind: "failed",
      reason: "operation",
      diagnostic: "Network failure",
    }
    render(<AccountCheckInSection {...props} />)
    expect(await screen.findByRole("alert")).toBeVisible()
    expect(screen.queryByText(enAutoCheckin.methods.infistar.manual)).toBeNull()
  })

  it("drops the automatic Infistar migration notice after manually choosing generic check-in", async () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
    const generic = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    const props = infistarProps(methodId)
    props.checkInRedetectionFeedback = migrationProps(
      generic,
      methodId,
      true,
    ).checkInRedetectionFeedback
    const detection = {
      outcome: "matched",
      evidence: { source: "probe", observedAt: Date.now() },
    } as const
    props.checkIn.methodKnowledge.methods = {
      [generic]: { detection },
      [methodId]: { detection },
    }
    props.checkIn.selection = { mode: "automatic", methodId }
    const { rerender } = render(<AccountCheckInSection {...props} />)
    expect(
      await screen.findByText(/Automatic selection updated .*Infistar/),
    ).toBeVisible()
    rerender(
      <AccountCheckInSection
        {...props}
        checkIn={{
          ...props.checkIn,
          selection: { mode: "manual", methodId: generic },
        }}
      />,
    )
    expect(
      screen.queryByText(/Automatic selection updated .*Infistar/),
    ).toBeNull()
  })

  it("drops the Rewards Center instruction when switching back to generic check-in", async () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
    const generic = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    const props = infistarProps(generic)
    const evidence = { source: "probe", observedAt: Date.now() } as const
    const detection = {
      outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
      evidence,
    } as const
    const status = {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
      evidence,
    } as const
    const availabilityMessage = {
      messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual,
    } as const
    props.checkIn.methodKnowledge.methods = {
      [generic]: { detection, status },
      [methodId]: { detection, status: { ...status, availabilityMessage } },
    }
    props.checkInRedetectionFeedback = {
      kind: "completed",
      decisionOutcome: "resolved",
      selectedMethodDisabled: true,
      disabledMethodId: methodId,
      selectedMethodUnavailableMessage: availabilityMessage,
      saveRequired: true,
      unknownReasons: [],
    }
    render(<AccountCheckInSection {...props} />)
    expect(
      await screen.findByText(enAccountDialog.form.checkIn.status.disabled),
    ).toBeVisible()
    expect(screen.queryByText(enAutoCheckin.methods.infistar.manual)).toBeNull()
  })

  it("explains a disabled JarvisAI account without suggesting the site will enable check-in", async () => {
    const methodId = AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn
    const { checkIn, ...props } = migrationProps(methodId)
    const evidence = {
      source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
      observedAt: 2,
    } as const
    checkIn.methodKnowledge.methods = {
      [methodId]: {
        detection: {
          outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
          evidence,
        },
        status: {
          outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
          evidence,
        },
      },
    }
    render(
      <AccountCheckInSection
        {...props}
        siteUrl="https://jarvisai.to"
        checkInRedetectionFeedback={null}
        checkIn={checkIn}
      />,
    )
    expect(
      await screen.findByText("JarvisAI has disabled this account."),
    ).toBeVisible()
    expect(screen.queryByText(/when the site enables check-in/)).toBeNull()
    expect(
      screen.getByRole("switch", { name: "Enable daily automatic check-in" }),
    ).not.toBeChecked()
  })

  it("explains manual NofxOne check-in and keeps the custom URL available", async () => {
    render(
      <AccountCheckInSection
        {...migrationProps()}
        siteType={SITE_TYPES.NOFXONE}
        siteUrl="https://nofxone.com"
        checkInRedetectionFeedback={null}
        checkIn={createCompatibilityCheckInConfig({
          siteType: SITE_TYPES.NOFXONE,
          supported: false,
          automaticExecutionEnabled: false,
        })}
      />,
    )
    expect(await screen.findByText(/check in manually/i)).toBeVisible()
    expect(
      screen.queryByText("No confirmed built-in check-in method"),
    ).toBeNull()
    expect(screen.queryByText("Request check-in support")).toBeNull()
    expect(
      screen.getByPlaceholderText("https://cdk.example.com/"),
    ).toBeVisible()
  })

  it("withdraws the previous switch confirmation when the user selects another method", async () => {
    const user = userEvent.setup()
    render(<Editor initialProps={migrationProps()} />)

    await user.click(
      await screen.findByRole("button", {
        name: "Switch method to Genius Programmer Relay daily check-in",
      }),
    )
    expect(
      screen.getByText(/Check-in method switched to Genius Programmer Relay/),
    ).toBeVisible()

    await user.click(screen.getByRole("combobox", { name: "Check-in method" }))
    await user.click(
      await screen.findByRole("option", { name: "Denxio daily check-in" }),
    )

    expect(
      screen.getByRole("combobox", { name: "Check-in method" }),
    ).toHaveTextContent("Denxio daily check-in")
    expect(
      screen.queryByText(/Check-in method switched to Genius Programmer Relay/),
    ).not.toBeInTheDocument()
  })

  it("offers the next detected replacement after switching earlier in the same editor", async () => {
    const user = userEvent.setup()
    const first = migrationProps()
    const view = render(<AccountCheckInSection {...first} />)

    await user.click(
      await screen.findByRole("button", {
        name: "Switch method to Genius Programmer Relay daily check-in",
      }),
    )
    expect(first.onCheckInSelectionChange).toHaveBeenCalledOnce()
    const selected = vi.mocked(first.onCheckInSelectionChange).mock.calls[0]![0]
    expect(selected.selection).toEqual({
      mode: "manual",
      methodId: firstReplacement,
    })
    view.rerender(<AccountCheckInSection {...first} checkIn={selected} />)
    expect(
      screen.getByText(/Check-in method switched to Genius Programmer Relay/),
    ).toBeVisible()

    view.rerender(
      <AccountCheckInSection
        {...first}
        checkIn={selected}
        isRedetectingCheckInMethods
        checkInRedetectionFeedback={null}
      />,
    )
    expect(
      screen.queryByText(/Check-in method switched/),
    ).not.toBeInTheDocument()

    const next = migrationProps(firstReplacement, nextReplacement)
    view.rerender(<AccountCheckInSection {...next} />)
    await user.click(
      screen.getByRole("button", {
        name: "Switch method to Denxio daily check-in",
      }),
    )
    expect(next.onCheckInSelectionChange).toHaveBeenCalledOnce()
    const nextSelected = vi.mocked(next.onCheckInSelectionChange).mock
      .calls[0]![0]
    expect(nextSelected.selection).toEqual({
      mode: "manual",
      methodId: nextReplacement,
    })
    view.rerender(<AccountCheckInSection {...next} checkIn={nextSelected} />)
    expect(screen.getByText(/Check-in method switched to Denxio/)).toBeVisible()
    expect(
      screen.queryByText(/Check-in method switched to Genius Programmer Relay/),
    ).not.toBeInTheDocument()
  })

  it("explains an automatic method replacement without offering a manual switch", async () => {
    render(
      <Editor
        initialProps={{
          ...migrationProps(originalMethod, firstReplacement, true),
          continuous: true,
        }}
      />,
    )

    expect(
      await screen.findByText(
        "Automatic selection updated from Sub2API Pro daily check-in to Genius Programmer Relay daily check-in.",
      ),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "Switch method to Genius Programmer Relay daily check-in",
      }),
    ).not.toBeInTheDocument()
  })
})
