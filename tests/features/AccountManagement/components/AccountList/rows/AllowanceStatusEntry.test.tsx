import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { FinancialBalanceDisplay } from "~/features/AccountManagement/components/AccountList/rows/FinancialBalanceDisplay"
import {
  accountAllowanceObservation,
  ALLOWANCE_IDENTITY_KINDS,
} from "~/services/accounts/allowances"
import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import { budgetConstraint } from "~/services/amounts/budgets"
import {
  ASSET_KINDS,
  BALANCE_VALIDITY_KINDS,
  BUDGET_LIMIT_STATES,
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
  FINANCIAL_OBSERVATION_REASONS,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import { render, screen, within } from "~~/tests/test-utils/render"

const scope = accountBalanceScope({
  baseUrl: "https://quota.example",
  accountId: "quota",
})
const source = {
  adapter: "fixture",
  operation: "plans",
  contractVersion: "1",
  kind: EVIDENCE_KINDS.Reported,
}
const constraint = () =>
  budgetConstraint({
    scope,
    source,
    observedAt: 100,
    limitState: BUDGET_LIMIT_STATES.Finite,
    limit: "100",
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
  })
const allowances = (budget = constraint()) =>
  accountAllowanceObservation(
    scope,
    [
      {
        source,
        collectionKey: "plans",
        enumeration: FINANCIAL_ENUMERATION.Complete,
        entries: [
          {
            id: "plan",
            identityKind: ALLOWANCE_IDENTITY_KINDS.Upstream,
            collectionKey: "plans",
            validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
            constraint: budget,
          },
        ],
      },
    ],
    200,
  ).allowances

it("opens an explanation for an unreported allowance without refreshing the account", async () => {
  const user = userEvent.setup()
  const refresh = vi.fn()
  render(
    <FinancialBalanceDisplay
      allowances={allowances()}
      disabled={false}
      refreshing={false}
      onRefresh={refresh}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await user.click(
    await screen.findByRole("button", {
      name: /account:financial.allowanceStatus/,
    }),
  )
  const details = screen.getByRole("region", {
    name: "account:financial.details",
  })
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  expect(
    screen.getByRole("button", {
      name: /ui:dialog.collapse.*account:financial.details/,
    }),
  ).toHaveAttribute("aria-expanded", "true")
  expect(details).toHaveTextContent(
    "account:financial.allowanceExplanation.notReported",
  )
  expect(details).not.toHaveTextContent("fixture/plans@1")
  expect(
    within(details).queryByRole("button", { name: /refreshAccount/i }),
  ).not.toBeInTheDocument()
  expect(refresh).not.toHaveBeenCalled()
  await user.click(
    within(details).getByRole("button", { name: "ui:dialog.collapse" }),
  )
  expect(screen.queryByRole("region")).toBeNull()
})

it.each([
  [
    FINANCIAL_OBSERVATION_REASONS.NotRequested,
    OBSERVATION_STATUSES.Unknown,
    "notRead",
  ],
  [
    FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
    OBSERVATION_STATUSES.Unavailable,
    "refreshFailed",
  ],
  [
    FINANCIAL_OBSERVATION_REASONS.IncompleteEnumeration,
    OBSERVATION_STATUSES.Unavailable,
    "incomplete",
  ],
  ["legacy outage", OBSERVATION_STATUSES.Unavailable, "unavailable"],
] as const)(
  "explains a missing amount recorded as %s",
  async (reason, status, message) => {
    const budget = constraint()
    budget.remaining = {
      status,
      reason,
      source,
    }
    render(
      <FinancialBalanceDisplay
        allowances={allowances(budget)}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(
      await screen.findByText(`account:financial.allowanceStatus.${message}`),
    ).toBeVisible()
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: /account:financial.allowanceStatus/,
      }),
    )
    expect(screen.getByRole("region")).toHaveTextContent(
      `account:financial.allowanceExplanation.${message}`,
    )
    expect(screen.getByRole("region")).not.toHaveTextContent("fixture/plans@1")
  },
)

it("retains the last known allowance and explains its failed refresh", async () => {
  const budget = constraint()
  budget.remaining = {
    status: OBSERVATION_STATUSES.Stale,
    reason: FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
    source,
    observedAt: 100,
    value: "9.25",
  }
  render(
    <FinancialBalanceDisplay
      allowances={allowances(budget)}
      summary={<span>Today</span>}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const trigger = await screen.findByRole("button", {
    name: /9.25/,
  })
  expect(trigger).toHaveTextContent("9.25")
  expect(
    screen.queryByText("account:financial.allowance"),
  ).not.toBeInTheDocument()
  expect(trigger).not.toHaveTextContent("account:financial.lastKnown")
  expect(trigger).toHaveAccessibleName(/lastKnown/)
  expect(
    screen.getByRole("button", { name: "account:financial.details" }),
  ).not.toHaveAccessibleDescription("account:financial.attention")
  expect(
    screen.getByRole("img", { name: "account:financial.lastKnown" }),
  ).toBeVisible()
  expect(
    screen.getByRole("button", { name: /lastKnown.*Today/ }),
  ).toHaveTextContent(/·\s*Today/)
  await userEvent.setup().click(trigger)
  expect(screen.getByRole("region")).toHaveTextContent(
    "account:financial.allowanceExplanation.stale",
  )
})

it("uses a neutral explanation for an unrecognized historical reason", async () => {
  const budget = constraint()
  budget.remaining = {
    status: OBSERVATION_STATUSES.Unknown,
    reason: "legacy-provider-state",
    source,
  }
  render(
    <FinancialBalanceDisplay
      allowances={allowances(budget)}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await userEvent
    .setup()
    .click(
      screen.getByRole("button", { name: /account:financial.allowanceStatus/ }),
    )
  const details = screen.getByRole("region")
  expect(details).toHaveTextContent(
    "account:financial.allowanceExplanation.unavailable",
  )
  expect(details).not.toHaveTextContent("fixture/plans@1")
})

it("does not show an invalid observation date for imported inactivity", async () => {
  const budget = constraint()
  budget.enabled = {
    status: OBSERVATION_STATUSES.Stale,
    reason: FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
    value: false,
    observedAt: 8640000000000001,
    source,
  }
  render(
    <FinancialBalanceDisplay
      allowances={allowances(budget)}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "account:financial.details" }))
  const details = screen.getByRole("region")
  expect(details).toHaveTextContent("previouslyInactive")
  expect(details).not.toHaveTextContent("Invalid Date")
})

