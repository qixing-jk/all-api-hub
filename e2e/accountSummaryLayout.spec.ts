import type { Locator, Page } from "@playwright/test"

import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import {
  POPUP_PAGE_PATH,
  SIDEPANEL_PAGE_PATH,
} from "~/constants/extensionPages"
import { CURRENCIES } from "~/constants/money"
import { THEME_ATTRIBUTES, THEME_TEXT_SIZE } from "~/constants/theme"
import { POPUP_TEST_IDS } from "~/entrypoints/popup/testIds"
import {
  ACCOUNT_SUMMARY_ZONES,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { accountBalanceSnapshot } from "~/services/accounts/balanceSnapshot"
import { balancePosition, staleObservation } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  FINANCIAL_COVERAGE,
  FINANCIAL_OBSERVATION_REASONS,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import {
  captureVisualViews,
  lightAndDarkViews,
} from "~~/e2e/utils/visualCapture"
import {
  buildCompleteTodayStatsAvailability,
  buildFinancialIncomeFact,
  buildFinancialPeriodFact,
} from "~~/tests/test-utils/accountTodayStats"

test.use({ isolatedProfile: true })

const POPUP_WIDTH = 410
const DETAILS_WIDTH = 366
const NARROW_WIDTH = 320
const WIDE_WIDTH = 520
const VIEWPORT_HEIGHT = 720
const savedDomain = "saved.example"
const savedUrl = `https://${savedDomain}`

function accountSummary(page: Page) {
  const summary = page.getByRole("region", {
    name: "Financial totals",
    exact: true,
  })
  return { summary, panel: summary.locator("xpath=ancestor::section[1]") }
}

async function expectNoOverflow(panel: Locator) {
  expect
    .soft(await panel.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBe(0)
}

/** Mixed coverage, three native currencies and one legacy balance in the same account list. */
function buildSummaryAccounts() {
  const now = Date.now()
  const accounts = ([CURRENCIES.USD, CURRENCIES.CNY, "EUR"] as const).map(
    (code) => {
      const isUsd = code === CURRENCIES.USD
      const id = code.toLowerCase()
      const asset = { kind: ASSET_KINDS.Currency, code } as const
      const cost = buildFinancialPeriodFact({ accountId: id, value: "3.7" })
      const income = buildFinancialIncomeFact({
        accountId: id,
        asset,
        value: isUsd ? "128.97" : "13275.64",
      })
      const position = balancePosition({
        id: "wallet",
        scope: cost.scope,
        asset,
        source: cost.amount.source,
        observedAt: now,
        value: isUsd ? "17246.84" : "70",
      })
      if (isUsd)
        position.amount = staleObservation(
          position.amount,
          FINANCIAL_OBSERVATION_REASONS.RefreshFailed,
        )
      return createStoredAccount({
        id,
        site_name: isUsd ? "Fengwind" : code,
        site_url: cost.scope.authority,
        account_info: {
          quota: undefined,
          balance: accountBalanceSnapshot(
            cost.scope,
            [position],
            now,
            FINANCIAL_COVERAGE.Complete,
          ),
          settledConsumption: isUsd ? [cost] : [],
          reportedIncome: code === "EUR" ? [] : [income],
          todayStatsAvailability: buildCompleteTodayStatsAvailability({
            consumption: !isUsd
              ? {
                  status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
                  reason: ACCOUNT_TODAY_METRIC_REASONS.NotCollected,
                }
              : { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
          }),
          ...(isUsd && {
            usage: {
              scope: ACCOUNT_USAGE_SCOPES.SiteToday,
              totalRequests: 4,
              cost: {
                scope: cost.scope,
                asset,
                amount: {
                  status: OBSERVATION_STATUSES.Known,
                  source: cost.amount.source,
                  observedAt: now,
                  value: "40.61",
                },
              },
            },
          }),
        },
      })
    },
  )
  return [
    ...accounts,
    createStoredAccount({
      id: "saved",
      configVersion: 8,
      site_url: savedUrl,
      account_info: { quota: 620944030000 },
    }),
  ]
}

test("keeps partial daily totals together and account details reachable", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  const worker = await getServiceWorker(context)
  const basePreferences = {
    refreshOnOpen: false,
    autoRefresh: false,
    currencyDisplay: CURRENCIES.USD,
    currencyType: CURRENCIES.USD,
    showTodayCashflow: true,
  }
  const largeText = { textSize: THEME_TEXT_SIZE.EXTRA_LARGE }
  await seedStoredAccounts(worker, buildSummaryAccounts())
  await seedUserPreferences(worker, basePreferences)

  for (const [path, width] of [
    [SIDEPANEL_PAGE_PATH, NARROW_WIDTH],
    [SIDEPANEL_PAGE_PATH, DETAILS_WIDTH],
    [POPUP_PAGE_PATH, POPUP_WIDTH],
    [SIDEPANEL_PAGE_PATH, WIDE_WIDTH],
  ] as const) {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT })
    await page.goto(`chrome-extension://${extensionId}/${path}`)
    await waitForExtensionRoot(page)
    const { summary, panel } = accountSummary(page)
    const spending = summary.getByRole("region", {
      name: "Today's Consumption",
    })
    const income = summary.getByRole("region", { name: "Today's income" })
    const tokens = summary.getByRole("region", { name: "Tokens today" })
    const primaryZone = summary.locator(
      `[data-summary-zone="${ACCOUNT_SUMMARY_ZONES.Primary}"]`,
    )
    const telemetryZone = summary.locator(
      `[data-summary-zone="${ACCOUNT_SUMMARY_ZONES.Telemetry}"]`,
    )
    await expect(summary).toContainText("$17,256.84")
    await expect(summary).toContainText("Assets · 3")
    await expect(spending).toContainText(/USD\s*3\.70/)
    await expect(income).toContainText(/USD\s*128\.97/)
    await expect(income).toContainText(/USD\s*1,896\.52/)
    await expect(summary).toContainText("Last known value · $1,241,888.06")
    await expect(tokens).toContainText("0")
    await expect(panel).toContainText("Updated at")
    await expect(primaryZone).toContainText("$17,256.84")
    await expect(primaryZone).toContainText(/USD\s*3\.70/u)
    await expect(primaryZone).toContainText(/USD\s*128\.97/u)
    await expect(
      telemetryZone.getByRole("region", { name: "Tokens today" }),
    ).toHaveCount(1)
    await expect(telemetryZone).toContainText("Updated at")
    if (path === POPUP_PAGE_PATH) {
      const firstAccount = page.getByTestId(
        getAccountManagementListItemTestId("eur"),
      )
      await expect(
        firstAccount.getByText("EUR", { exact: true }).first(),
      ).toBeInViewport({ ratio: 1 })
    }
    expect
      .soft(
        await tokens.evaluate((node) => {
          const range = document.createRange()
          range.selectNodeContents(node)
          const boxes = Array.from(range.getClientRects()).filter(
            (rect) => rect.width > 0,
          )
          return (
            Math.max(...boxes.map((rect) => rect.top)) <
            Math.min(...boxes.map((rect) => rect.bottom))
          )
        }),
        `Token label and value share a line at ${width}px`,
      )
      .toBe(true)
    await captureVisualViews({
      page,
      extensionDir,
      ready: summary,
      captureTarget: panel,
      id: `accounts-${width}`,
      views: lightAndDarkViews(width, VIEWPORT_HEIGHT),
    })
    await expect(
      primaryZone.getByRole("region", { name: "Today's Consumption" }),
    ).toHaveCount(1)
    await expect(
      primaryZone.getByRole("region", { name: "Today's income" }),
    ).toHaveCount(1)
    await expect(
      telemetryZone.getByRole("button", { name: "Refresh needed 1" }),
    ).toBeVisible()
    await expect(
      telemetryZone.getByRole("button", { name: "No data 2" }),
    ).toBeVisible()
    await expect(
      telemetryZone.getByRole("button", { name: "4 sites" }),
    ).toBeVisible()
    await expect
      .soft(summary.getByText("Partial daily statistic", { exact: true }))
      .toHaveCount(1)
    await expectNoOverflow(panel)
    if (path === POPUP_PAGE_PATH) {
      await summary.getByRole("button", { name: /\$17,256\.84/ }).click()
      await expect(summary).toContainText("¥120,797.88")
      await summary.getByRole("button", { name: /¥120,797\.88/ }).click()
      await expect(summary).toContainText("$17,246.84")
      await summary.getByRole("button", { name: /\$17,246\.84/ }).click()
      await expect(summary).toContainText("$17,256.84")
    }
    if (width !== DETAILS_WIDTH) continue
    for (const name of [
      "Balance details",
      "Financial totals",
      "Usage by site day",
    ]) {
      const button = name === "Usage by site day" ? /Refresh needed/ : name
      await summary.getByRole("button", { name: button, exact: true }).click()
      const dialog = page.getByRole("dialog", { name, exact: true })
      await expect(dialog).toBeVisible()
      await captureVisualViews({
        page,
        extensionDir,
        ready: dialog,
        id: name.replaceAll(" ", "-").toLowerCase(),
      })
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
    }
  }

  await seedUserPreferences(worker, {
    ...basePreferences,
    currencyDisplay: CURRENCIES.CNY,
    currencyType: CURRENCIES.CNY,
    appearance: largeText,
  })
  await page.setViewportSize({ width: NARROW_WIDTH, height: VIEWPORT_HEIGHT })
  await page.goto(`chrome-extension://${extensionId}/${SIDEPANEL_PAGE_PATH}`)
  await waitForExtensionRoot(page)
  await expect(page.locator("html")).toHaveAttribute(
    THEME_ATTRIBUTES.TEXT_SIZE,
    THEME_TEXT_SIZE.EXTRA_LARGE,
  )
  const { summary, panel } = accountSummary(page)
  await expect(summary).toContainText("¥120,797.88")
  await expectNoOverflow(panel)
  await captureVisualViews({
    page,
    extensionDir,
    ready: summary,
    captureTarget: panel,
    id: "accounts-320-xl-cny",
    views: [
      {
        id: "light",
        theme: "light",
        width: NARROW_WIDTH,
        height: VIEWPORT_HEIGHT,
      },
    ],
  })

  await seedUserPreferences(worker, {
    ...basePreferences,
    showTodayCashflow: false,
    appearance: largeText,
  })
  await page.reload()
  await expect(summary).toContainText("$17,256.84")
  await expect(
    summary.getByRole("region", { name: "Tokens today" }),
  ).toHaveCount(0)
  await expect(summary).toContainText("Last known value · $1,241,888.06")
  await captureVisualViews({
    page,
    extensionDir,
    ready: summary,
    captureTarget: panel,
    id: "accounts-320-xl-disabled",
  })
  const site = await context.newPage()
  await site.route(`${savedUrl}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Saved site</title>",
    }),
  )
  await site.goto(`${savedUrl}/`)
  await site.bringToFront()
  const filter = summary.getByTestId(POPUP_TEST_IDS.detectedSiteFilterButton)
  await expect(filter).toContainText("View")
  const message = filter.getByText(/E2E Example/)
  await expect(message).toBeVisible()
  expect
    .soft(
      await message.evaluate((element) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        range.setEnd(element.firstChild!, "E2E Example".length)
        return range.getBoundingClientRect().width <= element.clientWidth
      }),
      "Detected site name fits before truncation",
    )
    .toBe(true)
  await expectNoOverflow(panel)
  await captureVisualViews({
    page,
    extensionDir,
    ready: summary,
    captureTarget: panel,
    id: "accounts-320-xl-detected",
  })
  await filter.click()
  await expect(page.getByPlaceholder(/Enter site information/)).toHaveValue(
    savedDomain,
  )
  await expect(
    page.getByTestId(getAccountManagementListItemTestId("saved")),
  ).toBeVisible()
  await expect(
    page.getByTestId(getAccountManagementListItemTestId("usd")),
  ).toHaveCount(0)
})
