import type { Locator, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { OPTIONS_TEST_IDS } from "~/entrypoints/options/testIds"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import {
  accountBalanceScope,
  accountBalanceSnapshot,
} from "~/services/accounts/balanceSnapshot"
import { createDefaultAccountStorageConfig } from "~/services/accounts/editing/accountDefaults"
import { balancePosition } from "~/services/amounts/balance"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { AutoCheckinMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import type { AccountStorageConfig, SiteAccount } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccountConfig,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getPlasmoStorageRawValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { buildFinancialPeriodFact } from "~~/tests/test-utils/accountTodayStats"

const ACCOUNT_QUICK_CHECKIN_E2E_STATE_KEY =
  "__aah_account_quick_checkin_e2e_state__"
const WIDE_VIEWPORT_SIZE = { width: 1920, height: 1080 }
const DESKTOP_VIEWPORT_SIZE = { width: 1280, height: 720 }
const MOBILE_VIEWPORT_SIZE = { width: 320, height: 720 }
const ISOLATED_ACCOUNT_PREFERENCES = {
  autoCheckin: {
    ...DEFAULT_PREFERENCES.autoCheckin!,
    globalEnabled: false,
    pretriggerDailyOnUiOpen: false,
  },
}

type AccountQuickCheckinRuntimeState = {
  calls: Array<{
    type: string
    accountIds: string[]
  }>
}

type RuntimeLike = {
  sendMessage?: (message: unknown) => Promise<unknown>
}

type ElementBounds = {
  bottom: number
  height: number
  right: number
  width: number
  x: number
  y: number
}

async function readElementBounds(locator: Locator): Promise<ElementBounds[]> {
  return locator.evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => {
        const box = element.getBoundingClientRect()
        return {
          bottom: box.bottom,
          height: box.height,
          right: box.right,
          width: box.width,
          x: box.x,
          y: box.y,
        }
      }),
  )
}

function elementBoundsOverlap(left: ElementBounds, right: ElementBounds) {
  return (
    left.x < right.right &&
    left.right > right.x &&
    left.y < right.bottom &&
    left.bottom > right.y
  )
}

function isHorizontallyContained(
  bounds: ElementBounds,
  container: { width: number; x: number },
) {
  return (
    bounds.x >= container.x && bounds.right <= container.x + container.width
  )
}

async function openAccountManagement(page: Page, extensionId: string) {
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
}

async function readStoredAccountConfig(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
): Promise<AccountStorageConfig> {
  const raw = await getPlasmoStorageRawValue<unknown>(
    serviceWorker,
    STORAGE_KEYS.ACCOUNTS,
  )

  if (typeof raw !== "string") {
    return createDefaultAccountStorageConfig()
  }

  try {
    return JSON.parse(raw) as AccountStorageConfig
  } catch {
    return createDefaultAccountStorageConfig()
  }
}

async function readStoredAccounts(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
): Promise<SiteAccount[]> {
  const config = await readStoredAccountConfig(serviceWorker)
  return Array.isArray(config.accounts) ? config.accounts : []
}

function getAccountRow(page: Page, accountName: string) {
  return page
    .getByTestId(new RegExp(`^${getAccountManagementListItemTestId("")}`))
    .filter({ hasText: accountName })
}

async function getAccountButtonY(page: Page, accountName: string) {
  const accountButton = getAccountRow(page, accountName)
    .getByRole("button", { name: accountName })
    .first()
  await expect(accountButton).toBeVisible()

  let accountButtonY: number | undefined
  await expect
    .poll(
      async () => {
        accountButtonY = (await accountButton.boundingBox())?.y
        return accountButtonY
      },
      {
        message: `resolve account row position for ${accountName}`,
      },
    )
    .not.toBeUndefined()

  if (accountButtonY === undefined) {
    throw new Error(`Could not resolve account row for ${accountName}`)
  }

  return accountButtonY
}

async function openAccountActionsMenu(page: Page, accountName: string) {
  const row = getAccountRow(page, accountName)
  await row.hover()
  const trigger = row.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.rowMoreActionsButton,
  )
  await expect(trigger).toHaveAttribute("aria-expanded", "false")
  // A closed Radix menu remains mounted during its exit animation.
  await expect(page.getByRole("menu", { includeHidden: true })).toHaveCount(0)
  await trigger.click()
}

async function readAccountQuickCheckinRuntimeState(
  page: Page,
): Promise<AccountQuickCheckinRuntimeState> {
  return await page.evaluate((stateKey) => {
    try {
      const raw = window.sessionStorage.getItem(stateKey)
      return raw
        ? (JSON.parse(raw) as AccountQuickCheckinRuntimeState)
        : { calls: [] }
    } catch {
      return { calls: [] }
    }
  }, ACCOUNT_QUICK_CHECKIN_E2E_STATE_KEY)
}

test.beforeEach(async ({ context, page }) => {
  await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
  await seedUserPreferences(
    await getServiceWorker(context),
    ISOLATED_ACCOUNT_PREFERENCES,
  )
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
})

