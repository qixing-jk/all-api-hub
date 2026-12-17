import type { Locator } from "@playwright/test"

import { POPUP_PAGE_PATH } from "~/constants/extensionPages"
import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { getAccountManagementListItemTestId } from "~/features/AccountManagement/testIds"
import {
  DEV_ALLOWANCE_STATES,
  DEV_SITE_FINANCIAL_STATES,
} from "~/features/DevPanel/fixtureScenarioKinds"
import { buildDevSiteFinancialScenarios } from "~/features/DevPanel/fixtureSiteBalances"
import {
  accountAllowanceObservation,
  ALLOWANCE_IDENTITY_KINDS,
} from "~/services/accounts/allowances"
import {
  accountBalanceScope,
  accountBalanceSnapshot,
} from "~/services/accounts/balanceSnapshot"
import {
  createUnavailableTodayStatsAvailability,
  createUnsupportedTodayStatsAvailability,
} from "~/services/accounts/metrics/accountTodayStats"
import { subscriptionActivation } from "~/services/accounts/subscriptionActivation"
import { balancePosition } from "~/services/amounts/balance"
import { budgetConstraint } from "~/services/amounts/budgets"
import {
  ASSET_KINDS,
  BALANCE_VALIDITY_KINDS,
  BUDGET_LIMIT_STATES,
  BUDGET_PERIODS,
  BUDGET_WINDOW_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_ENUMERATION,
  FINANCIAL_OBSERVATION_REASONS,
  FINANCIAL_SETTLEMENT_STATUSES,
  INCOME_CLASSIFICATIONS,
  OBSERVATION_STATUSES,
  SCOPE_SELECTION_KINDS,
} from "~/services/amounts/financialConstants"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import type { AccountStorageConfig } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { freezeBrowserLocalDay } from "~~/e2e/utils/browserLocalDay"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

/** A visible separator needs text on both sides of the same line. */
async function expectInlineSeparators(summary: Locator) {
  const orphans = await summary.evaluate((button) => {
    const bounds = button.getBoundingClientRect()
    const clips = getComputedStyle(button).overflowX !== "visible"
    const text = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
    const parts: { text: string; rect: DOMRect }[] = []
    while (text.nextNode()) {
      const node = text.currentNode
      if (!node.textContent?.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) {
        if (
          rect.width &&
          (!clips || (rect.left < bounds.right && rect.right > bounds.left))
        )
          parts.push({ text: node.textContent.trim(), rect })
      }
    }
    return parts.filter(({ text, rect }) => {
      if (text !== "·") return false
      const y = rect.top + rect.height / 2
      const line = parts.filter(
        (p) => p.text !== "·" && p.rect.top <= y && p.rect.bottom >= y,
      )
      return (
        !line.some((p) => p.rect.right <= rect.left + 1) ||
        !line.some((p) => p.rect.left >= rect.right - 1)
      )
    }).length
  })
  expect.soft(orphans).toBe(0)
}

/** Both plans use the full track width when the meter wraps onto its own line. */
async function expectAlignedPlanMeters(details: Locator) {
  const meters = await details
    .getByRole("meter")
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().width),
    )
  expect.soft(Math.abs(meters[0]! - meters[1]!)).toBeLessThan(1)
  return meters
}

const extraLedgerViews = [320, 620].flatMap((width) =>
  (["light", "dark"] as const).map((theme) => ({
    id: width + "-" + theme,
    width,
    height: 1600,
    theme,
  })),
)

