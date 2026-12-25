import type { Locator, Page, Worker } from "@playwright/test"
import { addDays, format } from "date-fns"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { TOKEN_PROVISIONING_TEST_IDS } from "~/features/TokenProvisioning/testIds"
import { API_CREDENTIAL_PROFILES_STORAGE_KEYS } from "~/services/core/storageKeys"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { expectTokenCreatedInKeyManagementPage } from "~~/e2e/utils/accountLifecycle"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getPlasmoStorageRawValue,
  getServiceWorker,
  normalizePlasmoStorageJsonValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import {
  installOpenRouterKeyManagementRoutes,
  OPENROUTER_KEY_MANAGEMENT_E2E,
} from "~~/e2e/utils/mockedSite/openRouterKeyManagementRoutes"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import {
  openNativeKeyEditor,
  setNativeKeyEditorDateTime,
  submitNativeKeyEditor,
} from "~~/scripts/flows/native-key-editor.mjs"

const CLIPBOARD_WRITES_KEY = "__aah_e2e_openrouter_key_clipboard_writes__"

test("keeps unlinked key header separators between controls and hides wrapped boundaries", async ({
  context,
  extensionId,
  page,
}, testInfo) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await installOpenRouterKeyManagementRoutes(context)
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: OPENROUTER_KEY_MANAGEMENT_E2E.accountId,
      site_name: "Example OpenRouter account",
      site_url: "https://openrouter.ai",
      site_type: SITE_TYPES.OPENROUTER,
      authType: AuthTypeEnum.AccessToken,
      account_info: {
        id: "user-example",
        username: "Example user",
        access_token: OPENROUTER_KEY_MANAGEMENT_E2E.managementKey,
      },
    }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.KEYS}?accountId=${OPENROUTER_KEY_MANAGEMENT_E2E.accountId}&workspace=${OPENROUTER_KEY_MANAGEMENT_E2E.teamWorkspaceSlug}`,
  )
  await waitForExtensionRoot(page)
  const row = page
    .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow)
    .filter({ hasText: "Paged active key 1" })
    .first()
  const management = row.getByRole("group", { name: "Management", exact: true })
  const divider = management.locator(
    "xpath=preceding-sibling::span[@aria-hidden='true']",
  )
  const details = row.getByRole("button", {
    name: "View details for Paged active key 1",
    exact: true,
  })
  await expect(divider).toBeVisible()
  await row.screenshot({
    path: testInfo.outputPath("unlinked-header-wide.png"),
  })
  const dividerBounds = (await divider.boundingBox())!
  const detailsBounds = (await details.boundingBox())!
  expect(dividerBounds.x).toBeGreaterThan(detailsBounds.x + detailsBounds.width)
  expect(dividerBounds.x + dividerBounds.width).toBeLessThan(
    (await management.boundingBox())!.x,
  )
  // Constrain the actual container without crossing a viewport breakpoint.
  await management.evaluate((element) => {
    element.parentElement!.parentElement!.style.width = `${element.getBoundingClientRect().width}px`
  })
  await expect(divider).not.toBeVisible()
  await row.screenshot({
    path: testInfo.outputPath("unlinked-header-wrapped.png"),
  })
  await management.evaluate((element) => {
    element.parentElement!.parentElement!.style.width = ""
  })
  await expect(divider).toBeVisible()
})

async function installClipboardRecorder(page: Page) {
  await page.addInitScript((storageKey) => {
    window.sessionStorage.setItem(storageKey, JSON.stringify([]))

    const readWrites = (): string[] => {
      try {
        const raw = window.sessionStorage.getItem(storageKey)
        return raw ? (JSON.parse(raw) as string[]) : []
      } catch {
        return []
      }
    }

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          window.sessionStorage.setItem(
            storageKey,
            JSON.stringify([...readWrites(), text]),
          )
        },
      },
    })
  }, CLIPBOARD_WRITES_KEY)
}

async function readClipboardWriteCount(page: Page): Promise<number> {
  return await page.evaluate((storageKey) => {
    try {
      const raw = window.sessionStorage.getItem(storageKey)
      return raw ? (JSON.parse(raw) as unknown[]).length : 0
    } catch {
      return 0
    }
  }, CLIPBOARD_WRITES_KEY)
}

async function hasSavedApiCredential(
  serviceWorker: Worker,
  expectedName: string,
): Promise<boolean> {
  const raw = await getPlasmoStorageRawValue<unknown>(
    serviceWorker,
    API_CREDENTIAL_PROFILES_STORAGE_KEYS.API_CREDENTIAL_PROFILES,
  )
  const parsed = normalizePlasmoStorageJsonValue<{
    profiles?: Array<{ name?: string; apiKey?: string }>
  }>(raw)
  return Boolean(
    parsed?.profiles?.some(
      (profile) =>
        profile.name?.includes(expectedName) === true &&
        typeof profile.apiKey === "string" &&
        profile.apiKey.length > 0,
    ),
  )
}

async function chooseOption(page: Page, trigger: Locator, optionText: string) {
  await trigger.click()
  const option = page.getByRole("option", { name: optionText, exact: true })
  await expect(option).toBeVisible()
  await option.click()
}

for (const status of [400, 409, 429, 503]) {
  test(`native key mutation handles ${status} through shared feedback`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    installExtensionPageGuards(page, {
      ignoreConsoleError: (message) =>
        message.location().url === "https://openrouter.ai/api/v1/keys" &&
        message
          .text()
          .startsWith(
            `Failed to load resource: the server responded with a status of ${status} `,
          ),
    })
    await forceExtensionLanguage(page, "en")
    await stubLlmMetadataIndex(context)
    const routeState = await installOpenRouterKeyManagementRoutes(context)
    let writes = 0
    await context.route("https://openrouter.ai/api/v1/keys", async (route) => {
      if (route.request().method() !== "POST") return route.fallback()
      writes += 1
      await route.fulfill({
        status,
        headers: status === 429 ? { "Retry-After": "2" } : undefined,
        contentType: "application/json",
        body: JSON.stringify({
          error: { message: "Fixture key refusal", code: status },
        }),
      })
    })
    await seedStoredAccounts(await getServiceWorker(context), [
      createStoredAccount({
        id: OPENROUTER_KEY_MANAGEMENT_E2E.accountId,
        site_name: "Example OpenRouter account",
        site_url: "https://openrouter.ai",
        site_type: SITE_TYPES.OPENROUTER,
        authType: AuthTypeEnum.AccessToken,
        account_info: {
          id: "user-example",
          username: "Example user",
          access_token: OPENROUTER_KEY_MANAGEMENT_E2E.managementKey,
        },
      }),
    ])
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.KEYS}?accountId=${OPENROUTER_KEY_MANAGEMENT_E2E.accountId}&workspace=${OPENROUTER_KEY_MANAGEMENT_E2E.teamWorkspaceSlug}`,
    )
    await waitForExtensionRoot(page)
    await expectPermissionOnboardingHidden(page)
    await expect(
      page.getByText("Paged active key 1", { exact: true }),
    ).toBeVisible()
    const listReads = () =>
      routeState
        .getSafeRequests()
        .filter((request) => request.operation === "list-keys").length
    const initialReads = listReads()
    await page.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton).click()
    const editor = page.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditor)
    await expect(editor).toBeVisible()
    await editor.getByLabel("Key name").fill("Review failure")
    await editor
      .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton)
      .click()
    if (status < 500 && status !== 429) {
      await expect(page.getByText(/Fixture key refusal/)).toBeVisible()
      await expect(editor.getByLabel("Key name")).toHaveValue("Review failure")
      expect(listReads()).toBe(initialReads)
      await captureVisualViews({
        page,
        ready: editor,
        id: `key-rejection-${status}`,
        extensionDir,
      })
    } else {
      await expect(editor).toBeHidden()
      await expect.poll(listReads).toBeGreaterThan(initialReads)
      const warning = page.getByRole("status").filter({
        hasText:
          status === 429
            ? "The site rate-limited this request, but the change may have been applied. Refresh and verify before retrying."
            : "The service may have applied this change",
      })
      await expect(warning).toBeVisible()
      if (status === 429)
        await captureVisualViews({
          page,
          ready: warning,
          id: "key-rate-limited-uncertain",
          extensionDir,
        })
      // A second user refresh must not clear the unresolved mutation warning.
      const readsBeforeRefresh = listReads()
      await page
        .getByRole("button", { name: "Refresh Key List", exact: true })
        .click()
      await expect.poll(listReads).toBeGreaterThan(readsBeforeRefresh)
      await expect(warning).toBeVisible()
      await captureVisualViews({
        page,
        ready: warning,
        id: "key-uncertain-after-refresh",
        extensionDir,
      })
      await page.getByRole("button", { name: "Close", exact: true }).click()
      await expect(warning).toBeHidden()
    }
    expect(writes).toBe(1)
  })
}