test("seeding accounts waits for an earlier account transaction to finish", async ({
  context,
}) => {
  const worker = await getServiceWorker(context)
  const lock = STORAGE_LOCKS.ACCOUNT_STORAGE
  const pending = await worker.evaluateHandle(
    async ({ lock, key }) => {
      let acquired!: () => void
      let release!: () => void
      const ready = new Promise<void>((resolve) => {
        acquired = resolve
      })
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const finished = navigator.locks.request(lock, async () => {
        const previous = await chrome.storage.local.get(key)
        acquired()
        await gate
        if (key in previous) await chrome.storage.local.set(previous)
        else await chrome.storage.local.remove(key)
      })
      await ready
      return { release, finished }
    },
    { lock, key: STORAGE_KEYS.ACCOUNTS },
  )
  const account = createStoredAccount()
  let completed = false
  const seed = seedStoredAccounts(worker, [account]).then(() => {
    completed = true
  })
  try {
    // Release only after observing a queued writer or an unsafe completed seed.
    await expect
      .poll(
        async () =>
          completed ||
          (await worker.evaluate(
            async (name) =>
              (await navigator.locks.query()).pending?.some(
                (item) => item.name === name,
              ),
            lock,
          )),
      )
      .toBe(true)
  } finally {
    await pending.evaluate(async ({ release, finished }) => {
      release()
      await finished
    })
    await seed
  }
  expect((await readStoredAccounts(worker)).map(({ id }) => id)).toEqual([
    account.id,
  ])
})

test("keeps account management controls reachable across constrained widths", async ({
  context,
  extensionId,
  page,
}) => {
  await page.setViewportSize(DESKTOP_VIEWPORT_SIZE)

  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "responsive-header-account",
      site_name: "Responsive Header Account",
      site_url: "https://account.example.invalid",
      disabled: true,
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
        customCheckIn: { url: "https://check-in.example.invalid" },
      }),
    }),
  ])

  await openAccountManagement(page, extensionId)

  const headerActionGroup = page.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.headerActions,
  )
  const requiredHeaderActions = [
    page.getByRole("button", { name: "Refresh", exact: true }),
    page.getByRole("button", {
      name: "Refresh disabled accounts",
      exact: true,
    }),
    page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.externalCheckInButton),
    page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.bookmarkImportButton),
    page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.dedupeScanButton),
    page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton),
  ]
  for (const action of requiredHeaderActions) {
    await expect(action.first()).toBeVisible()
  }

  const headerActions = headerActionGroup.getByRole("button")
  const contentCard = page.getByTestId(OPTIONS_TEST_IDS.contentCard)
  await expect(contentCard).toBeVisible()

  async function expectHeaderActionsContained(
    viewportSize: { width: number; height: number },
    alignment: "left" | "right",
  ) {
    await page.setViewportSize(viewportSize)

    await expect
      .poll(async () => {
        const contentCardBox = await contentCard.boundingBox()
        const headerActionGroupBox = await headerActionGroup.boundingBox()
        const boxes = await readElementBounds(headerActions)

        const rowEdges = new Map<number, number>()
        const alignsRight = alignment === "right"
        for (const box of boxes) {
          const rowCenter = Math.round(box.y + box.height / 2)
          rowEdges.set(
            rowCenter,
            alignsRight
              ? Math.max(rowEdges.get(rowCenter) ?? 0, box.right)
              : Math.min(rowEdges.get(rowCenter) ?? Infinity, box.x),
          )
        }
        const actionGroupEdge = headerActionGroupBox
          ? headerActionGroupBox.x +
            (alignsRight ? headerActionGroupBox.width : 0)
          : 0
        const rowAlignmentError = Math.max(
          ...Array.from(rowEdges.values()).map((edge) =>
            Math.abs(edge - actionGroupEdge),
          ),
        )

        return {
          hasLayout: Boolean(contentCardBox && headerActionGroupBox),
          actionsContained: Boolean(
            contentCardBox &&
            boxes.every((box) => isHorizontallyContained(box, contentCardBox)),
          ),
          actionsWrapped: rowEdges.size > 1,
          rowsAligned: rowAlignmentError <= 1,
        }
      })
      .toEqual({
        hasLayout: true,
        actionsContained: true,
        actionsWrapped: true,
        rowsAligned: true,
      })

    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true)
  }

  await expectHeaderActionsContained(DESKTOP_VIEWPORT_SIZE, "right")
  await expectHeaderActionsContained(MOBILE_VIEWPORT_SIZE, "left")

  const accountList = page.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.accountListView,
  )
  const accountListHeader = page.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.accountListHeader,
  )
  const accountListSortControls = page.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.accountListSortControls,
  )
  const accountListUtilities = page.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.accountListUtilities,
  )
  const requiredAccountListHeaderActions = [
    page.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountListSortDirectionButton,
    ),
    page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountListSortMenuButton),
    page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountListReorderButton),
    page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountListBulkManageButton),
    page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton),
  ]
  await page.setViewportSize(DESKTOP_VIEWPORT_SIZE)
  for (const action of requiredAccountListHeaderActions) {
    await expect(action).toHaveCount(1)
    await expect(action).toBeVisible()
  }

  const accountSearchInput = accountList.locator('input[type="text"]').first()
  const accountFilterControls = accountList.locator(
    '[data-testid^="account-filter-"]',
  )

  async function expectAccountListHeaderLayout(viewportSize: {
    height: number
    width: number
  }) {
    await page.setViewportSize(viewportSize)

    await expect
      .poll(async () => {
        const listBox = await accountList.boundingBox()
        const headerBox = await accountListHeader.boundingBox()
        const sortControlsBox = await accountListSortControls.boundingBox()
        const utilitiesBox = await accountListUtilities.boundingBox()
        const headerButtons = await readElementBounds(
          accountListHeader.getByRole("button"),
        )
        const controlBoxes = [
          ...(await readElementBounds(accountSearchInput)),
          ...(await readElementBounds(accountFilterControls)),
          ...headerButtons,
        ]
        const hasOverlappingControls = controlBoxes.some((box, index) =>
          controlBoxes
            .slice(index + 1)
            .some((other) => elementBoundsOverlap(box, other)),
        )
        return {
          hasLayout: Boolean(
            listBox && headerBox && sortControlsBox && utilitiesBox,
          ),
          buttonsContained: Boolean(
            listBox &&
            controlBoxes.every((box) => isHorizontallyContained(box, listBox)),
          ),
          hasOverlappingControls,
        }
      })
      .toEqual({
        hasLayout: true,
        buttonsContained: true,
        hasOverlappingControls: false,
      })
  }

  await expectAccountListHeaderLayout(WIDE_VIEWPORT_SIZE)
  await expectAccountListHeaderLayout(DESKTOP_VIEWPORT_SIZE)
  await expectAccountListHeaderLayout(MOBILE_VIEWPORT_SIZE)

  await page.setViewportSize(DESKTOP_VIEWPORT_SIZE)
  await expect
    .poll(async () => {
      const [searchBox] = await readElementBounds(accountSearchInput)
      const headerBox = await accountListHeader.boundingBox()
      return Boolean(searchBox && headerBox && searchBox.bottom <= headerBox.y)
    })
    .toBe(true)

  await page.setViewportSize(WIDE_VIEWPORT_SIZE)
  await expect
    .poll(async () => {
      const buttonBoxes = await readElementBounds(
        accountListHeader.getByRole("button"),
      )
      if (buttonBoxes.length === 0) return false
      const rowCenters = buttonBoxes.map((box) => box.y + box.height / 2)
      return Math.max(...rowCenters) - Math.min(...rowCenters) <= 2
    })
    .toBe(true)

  const externalCheckInAction = page.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.externalCheckInButton,
  )
  const constrainedWidthStressLabel =
    "Open every available external check-in action in a separate page"
  await externalCheckInAction.evaluate((action, label) => {
    const textNode = Array.from(action.childNodes).find(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    )
    if (!textNode) {
      throw new Error("Could not resolve the external check-in action label")
    }
    textNode.textContent = label
  }, constrainedWidthStressLabel)
  await expect(
    page.getByRole("button", {
      name: constrainedWidthStressLabel,
      exact: true,
    }),
  ).toBeVisible()
  await expectHeaderActionsContained(MOBILE_VIEWPORT_SIZE, "left")
})