test("Dev Panel allowance mocks render all quota states in the real account list", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await page.addInitScript(() =>
    localStorage.setItem("aah_dev_features_unlocked", "true"),
  )
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addLocatorHandler(
    page.getByRole("button", { name: "Later", exact: true }),
    async (later) => await later.click(),
  )
  await page.setViewportSize({ width: 1440, height: 2200 })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)

  await page.getByRole("button", { name: "Dev: Open dev panel" }).click()
  const panel = page.getByRole("dialog", { name: "Dev panel", exact: true })
  await panel
    .getByRole("button", { name: "Dev: Add allowance display states (9)" })
    .click()
  await expect(
    panel.getByRole("button", { name: "Dev: Clear fixture accounts (9)" }),
  ).toBeEnabled()
  await captureVisualViews({
    page,
    ready: panel.getByRole("button", {
      name: "Dev: Add allowance display states (9)",
    }),
    captureTarget: panel,
    id: "quota-dev-panel-fixture-action",
    extensionDir,
    views: [{ id: "light", width: 420, height: 900, theme: "light" }],
  })
  await panel.getByRole("button", { name: "Dev: View account list" }).click()
  await waitForExtensionRoot(page)

  const worker = await getServiceWorker(page.context())
  const storage = await getPlasmoStorageJsonValue<AccountStorageConfig>(
    worker,
    STORAGE_KEYS.ACCOUNTS,
  )
  if (!storage) throw new Error("Dev Panel allowance fixtures were not saved")
  const fixtures = storage.accounts.filter((account) =>
    account.site_name.startsWith("Dev Balance: allowance · "),
  )
  expect(fixtures).toHaveLength(9)
  const row = (
    label: (typeof DEV_ALLOWANCE_STATES)[keyof typeof DEV_ALLOWANCE_STATES],
  ) => {
    const fixture = fixtures.find(
      (account) => account.site_name === `Dev Balance: allowance · ${label}`,
    )
    if (!fixture)
      throw new Error(`Missing Dev Panel allowance fixture: ${label}`)
    return page.getByTestId(getAccountManagementListItemTestId(fixture.id))
  }

  await page.setViewportSize({ width: 390, height: 2200 })
  await expect(
    row(DEV_ALLOWANCE_STATES.Normal).getByRole("button", { name: /\$42\.00/ }),
  ).toBeVisible()
  await expect(
    row(DEV_ALLOWANCE_STATES.Zero).getByRole("button", { name: /\$0\.00/ }),
  ).toBeVisible()
  await expect(
    row(DEV_ALLOWANCE_STATES.Large).getByRole("button", { name: /\$988M/ }),
  ).toBeVisible()
  await expect(
    row(DEV_ALLOWANCE_STATES.LastKnown).getByRole("button", {
      name: /\$64\.80.*Last known/,
    }),
  ).toBeVisible()
  await expect(
    row(DEV_ALLOWANCE_STATES.Unread).getByRole("button", {
      name: /Not read yet/,
    }),
  ).toBeVisible()
  await expect(
    row(DEV_ALLOWANCE_STATES.Unreported).getByRole("button", {
      name: /Not reported/,
    }),
  ).toBeVisible()
  await expect(
    row(DEV_ALLOWANCE_STATES.RefreshFailed).getByRole("button", {
      name: /Refresh failed/,
    }),
  ).toBeVisible()
  await expect(
    row(DEV_ALLOWANCE_STATES.Incomplete).getByRole("button", {
      name: /\$18\.00.*Incomplete read/,
    }),
  ).toBeVisible()
  await expect(
    row(DEV_ALLOWANCE_STATES.Unlimited).getByRole("button", {
      name: /Unlimited Quota/,
    }),
  ).toBeVisible()

  for (const [viewport, width] of [
    ["wide", 1440],
    ["compact", 390],
  ] as const) {
    await page.setViewportSize({ width, height: 2200 })
    for (const fixture of fixtures)
      await expect(
        page.getByTestId(getAccountManagementListItemTestId(fixture.id)),
      ).toBeVisible()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false)
    await captureVisualViews({
      page,
      ready: page.getByRole("heading", { name: "Account Management" }),
      id: `quota-dev-panel-${viewport}`,
      extensionDir,
      views: [
        { id: "light", width, height: 2200, theme: "light" },
        { id: "dark", width, height: 2200, theme: "dark" },
      ],
    })
  }

  for (const state of [
    DEV_ALLOWANCE_STATES.Incomplete,
    DEV_ALLOWANCE_STATES.Large,
    DEV_ALLOWANCE_STATES.Normal,
    DEV_ALLOWANCE_STATES.Zero,
    DEV_ALLOWANCE_STATES.LastKnown,
    DEV_ALLOWANCE_STATES.Unreported,
    DEV_ALLOWANCE_STATES.Unread,
    DEV_ALLOWANCE_STATES.RefreshFailed,
    DEV_ALLOWANCE_STATES.Unlimited,
  ]) {
    const account = row(state)
    const toggle = account.getByRole("button", { name: "Balance details" })
    await toggle.click()
    const details = account.getByRole("region", { name: "Balance details" })
    await expect(details).toContainText(`Dev ${state} plan`)
    if (state === DEV_ALLOWANCE_STATES.Incomplete)
      await expect(details).toContainText("partial coverage")

    if (state === DEV_ALLOWANCE_STATES.LastKnown) {
      expect
        .soft((await details.innerText()).match(/\(Stale\)/g))
        .toHaveLength(1)
      const summary = account.getByRole("button", {
        name: /Last known.*Dev last-known plan/,
      })
      await expect(summary).toContainText(/·\s*Dev last-known plan/)
      await expectInlineSeparators(summary)
    }
    if (state === DEV_ALLOWANCE_STATES.Large) {
      await expect(details.getByText("Used <0.1%")).toBeVisible()
      const amount = details.getByText("USD 987,654,321.00", { exact: true })
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 2200 })
        expect
          .soft(await amount.evaluate((el) => el.getClientRects().length))
          .toBe(1)
        expect
          .soft(
            await details.evaluate(
              (el) => el.scrollWidth <= el.clientWidth + 1,
            ),
          )
          .toBe(true)
      }
    }
    await page.mouse.move(0, 0)
    await captureVisualViews({
      page,
      ready: details,
      captureTarget: account,
      id: `quota-${state}`,
      extensionDir,
      views: [
        { id: "compact", width: 390, height: 2200, theme: "light" },
        { id: "compact-dark", width: 390, height: 2200, theme: "dark" },
        { id: "wide-light", width: 1440, height: 2200, theme: "light" },
        { id: "wide", width: 1440, height: 2200, theme: "dark" },
        ...(state === DEV_ALLOWANCE_STATES.Large ||
        state === DEV_ALLOWANCE_STATES.LastKnown ||
        state === DEV_ALLOWANCE_STATES.RefreshFailed
          ? extraLedgerViews
          : []),
      ],
    })
    if (state === DEV_ALLOWANCE_STATES.Incomplete) {
      await expect(details.getByText("Limit enforcement unknown")).toBeVisible()
      await expect(details.getByText("N/A", { exact: true })).toHaveCount(0)
    }
    await toggle.click()
  }

  await page.getByRole("button", { name: "Dev: Open dev panel" }).click()
  const cleanupPanel = page.getByRole("dialog", {
    name: "Dev panel",
    exact: true,
  })
  await cleanupPanel
    .getByRole("button", { name: "Dev: Clear fixture accounts (9)" })
    .click()
  await expect(
    cleanupPanel.getByRole("button", {
      name: "Dev: Clear fixture accounts (0)",
    }),
  ).toBeDisabled()
})

