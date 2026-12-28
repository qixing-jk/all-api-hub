import type { Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import type { AccountSiteType } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import type { AccountStorageConfig, SiteAccount } from "~/types"
import { expect } from "~~/e2e/fixtures/extensionTest"
import {
  expectPermissionOnboardingHidden,
  getPlasmoStorageRawValue,
  type getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

type ServiceWorker = Awaited<ReturnType<typeof getServiceWorker>>

export type AccountAddDialog = ReturnType<typeof getAccountAddDialog>

export function getAccountAddDialog(page: Page) {
  const dialog = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)

  return {
    dialog,
    siteUrlInput: dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput),
    autoDetectButton: dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectButton,
    ),
    siteNameInput: dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.siteNameInput,
    ),
    siteTypeTrigger: dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger,
    ),
    usernameInput: dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.usernameInput,
    ),
    userIdInput: dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput),
    accessTokenInput: dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput,
    ),
    sub2apiBrowserSessionOption: dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiBrowserSessionOption,
    ),
    sub2apiIndependentSessionOption: dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiIndependentSessionOption,
    ),
    sub2apiImportSessionButton: dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiImportSessionButton,
    ),
    sub2apiRefreshTokenInput: dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.sub2apiRefreshTokenInput,
    ),
    confirmAddButton: dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton,
    ),
  }
}

export async function openAccountManagementPage(params: {
  page: Page
  extensionId: string
}) {
  await params.page.goto(
    `chrome-extension://${params.extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  await waitForExtensionRoot(params.page)
  await expectPermissionOnboardingHidden(params.page)
}

async function openAccountAddDialog(page: Page) {
  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton).click()

  const dialog = getAccountAddDialog(page)
  await expect(dialog.dialog).toBeVisible()
  return dialog
}

/**
 * Start detection through the add-account UI and return its form controls.
 * @param page Extension page containing the add-account action.
 * @param baseUrl Target site URL to identify.
 * @param beforeDetect Optional action immediately before the click, allowing
 * current-tab scenarios to activate the target tab after preparing the form.
 */
export async function autoDetectAccountFromAddDialog(
  page: Page,
  baseUrl: string,
  beforeDetect?: () => Promise<void>,
) {
  const dialog = await openAccountAddDialog(page)
  await dialog.siteUrlInput.fill(baseUrl)
  await expect(dialog.siteUrlInput).toHaveValue(baseUrl)
  await beforeDetect?.()
  await dialog.autoDetectButton.click()
  return dialog
}

export async function waitForSavedAccount(params: {
  serviceWorker: ServiceWorker
  siteType: AccountSiteType
  baseUrl: string
  timeoutMs?: number
  predicate?: (account: SiteAccount) => boolean
}) {
  let savedAccount: SiteAccount | null = null

  await expect
    .poll(
      async () => {
        savedAccount = await readSavedAccount(
          params.serviceWorker,
          params.siteType,
          params.baseUrl,
        )
        if (!savedAccount) return null
        if (params.predicate && !params.predicate(savedAccount)) return null
        return savedAccount
      },
      {
        timeout: params.timeoutMs ?? 30_000,
      },
    )
    .not.toBeNull()

  return savedAccount!
}

export async function expectAccountListItemVisible(
  page: Page,
  accountId: string,
  timeoutMs = 30_000,
) {
  const row = page.getByTestId(getAccountManagementListItemTestId(accountId))
  await expect(row).toBeVisible({ timeout: timeoutMs })
  return row
}

export async function expectAccountListItemVisibleBySite(
  page: Page,
  params: {
    siteType: AccountSiteType
    baseUrl: string
    timeoutMs?: number
  },
) {
  const row = page.locator(
    [
      `[data-testid^="account-management-account-list-item-"]`,
      `[data-site-url=${cssAttributeValue(params.baseUrl)}]`,
      `[data-site-type=${cssAttributeValue(params.siteType)}]`,
    ].join(""),
  )

  await expect(row).toBeVisible({ timeout: params.timeoutMs ?? 30_000 })
  return row
}

function cssAttributeValue(value: string) {
  return `"${value.replace(/\\/gu, "\\\\").replace(/"/gu, '\\"')}"`
}

async function readSavedAccount(
  serviceWorker: ServiceWorker,
  siteType: AccountSiteType,
  baseUrl: string,
): Promise<SiteAccount | null> {
  const raw = await getPlasmoStorageRawValue<unknown>(
    serviceWorker,
    STORAGE_KEYS.ACCOUNTS,
  )

  if (typeof raw !== "string") {
    return null
  }

  try {
    const parsed = JSON.parse(raw) as AccountStorageConfig
    const accounts = Array.isArray(parsed.accounts) ? parsed.accounts : []
    return (
      accounts.find(
        (account) =>
          account.site_type === siteType && account.site_url === baseUrl,
      ) ?? null
    )
  } catch {
    return null
  }
}