test("keeps the add account dialog open when text selection ends over its backdrop", async ({
  extensionId,
  page,
}) => {
  await openAccountManagement(page, extensionId)

  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton).click()

  const panel = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)
  const positioner = page.locator('[data-slot="modal-positioner"]')
  const heading = panel.getByRole("heading", { name: "Add Account" })
  await expect(panel).toBeVisible()
  await expect(positioner).toBeVisible()
  await expect(heading).toBeVisible()

  const [headingBox, panelBox, positionerBox] = await Promise.all([
    heading.boundingBox(),
    panel.boundingBox(),
    positioner.boundingBox(),
  ])
  if (!headingBox || !panelBox || !positionerBox) {
    throw new Error("Could not resolve add account dialog geometry")
  }

  await page.mouse.move(
    headingBox.x + headingBox.width / 2,
    headingBox.y + headingBox.height / 2,
  )
  await page.mouse.down()
  await page.mouse.move(
    Math.max(positionerBox.x + 1, panelBox.x - 8),
    headingBox.y + headingBox.height / 2,
    { steps: 10 },
  )
  await page.mouse.up()

  await expect(panel).toBeVisible()
})

test("disables and re-enables a stored account from account management", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "stored-account-1",
      site_name: "Toggle Account",
      site_url: "https://toggle.example.com",
      account_info: {
        id: "11",
        username: "toggle-user",
        access_token: "toggle-token",
      },
    }),
  ])

  await openAccountManagement(page, extensionId)

  await expect(
    page.getByRole("button", { name: "Toggle Account" }),
  ).toBeVisible()

  await openAccountActionsMenu(page, "Toggle Account")
  await page
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowDisableToggleMenuItem)
    .click()

  await expect(
    page.locator(
      `[data-testid="${ACCOUNT_MANAGEMENT_TEST_IDS.accountListView}"] [data-disabled="true"]`,
    ),
  ).toContainText("Toggle Account")

  await expect
    .poll(async () => {
      const accounts = await readStoredAccounts(serviceWorker)
      return accounts.find((account) => account.id === "stored-account-1")
        ?.disabled
    })
    .toBe(true)

  await openAccountActionsMenu(page, "Toggle Account")
  await expect(page.getByText("Enable account", { exact: true })).toBeVisible()
  await page
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowDisableToggleMenuItem)
    .click()

  await expect(
    page.locator(
      `[data-testid="${ACCOUNT_MANAGEMENT_TEST_IDS.accountListView}"] [data-disabled="true"]`,
    ),
  ).toHaveCount(0)

  await expect
    .poll(async () => {
      const accounts = await readStoredAccounts(serviceWorker)
      return accounts.find((account) => account.id === "stored-account-1")
        ?.disabled
    })
    .toBe(false)
})