test("opens evidence-based quota status at compact and wide account widths", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  const window = await freezeBrowserLocalDay(page)
  const now = window.end
  await seedUserPreferences(worker, {
    currencyType: CURRENCIES.USD,
    showTodayCashflow: true,
    autoRefresh: false,
    balanceHistory: { enabled: true, estimatedTodayIncome: { enabled: true } },
  })
  const source = {
    adapter: "fixture",
    operation: "plans",
    contractVersion: "1",
    kind: EVIDENCE_KINDS.Reported,
  }
  const scenario = {
    Known: "known",
    Zero: "zero",
    Large: "large",
    Missing: "missing",
    Failed: "failed",
    Stale: "stale",
    Unread: "unread",
    Partial: "partial",
    Unlimited: "unlimited",
  } as const
  const cases = [
    {
      id: scenario.Known,
      name: "Current allowance",
      status: OBSERVATION_STATUSES.Known,
      value: "12.5",
    },
    {
      id: scenario.Zero,
      name: "Zero remaining allowance",
      status: OBSERVATION_STATUSES.Known,
      value: "0",
    },
    {
      id: scenario.Large,
      name: "Large remaining allowance",
      status: OBSERVATION_STATUSES.Known,
      value: "12345678.9",
      limit: "20000000",
    },
    {
      id: scenario.Missing,
      name: "Unreported allowance",
      status: OBSERVATION_STATUSES.Unknown,
      reason: FINANCIAL_OBSERVATION_REASONS.NotReported,
    },
    {
      id: scenario.Failed,
      name: "Failed refresh",
      status: OBSERVATION_STATUSES.Unavailable,
      reason: FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
    },
    {
      id: scenario.Stale,
      name: "Retained allowance",
      status: OBSERVATION_STATUSES.Stale,
      value: "9.25",
      reason: FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
    },
    {
      id: scenario.Unread,
      name: "Unread allowance",
      status: OBSERVATION_STATUSES.Unknown,
      reason: FINANCIAL_OBSERVATION_REASONS.NotRequested,
    },
    {
      id: scenario.Partial,
      name: "Partial plan list",
      status: OBSERVATION_STATUSES.Known,
      value: "7.75",
    },
    {
      id: scenario.Unlimited,
      name: "Unlimited allowance",
      status: OBSERVATION_STATUSES.Unknown,
      reason: FINANCIAL_OBSERVATION_REASONS.NotRequested,
    },
  ] as const
  await seedStoredAccounts(
    worker,
    cases.map((item) => {
      const scope = accountBalanceScope({
        baseUrl: "https://quota-fixture.invalid",
        accountId: item.id,
      })
      const fact = (value: string) => ({
        scope: {
          ...scope,
          keys: { kind: SCOPE_SELECTION_KINDS.All },
          models: { kind: SCOPE_SELECTION_KINDS.All },
          projects: { kind: SCOPE_SELECTION_KINDS.All },
          groups: { kind: SCOPE_SELECTION_KINDS.All },
        } as const,
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD } as const,
        amount: {
          status: OBSERVATION_STATUSES.Known,
          value,
          observedAt: now,
          source,
        } as const,
        window,
        coverage: FINANCIAL_COVERAGE.Complete,
      })
      const constraint = budgetConstraint({
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        scope,
        source,
        observedAt: now - 60_000,
        used: item.id === scenario.Known ? "87.5" : undefined,
        enabled: true,
        limitState:
          item.id === scenario.Unlimited
            ? BUDGET_LIMIT_STATES.Unlimited
            : BUDGET_LIMIT_STATES.Finite,
        limit:
          item.id === scenario.Unlimited
            ? undefined
            : "limit" in item
              ? item.limit
              : "100",
        remaining: "value" in item ? item.value : undefined,
      })
      if (item.status === OBSERVATION_STATUSES.Stale) {
        constraint.remaining = {
          status: item.status,
          source,
          observedAt: now - 60_000,
          value: item.value,
          reason: item.reason,
        }
      } else if (item.status !== OBSERVATION_STATUSES.Known) {
        constraint.remaining = {
          status: item.status,
          source,
          reason: item.reason,
        }
      }
      const allowances = accountAllowanceObservation(
        scope,
        [
          {
            source,
            collectionKey: "plans",
            enumeration:
              item.id === scenario.Partial
                ? FINANCIAL_ENUMERATION.Partial
                : FINANCIAL_ENUMERATION.Complete,
            entries: [
              {
                id: item.id,
                collectionKey: "plans",
                identityKind: ALLOWANCE_IDENTITY_KINDS.Upstream,
                validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
                constraint,
              },
            ],
          },
        ],
        now,
      ).allowances
      return createStoredAccount({
        id: item.id,
        site_name: item.name,
        last_sync_time: now,
        site_url: "https://quota-fixture.invalid",
        account_info: {
          quota: undefined,
          ...(item.id === scenario.Known || item.id === scenario.Failed
            ? {
                balance: accountBalanceSnapshot(
                  scope,
                  [
                    balancePosition({
                      id: "wallet",
                      scope,
                      source,
                      observedAt: now,
                      asset: {
                        kind: ASSET_KINDS.Currency,
                        code: CURRENCIES.USD,
                      },
                      value: "76.43",
                    }),
                  ],
                  now,
                  FINANCIAL_COVERAGE.Complete,
                ),
                settledConsumption: [
                  {
                    ...fact("2.4"),
                    settlement: FINANCIAL_SETTLEMENT_STATUSES.Settled,
                  },
                ],
                reportedIncome: [
                  {
                    ...fact("5"),
                    classification: INCOME_CLASSIFICATIONS.Unclassified,
                  },
                ],
              }
            : {}),
          allowances,
        },
      })
    }),
  )
  const row = (id: (typeof cases)[number]["id"]) =>
    page.getByTestId(getAccountManagementListItemTestId(id))
  await page.setViewportSize({ width: 390, height: 1800 })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  await expect(row(scenario.Missing)).toBeVisible()
  await expect(row(scenario.Known)).toContainText("76.43")
  await expect(row(scenario.Known)).toContainText("-$2.40")
  await expect(row(scenario.Known)).toContainText("+$5.00")
  await expect(row(scenario.Known)).toContainText("Net N/A")
  await expect(row(scenario.Known)).toContainText("$12.50")
  const shortName = row(scenario.Known).getByText("Current allowance", {
    exact: true,
  })
  expect
    .soft(
      await shortName.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    )
    .toBe(true)
  await expect(row(scenario.Failed)).toContainText("Refresh failed")
  const nextRow = row(scenario.Failed)
  const originalTop = await nextRow.evaluate(
    (node) => node.getBoundingClientRect().top,
  )
  const toggle = row(scenario.Known).getByRole("button", {
    name: "Balance details",
  })
  await toggle.click()
  const ledger = row(scenario.Known).getByRole("region", {
    name: "Balance details",
  })
  await expect(ledger.getByRole("meter")).toHaveAttribute(
    "aria-valuenow",
    "87.5",
  )
  await expect(ledger).toContainText("Closing ledger balance")
  await expect(ledger).toContainText("USD 76.43")
  await expect(ledger).toContainText("USD 12.50")
  await expect(ledger.getByText("Used 87.5%")).toBeVisible()
  await expect(
    ledger.getByText("Period consumption", { exact: true }),
  ).toBeHidden()
  await expect(
    ledger.getByText("Reported income", { exact: true }),
  ).toBeHidden()
  await expect(ledger).not.toContainText("https://quota-fixture.invalid")
  await expect(ledger.getByRole("button", { name: "Collapse" })).toBeVisible()
  await expect
    .poll(() => nextRow.evaluate((node) => node.getBoundingClientRect().top))
    .toBeGreaterThan(originalTop)
  expect((await nextRow.boundingBox())!.y).toBeGreaterThanOrEqual(
    (await ledger.boundingBox())!.y + (await ledger.boundingBox())!.height - 1,
  )
  for (const [viewport, width] of [
    ["wide", 1440],
    ["compact", 390],
  ] as const) {
    await captureVisualViews({
      page,
      ready: ledger,
      captureTarget: row(scenario.Known),
      id: `quota-ledger-${viewport}`,
      extensionDir,
      views: [
        { id: "light", width, height: 1800, theme: "light" },
        { id: "dark", width, height: 1800, theme: "dark" },
      ],
    })
  }
  await page.setViewportSize({ width: 390, height: 1800 })
  await toggle.click()
  await expect(ledger).toHaveCount(0)
  await expect
    .poll(() => nextRow.evaluate((node) => node.getBoundingClientRect().top))
    .toBeCloseTo(originalTop, 0)
  await row(scenario.Missing)
    .getByRole("button", { name: /Not reported/ })
    .click()
  const explanation = page
    .getByRole("region")
    .filter({ hasText: "The source did not report a remaining allowance" })
  await expect(explanation).toBeVisible()
  await expect(explanation).not.toContainText("refresh to confirm")
  await expect(
    explanation.getByText("Spending and income records"),
  ).toBeVisible()
  await expect(explanation).not.toContainText("fixture/plans@1")
  await expect(
    explanation.getByRole("button", { name: /Refresh account/i }),
  ).toHaveCount(0)
  await expect(
    explanation.getByRole("button", { name: "Open site" }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: explanation,
    captureTarget: row(scenario.Missing),
    id: "quota-compact-explanation",
    extensionDir,
    views: [
      { id: "light", width: 390, height: 1800, theme: "light" },
      { id: "dark", width: 390, height: 1800, theme: "dark" },
    ],
  })
  await page.keyboard.press("Escape")
  await expect(explanation).toHaveCount(0)
  await row(scenario.Failed)
    .getByRole("button", { name: /Refresh failed/ })
    .click()
  const refreshFailure = page.getByRole("region").filter({
    hasText: "The latest refresh did not provide a remaining allowance",
  })
  await expect(refreshFailure).toBeVisible()
  await expect(refreshFailure).not.toContainText("fixture/plans@1")
  await expect(
    refreshFailure.getByRole("button", {
      name: /Refresh account/i,
    }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: refreshFailure,
    captureTarget: row(scenario.Failed),
    id: "quota-compact-refresh-failed",
    extensionDir,
    views: [
      { id: "light", width: 390, height: 1800, theme: "light" },
      { id: "dark", width: 390, height: 1800, theme: "dark" },
    ],
  })
  await page.keyboard.press("Escape")
  await expect(refreshFailure).toHaveCount(0)
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur()
  })
  await page.mouse.move(10, 1700)

  for (const [viewport, width] of [
    ["wide", 1440],
    ["compact", 390],
  ] as const) {
    await page.setViewportSize({ width, height: 1800 })
    await page.goto(`chrome-extension://${extensionId}/options.html#account`)
    await waitForExtensionRoot(page)
    await expect(row(scenario.Missing)).toBeVisible()
    for (const item of cases) {
      await expect(row(item.id)).toBeVisible()
      const toggle = row(item.id).getByRole("button", {
        name: "Balance details",
      })
      if (item.id === scenario.Failed)
        await expect(toggle).toHaveAccessibleDescription(
          "Financial details need attention · Plan allowances · Refresh failed",
        )
      else if (item.id === scenario.Partial)
        await expect(toggle).toHaveAccessibleDescription(
          "Financial details need attention · Incomplete read",
        )
      else
        await expect(toggle).not.toHaveAccessibleDescription(
          /Financial details need attention/,
        )
    }
    await expect(
      row(scenario.Known).getByRole("button", { name: /\$12\.50/ }),
    ).toBeVisible()
    await expect(
      row(scenario.Zero).getByRole("button", {
        name: /^Remaining allowance.*\$0\.00/,
      }),
    ).toBeVisible()
    await expect(
      row(scenario.Large).getByRole("button", {
        name: /^Remaining allowance.*\$12\.3M/,
      }),
    ).toBeVisible()
    await expect(
      row(scenario.Missing).getByRole("button", { name: /Not reported/ }),
    ).toBeVisible()
    await expect(
      row(scenario.Failed).getByRole("button", { name: /Refresh failed/ }),
    ).toBeVisible()
    await expect(
      row(scenario.Stale).getByRole("button", { name: /\$9\.25.*Last known/ }),
    ).toBeVisible()
    await expect(
      row(scenario.Unread).getByRole("button", { name: /Not read yet/ }),
    ).toBeVisible()
    await expect(
      row(scenario.Partial).getByRole("button", {
        name: /\$7\.75.*Incomplete read/,
      }),
    ).toBeVisible()
    await expect(
      row(scenario.Unlimited).getByRole("button", {
        name: /^Remaining allowance.*Unlimited Quota/,
      }),
    ).toBeVisible()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false)
    await captureVisualViews({
      page,
      ready: page.getByRole("heading", { name: "Account Management" }),
      id: `quota-mixed-${viewport}`,
      extensionDir,
      views: [
        { id: "light", width, height: 1800, theme: "light" },
        { id: "dark", width, height: 1800, theme: "dark" },
      ],
    })
  }
})

