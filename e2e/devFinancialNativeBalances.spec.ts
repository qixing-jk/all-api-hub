import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

import {
  POPUP_PAGE_PATH,
  SIDEPANEL_PAGE_PATH,
} from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import {
  ACCOUNT_SITE_TYPE_VALUES,
  SITE_TYPES,
  type AccountSiteType,
} from "~/constants/siteType"
import { getAccountManagementListItemTestId } from "~/features/AccountManagement/testIds"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import type { AccountStorageConfig } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  categorizedNativeBalances,
  nativeBalanceExpectations,
} from "~~/e2e/scenarios/nativeBalanceExpectations"
import {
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
import { parallelizeShardableSpec } from "~~/e2e/utils/parallelizeShardableSpec"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

// Every batch owns its browser and complete fixture inventory. Reused profiles
// retain file order because their browser storage belongs to one shared profile.
parallelizeShardableSpec({ preserveSharedProfileOrder: true })

/** Native and converted rows both disclose secondary balances in the ledger. */
function nativeRowExpectations(siteType: string) {
  const type = siteType as AccountSiteType
  const expected = nativeBalanceExpectations[type]
  expect(expected, siteType).toBeDefined()
  const categories = categorizedNativeBalances[type]
  const multiple = !!categories || type === SITE_TYPES.NANOGPT
  return {
    categories,
    multiple,
    amounts: multiple ? expected.slice(0, 1) : expected,
  }
}

const NATIVE_BALANCE_PHASES = {
  Rows: "native balance rows",
  Details: "native balance details",
  Conversion: "currency conversion",
  Switching: "currency switching",
} as const

type NativeBalanceScenario = {
  phase: (typeof NATIVE_BALANCE_PHASES)[keyof typeof NATIVE_BALANCE_PHASES]
  siteTypes: readonly AccountSiteType[]
  suffix: string
}

// Searching the virtualized list for every row in one pass can exhaust the
// test budget before cleanup. Bound all three per-site phases alike.
// Each batch still creates and verifies the complete fixture inventory.
const nativeBalanceBatchSize = 15
const nativeBalanceBatches: NativeBalanceScenario[] = [
  NATIVE_BALANCE_PHASES.Rows,
  NATIVE_BALANCE_PHASES.Details,
  NATIVE_BALANCE_PHASES.Conversion,
].flatMap((phase) =>
  Array.from(
    {
      length: Math.ceil(
        ACCOUNT_SITE_TYPE_VALUES.length / nativeBalanceBatchSize,
      ),
    },
    (_, index) => ({
      phase,
      siteTypes: ACCOUNT_SITE_TYPE_VALUES.slice(
        index * nativeBalanceBatchSize,
        (index + 1) * nativeBalanceBatchSize,
      ),
      suffix: ` batch ${index + 1}`,
    }),
  ),
)
const nativeBalanceScenarios: NativeBalanceScenario[] = [
  ...nativeBalanceBatches,
  { phase: NATIVE_BALANCE_PHASES.Switching, siteTypes: [], suffix: "" },
]
for (const { phase, siteTypes, suffix } of nativeBalanceScenarios) {
  test(`dev site balance scenarios cover every account type with ${phase}${suffix}`, async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    if (
      process.env.AAH_VISUAL_CAPTURE_DIR &&
      (phase === NATIVE_BALANCE_PHASES.Rows ||
        phase === NATIVE_BALANCE_PHASES.Details)
    ) {
      const { timeout } = test.info()
      if (timeout > 0) test.setTimeout(timeout + 60_000)
    }

    await forceExtensionLanguage(page, "en")
    await stubLlmMetadataIndex(context)
    await page.addInitScript(() =>
      localStorage.setItem("aah_dev_features_unlocked", "true"),
    )
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.addLocatorHandler(
      page.getByRole("button", { name: "Later", exact: true }),
      async (later) => {
        await later.click()
      },
    )
    const worker = await getServiceWorker(context)
    await seedStoredAccounts(worker, [])
    await seedUserPreferences(worker, {
      themeMode: "light",
      currencyType: "USD",
      showTodayCashflow: false,
      autoRefresh: false,
      currencyDisplay: "original",
    })
    await page.goto(`chrome-extension://${extensionId}/options.html#account`)
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: "Dev: Open dev panel" }).click()
    const panel = page.getByRole("dialog", { name: "Dev panel", exact: true })
    await panel
      .getByRole("button", {
        name: "Dev: Add native site balance scenarios",
        exact: true,
      })
      .click()
    await expect(
      panel.getByRole("button", {
        name: `Dev: Clear fixture accounts (${ACCOUNT_SITE_TYPE_VALUES.length})`,
      }),
    ).toBeEnabled()
    const config = await getPlasmoStorageJsonValue<AccountStorageConfig>(
      worker,
      STORAGE_KEYS.ACCOUNTS,
    )
    if (!config) throw new Error("Missing native scenarios")
    if (
      process.env.AAH_BALANCE_FIXTURE_EVIDENCE_DIR &&
      ((phase === NATIVE_BALANCE_PHASES.Rows &&
        siteTypes[0] === ACCOUNT_SITE_TYPE_VALUES[0]) ||
        phase === NATIVE_BALANCE_PHASES.Switching)
    ) {
      const directory = process.env.AAH_BALANCE_FIXTURE_EVIDENCE_DIR
      await mkdir(directory, { recursive: true })
      await writeFile(
        path.join(
          directory,
          phase === NATIVE_BALANCE_PHASES.Rows
            ? "native-scenarios.json"
            : "currency-scenarios.json",
        ),
        JSON.stringify(
          config.accounts.map((account) => ({
            siteType: account.site_type,
            balance: account.account_info.balance,
            allowances: account.account_info.allowances,
          })),
          null,
          2,
        ),
      )
    }
    expect(config.accounts.map((a) => a.site_type).sort()).toEqual(
      [...ACCOUNT_SITE_TYPE_VALUES].sort(),
    )
    for (const account of config.accounts) {
      expect(account.checkIn.automaticExecutionEnabled).toBe(false)
      expect(account.account_info.balance?.subject).toEqual({
        kind: "account",
        accountId: account.id,
      })
    }
    const row = (type: string) => {
      const account = config.accounts.find((a) => a.site_type === type)
      if (!account) throw new Error(`Missing type ${type}`)
      return page.getByTestId(getAccountManagementListItemTestId(account.id))
    }
    await panel
      .getByRole("button", { name: "Dev: View account list", exact: true })
      .click()
    await waitForExtensionRoot(page)
    // The normal list virtualizes large collections; use its search control to inspect each row.
    const search = page.getByRole("textbox", {
      name: "Enter site information or account information to search",
    })
    const show = async (type: string) => {
      await search.fill(`Dev Balance: ${type}`)
      await expect(row(type)).toBeVisible()
      return row(type)
    }
    const batchAccounts = config.accounts.filter((account) =>
      siteTypes.some((type) => type === account.site_type),
    )
    if (phase === NATIVE_BALANCE_PHASES.Rows) {
      for (const account of batchAccounts) {
        const visibleRow = await show(account.site_type)
        const { categories, multiple, amounts } = nativeRowExpectations(
          account.site_type,
        )
        for (const text of amounts) await expect(visibleRow).toContainText(text)
        if (multiple) {
          const toggle = visibleRow.getByRole("button", {
            name: "Balance details",
            exact: true,
          })
          await toggle.click()
          const details = visibleRow.getByRole("region", {
            name: "Balance details",
          })
          for (const [category, amount] of categories ?? []) {
            const position = details
              .getByText(category, { exact: true })
              .locator("..")
            await expect(position).toContainText(
              `USD ${Number(amount.slice(1))}`,
            )
          }
          if (account.site_type === SITE_TYPES.NANOGPT)
            await expect(details).toContainText("1.25 XNO")
          await visibleRow
            .getByRole("button", {
              name: "Collapse · Balance details",
              exact: true,
            })
            .click()
        }
        await captureVisualViews({
          page,
          ready: visibleRow,
          captureTarget: visibleRow,
          id: `all-native-${account.site_type.toLowerCase()}`,
          extensionDir,
          views: [{ id: "light", width: 1440, height: 1000, theme: "light" }],
        })
      }
      if (process.env.AAH_VISUAL_CAPTURE_DIR) {
        for (const type of [
          SITE_TYPES.NEW_API,
          SITE_TYPES.SUB2API,
          SITE_TYPES.RELAYFOR,
          SITE_TYPES.KIMI,
          SITE_TYPES.DAHL,
          SITE_TYPES.CUBENCE,
          SITE_TYPES.FREEMODEL,
        ]) {
          if (!siteTypes.includes(type)) continue
          const visibleRow = await show(type)
          await captureVisualViews({
            page,
            ready: visibleRow,
            captureTarget: visibleRow,
            id: `native-${type.toLowerCase()}`,
            extensionDir,
            views: [
              { id: "light", width: 1440, height: 1000, theme: "light" },
              { id: "dark", width: 390, height: 1000, theme: "dark" },
            ],
          })
        }
      }
    } else if (phase === NATIVE_BALANCE_PHASES.Details) {
      const detailTexts: Record<string, readonly string[]> = {
        [SITE_TYPES.FREEMODEL]: ["5 hours", "Weekly"],
        [SITE_TYPES.KRILL]: ["Daily"],
        [SITE_TYPES.NANOGPT]: ["Daily", "Weekly", "XNO", "Image"],
        [SITE_TYPES.FOXCODE]: [
          "Daily",
          "Weekly",
          "Monthly",
          "Yearly",
          "All time",
        ],
        [SITE_TYPES.SHAREDCHAT]: ["USD", "Daily"],
        [SITE_TYPES.RIGHT_CODE]: ["USD", "Daily"],
        [SITE_TYPES.XIAOEN]: ["Permanent credit", "Daily credit"],
      }
      const supplementalTexts: Record<string, readonly string[]> = {
        [SITE_TYPES.DAHL]: [
          "Token pool",
          "Tokens on keys",
          "1.5 M Token",
          "1 M Token",
        ],
        [SITE_TYPES.NOVITA]: ["Pending charges", "Debt", "3.7"],
      }
      const details = page.getByRole("region", {
        name: "Balance details",
        exact: true,
      })
      for (const { site_type: type } of batchAccounts) {
        const visibleRow = await show(type)
        await visibleRow
          .getByRole("button", { name: "Balance details", exact: true })
          .click()
        await expect(details).toBeVisible()
        expect(await details.innerText()).not.toMatch(
          /Credit type unverified|Funding source unverified|Usage scope unverified|Validity unverified|@standard-usd/,
        )
        for (const text of detailTexts[type] ?? [])
          await expect(details).toContainText(text)
        if (detailTexts[type])
          await captureVisualViews({
            page,
            ready: details,
            captureTarget: details,
            id: `all-native-${type.toLowerCase()}-details`,
            extensionDir,
            views: [{ id: "light", width: 1440, height: 1000, theme: "light" }],
          })
        if (type === SITE_TYPES.NEW_API) {
          const technical = details.getByText("Technical details (debug)", {
            exact: true,
          })
          await technical.click()
          const provenance = details.getByText(
            /new-api\/dev-fixture\/balance@standard-usd\/v1/,
          )
          await expect(provenance).toBeVisible()
          await captureVisualViews({
            page,
            ready: provenance,
            captureTarget: details,
            id: "new-api-debug-details",
            extensionDir,
          })
          await technical.click()
        }
        if (type === SITE_TYPES.FOXCODE && process.env.AAH_VISUAL_CAPTURE_DIR) {
          await details
            .getByText("All time", { exact: true })
            .scrollIntoViewIfNeeded()
          await captureVisualViews({
            page,
            ready: details,
            captureTarget: details,
            id: "native-foxcode-yearly-lifetime",
            extensionDir,
          })
        }
        if (supplementalTexts[type]) {
          for (const text of supplementalTexts[type])
            await expect(details).toContainText(text)
        }
        if (supplementalTexts[type] || type === SITE_TYPES.NANOGPT) {
          await captureVisualViews({
            page,
            ready: details,
            captureTarget: details,
            id: `native-${type.toLowerCase()}-details`,
            extensionDir,
          })
        }
        if (type === SITE_TYPES.NANOGPT || type === SITE_TYPES.NOVITA) {
          const isNanoGpt = type === SITE_TYPES.NANOGPT
          const metric = details.getByText(isNanoGpt ? "8 Image" : "Debt", {
            exact: true,
          })
          await metric.scrollIntoViewIfNeeded()
          await expect(metric).toBeVisible()
          await captureVisualViews({
            page,
            ready: details,
            captureTarget: details,
            id: isNanoGpt
              ? "native-nanogpt-images"
              : "native-novita-charges-debt",
            extensionDir,
          })
        }
        if (type === SITE_TYPES.NANOGPT) {
          await page.keyboard.press("Escape")
        } else {
          await details
            .getByRole("button", { name: "Collapse", exact: true })
            .click()
        }
        await page.mouse.move(0, 0)
        await search.focus()
        await expect(details).not.toBeVisible()
      }
    } else {
      await page.goto(
        `chrome-extension://${extensionId}/options.html#${MENU_ITEM_IDS.BASIC}`,
      )
      await waitForExtensionRoot(page)
      await page.getByRole("button", { name: "CNY (¥)" }).click()
      await page.goto(`chrome-extension://${extensionId}/options.html#account`)
      await waitForExtensionRoot(page)
      if (phase === NATIVE_BALANCE_PHASES.Conversion) {
        for (const account of batchAccounts) {
          const visibleRow = await show(account.site_type)
          const { amounts } = nativeRowExpectations(account.site_type)
          for (const text of amounts) {
            const match = /^\$([\d,.]+)$/.exec(text)
            const converted = match
              ? `¥${(Number(match[1]!.replaceAll(",", "")) * 7.2).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
              : text
            await expect(visibleRow).toContainText(converted)
          }
        }
      } else {
        await expect(await show(SITE_TYPES.NEW_API)).toContainText("¥72.00")
        await expect(await show(SITE_TYPES.SUB2API)).toContainText("¥88.85")
        await expect(await show(SITE_TYPES.KIMI)).toContainText("¥8.00")
        await expect(await show(SITE_TYPES.DAHL)).toContainText("2.5 M Token")
        await page.reload()
        await waitForExtensionRoot(page)
        await expect(await show(SITE_TYPES.NEW_API)).toContainText("¥72.00")
        await expect(await show(SITE_TYPES.SUB2API)).toContainText("¥88.85")
        for (const [entry, width] of [
          [POPUP_PAGE_PATH, 390],
          [SIDEPANEL_PAGE_PATH, 320],
        ] as const) {
          await page.setViewportSize({ width, height: 1000 })
          await page.goto(`chrome-extension://${extensionId}/${entry}`)
          await waitForExtensionRoot(page)
          await expect(await show(SITE_TYPES.RELAYFOR)).toContainText(
            "Permanent credit",
          )
          await expect(await show(SITE_TYPES.NEW_API)).toContainText("¥72.00")
          await expect(await show(SITE_TYPES.SUB2API)).toContainText("¥88.85")
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            ),
          ).toBe(false)
          await captureVisualViews({
            page,
            ready: row(SITE_TYPES.SUB2API),
            id: `native-${entry.replace(".html", "")}`,
            extensionDir,
          })
        }
      }
    }
    await page.goto(`chrome-extension://${extensionId}/options.html#account`)
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: "Dev: Open dev panel" }).click()
    await panel
      .getByRole("button", {
        name: `Dev: Clear fixture accounts (${ACCOUNT_SITE_TYPE_VALUES.length})`,
      })
      .click()
    await expect(
      panel.getByRole("button", { name: "Dev: Clear fixture accounts (0)" }),
    ).toBeDisabled()
  })
}