test("keeps the full account list stable when an account moves to the disabled group", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const targetId = "move-to-disabled-target"
  const accounts = Array.from({ length: 36 }, (_, index) =>
    createStoredAccount({
      id: index === 0 ? targetId : `stable-account-${index}`,
      site_name:
        index === 0
          ? "AAA Move To Disabled Target"
          : `Stable Account ${String(index).padStart(2, "0")}`,
      site_url: `https://stable-${index}.example.com`,
      account_info: {
        id: String(index + 1),
        username: `stable-user-${index}`,
        access_token: `stable-token-${index}`,
      },
    }),
  )
  await seedStoredAccounts(serviceWorker, accounts)

  await openAccountManagement(page, extensionId)

  const listHeader = page.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.accountListHeader,
  )
  await expect(listHeader).toBeVisible()
  const scrollBefore = await page.evaluate(() => window.scrollY)

  await openAccountActionsMenu(page, "AAA Move To Disabled Target")
  await page
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowDisableToggleMenuItem)
    .click()

  await expect
    .poll(async () => {
      const storedAccounts = await readStoredAccounts(serviceWorker)
      return storedAccounts.find((account) => account.id === targetId)?.disabled
    })
    .toBe(true)

  await expect(listHeader).toBeVisible()
  const scrollAfter = await page.evaluate(() => window.scrollY)
  expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThanOrEqual(2)

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  const movedRow = page.getByTestId(
    getAccountManagementListItemTestId(targetId),
  )
  await expect(movedRow).toBeVisible()
  const viewport = page.viewportSize()
  expect(viewport).not.toBeNull()
  // Scrolling can remount virtualized rows between visibility and geometry
  // reads. Check the complete viewport condition against one current box.
  await expect
    .poll(
      async () => {
        const box = await movedRow.boundingBox()
        return (
          box !== null &&
          box.y >= 0 &&
          box.y + box.height <= (viewport?.height ?? 0)
        )
      },
      { message: "disabled account row is fully inside the viewport" },
    )
    .toBe(true)

  await openAccountActionsMenu(page, "AAA Move To Disabled Target")
  await page
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowDisableToggleMenuItem)
    .click()
  await expect
    .poll(async () => {
      const storedAccounts = await readStoredAccounts(serviceWorker)
      return storedAccounts.find((account) => account.id === targetId)?.disabled
    })
    .toBe(false)

  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(listHeader).toBeVisible()
  await expect(movedRow).toBeVisible()
})

test("deletes a stored account from account management and removes it from storage", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "stored-account-1",
      site_name: "Delete Account",
      site_url: "https://delete.example.com",
      account_info: {
        id: "12",
        username: "delete-user",
        access_token: "delete-token",
      },
    }),
  ])

  await openAccountManagement(page, extensionId)

  await expect(
    page.getByRole("button", { name: "Delete Account" }),
  ).toBeVisible()

  await openAccountActionsMenu(page, "Delete Account")
  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowDeleteMenuItem).click()

  const dialog = page.getByRole("dialog")
  await expect(
    dialog.getByRole("heading", { name: "Delete Account" }),
  ).toBeVisible()
  await dialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.deleteConfirmButton)
    .click()

  await expect(
    page.getByRole("button", { name: "Delete Account" }),
  ).toHaveCount(0)

  await expect
    .poll(async () => {
      const accounts = await readStoredAccounts(serviceWorker)
      return accounts.some((account) => account.id === "stored-account-1")
    })
    .toBe(false)
})

