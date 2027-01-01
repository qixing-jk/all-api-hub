import { act } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import { I18nextProvider } from "react-i18next"
import { expect, it, onTestFinished, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { FinancialBalanceDisplay } from "~/features/AccountManagement/components/AccountList/rows/FinancialBalanceDisplay"
import { ObservationWindow } from "~/features/AccountManagement/components/ObservationWindow"
import { buildDevFinancialScenarios } from "~/features/DevPanel/fixtureFinancialScenarios"
import { DEV_SITE_FINANCIAL_STATES } from "~/features/DevPanel/fixtureScenarioKinds"
import { buildDevSiteFinancialScenarios } from "~/features/DevPanel/fixtureSiteBalances"
import enAccount from "~/locales/en/account.json"
import enBalanceHistory from "~/locales/en/balanceHistory.json"
import common from "~/locales/en/common.json"
import keyManagement from "~/locales/en/keyManagement.json"
import {
  accountBalanceScope,
  accountBalanceSnapshot,
  readAccountBalance,
} from "~/services/accounts/balanceSnapshot"
import { acceptBalanceRefresh } from "~/services/accounts/refresh/balanceAcceptance"
import {
  balancePosition,
  balanceSnapshotSchema,
  observeAmount,
} from "~/services/amounts/balance"
import { staleBudgetConstraint } from "~/services/amounts/budgets"
import {
  ASSET_KINDS,
  BALANCE_NATURES,
  BALANCE_RELATIONS,
  BALANCE_ROLES,
  BALANCE_VALIDITY_KINDS,
  BUDGET_LIMIT_STATES,
  BUDGET_WINDOW_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_ENUMERATION,
  FINANCIAL_OBSERVATION_REASONS,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import {
  KIMI_FINANCIAL_SOURCES,
  parseKimiFinancialData,
} from "~/services/apiService/kimiOpenPlatform/balance"
import { fetchAccountData } from "~/services/apiService/nanogpt"
import { NEW_API_FINANCIAL_CONTRACT_VERSIONS } from "~/services/apiService/newApiFamily/financialContractVersions"
import { buildWorkBuddyBalance } from "~/services/apiService/workbuddy/balance"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  buildAccountShareSnapshotPayload,
  generateShareSnapshotCaption,
} from "~/services/sharing/shareSnapshots"
import { AuthTypeEnum } from "~/types"
import { toggleDevUnlocked } from "~/utils/core/devMode"
import { server } from "~~/tests/msw/server"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { expectedPeriodZone } from "~~/tests/test-utils/financialPeriod"
import { createResourceTestI18n, testI18n } from "~~/tests/test-utils/i18n"
import { render, screen, within } from "~~/tests/test-utils/render"

it("labels partial cross-date daily windows by their actual range", () => {
  render(
    <ObservationWindow
      today
      window={{
        start: Date.parse("2026-11-18T12:00:00Z"),
        end: Date.parse("2026-11-19T00:00:00Z"),
        timeZone: "UTC",
      }}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(
    screen.queryByText("account:financial.fullDay"),
  ).not.toBeInTheDocument()
  expect(screen.getByRole("button")).toHaveTextContent("12:00")
})

it("shows the developer request allowance with its native unit", () => {
  const scenario = buildDevSiteFinancialScenarios(
    Date.now(),
    DEV_SITE_FINANCIAL_STATES.Requests,
  )[0]!
  render(
    <FinancialBalanceDisplay
      allowances={scenario.allowances}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(
    screen
      .getAllByRole("button")
      .some((button) => button.textContent?.includes("requests")),
  ).toBe(true)
})

function independentPlans(now: number) {
  const scenario = buildDevFinancialScenarios(now).find(
    (entry) => entry.label === "Independent plans",
  )
  if (!scenario) throw new Error("Independent plans fixture missing")
  return scenario
}

it.each([
  [
    FINANCIAL_OBSERVATION_REASONS.LegacySemantics,
    "Saved by an older version; refresh to confirm this balance.",
  ],
  [
    FINANCIAL_OBSERVATION_REASONS.NotRequested,
    "This balance was not requested in the latest refresh. Refresh the account to update it.",
  ],
  [
    FINANCIAL_OBSERVATION_REASONS.IncompleteEnumeration,
    "The latest response did not provide a usable value for this balance. The earlier value is shown.",
  ],
  [
    FINANCIAL_OBSERVATION_REASONS.RefreshUnavailable,
    "The latest response did not provide a usable value for this balance. The earlier value is shown.",
  ],
  [
    FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
    "The balance refresh failed. The earlier value is shown; try refreshing again.",
  ],
  [
    FINANCIAL_OBSERVATION_REASONS.IdentityChanged,
    "Account details changed; this value belongs to the earlier account. Refresh to confirm.",
  ],
])(
  "explains %s and the actual amount time in keyboard-accessible inline details",
  async (reason, explanation) => {
    const observedAt = Date.parse("2026-11-18T03:55:00Z")
    const scope = accountBalanceScope({ baseUrl: "https://wallet.example" })
    const position = balancePosition({
      id: "wallet",
      scope,
      source: {
        adapter: "fixture",
        operation: "balance",
        contractVersion: "1",
        kind:
          reason === FINANCIAL_OBSERVATION_REASONS.LegacySemantics
            ? EVIDENCE_KINDS.Legacy
            : EVIDENCE_KINDS.Reported,
      },
      observedAt,
      value: "7",
      asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    })
    if (position.amount.status !== OBSERVATION_STATUSES.Known)
      throw new Error("The balance fixture must have a known amount")
    position.amount = {
      ...position.amount,
      status: OBSERVATION_STATUSES.Stale,
      reason,
    }
    const i18n = await createResourceTestI18n({
      en: { account: enAccount, balanceHistory: enBalanceHistory, common },
    })
    const refresh = vi.fn()
    const user = userEvent.setup()
    render(
      <I18nextProvider i18n={i18n}>
        <FinancialBalanceDisplay
          snapshot={accountBalanceSnapshot(
            scope,
            [position],
            Date.now(),
            FINANCIAL_COVERAGE.Partial,
          )}
          disabled={false}
          refreshing={false}
          onRefresh={refresh}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const amount = screen.getByText("$7.00", { exact: true })
    expect(screen.queryByText(explanation)).not.toBeInTheDocument()
    await user.hover(amount)
    expect(screen.queryByRole("tooltip")).toBeNull()
    await user.tab()
    await user.keyboard("{Enter}")
    expect(refresh).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole("button", { name: enAccount.financial.refreshAccount }),
    )
    expect(refresh).toHaveBeenCalledOnce()
    const details = screen.getByRole("region")
    expect(within(details).getByText(explanation)).toBeVisible()
    expect(details.querySelector("time")).toHaveAttribute(
      "datetime",
      new Date(observedAt).toISOString(),
    )
  },
)

it("announces a reset NanoGPT management window without inventing a saved reading", async () => {
  const baseUrl = "https://nano-gpt.com"
  server.use(
    http.get(baseUrl + "/api/management/v1/subscription/usage", () =>
      HttpResponse.json({
        active: true,
        dailyInputTokens: {
          used: null,
          remaining: null,
          resetAt: Date.now() - 60_000,
        },
        weeklyInputTokens: {
          used: 1,
          remaining: 500,
          resetAt: Date.now() + 60_000,
        },
      }),
    ),
  )
  const data = await fetchAccountData({
    baseUrl,
    directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    auth: {
      authType: AuthTypeEnum.AccessToken,
      accessToken: "sk-nano-mgmt-fixture",
    },
    checkIn: buildCheckInConfig(),
  })
  const i18n = await createResourceTestI18n({
    en: {
      account: enAccount,
      balanceHistory: enBalanceHistory,
      common,
      keyManagement,
    },
  })
  const { container } = render(
    <I18nextProvider i18n={i18n}>
      <FinancialBalanceDisplay
        snapshot={data.balance}
        allowances={data.allowances}
        disabled={false}
        refreshing={false}
        onRefresh={vi.fn()}
      />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const primary = screen.getByRole("button", {
    name: /Remaining allowance.*Daily.*Reset/,
  })
  expect(primary).toHaveAccessibleName(
    "Remaining allowance · Daily · Reset · Not reported",
  )
  expect(primary).toHaveTextContent("Reset · Not reported")
  expect(primary).toHaveAttribute("title", "Reset · Not reported")
  expect(container).not.toHaveTextContent(/Last known value|Saved/)
  expect(screen.queryByRole("img", { name: "Last known value" })).toBeNull()
  expect(screen.queryByRole("time")).toBeNull()
  await userEvent.setup().click(primary)
  const daily = screen.getByRole("group", {
    name: "Remaining allowance · Daily",
  })
  expect(daily).toHaveTextContent("Reset")
  expect(daily).toHaveTextContent(
    enAccount.financial.allowanceExplanation.notReported,
  )
  expect(daily).not.toHaveTextContent(/Last known value|Saved/)
})

it("keeps a native EUR balance and its own timestamp without a fictitious USD approximation", async () => {
  const now = Date.now()
  const scope = accountBalanceScope({ baseUrl: "https://wallet.example" })
  const position = balancePosition({
    id: "wallet",
    scope,
    source: {
      adapter: "fixture",
      operation: "balance",
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
    },
    observedAt: now - 30000,
    value: "7",
    asset: { kind: ASSET_KINDS.Currency, code: "EUR" },
  })
  render(
    <FinancialBalanceDisplay
      snapshot={accountBalanceSnapshot(
        scope,
        [position],
        now,
        FINANCIAL_COVERAGE.Complete,
      )}
      syncedAt={now}
      currencyType={CURRENCIES.USD}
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
  expect(details).toHaveTextContent(/EUR\s+7/)
  expect(details).not.toHaveTextContent("≈")
  expect(
    details.querySelector(
      'time[datetime="' + new Date(now - 30000).toISOString() + '"]',
    ),
  ).not.toBeNull()
})

it("uses one live compact age for stale balance and plan while retaining both observation times", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const now = Date.parse("2026-11-18T04:00:00Z")
  vi.setSystemTime(now)
  const hour = 3_600_000
  const scenario = buildDevSiteFinancialScenarios(
    now - 2 * hour,
    DEV_SITE_FINANCIAL_STATES.Stale,
  ).find((entry) => entry.siteType === SITE_TYPES.NANOGPT)!
  const remaining = scenario.allowances!.entries[0]!.constraint.remaining
  if (remaining.status !== OBSERVATION_STATUSES.Stale)
    throw new Error("Expected a retained plan")
  remaining.observedAt = now - 2 * hour
  const i18n = await createResourceTestI18n({
    en: {
      account: enAccount,
      balanceHistory: enBalanceHistory,
      common,
      keyManagement,
    },
  })
  render(
    <I18nextProvider i18n={i18n}>
      <FinancialBalanceDisplay
        snapshot={scenario.balance}
        allowances={scenario.allowances}
        syncedAt={remaining.observedAt + 30_000}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const summary = screen.getByRole("button", { name: /8 Input Token/ })
  expect(summary).toHaveTextContent(/3h ago.*Plan 8 Input Token.*\+3/)
  expect(summary).not.toHaveTextContent(/Last known|Saved/)
  expect(
    within(summary).getByRole("img", { name: "Last known value" }),
  ).toBeVisible()
  const time = within(summary).getByRole("time")
  const observed = new Date(now - 3 * hour)
  expect(time).toHaveAttribute("datetime", observed.toISOString())
  expect(time.title).toContain(observed.toLocaleString("en"))
  expect(within(summary).getByText(/Plan 8 Input Token/).title).toContain(
    new Date(remaining.observedAt).toLocaleString("en"),
  )
  expect(
    screen.getByRole("button", { name: /42\.75.*Last known/ }).title,
  ).toContain(observed.toLocaleString("en"))
  expect(
    screen.getByRole("button", { name: enAccount.financial.details }),
  ).not.toHaveAccessibleDescription()
  act(() => vi.advanceTimersByTime(hour))
  expect(time).toHaveTextContent("4h ago")
  await userEvent.setup().click(summary)
  const details = screen.getByRole("region")
  for (const date of [observed, new Date(remaining.observedAt)]) {
    expect(
      details.querySelector('time[datetime="' + date.toISOString() + '"]'),
    ).toHaveAttribute("title", date.toLocaleString("en"))
  }
})

it.each([
  [59_999, "59s ago"],
  [60_000, "1m ago"],
  [3_599_999, "59m ago"],
  [3_600_000, "1h ago"],
  [86_399_999, "23h ago"],
  [86_400_000, "1d ago"],
] as const)("formats a saved balance aged %i ms as %s", (age, expected) => {
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const now = Date.parse("2026-11-18T04:00:00Z")
  vi.setSystemTime(now)
  const scenario = buildDevSiteFinancialScenarios(
    now,
    DEV_SITE_FINANCIAL_STATES.Stale,
  ).find((entry) => entry.siteType === SITE_TYPES.NANOGPT)!
  const amount = scenario.balance.positions[0]!.amount
  if (amount.status !== OBSERVATION_STATUSES.Stale)
    throw new Error("Expected a retained balance")
  amount.observedAt = now - age
  render(
    <FinancialBalanceDisplay
      snapshot={scenario.balance}
      disabled={false}
      refreshing={false}
      onRefresh={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(screen.getByRole("time")).toHaveTextContent(expected)
})

it("keeps a reset balance and a stale plan separate when their ages match", () => {
  const now = Date.now()
  const scenario = buildDevSiteFinancialScenarios(
    now,
    DEV_SITE_FINANCIAL_STATES.Stale,
  ).find((entry) => entry.siteType === SITE_TYPES.NANOGPT)!
  scenario.balance.positions[0]!.window = {
    start: now - 86_400_000,
    end: now - 1,
    resetsAt: now - 1,
    timeZone: "UTC",
  }
  render(
    <FinancialBalanceDisplay
      snapshot={scenario.balance}
      allowances={scenario.allowances}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const summary = screen.getByRole("button", { name: /8 Input Token/ })
  expect(within(summary).getAllByRole("time")).toHaveLength(2)
  expect(summary).toHaveTextContent(
    /balanceHistory:native.reset.*8 Input Token/,
  )
  expect(
    screen.getByRole("button", { name: "account:financial.details" }),
  ).not.toHaveAccessibleDescription()
})

it.each(["partial", "failed"] as const)(
  "keeps a %s plan read visible beside the retained balance",
  (kind) => {
    const scenario = buildDevSiteFinancialScenarios(
      Date.now(),
      DEV_SITE_FINANCIAL_STATES.Stale,
    ).find((entry) => entry.siteType === SITE_TYPES.NANOGPT)!
    const allowances = scenario.allowances!
    const constraint = allowances.entries[0]!.constraint
    if (kind === "partial")
      allowances.enumeration = FINANCIAL_ENUMERATION.Partial
    else
      constraint.remaining = {
        source: constraint.remaining.source,
        status: OBSERVATION_STATUSES.Unavailable,
        reason: FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
      }
    render(
      <FinancialBalanceDisplay
        snapshot={scenario.balance}
        allowances={allowances}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(
      screen.getByRole("img", { name: "account:financial.lastKnown" }),
    ).toBeVisible()
    expect(
      screen.getByText(
        kind === "partial"
          ? "account:financial.allowanceStatus.incomplete"
          : "account:financial.allowanceStatus.refreshFailed",
      ),
    ).toHaveClass("text-warning-text")
    expect(
      screen.getByRole("button", { name: "account:financial.details" }),
    ).toHaveAccessibleDescription(/account:financial.attention/)
  },
)

it("keeps a reset visible without a history marker for an unavailable wallet", async () => {
  const now = Date.now()
  const scope = accountBalanceScope({ baseUrl: "https://wallet.example" })
  const position = balancePosition({
    id: "wallet",
    scope,
    value: undefined,
    observedAt: now,
    source: {
      adapter: "fixture",
      operation: "wallet",
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
    },
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    window: {
      start: now - 60_000,
      end: now - 1000,
      resetsAt: now - 1000,
      timeZone: "UTC",
    },
  })
  const { container } = render(
    <FinancialBalanceDisplay
      snapshot={accountBalanceSnapshot(
        scope,
        [position],
        now,
        FINANCIAL_COVERAGE.Partial,
      )}
      disabled={false}
      refreshing={false}
      onRefresh={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const button = screen.getByRole("button", {
    name: /financial.unavailable.*native.reset/,
  })
  expect(button).not.toHaveAccessibleName(/lastKnown/)
  expect(container).toHaveTextContent("balanceHistory:native.reset")
  expect(container).not.toHaveTextContent("account:financial.saved")
  await userEvent.setup().click(button)
  expect(screen.getByRole("region")).not.toHaveTextContent(
    "account:financial.lastKnown",
  )
})

it("keeps a readable stale balance when its saved observation time is outside the Date range", async () => {
  const scope = accountBalanceScope({ baseUrl: "https://wallet.example" })
  const position = balancePosition({
    id: "wallet",
    scope,
    source: {
      adapter: "fixture",
      operation: "balance",
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
    },
    observedAt: 1e20,
    value: "7",
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
  })
  if (position.amount.status !== OBSERVATION_STATUSES.Known)
    throw new Error("The balance fixture must have a known amount")
  position.amount = {
    ...position.amount,
    status: OBSERVATION_STATUSES.Stale,
    reason: FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
  }
  const user = userEvent.setup()
  render(
    <FinancialBalanceDisplay
      snapshot={accountBalanceSnapshot(
        scope,
        [position],
        Date.now(),
        FINANCIAL_COVERAGE.Partial,
      )}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(screen.getByText("account:financial.saved")).toBeVisible()
  expect(screen.queryByRole("time")).toBeNull()
  await user.click(screen.getByText("$7.00", { exact: true }))
  expect(screen.getByRole("region")).toHaveTextContent("USD 7")
  expect(screen.getByRole("region").querySelector("dl time")).toBeNull()
})

it("shows the complete known zero balance in keyboard-accessible details", async () => {
  const scenario = buildDevSiteFinancialScenarios(Date.now(), "zero").find(
    (entry) => entry.siteType === SITE_TYPES.NEW_API,
  )!
  render(
    <FinancialBalanceDisplay
      snapshot={scenario.balance}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const user = userEvent.setup()
  const amount = await screen.findByText("$0.00", { exact: true })
  await user.hover(amount)
  expect(screen.queryByRole("tooltip")).toBeNull()
  await user.tab()
  await user.keyboard("{Enter}")
  expect(screen.getByRole("region")).toHaveTextContent("USD 0")
})

it.each([
  { value: "0", summary: "$0.00", inactive: false },
  { value: "0.000001", summary: "<$0.01", inactive: true },
  {
    value: "0.000001",
    summary: "<$0.01",
    inactive: true,
    cachedInactive: true,
  },
  {
    value: "9.25",
    summary: "$9.25",
    inactive: true,
    cachedInactive: true,
    cachedAmount: true,
  },
  {
    value: "8.25",
    summary: "$8.25",
    inactive: true,
    cachedInactive: true,
    cachedAmount: true,
    expired: true,
  },
  {
    value: "7.25",
    summary: "$7.25",
    inactive: true,
    cachedAmount: true,
  },
])(
  "distinguishes SharedChat allowance $summary freshness from cached inactivity ($cachedInactive)",
  async ({
    value,
    summary,
    inactive,
    cachedInactive,
    cachedAmount,
    expired,
  }) => {
    const now = Date.now()
    const scenario = buildDevSiteFinancialScenarios(now).find(
      (entry) => entry.siteType === SITE_TYPES.SHAREDCHAT,
    )!
    const allowances = structuredClone(scenario.allowances!)
    const entry = allowances.entries[0]!
    entry.constraint.remaining = {
      ...entry.constraint.remaining,
      status: OBSERVATION_STATUSES.Known,
      observedAt: cachedAmount ? now - 60_000 : now,
      value,
    }
    entry.constraint.enabled = {
      ...entry.constraint.enabled,
      status: OBSERVATION_STATUSES.Known,
      observedAt: cachedInactive ? now - 60_000 : now,
      value: !inactive,
    }
    if (expired)
      entry.validity = { kind: BALANCE_VALIDITY_KINDS.Expires, at: now - 1 }
    const currentEnabled = entry.constraint.enabled
    const cached = staleBudgetConstraint(
      entry.constraint,
      FINANCIAL_OBSERVATION_REASONS.NotReported,
    )
    if (cachedAmount) entry.constraint = cached
    entry.constraint.enabled = cachedInactive ? cached.enabled : currentEnabled
    const i18n = await createResourceTestI18n({
      en: {
        account: enAccount,
        balanceHistory: enBalanceHistory,
        common,
        keyManagement,
      },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <FinancialBalanceDisplay
          allowances={{ ...allowances, entries: [entry] }}
          disabled={false}
          refreshing={false}
          onRefresh={() => {}}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const button = await screen.findByRole("button", {
      name: new RegExp(summary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    })
    const { lastKnown, allowanceExplanation } = enAccount.financial
    const currentInactive = enAccount.stats.subscriptionState.inactive
    const inactiveLabel = cachedInactive
      ? `Previously inactive (${new Date(now - 60_000).toLocaleString(i18n.language)})`
      : currentInactive
    expect(button).toHaveTextContent(summary)
    if (inactive)
      expect(button).toHaveAccessibleName(
        expect.stringContaining(inactiveLabel),
      )
    if (expired)
      expect(
        screen.getByText(enBalanceHistory.native.expired, { exact: false }),
      ).toBeVisible()
    if (cachedInactive || cachedAmount) {
      expect(button).not.toHaveTextContent(inactiveLabel)
      if (cachedInactive)
        expect(screen.getByText("Prev. inactive")).toHaveAttribute(
          "title",
          inactiveLabel,
        )
      else expect(screen.getByText(inactiveLabel)).toBeVisible()
    }
    expect(screen.queryByText(lastKnown, { exact: false })).toBeNull()
    if (cachedAmount)
      expect(button).toHaveAccessibleName(expect.stringContaining(lastKnown))
    if (cachedAmount && !expired)
      expect(screen.getByRole("img", { name: lastKnown })).toBeVisible()
    await userEvent.setup().click(button)
    const details = screen.getByRole("region")
    expect(
      within(details).getByText(
        `USD ${value === "0" ? "0.00" : value}${cachedAmount ? " (Stale)" : ""}`,
      ),
    ).toBeVisible()
    if (inactive) expect(details).toHaveTextContent(inactiveLabel)
    if (cachedInactive) {
      expect(button).not.toHaveTextContent(currentInactive)
      expect(details).not.toHaveTextContent(currentInactive)
    }
    if (cachedAmount)
      expect(details).toHaveTextContent(allowanceExplanation.stale)
    else expect(details).not.toHaveTextContent(allowanceExplanation.stale)
  },
)

it.each(["known first", "unreported first", "all unreported"])(
  "offers FoxCode refresh for a wallet-free plan list only when useful (%s)",
  async (order) => {
    const scenario = buildDevSiteFinancialScenarios(Date.now()).find(
      (entry) => entry.siteType === SITE_TYPES.FOXCODE,
    )!
    const entries = structuredClone(scenario.allowances!.entries.slice(0, 2))
    for (const [index, entry] of entries.entries()) {
      if (index === 0 && order !== "all unreported") continue
      entry.constraint.remaining = {
        status: OBSERVATION_STATUSES.Unknown,
        reason: FINANCIAL_OBSERVATION_REASONS.NotReported,
        source: entry.constraint.remaining.source,
      }
    }
    if (order === "unreported first") entries.reverse()
    const refresh = vi.fn()
    const visit = vi.fn()
    const user = userEvent.setup()
    render(
      <FinancialBalanceDisplay
        allowances={{ ...scenario.allowances!, entries }}
        disabled={false}
        refreshing={false}
        onRefresh={refresh}
        onVisit={visit}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.click(
      screen.getByRole("button", { name: "account:financial.details" }),
    )
    const details = within(screen.getByRole("region"))
    await user.click(
      details.getByRole("button", { name: "account:actions.openSite" }),
    )
    expect(visit).toHaveBeenCalledOnce()
    expect(refresh).not.toHaveBeenCalled()
    const retry = { name: "account:financial.refreshAccount" }
    if (order === "all unreported") {
      expect(details.queryByRole("button", retry)).toBeNull()
    } else {
      expect(details.getByText("USD 8.00")).toBeVisible()
      await user.click(details.getByRole("button", retry))
      expect(refresh).toHaveBeenCalledOnce()
    }
  },
)

it("abbreviates a large wallet while preserving its exact value and original refresh action", async () => {
  const scenario = buildDevSiteFinancialScenarios(Date.now()).find(
    (entry) => entry.siteType === SITE_TYPES.NEW_API,
  )!
  const snapshot = structuredClone(scenario.balance)
  snapshot.positions[0]!.amount = {
    ...snapshot.positions[0]!.amount,
    status: OBSERVATION_STATUSES.Known,
    value: "1234567.891",
    observedAt: Date.now(),
  }
  const onRefresh = vi.fn()
  render(
    <FinancialBalanceDisplay
      snapshot={snapshot}
      disabled={false}
      refreshing={false}
      onRefresh={onRefresh}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const summary = await screen.findByText("$1.23M", { exact: true })
  const user = userEvent.setup()
  await user.click(summary)
  expect(onRefresh).not.toHaveBeenCalled()
  await user.click(
    screen.getByRole("button", { name: "account:financial.refreshAccount" }),
  )
  expect(onRefresh).toHaveBeenCalledOnce()
  expect(screen.getByRole("region")).toHaveTextContent("1,234,567.891")
})

it("retains keyboard focus when a refreshed balance stops needing abbreviation", async () => {
  const scenario = buildDevSiteFinancialScenarios(Date.now()).find(
    (entry) => entry.siteType === SITE_TYPES.NEW_API,
  )!
  const snapshot = structuredClone(scenario.balance)
  snapshot.positions[0]!.amount = {
    ...snapshot.positions[0]!.amount,
    status: OBSERVATION_STATUSES.Known,
    observedAt: Date.now(),
    value: "1234567.891",
  }
  const props = { disabled: false, refreshing: false, onRefresh: () => {} }
  const view = render(
    <FinancialBalanceDisplay {...props} snapshot={snapshot} />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await userEvent.setup().tab()
  expect(screen.getByRole("button", { name: /\$1\.23M/ })).toHaveFocus()
  const refreshed = structuredClone(snapshot)
  refreshed.positions[0]!.amount = {
    ...refreshed.positions[0]!.amount,
    status: OBSERVATION_STATUSES.Known,
    observedAt: Date.now(),
    value: "20",
  }
  view.rerender(<FinancialBalanceDisplay {...props} snapshot={refreshed} />)
  expect(await screen.findByText("$20.00", { exact: true })).toBeVisible()
  expect(screen.getByRole("button", { name: /\$20\.00/ })).toHaveFocus()
})

it.each(["expired", "reset"] as const)(
  "retains %s allowance warnings in inline details",
  async (state) => {
    const now = Date.now()
    const scenario = independentPlans(now)
    const allowances = structuredClone(scenario.allowances!)
    const entry = allowances.entries[0]!
    entry.constraint.remaining = {
      ...entry.constraint.remaining,
      status: OBSERVATION_STATUSES.Known,
      observedAt: now,
      value: "1234567.891",
    }
    if (state === "expired")
      entry.validity = { kind: BALANCE_VALIDITY_KINDS.Expires, at: now - 1000 }
    else
      entry.constraint.window = {
        kind: BUDGET_WINDOW_KINDS.Periodic,
        period: "day",
        resetsAt: now - 1000,
      }
    const i18n = await createResourceTestI18n({
      en: { account: enAccount, balanceHistory: enBalanceHistory, common },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <FinancialBalanceDisplay
          allowances={{ ...allowances, entries: [entry] }}
          disabled={false}
          refreshing={false}
          onRefresh={() => {}}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await userEvent.setup().click(
      await screen.findByRole("button", {
        name: /Daily plan.*(?:\$|¥|unlimitedQuota)/,
      }),
    )
    const hint = await screen.findByRole("region")
    expect(hint).toHaveTextContent("1,234,567.891")
    expect(hint).toHaveTextContent(
      state === "expired"
        ? enBalanceHistory.native.expired
        : enBalanceHistory.native.reset,
    )
  },
)

it("expands the normal M Token display scale without requiring a long integer", async () => {
  const scenario = buildDevSiteFinancialScenarios(Date.now()).find(
    (entry) => entry.siteType === SITE_TYPES.EMRANK,
  )!
  render(
    <FinancialBalanceDisplay
      snapshot={scenario.balance}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await userEvent
    .setup()
    .click(await screen.findByText("2.5 M Token", { exact: true }))
  expect(screen.getByRole("region")).toHaveTextContent("2,500,000 Token")
})

it.each([false, true])(
  "keeps balance classification in diagnostics with developer mode %s",
  async (devUnlocked) => {
    window.localStorage.removeItem("aah_dev_features_unlocked")
    if (devUnlocked) toggleDevUnlocked()
    onTestFinished(() => {
      window.localStorage.removeItem("aah_dev_features_unlocked")
    })
    const now = Date.now()
    const i18n = await createResourceTestI18n({
      en: { account: enAccount, balanceHistory: enBalanceHistory },
    })
    const scope = accountBalanceScope({
      baseUrl: "https://platform.kimi.com",
      accountId: "kimi-details",
      auth: { authType: "access_token" },
    })
    const data = parseKimiFinancialData(
      { code: 0, data: { cur: -200000, voucher_cur: 1000000 } },
      scope,
      CURRENCIES.CNY,
      KIMI_FINANCIAL_SOURCES.Console,
      now - 4 * 60 * 60 * 1000,
    )
    const snapshot = {
      ...data.balance,
      positions: data.balance.positions.map((position) => ({
        ...position,
        amount:
          position.amount.status === OBSERVATION_STATUSES.Known
            ? {
                ...position.amount,
                status: OBSERVATION_STATUSES.Stale,
                reason: "request-failed",
              }
            : position.amount,
      })),
    }
    const user = userEvent.setup()
    render(
      <I18nextProvider i18n={i18n}>
        <FinancialBalanceDisplay
          snapshot={snapshot}
          disabled={false}
          refreshing={false}
          onRefresh={() => {}}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.click(
      await screen.findByRole("button", {
        name: i18n.t("account:financial.details"),
      }),
    )
    const dialog = within(screen.getByRole("region"))
    expect(dialog.getByText("CNY 8.00")).toBeVisible()
    expect(dialog.getByText("-CNY 2.00")).toBeVisible()
    expect(dialog.getByText("CNY 10.00")).toBeVisible()
    expect(
      dialog.getAllByText(i18n.t("account:financial.lastKnown"))[0],
    ).toBeVisible()
    if (devUnlocked) {
      expect(
        dialog.getByText(i18n.t("account:financial.mixedNature"), {
          exact: false,
        }),
      ).not.toBeVisible()
      for (const label of dialog.getAllByText(
        i18n.t("account:financial.technicalDetails"),
      )) {
        await user.click(label)
      }
      expect(
        dialog.getByText(i18n.t("account:financial.mixedNature"), {
          exact: false,
        }),
      ).toBeVisible()
      expect(
        dialog.getAllByText(i18n.t("account:financial.component"), {
          exact: false,
        })[0],
      ).toBeVisible()
    } else {
      expect(
        dialog.queryByText(i18n.t("account:financial.mixedNature")),
      ).not.toBeInTheDocument()
      expect(
        dialog.queryByText(i18n.t("account:financial.component")),
      ).not.toBeInTheDocument()
      expect(
        dialog.queryByText(i18n.t("account:financial.technicalDetails")),
      ).not.toBeInTheDocument()
    }
  },
)

it.each([0, 100000])(
  "shows a known Kimi component when its full available total is missing: %s",
  async (cur) => {
    const scope = accountBalanceScope({
      baseUrl: "https://platform.moonshot.ai",
      accountId: "partial-kimi",
    })
    const data = parseKimiFinancialData(
      { code: 0, data: { cur } },
      scope,
      CURRENCIES.USD,
      KIMI_FINANCIAL_SOURCES.Console,
    )
    const i18n = await createResourceTestI18n({ en: { account: enAccount } })
    const onRefresh = vi.fn()
    const user = userEvent.setup()
    render(
      <I18nextProvider i18n={i18n}>
        <FinancialBalanceDisplay
          snapshot={data.balance}
          disabled={false}
          refreshing={false}
          onRefresh={onRefresh}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const amount = cur === 0 ? "$0.00" : "$1.00"
    const row = await screen.findByRole("button", {
      name: new RegExp(amount.replace(/[$.]/g, "\\$&")),
    })
    expect(row).toHaveAccessibleName(
      expect.stringContaining(i18n.t("account:financial.ledger")),
    )
    await user.click(row)
    expect(onRefresh).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole("button", {
        name: i18n.t("account:financial.refreshAccount"),
      }),
    )
    expect(onRefresh).toHaveBeenCalledOnce()
    expect(screen.getByRole("region")).toHaveTextContent(
      i18n.t("account:financial.unavailable"),
    )
  },
)

it("names a granted credit component when the full wallet total is missing", async () => {
  const scope = accountBalanceScope({
    baseUrl: "https://freemodel.dev",
    accountId: "partial-credit",
  })
  const source = {
    adapter: "freemodel",
    operation: "/api/billing",
    contractVersion: "credit-cents/v1",
    kind: EVIDENCE_KINDS.Reported,
  }
  const available = balancePosition({
    id: "available",
    scope,
    source,
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    value: undefined,
    observedAt: Date.now(),
  })
  const granted = balancePosition({
    id: "signup-credit",
    scope,
    source,
    asset: available.asset,
    value: "0.50",
    funding: "granted",
    parentId: available.id,
    relation: BALANCE_RELATIONS.Component,
    observedAt: Date.now(),
  })
  const i18n = await createResourceTestI18n({ en: { account: enAccount } })
  render(
    <I18nextProvider i18n={i18n}>
      <FinancialBalanceDisplay
        snapshot={accountBalanceSnapshot(
          scope,
          [available, granted],
          Date.now(),
          FINANCIAL_COVERAGE.Partial,
        )}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const row = await screen.findByRole("button", { name: /\$0\.50/ })
  expect(row).toHaveAccessibleName(
    expect.stringContaining(i18n.t("account:financial.granted")),
  )
})

it("shows the newly refreshed Kimi component before its retained stale total", async () => {
  const scope = accountBalanceScope({
    baseUrl: "https://platform.moonshot.ai",
    accountId: "partial-refresh",
  })
  const previous = parseKimiFinancialData(
    { code: 0, data: { cur: 200000, voucher_cur: 1000000 } },
    scope,
    CURRENCIES.USD,
    KIMI_FINANCIAL_SOURCES.Console,
    Date.now() - 1000,
  )
  const incoming = parseKimiFinancialData(
    { code: 0, data: { cur: 100000 } },
    scope,
    CURRENCIES.USD,
    KIMI_FINANCIAL_SOURCES.Console,
  )
  const accepted = acceptBalanceRefresh(
    previous.balance,
    incoming.balanceRefreshParts,
    scope.subject,
    Date.now(),
  )
  const i18n = await createResourceTestI18n({ en: { account: enAccount } })
  const user = userEvent.setup()
  render(
    <I18nextProvider i18n={i18n}>
      <FinancialBalanceDisplay
        snapshot={accepted}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(
    await screen.findByRole("button", { name: /\$1\.00/ }),
  ).toHaveAccessibleName(
    expect.stringContaining(i18n.t("account:financial.ledger")),
  )
  await user.click(
    screen.getByRole("button", {
      name: i18n.t("account:financial.details"),
    }),
  )
  const details = screen.getByRole("region")
  expect(details).toHaveTextContent(/USD\s*12/)
  expect(details).toHaveTextContent(i18n.t("account:financial.lastKnown"))
})

it.each(["expired", "reset"] as const)(
  "marks an %s allowance independently of its last reported amount",
  async (state) => {
    const now = Date.now()
    const scenario = independentPlans(now)
    const entry = scenario.allowances!.entries[0]!
    const onRefresh = vi.fn()
    const i18n = await createResourceTestI18n({
      en: { account: enAccount, balanceHistory: enBalanceHistory, common },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <FinancialBalanceDisplay
          allowances={{
            ...scenario.allowances!,
            entries: [
              {
                ...entry,
                validity:
                  state === "expired"
                    ? { kind: BALANCE_VALIDITY_KINDS.Expires, at: now - 1000 }
                    : entry.validity,
                constraint: {
                  ...entry.constraint,
                  window:
                    state === "reset"
                      ? {
                          kind: BUDGET_WINDOW_KINDS.Periodic,
                          period: "day",
                          resetsAt: now - 1000,
                        }
                      : entry.constraint.window,
                },
              },
            ],
          }}
          disabled={false}
          refreshing={false}
          onRefresh={onRefresh}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const row = await screen.findByRole("button", {
      name: /Daily plan.*(?:\$|¥|unlimitedQuota)/,
    })
    expect(row).toHaveTextContent("$8.00")
    expect(
      screen.getByText(
        state === "expired"
          ? enBalanceHistory.native.expired
          : enBalanceHistory.native.reset,
        { exact: false },
      ),
    ).toBeVisible()
    await userEvent.setup().click(row)
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: enAccount.financial.refreshAccount,
      }),
    )
    expect(onRefresh).toHaveBeenCalledOnce()
  },
)

it.each([
  {
    asset: CURRENCIES.USD,
    value: "8.123456",
    currency: CURRENCIES.USD,
    expected: "$8.12",
  },
  {
    asset: CURRENCIES.USD,
    value: "8",
    currency: CURRENCIES.CNY,
    expected: "¥57.60",
  },
  {
    asset: CURRENCIES.CNY,
    value: "8",
    currency: CURRENCIES.USD,
    expected: "$1.11",
  },
  { asset: CURRENCIES.CNY, value: "8", currency: undefined, expected: "¥8.00" },
  { asset: CURRENCIES.USD, value: "8", currency: undefined, expected: "$8.00" },
  {
    asset: CURRENCIES.USD,
    value: "0",
    currency: CURRENCIES.USD,
    expected: "$0.00",
  },
] as const)(
  "formats a $asset allowance as $expected in the $currency view while preserving native details",
  async ({ asset, value, currency, expected }) => {
    const i18n = await createResourceTestI18n({
      en: { account: enAccount, common },
    })
    const scenario = independentPlans(Date.now())
    const entry = scenario.allowances!.entries[0]!
    render(
      <I18nextProvider i18n={i18n}>
        <FinancialBalanceDisplay
          allowances={{
            ...scenario.allowances!,
            entries: [
              {
                ...entry,
                constraint: {
                  ...entry.constraint,
                  asset: { kind: ASSET_KINDS.Currency, code: asset },
                  remaining: observeAmount(
                    value,
                    entry.constraint.remaining.source,
                    Date.now(),
                  ),
                },
              },
            ],
          }}
          currencyType={currency}
          exchangeRate={7.2}
          disabled={false}
          refreshing={false}
          onRefresh={() => {}}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const row = await screen.findByRole("button", {
      name: /Daily plan.*(?:\$|¥|unlimitedQuota)/,
    })
    expect(row).toHaveTextContent(expected)
    expect(row).not.toHaveTextContent(asset)
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Balance details" }))
    const details = screen.getByRole("region", { name: "Balance details" })
    expect(details).toHaveTextContent(asset)
    if (value === "8.123456") expect(details).toHaveTextContent("8.123456")
    if (asset === CURRENCIES.USD && currency === CURRENCIES.CNY)
      expect(within(details).getByText(/^USD\s*8(?:\.00)?$/)).toBeVisible()
  },
)

it.each([SITE_TYPES.NEW_API, SITE_TYPES.NANOGPT, SITE_TYPES.FREEMODEL])(
  "keeps %s account balances compact without repeating generic labels or inline plan descriptions",
  async (siteType) => {
    const scenario = buildDevSiteFinancialScenarios(Date.now(), "stale").find(
      (entry) => entry.siteType === siteType,
    )!
    render(
      <FinancialBalanceDisplay
        snapshot={scenario.balance}
        allowances={scenario.allowances}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const amount = await screen.findByRole("button", {
      name: /10.00|42.75|17.34/,
    })
    expect(
      within(amount).queryByText(testI18n.t("account:financial.available")),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /5 hours|Daily plan/ }),
    ).not.toBeInTheDocument()
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: testI18n.t("account:financial.details"),
      }),
    )
    expect(screen.getByRole("region")).toHaveTextContent(
      testI18n.t("account:financial.available"),
    )
    if (siteType === SITE_TYPES.FREEMODEL)
      expect(screen.getByRole("region")).toHaveTextContent("freemodel")
  },
)

it.each([BUDGET_LIMIT_STATES.Finite, BUDGET_LIMIT_STATES.Unlimited])(
  "separates a stale %s allowance's value from its accessible status indicator",
  async (limitState) => {
    const scenario = independentPlans(Date.now())
    const entry = scenario.allowances!.entries[0]!
    const constraint = staleBudgetConstraint(
      { ...entry.constraint, limitState },
      FINANCIAL_OBSERVATION_REASONS.RefreshUnavailable,
    )
    render(
      <FinancialBalanceDisplay
        snapshot={scenario.balance}
        allowances={{
          ...scenario.allowances!,
          entries: [{ ...entry, constraint }],
        }}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const row = await screen.findByRole("button", {
      name: /Daily plan.*(?:\$|¥|unlimitedQuota)/,
    })
    expect(row).not.toHaveTextContent(testI18n.t("account:financial.lastKnown"))
    expect(
      screen.getByRole("img", {
        name: testI18n.t("account:financial.lastKnown"),
      }),
    ).toBeVisible()
    expect(row).not.toHaveTextContent("(keyManagement:financial.stale)")
    expect(row).toHaveTextContent(
      limitState === BUDGET_LIMIT_STATES.Unlimited
        ? "keyManagement:dialog.unlimitedQuota"
        : "$8.00",
    )
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: testI18n.t("account:financial.details"),
      }),
    )
    expect(screen.getByRole("region")).toHaveTextContent(
      "keyManagement:financial.stale",
    )
  },
)

it.each(["wallet", "source"] as const)(
  "does not promote a nested amount because another %s has a ledger with the same local parent ID",
  async (identity) => {
    const user = userEvent.setup()
    const now = Date.now()
    const scope = accountBalanceScope({
      baseUrl: "https://funds.example",
      accountId: "funds",
    })
    const source = {
      adapter: "fixture",
      operation: "wallet",
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
    }
    const parent = balancePosition({
      id: "balance",
      scope: { ...scope, walletId: "wallet-a" },
      asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
      value: "7",
      source,
      observedAt: now,
    })
    const child = balancePosition({
      ...parent,
      id: "detail",
      label: "Nested available detail",
      parentId: "balance",
      relation: BALANCE_RELATIONS.Summary,
      value: "3",
      source,
      observedAt: now,
    })
    const unrelatedLedger = balancePosition({
      ...parent,
      role: BALANCE_ROLES.Ledger,
      scope:
        identity === "wallet"
          ? { ...parent.scope, walletId: "wallet-b" }
          : parent.scope,
      value: "40",
      source:
        identity === "source" ? { ...source, contractVersion: "2" } : source,
      observedAt: now,
    })
    const snapshot = balanceSnapshotSchema.parse(
      accountBalanceSnapshot(
        scope,
        [parent, child, unrelatedLedger],
        now,
        FINANCIAL_COVERAGE.Complete,
      ),
    )
    render(
      <FinancialBalanceDisplay
        snapshot={snapshot}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(await screen.findByRole("button", { name: /\$7\.00/ })).toBeVisible()
    expect(
      screen.queryByRole("button", { name: /\$3\.00/ }),
    ).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: testI18n.t("account:financial.details"),
      }),
    )
    expect(
      within(screen.getByRole("region")).getByText("Nested available detail"),
    ).toBeVisible()
  },
)

it("shows a missing native asset's saved legacy amount before an unavailable inline slot", async () => {
  const scope = accountBalanceScope({
    baseUrl: "https://nano-gpt.com",
    accountId: "nano-legacy",
  })
  const legacy = readAccountBalance(
    { nativeBalance: { unit: "USD_XNO", total: 10, nanoBalance: 26.71801147 } },
    scope,
    1700000000000,
  ).positions.find((position) => position.id === "legacy-xno")!
  const native = (id: string, asset: typeof legacy.asset, value: unknown) =>
    balancePosition({
      id,
      scope: {
        ...scope,
        authority: "https://api.nano-gpt.com",
        walletId: "nano_test_owner",
      },
      asset,
      value,
      source: {
        adapter: "nanogpt",
        operation: "/api/check-balance",
        contractVersion: "1",
        kind: EVIDENCE_KINDS.Reported,
      },
      observedAt: 1700000010000,
    })
  render(
    <FinancialBalanceDisplay
      snapshot={accountBalanceSnapshot(
        scope,
        [
          legacy,
          native(
            "usd_balance",
            { kind: ASSET_KINDS.Currency, code: "USD" },
            "12",
          ),
          native(
            "nano_balance",
            { kind: ASSET_KINDS.Crypto, id: "XNO" },
            undefined,
          ),
        ],
        1700000010000,
        "partial",
      )}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const usd = await screen.findByRole("button", { name: /\$12\.00/ })
  expect(usd).not.toHaveTextContent(testI18n.t("account:financial.lastKnown"))
  expect(screen.queryByText(/26.72 XNO/)).toBeNull()
  await userEvent.setup().click(
    screen.getByRole("button", {
      name: testI18n.t("account:financial.details"),
    }),
  )
  expect(
    within(screen.getByRole("region")).getByText(/26\.71801147/),
  ).toBeVisible()
})

it.each(["expired", "reset"] as const)(
  "marks %s native funds while keeping their last observed amount readable",
  async (state) => {
    const now = Date.now()
    const scope = accountBalanceScope({
      baseUrl: "https://funds.example",
      accountId: "funds",
    })
    const position = balancePosition({
      id: "voucher",
      scope,
      value: "100",
      asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
      observedAt: now - 2000,
      source: {
        adapter: "fixture",
        operation: "wallet",
        contractVersion: "1",
        kind: EVIDENCE_KINDS.Reported,
      },
      validity:
        state === "expired"
          ? { kind: BALANCE_VALIDITY_KINDS.Expires, at: now - 1000 }
          : { kind: BALANCE_VALIDITY_KINDS.NoExpiry },
      ...(state === "reset"
        ? {
            window: {
              start: now - 10000,
              end: now + 10000,
              resetsAt: now - 1000,
              timeZone: "UTC",
            },
          }
        : {}),
    })
    const i18n = await createResourceTestI18n({
      en: { account: enAccount, balanceHistory: enBalanceHistory, common },
    })
    render(
      <I18nextProvider i18n={i18n}>
        <FinancialBalanceDisplay
          snapshot={accountBalanceSnapshot(scope, [position], now, "complete")}
          disabled={false}
          refreshing={false}
          onRefresh={() => {}}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const label =
      state === "expired"
        ? enBalanceHistory.native.expired
        : enBalanceHistory.native.reset
    expect(screen.getByText(label, { exact: false })).toBeVisible()
    expect(
      screen.getByRole("button", { name: new RegExp("100.*" + label) }),
    ).toHaveTextContent("100.00")
  },
)

it.each([
  { siteType: SITE_TYPES.NEW_API, exact: "USD 10.00" },
  { siteType: SITE_TYPES.SUB2API, exact: "USD 12.34" },
])(
  "shows a default $siteType balance without inventing financial metadata or exposing adapter diagnostics",
  async ({ siteType, exact }) => {
    const i18n = await createResourceTestI18n({
      en: { account: enAccount, common },
    })
    const scenario = buildDevSiteFinancialScenarios(1767225600000).find(
      (s) => s.siteType === siteType,
    )!
    render(
      <I18nextProvider i18n={i18n}>
        <FinancialBalanceDisplay
          snapshot={scenario.balance}
          disabled={false}
          refreshing={false}
          onRefresh={() => {}}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Balance details" }))
    const details = screen.getByRole("region", { name: "Balance details" })
    expect(within(details).getByText(exact)).toBeVisible()
    expect(details).not.toHaveTextContent(/unverified|@standard-usd|\/api\//i)
    expect(
      within(details).getByTitle(new Date(1767225600000).toLocaleString("en")),
    ).toBeVisible()
    expect(details).not.toHaveTextContent(/Purchased|No expiry|All models/i)
  },
)

it("bounds an inline Token allowance and preserves its precision in details", async () => {
  const user = userEvent.setup()
  const scenario = independentPlans(Date.now())
  const entry = scenario.allowances!.entries[0]!
  const allowances = {
    ...scenario.allowances!,
    entries: [
      {
        ...entry,
        constraint: {
          ...entry.constraint,
          asset: {
            kind: ASSET_KINDS.Quota,
            id: "test:tokens",
            label: "Token",
            displayScale: 1000000,
            displayLabel: "M Token",
          } as const,
          remaining: observeAmount(
            "52998325",
            entry.constraint.remaining.source,
            Date.now(),
          ),
        },
      },
    ],
  }
  render(
    <FinancialBalanceDisplay
      allowances={allowances}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(screen.getByText("53 M Token")).toBeVisible()
  await user.click(
    screen.getByRole("button", {
      name: testI18n.t("account:financial.details"),
    }),
  )
  expect(screen.getByText("52.998325 M Token")).toBeVisible()
})

it("keeps the exact native currency in details while the row uses console display precision", async () => {
  const user = userEvent.setup()
  const i18n = await createResourceTestI18n({ en: { account: enAccount } })
  const scope = accountBalanceScope({ baseUrl: "https://native.example" })
  const now = Date.now()
  const position = balancePosition({
    id: "available",
    scope,
    source: {
      adapter: "new-api",
      operation: "balance",
      contractVersion: NEW_API_FINANCIAL_CONTRACT_VERSIONS.StandardUsd,
      kind: EVIDENCE_KINDS.Reported,
    },
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    value: "3671.208938",
    observedAt: now,
  })
  render(
    <I18nextProvider i18n={i18n}>
      <FinancialBalanceDisplay
        snapshot={accountBalanceSnapshot(
          scope,
          [position],
          now,
          FINANCIAL_COVERAGE.Complete,
        )}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
        currencyType="CNY"
        exchangeRate={7.2}
      />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(screen.getByText("¥26.4K")).toBeVisible()
  await user.click(screen.getByRole("button", { name: "Balance details" }))
  const details = screen.getByRole("region", { name: "Balance details" })
  expect(within(details).getByText(/USD.*3,671\.208938/)).toBeVisible()
})

it.each([true, false])(
  "shows the exact selected manual amount in its own details section (provider facts: %s)",
  async (withProvider) => {
    const now = Date.now()
    const scope = accountBalanceScope({ baseUrl: "https://manual.example" })
    const manual = accountBalanceSnapshot(
      scope,
      [
        balancePosition({
          id: "manual",
          scope,
          source: {
            adapter: "manual",
            operation: "account-editor",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Manual,
          },
          observedAt: now,
          value: "123456.789",
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        }),
      ],
      now,
      FINANCIAL_COVERAGE.Complete,
    )
    const snapshot = withProvider
      ? accountBalanceSnapshot(
          scope,
          [
            balancePosition({
              id: "reported",
              scope,
              source: {
                adapter: "fixture",
                operation: "balance",
                contractVersion: "1",
                kind: EVIDENCE_KINDS.Reported,
              },
              observedAt: now,
              value: "120.5",
              asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
            }),
          ],
          now,
          FINANCIAL_COVERAGE.Complete,
        )
      : undefined
    const i18n = await createResourceTestI18n({
      en: { account: enAccount, balanceHistory: enBalanceHistory, common },
    })
    const user = userEvent.setup()
    render(
      <I18nextProvider i18n={i18n}>
        <FinancialBalanceDisplay
          snapshot={snapshot}
          manual={manual}
          disabled={false}
          refreshing={false}
          onRefresh={() => {}}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByText("$123K", { exact: true })).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: enAccount.financial.details }),
    )
    const details = screen.getByRole("region", {
      name: enAccount.financial.details,
    })
    const manualSection = within(details).getByRole("region", {
      name: enAccount.financial.manual,
    })
    expect(within(manualSection).getByText(/USD.*123,456\.789/)).toBeVisible()
    if (withProvider) {
      const providerAmount = within(details).getByText(/USD.*120\.5/)
      expect(providerAmount).toBeVisible()
      expect(
        manualSection.compareDocumentPosition(providerAmount) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(
        within(details).getByText(enAccount.financial.manualSelection),
      ).toBeVisible()
    } else {
      expect(
        within(details).queryByText(enAccount.financial.manualSelection),
      ).not.toBeInTheDocument()
    }
  },
)

it("identifies each plan's period in its accessible name without repeating it beside the plan name", async () => {
  const scenario = independentPlans(Date.now())
  render(
    <FinancialBalanceDisplay
      snapshot={scenario.balance}
      allowances={scenario.allowances}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(
    await screen.findByRole("button", {
      name: `Daily plan · ${testI18n.t("keyManagement:financial.period.day")} · $8.00`,
    }),
  ).toBeVisible()
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "account:financial.details" }))
  expect(screen.getByRole("group", { name: /Weekly plan/ })).toHaveTextContent(
    "65",
  )
})

it("keeps a readable plan inline when the balance has no readable amount", async () => {
  const now = Date.now()
  const scenario = independentPlans(now)
  const missing = balancePosition({
    id: "missing",
    scope: scenario.allowances!.entries[0]!.constraint.scope,
    source: scenario.allowances!.entries[0]!.constraint.remaining.source,
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    value: undefined,
    observedAt: now,
  })
  render(
    <FinancialBalanceDisplay
      snapshot={{ ...scenario.balance, positions: [missing] }}
      allowances={scenario.allowances}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(
    await screen.findByRole("button", {
      name: /Daily plan.*(?:\$|¥|unlimitedQuota)/,
    }),
  ).toHaveTextContent("$8.00")
})

it("identifies the fund beneath an unavailable amount without repeating its status", async () => {
  const i18n = await createResourceTestI18n({ en: { account: enAccount } })
  const scope = accountBalanceScope({ baseUrl: "https://wallet.example" })
  const position = balancePosition({
    id: "available",
    label: "Wallet credit",
    scope,
    source: {
      adapter: "wallet",
      operation: "balance",
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
    },
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    value: "0",
    observedAt: Date.now(),
  })
  position.amount = {
    status: OBSERVATION_STATUSES.Unavailable,
    source: position.amount.source,
    reason: "request failed",
  }
  render(
    <I18nextProvider i18n={i18n}>
      <FinancialBalanceDisplay
        snapshot={accountBalanceSnapshot(
          scope,
          [position],
          Date.now(),
          FINANCIAL_COVERAGE.Partial,
        )}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const fund = within(
    screen.getByRole("button", { name: /Available credit · Unavailable/ }),
  )
  expect(fund.getAllByText("Unavailable")).toHaveLength(1)
  expect(screen.getByText("Wallet credit")).toBeVisible()
})

it("shows named timed funds and the original zone-less expiry without inventing an instant", async () => {
  const i18n = await createResourceTestI18n({ en: { account: enAccount } })
  const scope = accountBalanceScope({ baseUrl: "https://relayfor.example" })
  const snapshot = accountBalanceSnapshot(
    scope,
    [
      balancePosition({
        id: "grant",
        label: "Weekly gift",
        reportedTiming: { expiresAt: "2027-01-04" },
        scope,
        source: {
          adapter: "relayfor",
          operation: "grants",
          contractVersion: "1",
          kind: EVIDENCE_KINDS.Reported,
        },
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        value: "3",
        observedAt: 100,
        validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
      }),
    ],
    100,
    FINANCIAL_COVERAGE.Complete,
  )
  render(
    <I18nextProvider i18n={i18n}>
      <FinancialBalanceDisplay
        snapshot={snapshot}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await userEvent
    .setup()
    .click(
      screen.getByRole("button", { name: i18n.t("account:financial.details") }),
    )
  const dialog = within(screen.getByRole("region"))
  expect(dialog.getByText("Weekly gift")).toBeVisible()
  const expiry = dialog.getByText(/2027-01-04/)
  expect(expiry.querySelector("time[datetime]")).toBeNull()
  expect(expiry).not.toHaveAttribute("datetime")
  expect(expiry).toHaveTextContent(i18n.t("account:financial.timingUnknown"))
})

it("identifies Kimi vouchers consistently in account details and sharing without calling console cur cash", async () => {
  const scope = accountBalanceScope({
    baseUrl: "https://platform.kimi.com",
    auth: { authType: "access_token" },
  } as never)
  const snapshot = parseKimiFinancialData(
    { code: 0, data: { cur: -200000, voucher_cur: 1000000 } },
    scope,
    CURRENCIES.CNY,
    KIMI_FINANCIAL_SOURCES.Console,
  ).balance
  const user = userEvent.setup()
  render(
    <FinancialBalanceDisplay
      snapshot={snapshot}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await user.click(
    await screen.findByRole("button", {
      name: testI18n.t("account:financial.details"),
    }),
  )
  const dialog = within(screen.getByRole("region"))
  expect(
    dialog.getByText(testI18n.t("account:financial.voucher")),
  ).toBeVisible()
  expect(
    dialog.queryByText(testI18n.t("account:financial.cash")),
  ).not.toBeInTheDocument()
  const payload = buildAccountShareSnapshotPayload({
    currencyType: CURRENCIES.USD,
    siteName: "Kimi",
    balanceSnapshot: snapshot,
    includeTodayCashflow: false,
  })
  const caption = generateShareSnapshotCaption(payload)
  expect(caption).toContain("account:financial.voucher")
  expect(caption).not.toContain("account:financial.cash")
  expect(caption).not.toContain("voucher_cur")
})

it("labels each current and stale source on the main card while retaining stale amounts in other assets", async () => {
  const scope = accountBalanceScope({
    baseUrl: "https://platform.kimi.com",
    auth: { authType: "access_token" },
  } as never)
  const source = {
    adapter: "kimi",
    operation: "console/account",
    contractVersion: "2",
    kind: EVIDENCE_KINDS.Reported,
  } as const
  const consolePosition = balancePosition({
    id: "available",
    scope,
    source,
    observedAt: 1700000000000,
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
    value: "8",
  })
  consolePosition.amount = {
    status: OBSERVATION_STATUSES.Stale,
    value: "8",
    source,
    observedAt: 1700000000000,
    reason: "source switched",
  }
  const inferencePosition = balancePosition({
    id: "available",
    scope,
    source: { ...source, operation: "inference/balance" },
    observedAt: 1700000010000,
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
    value: "10",
  })
  const nanoPosition = balancePosition({
    id: "nano",
    scope,
    source: { ...source, operation: "wallet/nano" },
    observedAt: 1700000000000,
    asset: { kind: ASSET_KINDS.Crypto, id: "XNO" },
    value: "3",
  })
  nanoPosition.amount = {
    status: OBSERVATION_STATUSES.Stale,
    value: "3",
    source: { ...source, operation: "wallet/nano" },
    observedAt: 1700000000000,
    reason: "refresh failed",
  }
  render(
    <FinancialBalanceDisplay
      snapshot={accountBalanceSnapshot(
        scope,
        [consolePosition, inferencePosition, nanoPosition],
        1700000010000,
        FINANCIAL_COVERAGE.Partial,
      )}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  expect(
    await screen.findByRole("button", { name: /¥10\.00/ }),
  ).not.toHaveTextContent(testI18n.t("account:financial.lastKnown"))
  expect(screen.queryByText(/XNO/)).toBeNull()
  const detailsButton = screen.getByRole("button", {
    name: testI18n.t("account:financial.details"),
  })
  expect(screen.getByText("+2")).toBeVisible()
  await userEvent.setup().click(detailsButton)
  expect(screen.getByRole("region")).toHaveTextContent(
    testI18n.t("account:financial.lastKnown"),
  )
  expect(screen.getByRole("region")).toHaveTextContent(/CNY\s*8/)
  expect(within(screen.getByRole("region")).getByText(/XNO/)).toBeVisible()
})

it("shows relative observation time beside the amount while preserving its exact timestamp", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const now = Date.parse("2026-11-18T04:00:00Z")
  vi.setSystemTime(now)
  const observedAt = now - 5 * 60_000
  const scope = accountBalanceScope({ baseUrl: "https://wallet.example" })
  const position = balancePosition({
    id: "wallet",
    scope,
    source: {
      adapter: "fixture",
      operation: "balance",
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
    },
    observedAt,
    value: "7",
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
  })
  render(
    <FinancialBalanceDisplay
      snapshot={accountBalanceSnapshot(
        scope,
        [position],
        observedAt,
        FINANCIAL_COVERAGE.Complete,
      )}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await userEvent.setup().click(
    screen.getByRole("button", {
      name: testI18n.t("account:financial.details"),
    }),
  )
  const time = within(screen.getByRole("region")).getByText("5 minutes ago")
  expect(time.tagName).toBe("TIME")
  expect(time).toHaveAttribute("datetime", new Date(observedAt).toISOString())
  expect(time).toHaveAttribute(
    "title",
    new Date(observedAt).toLocaleString("en"),
  )
  expect(time).toHaveAttribute("tabindex", "0")
  act(() => time.focus())
  expect(screen.getByRole("tooltip")).toHaveTextContent(
    new Date(observedAt).toLocaleString("en"),
  )
  act(() => vi.advanceTimersByTime(60_000))
  expect(time).toHaveTextContent("6 minutes ago")
  await userEvent.setup().keyboard("{Escape}")
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  expect(screen.getByRole("region")).toBeVisible()
})

it("keeps WorkBuddy expiry attached to the expiring component", async () => {
  const at = Date.now() + 86400000
  const { balance } = buildWorkBuddyBalance(
    {
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      baseUrl: "https://www.workbuddy.cn",
      accountId: "account",
      auth: { authType: AuthTypeEnum.Cookie },
    },
    "85",
    [],
    [{ CapacityRemain: 17, DeductionEndTime: at }],
  )
  const user = userEvent.setup()
  const i18n = await createResourceTestI18n({ en: { account: enAccount } })
  render(
    <I18nextProvider i18n={i18n}>
      <FinancialBalanceDisplay
        snapshot={balance}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await user.click(
    await screen.findByRole("button", {
      name: i18n.t("account:financial.details"),
    }),
  )
  const details = within(screen.getByRole("region"))
  const expiry = details.getByText(
    i18n.t("account:financial.expires", {
      date: new Date(at).toLocaleString(i18n.language),
    }),
  )
  expect(expiry.parentElement).toHaveTextContent(
    i18n.t("account:financial.expiringCredits"),
  )
  expect(expiry.parentElement).toHaveTextContent("17")
})

it("shows the observation window and its reset separately from expiry in details and sharing", async () => {
  const scope = accountBalanceScope({
    baseUrl: "https://example.com",
    auth: { authType: "access_token" },
  } as never)
  const position = balancePosition({
    id: "allowance",
    scope,
    role: BALANCE_ROLES.Allowance,
    source: {
      adapter: "test",
      operation: "allowance",
      contractVersion: "2",
      kind: EVIDENCE_KINDS.Reported,
    },
    observedAt: 1767225600000,
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    value: "5",
    validity: { kind: BALANCE_VALIDITY_KINDS.Expires, at: 1767484800000 },
  })
  position.window = {
    start: 1767225600000,
    end: 1767312000000,
    resetsAt: 1767398400000,
    timeZone: "Asia/Shanghai",
  }
  const snapshot = accountBalanceSnapshot(
    scope,
    [position],
    1767225600000,
    FINANCIAL_COVERAGE.Complete,
  )
  const user = userEvent.setup()
  const i18n = await createResourceTestI18n({ en: { account: enAccount } })
  render(
    <I18nextProvider i18n={i18n}>
      <FinancialBalanceDisplay
        snapshot={snapshot}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await user.click(
    await screen.findByRole("button", {
      name: i18n.t("account:financial.details"),
    }),
  )
  const dialog = screen.getByRole("region")
  expect(dialog).toHaveTextContent(
    `${i18n.t("account:financial.resetsAt")}: Jan 3, 2026 08:00 (${expectedPeriodZone("Asia/Shanghai")})`,
  )
  expect(dialog).toHaveTextContent(`${i18n.t("account:financial.period")}:`)
  expect(dialog).toHaveTextContent(
    i18n.t("account:financial.expires", {
      date: new Date(1767484800000).toLocaleString(i18n.language),
    }),
  )
  const caption = generateShareSnapshotCaption(
    buildAccountShareSnapshotPayload({
      currencyType: CURRENCIES.USD,
      siteName: "Example",
      balanceSnapshot: snapshot,
      includeTodayCashflow: false,
    }),
  )
  expect(caption).toContain("account:financial.window")
  expect(caption).toContain("account:financial.resetsAt")
  expect(caption).toContain("account:financial.expires")
  expect(caption).toContain("Asia/Shanghai")
  expect(caption).toContain("1/3/2026, 8:00:00 AM")
})

it("keeps balance composition readable and reveals source contracts only after developer unlock", async () => {
  toggleDevUnlocked()
  onTestFinished(() => {
    toggleDevUnlocked()
  })
  const scope = accountBalanceScope({ baseUrl: "https://wallet.example" })
  const position = balancePosition({
    id: "available",
    scope,
    source: {
      adapter: "fixture",
      operation: "wallet-contract",
      contractVersion: "2",
      kind: EVIDENCE_KINDS.Reported,
    },
    observedAt: 1767225600000,
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    value: "93",
    nature: BALANCE_NATURES.Mixed,
    validity: { kind: BALANCE_VALIDITY_KINDS.NoExpiry },
  })
  const user = userEvent.setup()
  render(
    <FinancialBalanceDisplay
      snapshot={accountBalanceSnapshot(
        scope,
        [position],
        1767225600000,
        FINANCIAL_COVERAGE.Complete,
      )}
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await user.click(
    await screen.findByRole("button", {
      name: testI18n.t("account:financial.details"),
    }),
  )
  const dialog = within(screen.getByRole("region"))
  expect(dialog.getByText("USD 93.00")).toBeVisible()
  expect(dialog.getByText(/fixture\/wallet-contract@2/)).not.toBeVisible()
  await user.click(
    dialog.getByText(testI18n.t("account:financial.technicalDetails")),
  )
  expect(dialog.getByText(/fixture\/wallet-contract@2/)).toBeVisible()
  expect(
    dialog.getByTitle(new Date(1767225600000).toLocaleString("en")),
  ).toBeVisible()
})

it.each([true, false])(
  "groups FreeModel components, plan evidence and sync time with dev mode %s",
  async (dev) => {
    window.localStorage.removeItem("aah_dev_features_unlocked")
    if (dev) toggleDevUnlocked()
    onTestFinished(() => {
      window.localStorage.removeItem("aah_dev_features_unlocked")
    })
    const now = Date.now()
    const data = buildDevSiteFinancialScenarios(now).find(
      (entry) => entry.siteType === SITE_TYPES.FREEMODEL,
    )!
    const firstPlan = data.allowances!.entries[0]!
    if (dev) {
      firstPlan.constraint = staleBudgetConstraint(firstPlan.constraint)
      firstPlan.constraint.remaining.source = {
        ...firstPlan.constraint.remaining.source,
        operation: "cached-remaining",
      }
    }
    const user = userEvent.setup()
    render(
      <FinancialBalanceDisplay
        snapshot={data.balance}
        allowances={data.allowances}
        disabled={false}
        refreshing={false}
        onRefresh={() => {}}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.click(
      screen.getByRole("button", { name: "account:financial.details" }),
    )
    const details = within(screen.getByRole("region"))
    expect(details.getAllByText("account:financial.available")).toHaveLength(1)
    expect(details.getByText("account:financial.purchased")).toBeVisible()
    expect(details.getByText("account:financial.granted")).toBeVisible()
    expect(details.getAllByRole("time")).toHaveLength(1)
    expect(details.getAllByRole("meter")).toHaveLength(dev ? 1 : 2)
    const debug = details.queryAllByText(/technicalDetails/)
    expect(debug).toHaveLength(dev ? 1 : 0)
    if (dev) {
      expect(debug[0]?.closest("button")).toHaveTextContent("5")
      await user.click(debug[0]!)
      expect(details.getByText(/cached-remaining@1/)).toBeVisible()
      expect(
        details.getAllByText(/account:financial.lastKnown/).length,
      ).toBeGreaterThan(1)
      expect(details.getAllByText(/dev-fixture.*@1/)[0]).toBeVisible()
    } else expect(details.queryAllByText(/dev-fixture.*@1/)).toHaveLength(0)
  },
)

it("explains the balance warning on hover and inside the disclosure", async () => {
  const user = userEvent.setup()
  render(
    <FinancialBalanceDisplay
      disabled={false}
      refreshing={false}
      onRefresh={() => {}}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const button = screen.getByRole("button", {
    name: "account:financial.details",
  })
  await user.hover(button)
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "account:financial.unavailable",
  )
  await user.click(button)
  expect(screen.getByRole("region")).toHaveTextContent(
    "account:financial.attention",
  )
})