test("keeps long Chinese summaries readable and opens independent plan amounts", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await forceExtensionLanguage(page, "zh-CN")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  const { end: now } = await freezeBrowserLocalDay(page)
  await seedUserPreferences(worker, {
    currencyType: CURRENCIES.USD,
    autoRefresh: false,
    showTodayCashflow: true,
    balanceHistory: { enabled: true, estimatedTodayIncome: { enabled: true } },
  })
  const id = "multiple"
  const baseUrl = "https://quota-fixture.invalid"
  const scope = accountBalanceScope({ baseUrl, accountId: id })
  const source = {
    adapter: "fixture",
    operation: "plans",
    contractVersion: "1",
    kind: EVIDENCE_KINDS.Reported,
  }
  const labels = [
    "团队共享高级订阅套餐（华东区域工作日高峰时段专享长期续订）",
    "开发者独立套餐",
  ]
  const allowances = accountAllowanceObservation(
    scope,
    [
      {
        source,
        collectionKey: "plans",
        enumeration: FINANCIAL_ENUMERATION.Complete,
        entries: labels.map((label, index) => ({
          id: String(index),
          label,
          collectionKey: "plans",
          identityKind: ALLOWANCE_IDENTITY_KINDS.Upstream,
          validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
          constraint: budgetConstraint({
            asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
            scope,
            source,
            observedAt: now,
            enabled: true,
            limitState: BUDGET_LIMIT_STATES.Finite,
            limit: index ? "100" : "20000",
            used: index ? "87.5" : "7654.321",
            remaining: index ? "12.5" : "12345.679",
          }),
        })),
      },
    ],
    now,
  ).allowances
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id,
      last_sync_time: now,
      site_name: "研发团队生产环境共享账户",
      site_url: baseUrl,
      account_info: {
        quota: undefined,
        allowances,
        today_quota_consumption: 123456789,
        today_income: 98765432,
      },
    }),
  ])
  await page.setViewportSize({ width: 390, height: 1500 })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId(id))
  const summary = row.getByRole("button", { name: /团队共享.*\+1/ })
  await expect(summary).toBeVisible()
  const views = [
    { id: "compact-light", width: 390, height: 1500, theme: "light" as const },
    { id: "compact-dark", width: 390, height: 1500, theme: "dark" as const },
    { id: "wide", width: 1440, height: 1500, theme: "light" as const },
    { id: "wide-dark", width: 1440, height: 1500, theme: "dark" as const },
    ...extraLedgerViews,
  ]
  await captureVisualViews({
    page,
    ready: summary,
    id: "quota-long",
    extensionDir,
    views,
  })
  await page.setViewportSize({ width: 390, height: 1500 })
  const planName = summary.getByText(labels[0]!)
  const extra = summary.getByText("+1", { exact: true })
  await expect(planName).toBeVisible()
  const labelBounds = (await planName.boundingBox())!
  const extraBounds = (await extra.boundingBox())!
  expect.soft(extraBounds.y).toBeLessThan(labelBounds.y + labelBounds.height)
  await summary.click()
  const details = row.getByRole("region", { name: "余额明细" })
  for (const label of labels)
    await expect(details.getByRole("group", { name: label })).toBeVisible()
  await expect(details.getByRole("meter")).toHaveCount(2)
  await expect(details).toContainText("12,345.679")
  await expectAlignedPlanMeters(details)
  await page.setViewportSize({ width: 320, height: 1500 })
  const longName = (await details
    .getByText(labels[0]!, { exact: true })
    .boundingBox())!
  const amount = (await details
    .getByText("USD 12,345.679", { exact: true })
    .boundingBox())!
  expect.soft(amount.y).toBeGreaterThanOrEqual(longName.y + longName.height - 1)
  await page.setViewportSize({ width: 620, height: 1500 })
  await expectInlineSeparators(summary)
  await page.setViewportSize({ width: 390, height: 1500 })
  expect
    .soft(
      await details
        .getByText("USD 12,345.679", { exact: true })
        .evaluate((el) => el.getClientRects().length),
    )
    .toBe(1)
  await captureVisualViews({
    page,
    ready: details,
    captureTarget: row,
    id: "quota-plans",
    extensionDir,
    views,
  })
  await page.setViewportSize({ width: 390, height: 1500 })
  expect
    .soft(
      await summary
        .getByText(labels[0]!)
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    )
    .toBe(true)
  expect
    .soft(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    .toBe(true)
})