test("runs quick check-in for the selected eligible account from account management", async ({
  context,
  extensionId,
  page,
}) => {
  await page.addInitScript(
    ({ getStatusAction, runNowAction, stateKey }) => {
      const defaultState: AccountQuickCheckinRuntimeState = {
        calls: [],
      }

      const readState = (): AccountQuickCheckinRuntimeState => {
        try {
          const raw = window.sessionStorage.getItem(stateKey)
          return raw ? JSON.parse(raw) : { ...defaultState }
        } catch {
          return { ...defaultState }
        }
      }

      const writeState = (nextState: AccountQuickCheckinRuntimeState) => {
        window.sessionStorage.setItem(stateKey, JSON.stringify(nextState))
      }

      const readAccountIds = (message: unknown): string[] => {
        if (typeof message !== "object" || message === null) {
          return []
        }

        const data = (message as Record<string, unknown>).data
        if (typeof data !== "object" || data === null) {
          return []
        }

        const accountIds = (data as Record<string, unknown>).accountIds
        return Array.isArray(accountIds)
          ? accountIds.filter(
              (accountId): accountId is string => typeof accountId === "string",
            )
          : []
      }

      const patchRuntime = (runtime: RuntimeLike | undefined) => {
        if (!runtime || typeof runtime.sendMessage !== "function") {
          return
        }

        const originalSendMessage = runtime.sendMessage.bind(runtime)

        Object.defineProperty(runtime, "sendMessage", {
          configurable: true,
          writable: true,
          value: async (message: unknown) => {
            const type =
              typeof message === "object" &&
              message !== null &&
              "type" in message
                ? String((message as { type?: unknown }).type ?? "unknown")
                : "unknown"

            if (type !== runNowAction && type !== getStatusAction) {
              return await originalSendMessage(message)
            }

            const accountIds = readAccountIds(message)

            const nextState = {
              calls: [...readState().calls, { type, accountIds }],
            }

            writeState(nextState)

            if (type === runNowAction) {
              return { res: { success: true } }
            }

            return {
              res: {
                success: true,
                data: {
                  perAccount: {
                    "quick-checkin-account": {
                      accountId: "quick-checkin-account",
                      accountName: "Quick Check-in Account",
                      status: "success",
                      message: "check-in completed",
                      timestamp: Date.parse("2026-03-29T12:00:00.000Z"),
                    },
                  },
                },
              },
            }
          },
        })
      }

      patchRuntime(globalThis.chrome?.runtime)

      const browserRuntime = globalThis.browser?.runtime as
        RuntimeLike | undefined

      if (browserRuntime && browserRuntime !== globalThis.chrome?.runtime) {
        patchRuntime(browserRuntime)
      }
    },
    {
      getStatusAction: AutoCheckinMessageTypes.GetStatus,
      runNowAction: AutoCheckinMessageTypes.RunNow,
      stateKey: ACCOUNT_QUICK_CHECKIN_E2E_STATE_KEY,
    },
  )

  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "quick-checkin-account",
      site_name: "Quick Check-in Account",
      site_url: "https://checkin.example.com",
      account_info: {
        id: "41",
        username: "checkin-user",
        access_token: "checkin-token",
      },
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    }),
  ])

  await openAccountManagement(page, extensionId)

  await openAccountActionsMenu(page, "Quick Check-in Account")
  await page
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowQuickCheckinMenuItem)
    .click()

  await expect
    .poll(() => readAccountQuickCheckinRuntimeState(page))
    .toEqual({
      calls: [
        {
          type: AutoCheckinMessageTypes.RunNow,
          accountIds: ["quick-checkin-account"],
        },
        {
          type: AutoCheckinMessageTypes.GetStatus,
          accountIds: [],
        },
      ],
    })

  await expect(
    page.getByText("Quick Check-in Account: check-in completed"),
  ).toBeVisible()
})

test("pins and unpins an account from account management while persisting pinned order", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccountConfig(serviceWorker, {
    accounts: [
      createStoredAccount({
        id: "stored-account-1",
        site_name: "Alpha Account",
        site_url: "https://alpha.example.com",
        account_info: {
          id: "31",
          username: "alpha-user",
          access_token: "alpha-token",
        },
      }),
      createStoredAccount({
        id: "stored-account-2",
        site_name: "Pinned Candidate",
        site_url: "https://pinned.example.com",
        account_info: {
          id: "32",
          username: "pinned-user",
          access_token: "pinned-token",
        },
      }),
    ],
    orderedAccountIds: ["stored-account-1", "stored-account-2"],
  })

  await openAccountManagement(page, extensionId)

  await expect(
    page.getByRole("button", { name: "Alpha Account" }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Pinned Candidate" }),
  ).toBeVisible()

  expect(await getAccountButtonY(page, "Alpha Account")).toBeLessThan(
    await getAccountButtonY(page, "Pinned Candidate"),
  )

  await openAccountActionsMenu(page, "Pinned Candidate")
  await page
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowPinToggleMenuItem)
    .click()

  await expect
    .poll(async () => {
      const config = await readStoredAccountConfig(serviceWorker)
      return [...(config.pinnedAccountIds ?? [])]
    })
    .toEqual(["stored-account-2"])

  await expect(
    getAccountRow(page, "Pinned Candidate").getByRole("button", {
      name: "Unpin account",
    }),
  ).toBeVisible()

  expect(await getAccountButtonY(page, "Pinned Candidate")).toBeLessThan(
    await getAccountButtonY(page, "Alpha Account"),
  )

  await openAccountActionsMenu(page, "Pinned Candidate")
  await page
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowPinToggleMenuItem)
    .click()

  await expect
    .poll(async () => {
      const config = await readStoredAccountConfig(serviceWorker)
      return [...(config.pinnedAccountIds ?? [])]
    })
    .toEqual([])

  expect(await getAccountButtonY(page, "Alpha Account")).toBeLessThan(
    await getAccountButtonY(page, "Pinned Candidate"),
  )
})