it("explains a failed read even if the plan inherits its limit", async () => {
  const budget = budgetConstraint({
    scope,
    source,
    observedAt: 100,
    limitState: BUDGET_LIMIT_STATES.Inherited,
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
  })
  budget.remaining = {
    status: OBSERVATION_STATUSES.Unavailable,
    reason: FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
    source,
  }
  render(
    <FinancialBalanceDisplay
      allowances={allowances(budget)}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await userEvent
    .setup()
    .click(
      screen.getByRole("button", { name: /allowanceStatus.refreshFailed/ }),
    )
  expect(screen.getByRole("region")).toHaveTextContent(
    "account:financial.allowanceExplanation.refreshFailed",
  )
})

it("preserves an observed unlimited allowance instead of treating its amount as missing", async () => {
  const budget = budgetConstraint({
    scope,
    source,
    observedAt: 100,
    limitState: BUDGET_LIMIT_STATES.Unlimited,
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
  })
  render(
    <FinancialBalanceDisplay
      allowances={allowances(budget)}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const trigger = await screen.findByRole("button", {
    name: /unlimitedQuota/i,
  })
  const missingStatus = "account:financial.allowanceStatus.notReported"
  expect(trigger).not.toHaveTextContent(missingStatus)
  expect(trigger).not.toHaveAccessibleName(
    expect.stringContaining(missingStatus),
  )
})

it.each([
  FINANCIAL_ENUMERATION.Complete,
  FINANCIAL_ENUMERATION.Partial,
] as const)(
  "keeps a known summary separate from unknown plan amounts with %s enumeration",
  async (enumeration) => {
    const summary = constraint()
    summary.remaining = {
      status: OBSERVATION_STATUSES.Known,
      source,
      observedAt: 100,
      value: "12.5",
    }
    const plan = budgetConstraint({
      scope,
      source,
      observedAt: 100,
      limitState: BUDGET_LIMIT_STATES.Unknown,
      asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    })
    const snapshot = accountAllowanceObservation(
      scope,
      [
        {
          source,
          collectionKey: "plans",
          enumeration,
          entries: [
            {
              id: "summary",
              label: "Summary quota",
              identityKind: ALLOWANCE_IDENTITY_KINDS.SourceSlot,
              collectionKey: "plans",
              validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
              constraint: summary,
            },
            {
              id: "plan",
              label: "Individual plan",
              identityKind: ALLOWANCE_IDENTITY_KINDS.Upstream,
              collectionKey: "plans",
              validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
              constraint: plan,
            },
          ],
        },
      ],
      200,
    ).allowances
    expect(snapshot.coverage).toBe("partial")
    render(
      <FinancialBalanceDisplay
        allowances={snapshot}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const user = userEvent.setup()
    const summaryTrigger = screen.getByRole("button", {
      name: /Summary quota.*12.50/,
    })
    const incompleteStatus = "account:financial.allowanceStatus.incomplete"
    expect(summaryTrigger).toHaveTextContent("12.50")
    if (enumeration === FINANCIAL_ENUMERATION.Complete) {
      expect(summaryTrigger).not.toHaveAccessibleName(
        expect.stringContaining(incompleteStatus),
      )
      expect(summaryTrigger).not.toHaveTextContent(incompleteStatus)
    } else {
      expect(screen.getByText(incompleteStatus)).toBeVisible()
      expect(summaryTrigger).toHaveAccessibleName(
        expect.stringContaining(incompleteStatus),
      )
    }
    await user.click(summaryTrigger)
    const details = screen.getByRole("region")
    const incompleteExplanation =
      "account:financial.allowanceExplanation.partialCoverage"
    if (enumeration === FINANCIAL_ENUMERATION.Complete) {
      expect(details).not.toHaveTextContent(incompleteExplanation)
    } else {
      expect(details).toHaveTextContent(incompleteExplanation)
    }
    expect(
      within(details).getByRole("group", { name: /Individual plan/ }),
    ).toHaveTextContent("account:financial.allowanceExplanation.notReported")
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("region")).toBeNull()
  },
)