test("adapts a stale wallet and a two-plan account without daily readings", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.addInitScript(() =>
    localStorage.setItem("aah_dev_features_unlocked", "true"),
  )
  await page.emulateMedia({ reducedMotion: "reduce" })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    currencyType: CURRENCIES.USD,
    showTodayCashflow: true,
    autoRefresh: false,
    balanceHistory: { enabled: true, estimatedTodayIncome: { enabled: false } },
  })
  const now = Date.now()
  const scenarios = [
    buildDevSiteFinancialScenarios(now, DEV_SITE_FINANCIAL_STATES.Stale).find(
      (item) => item.siteType === SITE_TYPES.ROUTERPARK,
    )!,
    buildDevSiteFinancialScenarios(now).find(
      (item) => item.siteType === SITE_TYPES.FREEMODEL,
    )!,
  ]
  await seedStoredAccounts(
    worker,
    scenarios.map((scenario) =>
      createStoredAccount({
        id: scenario.siteType,
        site_name: "Dev Balance: " + scenario.label,
        site_type: scenario.siteType,
        site_url: scenario.baseUrl,
        last_sync_time: scenario.observedAt,
        account_info: {
          quota: undefined,
          balance: scenario.balance,
          allowances: scenario.allowances,
          subscription:
            scenario.siteType === SITE_TYPES.FREEMODEL
              ? {
                  name: "pro",
                  billingType: "amount",
                  ...subscriptionActivation(
                    true,
                    scenario.balance.positions[0]!.amount.source,
                    scenario.observedAt,
                  ),
                }
              : undefined,
          todayStatsAvailability:
            scenario.siteType === SITE_TYPES.FREEMODEL
              ? createUnsupportedTodayStatsAvailability()
              : createUnavailableTodayStatsAvailability("not_collected"),
        },
      }),
    ),
  )
  await page.setViewportSize({ width: 1440, height: 1400 })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const wallet = page.getByTestId(
    getAccountManagementListItemTestId(SITE_TYPES.ROUTERPARK),
  )
  const plans = page.getByTestId(
    getAccountManagementListItemTestId(SITE_TYPES.FREEMODEL),
  )
  await expect(
    wallet.getByRole("img", { name: "Last known value", exact: true }),
  ).toBeVisible()
  await plans.getByRole("button", { name: "Balance details" }).click()
  const details = plans.getByRole("region", { name: "Balance details" })
  await expect(details.getByRole("meter")).toHaveCount(2)
  const ledgerSection = (name: string) =>
    details
      .locator("section")
      .filter({ has: page.getByRole("heading", { name, exact: true }) })
  const assets = ledgerSection("Balances and assets")
  const allowances = ledgerSection("Plan allowances")
  for (const width of [1440, 620, 390, 320]) {
    await page.setViewportSize({ width, height: 1400 })
    await captureVisualViews({
      page,
      ready: details,
      id: "adaptive-" + width,
      extensionDir,
      views: [
        { id: "light", width, height: 1400, theme: "light" },
        { id: "dark", width, height: 1400, theme: "dark" },
      ],
    })
    const walletAmount = (await wallet
      .getByText("$30.00", { exact: true })
      .boundingBox())!
    const planAmount = (await plans
      .getByText("$17.34", { exact: true })
      .boundingBox())!
    expect
      .soft(
        Math.abs(
          walletAmount.x + walletAmount.width - planAmount.x - planAmount.width,
        ),
      )
      .toBeLessThanOrEqual(1)
    if (width === 320) {
      const meters = await expectAlignedPlanMeters(details)
      expect.soft(Math.min(...meters)).toBeGreaterThan(100)
      const refresh = details.getByRole("button", { name: "Refresh account" })
      expect.soft((await refresh.boundingBox())!.height).toBeLessThanOrEqual(36)
    }
    const a = (await assets.boundingBox())!,
      b = (await allowances.boundingBox())!
    if (width === 1440) {
      expect.soft(Math.abs(a.width - b.width)).toBeLessThan(24)
      expect.soft(Math.abs(a.y - b.y)).toBeLessThan(2)
      expect
        .soft(a.width + b.width)
        .toBeGreaterThan((await details.boundingBox())!.width * 0.9)
    } else expect.soft(b.y).toBeGreaterThan(a.y)
    expect
      .soft(
        await details.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      )
      .toBe(true)
  }
  await expect(
    wallet.getByRole("button", { name: "Balance details" }),
  ).not.toHaveAccessibleDescription("Financial details need attention", {
    timeout: 1500,
  })
  await expect(wallet).not.toContainText("— / —")
  await expect(
    details.getByText("Available credit", { exact: true }),
  ).toHaveCount(1)
  await expect(
    details.getByRole("heading", { name: "Today's activity" }),
  ).toHaveCount(0)
  await expect(allowances.getByText("pro", { exact: true })).toBeVisible()
  await expect(
    allowances.getByText("Subscription active", { exact: true }),
  ).toBeVisible()
  await expect(
    details.getByText("Today's activity · Unavailable", { exact: true }),
  ).toBeVisible()
  const debug = details.getByRole("button", { name: /Technical details/ })
  await expect(debug).toHaveCount(1)
  await expect(debug).toContainText("5")
  await debug.click()
  await expect(details.getByText(/dev-fixture.*@1/).first()).toBeVisible()
  await captureVisualViews({
    page,
    ready: debug,
    captureTarget: plans,
    id: "adaptive-debug",
    extensionDir,
    views: [
      { id: "compact", width: 390, height: 1800, theme: "dark" },
      { id: "wide", width: 1440, height: 1400, theme: "light" },
    ],
  })

  await page.setViewportSize({ width: 390, height: 1200 })
  await page.goto("chrome-extension://" + extensionId + "/" + POPUP_PAGE_PATH)
  await waitForExtensionRoot(page)
  await plans.getByRole("button", { name: "Balance details" }).click()
  await expect(details.getByRole("meter")).toHaveCount(2)
  const collapse = details.getByRole("button", { name: "Collapse" })
  const refresh = details.getByRole("button", { name: "Refresh account" })
  for (const action of [collapse, refresh])
    expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(32)
  await captureVisualViews({
    page,
    ready: details,
    captureTarget: plans,
    id: "adaptive-popup-390",
    extensionDir,
    views: [
      { id: "light", width: 390, height: 1200, theme: "light" },
      { id: "dark", width: 390, height: 1200, theme: "dark" },
    ],
  })
  await collapse.click()
  await expect(details).toHaveCount(0)
  await expect(
    plans.getByRole("button", { name: "Balance details" }),
  ).toBeFocused()
})

