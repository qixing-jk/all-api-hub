import userEvent from "@testing-library/user-event"
import { useState, type ComponentProps } from "react"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { AccountCheckInSection } from "~/features/AccountManagement/components/AccountDialog/checkin/AccountCheckInSection"
import enAccountDialog from "~/locales/en/accountDialog.json"
import enAutoCheckin from "~/locales/en/autoCheckin.json"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import type { CheckInMethodId } from "~/types/checkIn"
import { testI18n } from "~~/tests/test-utils/i18n"
import { render, screen } from "~~/tests/test-utils/render"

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