test("manages an OpenRouter key through its native one-time-secret lifecycle", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  test.setTimeout(300_000)
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await installClipboardRecorder(page)
  await stubLlmMetadataIndex(context)
  const routeState = await installOpenRouterKeyManagementRoutes(context)
  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: OPENROUTER_KEY_MANAGEMENT_E2E.accountId,
      site_name: "Example OpenRouter account",
      site_url: "https://openrouter.ai",
      site_type: SITE_TYPES.OPENROUTER,
      authType: AuthTypeEnum.AccessToken,
      account_info: {
        id: "user-example",
        username: "Example user",
        access_token: OPENROUTER_KEY_MANAGEMENT_E2E.managementKey,
      },
    }),
  ])

  const keysUrl =
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}` +
    `#${MENU_ITEM_IDS.KEYS}?accountId=${OPENROUTER_KEY_MANAGEMENT_E2E.accountId}` +
    `&workspace=${OPENROUTER_KEY_MANAGEMENT_E2E.teamWorkspaceSlug}`
  await page.goto(keysUrl)
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  const workspaceSelect = page.getByTestId(
    KEY_MANAGEMENT_TEST_IDS.nativeScopeSelect,
  )
  await expect(workspaceSelect).toContainText("Team workspace (team)")
  await expect(
    page.getByText("Paged active key 1", { exact: true }),
  ).toBeVisible()
  await expect(
    page.getByText("Paged disabled key", { exact: true }),
  ).toBeVisible()
  await expect
    .poll(() =>
      routeState
        .getSafeRequests()
        .filter((request) => request.operation === "list-keys")
        .map((request) => request.offset),
    )
    .toEqual(expect.arrayContaining([0, 100]))

  const finiteBudgetRow = page
    .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow)
    .filter({
      has: page.getByRole("heading", {
        name: "Paged disabled key",
        exact: true,
      }),
    })
  const finiteBudgetSummary = finiteBudgetRow.getByTestId(
    KEY_MANAGEMENT_TEST_IDS.keyResourceSummaryFacts,
  )
  await expect(finiteBudgetSummary).toContainText(/USD\s*25(?:\.00)?/u)
  // This source reports 8 remaining while lifetime usage is 101; do not derive 25 - 101.
  await expect(finiteBudgetSummary).toContainText(/USD\s*8(?:\.00)?/u)
  await expect(finiteBudgetSummary).toContainText(/USD\s*101(?:\.00)?/u)
  await finiteBudgetRow
    .getByRole("button", { name: "View details for Paged disabled key" })
    .click()
  await expect(finiteBudgetRow).toContainText("BYOK usage")
  await expect(finiteBudgetRow).toContainText("Monthly")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await captureVisualViews({
    page,
    ready: finiteBudgetRow,
    captureTarget: finiteBudgetRow,
    id: "openrouter-budget-authoritative-remaining",
    extensionDir,
    views: [{ id: "desktop", width: 1280, height: 900, theme: "light" }],
  })

  await page.reload()
  await waitForExtensionRoot(page)
  await expect(page).toHaveURL((url) => {
    return (
      url.hash ===
      `#${MENU_ITEM_IDS.KEYS}?accountId=${OPENROUTER_KEY_MANAGEMENT_E2E.accountId}` +
        `&workspace=${OPENROUTER_KEY_MANAGEMENT_E2E.teamWorkspaceSlug}`
    )
  })
  await expect(workspaceSelect).toContainText("Team workspace (team)")

  let editor = await openNativeKeyEditor(page, {
    trigger: page.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton),
    readyField: "Key name",
  })
  await editor.getByLabel("Key name").fill("Lifecycle key")
  await chooseOption(
    page,
    editor.getByLabel("Workspace"),
    "Team workspace team",
  )
  await chooseOption(
    page,
    editor.getByLabel("Creator"),
    "Unknown member member",
  )
  await chooseOption(page, editor.getByLabel("Spending limit"), "Limited")
  await editor.getByLabel("Limit", { exact: true }).fill("50")
  await chooseOption(page, editor.getByLabel("Reset cadence"), "Monthly")
  const selectedExpiry = `${format(addDays(new Date(), 1), "yyyy-MM-dd")}T12:30`
  await setNativeKeyEditorDateTime(
    page,
    editor.getByRole("button", { name: "Expires at", exact: true }),
    selectedExpiry,
  )
  await editor.getByRole("button", { name: "Advanced", exact: true }).click()
  const createByokSwitch = editor.getByRole("switch", {
    name: "Include BYOK usage",
  })
  await createByokSwitch.click()
  await expect(createByokSwitch).toBeChecked()
  const editorFooter = editor.getByTestId(
    KEY_MANAGEMENT_TEST_IDS.nativeEditorFooter,
  )
  await expect(editorFooter).toBeVisible()
  await expect(editorFooter).toBeInViewport()
  await submitNativeKeyEditor(page)

  const secretInput = page.getByTestId(
    TOKEN_PROVISIONING_TEST_IDS.oneTimeKeyInput,
  )
  await expect(secretInput).toBeVisible()
  await expect(secretInput).toHaveValue(/.+/)
  await expect
    .poll(() =>
      routeState.getSafeKeys().find((key) => key.name === "Lifecycle key"),
    )
    .toEqual({
      name: "Lifecycle key",
      disabled: false,
      limit: 50,
      limitReset: "monthly",
      includeByokInLimit: true,
      expiresAt: new Date(selectedExpiry).toISOString(),
      workspaceId: OPENROUTER_KEY_MANAGEMENT_E2E.teamWorkspaceId,
      creatorUserId: OPENROUTER_KEY_MANAGEMENT_E2E.memberUserId,
    })
  expect(routeState.getSafeRequests()).toContainEqual({
    operation: "create-key",
    authenticated: true,
    workspaceScope: OPENROUTER_KEY_MANAGEMENT_E2E.teamWorkspaceId,
  })
  await expect.poll(() => readClipboardWriteCount(page)).toBeGreaterThan(0)
  const autoCopyCount = await readClipboardWriteCount(page)
  await page
    .getByTestId(TOKEN_PROVISIONING_TEST_IDS.oneTimeKeyCopyButton)
    .click()
  await expect
    .poll(() => readClipboardWriteCount(page))
    .toBeGreaterThan(autoCopyCount)
  await page
    .getByTestId(TOKEN_PROVISIONING_TEST_IDS.oneTimeKeySaveButton)
    .click()
  await expect
    .poll(() => hasSavedApiCredential(serviceWorker, "Lifecycle key"))
    .toBe(true)
  await expectTokenCreatedInKeyManagementPage({
    page,
    tokenName: "Lifecycle key",
  })
  await expect(secretInput).toBeHidden()
  await expect.poll(routeState.getCreatedSecretIssueCount).toBe(1)

  let lifecycleRow = page
    .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow)
    .filter({ hasText: "Lifecycle key" })
  await expect(lifecycleRow).toBeVisible()
  const lifecycleSummary = lifecycleRow.getByTestId(
    KEY_MANAGEMENT_TEST_IDS.keyResourceSummaryFacts,
  )
  await expect(lifecycleSummary).toContainText("Team workspace")
  await expect(lifecycleSummary).toContainText("50")
  const recoveredCopyCount = await readClipboardWriteCount(page)
  await expect(
    lifecycleRow.getByRole("button", { name: "Copy Key" }),
  ).toBeVisible()
  await lifecycleRow.getByRole("button", { name: "Copy Key" }).click()
  await expect
    .poll(() => readClipboardWriteCount(page))
    .toBeGreaterThan(recoveredCopyCount)
  await lifecycleRow
    .getByRole("button", { name: "View details for Lifecycle key" })
    .click()
  await expect(lifecycleRow).toContainText("BYOK usage")
  await expect(lifecycleRow).toContainText("Include BYOK usage")
  editor = await openNativeKeyEditor(page, {
    trigger: lifecycleRow.getByRole("button", { name: "Edit key" }),
    readyField: "Key name",
  })
  await editor.getByLabel("Key name").fill("Lifecycle key edited")
  await editor.getByLabel("Limit", { exact: true }).fill("75")
  await chooseOption(page, editor.getByLabel("Reset cadence"), "Weekly")
  const editByokSwitch = editor.getByRole("switch", {
    name: "Include BYOK usage",
  })
  await editByokSwitch.click()
  await expect(editByokSwitch).not.toBeChecked()
  const disabledSwitch = editor.getByRole("switch", { name: "Disable key" })
  await disabledSwitch.click()
  await expect(disabledSwitch).toBeChecked()
  await submitNativeKeyEditor(page)

  const statusFilter = page.getByTestId(
    KEY_MANAGEMENT_TEST_IDS.nativeStatusFilter,
  )
  await expect(statusFilter).toBeVisible()
  await chooseOption(page, statusFilter, "Disabled")
  lifecycleRow = page
    .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow)
    .filter({ hasText: "Lifecycle key edited" })
  await expect(lifecycleRow).toBeVisible()
  await expect(lifecycleRow).toContainText("Disabled")
  await expect
    .poll(() =>
      routeState
        .getSafeKeys()
        .some(
          (key) =>
            key.name === "Lifecycle key edited" &&
            key.disabled &&
            key.limit === 75 &&
            key.limitReset === "weekly" &&
            !key.includeByokInLimit,
        ),
    )
    .toBe(true)

  await lifecycleRow.getByRole("button", { name: "Delete key" }).click()
  await page
    .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton)
    .click()
  await expect(lifecycleRow).toBeHidden()
  await expect
    .poll(() =>
      routeState
        .getSafeKeys()
        .some((key) => key.name === "Lifecycle key edited"),
    )
    .toBe(false)
  expect(
    routeState
      .getSafeRequests()
      .every((request) => request.authenticated === true),
  ).toBe(true)
  expect(
    routeState.getSafeRequests().map((request) => request.operation),
  ).toEqual(
    expect.arrayContaining([
      "default-workspace",
      "list-workspaces",
      "list-members",
      "list-keys",
      "create-key",
      "get-key",
      "update-key",
      "delete-key",
    ]),
  )
})