test("shows the empty duplicate-cleanup state when no duplicate accounts are found", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "unique-account-1",
      site_name: "Unique One",
      site_url: "https://unique-one.example.com",
      account_info: {
        id: "71",
        username: "unique-one-user",
        access_token: "unique-one-token",
      },
    }),
    createStoredAccount({
      id: "unique-account-2",
      site_name: "Unique Two",
      site_url: "https://unique-two.example.com",
      account_info: {
        id: "72",
        username: "unique-two-user",
        access_token: "unique-two-token",
      },
    }),
  ])

  await openAccountManagement(page, extensionId)

  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.dedupeScanButton).click()

  const dialog = page.getByRole("dialog")
  await expect(
    dialog.getByRole("heading", { name: "Duplicate account detection" }),
  ).toBeVisible()
  await expect(dialog.getByText("Exact duplicates · 0")).toBeVisible()
  await expect(
    dialog.getByText("Possible duplicate accounts · 0"),
  ).toBeVisible()
  await expect(
    dialog.getByText("No exact duplicate accounts found."),
  ).toBeVisible()
  await expect(
    dialog.getByRole("button", { name: "Preview deletion" }),
  ).toHaveCount(0)
})

test("cleans duplicate accounts after preview confirmation and prunes stale references", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const nativeConsumption = buildFinancialPeriodFact({
    accountId: "dup-delete",
    value: "0.123456789123456789",
    coverage: "partial",
  })
  nativeConsumption.scope.authority = "https://duplicate.example.com"
  const now = nativeConsumption.window.start + 12 * 60 * 60_000
  await page.clock.setFixedTime(now)
  const duplicateScope = accountBalanceScope({
    baseUrl: "https://duplicate.example.com/panel",
    accountId: "dup-keep",
  })
  await seedStoredAccountConfig(serviceWorker, {
    accounts: [
      createStoredAccount({
        id: "dup-keep",
        site_name: "Duplicate Example",
        site_url: "https://duplicate.example.com/panel",
        updated_at: 200,
        created_at: 200,
        account_info: {
          id: "55",
          username: "keep-user",
          access_token: "keep-token",
          today_quota_consumption: 1_625_000,
          today_income: undefined,
          balance: accountBalanceSnapshot(
            duplicateScope,
            [
              balancePosition({
                id: "expiring-credit",
                scope: duplicateScope,
                asset: { kind: "currency", code: "USD" },
                value: "80",
                observedAt: now - 2000,
                validity: { kind: "expires", at: now - 1000 },
                source: {
                  adapter: "fixture",
                  operation: "wallet",
                  contractVersion: "1",
                  kind: "reported",
                },
              }),
            ],
            now,
            "partial",
          ),
        },
      }),
      createStoredAccount({
        id: "dup-delete",
        site_name: "Duplicate Example",
        site_url: "https://duplicate.example.com/v1",
        updated_at: 100,
        created_at: 100,
        account_info: {
          id: "55",
          username: "delete-user",
          access_token: "delete-token",
          settledConsumption: [nativeConsumption],
        },
      }),
      createStoredAccount({
        id: "unique-account",
        site_name: "Unique Example",
        site_url: "https://unique.example.com",
        account_info: {
          id: "99",
          username: "unique-user",
          access_token: "unique-token",
        },
      }),
    ],
    pinnedAccountIds: ["dup-keep"],
    orderedAccountIds: ["dup-keep", "dup-delete", "unique-account"],
  })

  await openAccountManagement(page, extensionId)

  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.dedupeScanButton).click()

  const dialog = page.getByRole("dialog")
  await expect(
    dialog.getByRole("heading", { name: "Duplicate account detection" }),
  ).toBeVisible()
  await expect(
    dialog.getByText("1 duplicate set(s) · 1 account(s) to delete"),
  ).toBeVisible()

  const duplicateGroup = dialog
    .locator("fieldset")
    .filter({ hasText: "https://duplicate.example.com" })
  await expect(duplicateGroup).toHaveCount(1)
  await captureVisualViews({
    page,
    ready: duplicateGroup,
    captureTarget: dialog,
    id: "dedupe-financial-cards",
    extensionDir,
    views: [
      { id: "light", width: 1280, height: 900, theme: "light" },
      { id: "dark", width: 390, height: 900, theme: "dark" },
    ],
  })
  const detailsToggle = dialog.locator(
    'button[aria-controls="dedupe-account-details-dup-keep"]',
  )
  await detailsToggle.click()
  const accountDetails = dialog.locator("#dedupe-account-details-dup-keep")
  await expect(accountDetails).toContainText("Balance")
  await expect(accountDetails).toContainText("3.25")
  await expect(accountDetails).toContainText("Expired")
  await expect(
    accountDetails.getByText("Partial", { exact: true }),
  ).toBeVisible()
  await expect(accountDetails).toContainText("Older record; refresh to confirm")
  await expect(
    accountDetails.getByText("dup-keep", { exact: true }),
  ).toHaveCount(0)
  await expect(
    accountDetails.getByText("access_token", { exact: true }),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: accountDetails,
    captureTarget: accountDetails,
    id: "dedupe-financial-details",
    extensionDir,
    views: [
      { id: "light", width: 1280, height: 900, theme: "light" },
      { id: "dark", width: 390, height: 900, theme: "dark" },
    ],
  })
  const referenceAmount = accountDetails.getByText(/USD\s*3\.25/).last()
  await referenceAmount.scrollIntoViewIfNeeded()
  await captureVisualViews({
    page,
    ready: referenceAmount,
    captureTarget: referenceAmount.locator("..").locator(".."),
    id: "dedupe-financial-reference-lower",
    extensionDir,
    views: [
      { id: "light", width: 1280, height: 900, theme: "light" },
      { id: "dark", width: 390, height: 900, theme: "dark" },
    ],
  })
  await detailsToggle.click()

  const nativeToggle = dialog.locator(
    'button[aria-controls="dedupe-account-details-dup-delete"]',
  )
  await nativeToggle.click()
  const nativeDetails = dialog.locator("#dedupe-account-details-dup-delete")
  await expect(
    nativeDetails.getByRole("definition").filter({
      hasText: /USD\s*0\.123456789123456789(?=\s*·)/u,
    }),
  ).toBeVisible()
  await expect(nativeDetails).toContainText("Partial daily statistic")
  await nativeToggle.click()

  await page.evaluate(() => {
    localStorage.setItem("aah_dev_features_unlocked", "true")
    window.dispatchEvent(new CustomEvent("aah_dev_features_changed"))
  })
  await detailsToggle.click()
  const technical = accountDetails
    .locator("details")
    .filter({ hasText: "Account ID" })
  await expect(technical.getByText("dup-keep", { exact: true })).toBeHidden()
  await technical.locator("summary").click()
  await expect(technical.getByText("dup-keep", { exact: true })).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: technical,
    captureTarget: technical,
    id: "dedupe-technical-expanded",
  })
  await technical.locator("summary").click()
  await detailsToggle.click()
  await page.evaluate(() => {
    localStorage.removeItem("aah_dev_features_unlocked")
    window.dispatchEvent(new CustomEvent("aah_dev_features_changed"))
  })

  const radios = duplicateGroup.getByRole("radio")
  await expect(radios).toHaveCount(2)
  await radios.nth(1).click()

  await dialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.dedupePreviewDeleteButton)
    .click()

  const confirmDialog = page.getByRole("dialog", {
    name: "Delete duplicate accounts",
  })
  await expect(
    confirmDialog.getByText("1 pinned account will be deleted."),
  ).toBeVisible()
  await expect(
    confirmDialog.getByText("Keep: Duplicate Example · delete-user"),
  ).toBeVisible()
  await expect(
    confirmDialog.getByText("Delete: Duplicate Example · keep-user"),
  ).toBeVisible()
  await confirmDialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.dedupeConfirmDeleteButton)
    .click()

  await expect(
    page.getByRole("button", { name: "Scan duplicates" }),
  ).toBeVisible()

  await expect
    .poll(async () => {
      const config = await readStoredAccountConfig(serviceWorker)
      return {
        accountIds: (config.accounts ?? []).map((account) => account.id).sort(),
        pinnedAccountIds: [...(config.pinnedAccountIds ?? [])],
        orderedAccountIds: [...(config.orderedAccountIds ?? [])],
      }
    })
    .toEqual({
      accountIds: ["dup-delete", "unique-account"],
      pinnedAccountIds: [],
      orderedAccountIds: ["dup-delete", "unique-account"],
    })
})