for (const language of ["en", "zh-CN"] as const) {
  test(
    "compact freshness stays with its own metric in " + language,
    async ({ page, context, extensionId, extensionDir }) => {
      await forceExtensionLanguage(page, language)
      await stubLlmMetadataIndex(context)
      await page.emulateMedia({ reducedMotion: "reduce" })
      const { end: now } = await freezeBrowserLocalDay(page)
      const worker = await getServiceWorker(context)
      await seedUserPreferences(worker, {
        currencyType: CURRENCIES.USD,
        autoRefresh: false,
        showTodayCashflow: false,
      })
      const hour = 3_600_000
      const historical = (hours: number) =>
        buildDevSiteFinancialScenarios(
          now - (hours - 1) * hour,
          DEV_SITE_FINANCIAL_STATES.Stale,
        ).find((item) => item.siteType === SITE_TYPES.NANOGPT)!
      const current = buildDevSiteFinancialScenarios(now).find(
        (item) => item.siteType === SITE_TYPES.NANOGPT,
      )!
      const together = historical(3)
      const planOnly = historical(2)
      planOnly.balance = current.balance
      const reset = historical(48)
      const resetsAt = now - hour
      reset.balance.positions[0]!.window = {
        start: now - 72 * hour,
        end: resetsAt,
        resetsAt,
        timeZone: "UTC",
      }
      reset.allowances!.entries[0]!.constraint.window = {
        kind: BUDGET_WINDOW_KINDS.Periodic,
        period: BUDGET_PERIODS.Day,
        resetsAt,
      }
      const expired = historical(5)
      expired.allowances!.entries[0]!.validity = {
        kind: BALANCE_VALIDITY_KINDS.Expires,
        at: now - hour,
      }
      const cases = { together, planOnly, reset, expired }
      await seedStoredAccounts(
        worker,
        Object.entries(cases).map(([id, item]) =>
          createStoredAccount({
            id,
            site_name: "NanoGPT · " + id,
            site_type: item.siteType,
            site_url: item.baseUrl,
            last_sync_time: now,
            account_info: {
              quota: undefined,
              balance: item.balance,
              allowances: item.allowances,
              todayStatsAvailability: createUnsupportedTodayStatsAvailability(),
            },
          }),
        ),
      )
      const row = (id: keyof typeof cases) =>
        page.getByTestId(getAccountManagementListItemTestId(id))
      const zh = language === "zh-CN"
      for (const [surface, path, width] of [
        ["desktop", "options.html#account", 1440],
        ["popup", POPUP_PAGE_PATH, 390],
      ] as const) {
        await page.setViewportSize({ width, height: 1100 })
        await page.goto("chrome-extension://" + extensionId + "/" + path)
        await waitForExtensionRoot(page)
        await expect(row("together")).toContainText("8 Input Token")
        await expect(row("expired")).toBeVisible()
        await captureVisualViews({
          page,
          ready: row("together"),
          extensionDir,
          id: "freshness-" + language + "-" + surface,
          views: (["light", "dark"] as const).map((theme) => ({
            id: theme,
            width,
            height: 1100,
            theme,
          })),
        })
        const summary = row("together").getByRole("button", {
          name: /8 Input Token/,
        })
        await expect(summary).toContainText(zh ? "3小时前" : "3h ago")
        await expect(summary).not.toContainText(
          zh ? "最后已知值" : "Last known value",
        )
        await expect(summary).toContainText("+3")
        await expect(summary.getByRole("time")).toHaveCount(1)
        await expect(
          row("planOnly").getByRole("button", { name: /42\.75/ }),
        ).not.toHaveAttribute("title")
        await expect(row("planOnly")).toContainText(
          zh ? /8 Input Token.*2小时前/ : /8 Input Token.*2h ago/,
        )
        await expect(row("reset").getByRole("time")).toHaveCount(1)
        await expect(row("reset")).toContainText(
          zh ? /已重置 · 2天前/ : /Reset · 2d ago/,
        )
        await expect(row("expired")).toContainText(zh ? "已过期" : "Expired")
        await expectInlineSeparators(summary)
      }
    },
  )
}