test("explains open-tab priority and restores field order when disabled", async ({
  context,
  extensionId,
  page,
}, testInfo) => {
  const serviceWorker = await getServiceWorker(context)
  await seedUserPreferences(serviceWorker, {
    ...ISOLATED_ACCOUNT_PREFERENCES,
    sortField: "name",
    sortOrder: "asc",
  })
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "context-normal",
      site_name: "Alpha Account",
      site_url: "https://alpha-account.example.com",
    }),
    createStoredAccount({
      id: "context-open",
      site_name: "Zulu Browsing Match",
      site_url: "https://zulu-browsing.example.com",
    }),
  ])
  await context.route("https://zulu-browsing.example.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Zulu Browsing Match</title><p>Example site</p>",
    }),
  )
  const siteTab = await context.newPage()
  await siteTab.goto("https://zulu-browsing.example.com/")
  await openAccountManagement(page, extensionId)
  const openRow = page.getByTestId(
    getAccountManagementListItemTestId("context-open"),
  )
  const badge = openRow.getByText("Related page open", { exact: true })
  await expect(badge).toBeVisible()
  await expect(badge).toHaveAccessibleDescription(
    /site or configured check-in or redeem page is open/,
  )
  // The site tab was opened after the options tab. Activate options before
  // exercising keyboard focus and the tooltip it opens.
  await page.bringToFront()
  await badge.focus()
  await expect(page.getByRole("tooltip")).toContainText(
    "before unrelated pinned accounts",
  )
  const rows = page.getByTestId(/^account-management-account-list-item-/)
  await expect(rows.first()).toHaveAttribute(
    "data-testid",
    getAccountManagementListItemTestId("context-open"),
  )
  await page.screenshot({
    path: testInfo.outputPath("context-priority-desktop.png"),
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(badge).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("context-priority-narrow.png"),
  })
  await page.setViewportSize(DESKTOP_VIEWPORT_SIZE)
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=accountManagement&anchor=sorting-priority#basic`,
  )
  const openTabsSwitch = page.getByRole("switch", {
    name: "Prioritize accounts matching other open tabs",
    exact: true,
  })
  await expect(openTabsSwitch).toBeChecked()
  await openTabsSwitch.click()
  await expect(openTabsSwitch).not.toBeChecked()
  await page.screenshot({
    path: testInfo.outputPath("context-priority-settings.png"),
    fullPage: true,
  })
  await openAccountManagement(page, extensionId)
  await expect(badge).toHaveCount(0)
  await expect(rows.first()).toHaveAttribute(
    "data-testid",
    getAccountManagementListItemTestId("context-normal"),
  )
  await siteTab.close()
})

test("excludes recovered internal tabs while preserving ordinary same-site browsing priority", async ({
  context,
  extensionId,
  page,
}) => {
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    ...ISOLATED_ACCOUNT_PREFERENCES,
    refreshOnOpen: false,
    sortField: "name",
    sortOrder: "asc",
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "context-normal",
      site_name: "Alpha Account",
      site_url: "https://alpha-account.example.com",
    }),
    createStoredAccount({
      id: "context-owned",
      site_name: "Zulu Internal Match",
      site_url: "https://internal-browsing.example.com",
    }),
  ])
  const siteUrl = "https://internal-browsing.example.com/"
  await context.route(`${siteUrl}**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Internal browsing fixture</title><p>Fixture page</p>",
    }),
  )
  await context.route(`${siteUrl}api/user/self`, (route) =>
    route.fulfill({
      json: { success: true, data: { id: 1, username: "browser-user" } },
    }),
  )
  // Finish options startup before seeding a persisted-only marker; the initial
  // reclamation sweep must not encounter this fixture while it is being made.
  await openAccountManagement(page, extensionId)
  // Seed only the durable ownership marker, as after a worker restart. The live
  // background memory set deliberately has no ownership entry for this tab.
  const [temporaryPage, temporaryId] = await Promise.all([
    context.waitForEvent("page"),
    worker.evaluate(async () => {
      const tab = await chrome.tabs.create({
        url: "about:blank",
        active: false,
      })
      if (tab.id == null) throw new Error("Missing fixture tab ID")
      await chrome.storage.local.set({
        [`internalBrowsingTab:${tab.id}`]: true,
      })
      return tab.id
    }),
  ])
  // Complete the fixture navigation before polling its content-script identity.
  await temporaryPage.goto(siteUrl)
  const rows = page.getByTestId(/^account-management-account-list-item-/)
  const ownedRow = page.getByTestId(
    getAccountManagementListItemTestId("context-owned"),
  )
  const badge = ownedRow.getByText("Related page open", { exact: true })
  await expect(ownedRow).toBeVisible()
  expect(
    await page.evaluate(
      async ({ action, tabId }) =>
        chrome.runtime.sendMessage({ action, tabIds: [tabId] }),
      {
        action: RuntimeActionIds.GetInternalTabIds,
        tabId: temporaryId,
      },
    ),
  ).toEqual({ success: true, tabIds: [temporaryId] })
  // Bypass the options-side filter and exercise the actual content fallback.
  const readContentIdentity = (tabId: number, forBrowsingContext: boolean) =>
    page.evaluate(
      async ({ tabId, forBrowsingContext, action, url }) => {
        try {
          return await chrome.tabs.sendMessage(
            tabId,
            {
              action,
              url,
              siteType: "new-api",
              verifyIdentity: true,
              candidateUserIds: ["1"],
              forBrowsingContext,
            },
            { frameId: 0 },
          )
        } catch {
          return null
        } // Content may still be loading; the assertion retries.
      },
      {
        tabId,
        forBrowsingContext,
        action: RuntimeActionIds.ContentGetUserFromLocalStorage,
        url: siteUrl,
      },
    )
  await expect
    .poll(() => readContentIdentity(temporaryId, true))
    .toEqual({
      success: false,
      pageContext: "internal",
    })
  await expect
    .poll(() => readContentIdentity(temporaryId, false))
    .toEqual({
      success: true,
      data: { userId: "1", identityVerified: true },
    })
  await expect(badge).toHaveCount(0)
  await expect(rows.first()).toHaveAttribute(
    "data-testid",
    getAccountManagementListItemTestId("context-normal"),
  )

  const ordinary = await context.newPage()
  await ordinary.goto(siteUrl)
  const ordinaryId = await worker.evaluate(
    async ({ url, temporaryId }) => {
      const tabs = await chrome.tabs.query({ url })
      return tabs.find((tab) => tab.id !== temporaryId)?.id
    },
    { url: siteUrl, temporaryId },
  )
  expect(ordinaryId).toBeDefined()
  await expect
    .poll(() => readContentIdentity(ordinaryId!, true))
    .toEqual({
      success: true,
      pageContext: "ordinary",
      data: { userId: "1", identityVerified: true },
    })
  await page.bringToFront()
  await expect(badge).toBeVisible()
  await expect(rows.first()).toHaveAttribute(
    "data-testid",
    getAccountManagementListItemTestId("context-owned"),
  )
  await ordinary.close()
  await expect(badge).toHaveCount(0)
  await expect(rows.first()).toHaveAttribute(
    "data-testid",
    getAccountManagementListItemTestId("context-normal"),
  )

  await worker.evaluate(async (tabId) => chrome.tabs.remove(tabId), temporaryId)
  await expect
    .poll(() =>
      worker.evaluate(async (tabId) => {
        const key = `internalBrowsingTab:${tabId}`
        return (await chrome.storage.session.get(key))[key] ?? null
      }, temporaryId),
    )
    .toBeNull()
})
