import { expect } from "@playwright/test"

import { ACCOUNT_MANAGEMENT_TEST_IDS as accounts } from "../../../src/features/AccountManagement/testIds.ts"
import { parseDecimal } from "../../../src/services/amounts/decimal.ts"
import { parseTeamorouterCredentials } from "../../../src/services/apiService/teamorouter/credentials.ts"
import { getAccounts, withUiCreatedAccount } from "../../cdp/sandbox.mjs"
import { dismissModals, openExtensionPage } from "../../cdp/ui-driver.mjs"
import {
  closeAccountDraft,
  openAccountAddDialog,
} from "../../flows/auto-detect.mjs"
import { saveTeamorouterAccountDraft } from "./account-fixture.mjs"
import { readConsolePayload, TEAMO_ROUTER_ORIGIN } from "./console.mjs"
import { verifyPairedCredentialAvailability } from "./credential-availability.mjs"

/** Saved credential variants used by acceptance assertions and screenshot checkpoints. */
export const TEAMO_ROUTER_CREDENTIAL_CLASSES = {
  Console: "console-jwt",
  ApiKey: "api-key",
  Paired: "paired",
}

/** Verify the credential without sharing website cookies, then reopen and refresh. */
export async function verifySavedTeamorouterAccount({
  page,
  serviceWorker,
  account,
  identity,
  orgId,
  credentialClass,
  evidenceDir,
  checkpoint = credentialClass,
  expectedCredentials,
}) {
  await page.bringToFront()
  expect(account.site_type).toBe("teamorouter")
  expect(account.site_url).toBe(TEAMO_ROUTER_ORIGIN)
  expect(account.authType).toBe("access_token")
  expect(String(account.account_info.id)).toBe(identity.user_id)
  expect(account.account_info.username).toBe(
    identity.username || identity.email,
  )
  const credentials = parseTeamorouterCredentials(
    account.account_info.access_token,
  )
  // Boolean assertions keep plaintext out of failure reports.
  expect(
    credentialClass === TEAMO_ROUTER_CREDENTIAL_CLASSES.Paired
      ? Boolean(credentials.apiKey && credentials.consoleToken)
      : credentialClass === TEAMO_ROUTER_CREDENTIAL_CLASSES.ApiKey
        ? Boolean(credentials.apiKey && !credentials.consoleToken)
        : Boolean(credentials.consoleToken && !credentials.apiKey),
  ).toBe(true)
  if (expectedCredentials) {
    expect(credentials.apiKey === expectedCredentials.apiKey).toBe(true)
    expect(credentials.consoleToken === expectedCredentials.consoleToken).toBe(
      true,
    )
  }
  const verified = await page.evaluate(
    async ({ origin, credential }) => {
      const response = await fetch(`${origin}/api/user/me`, {
        headers: { Authorization: `Bearer ${credential}` },
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      })
      return {
        status: response.status,
        body: await response.json(),
      }
    },
    {
      origin: TEAMO_ROUTER_ORIGIN,
      credential: credentials.apiKey || credentials.consoleToken,
    },
  )
  expect(verified.status).toBe(200)
  expect(readConsolePayload(verified.body, "/api/user/me")?.user_id).toBe(
    identity.user_id,
  )

  await page.reload({ waitUntil: "domcontentloaded" })
  const row = page.getByTestId(
    `account-management-account-list-item-${account.id}`,
  )
  await row.waitFor({ state: "visible", timeout: 60_000 })
  await dismissModals(page)
  await row.getByTestId(accounts.rowEditButton).click()
  const dialog = page.getByTestId(accounts.accountDialog)
  await expect(dialog.getByTestId(accounts.siteTypeTrigger)).toHaveAttribute(
    "data-site-type",
    "teamorouter",
  )
  await expect(dialog.getByTestId(accounts.userIdInput)).toHaveValue(
    identity.user_id,
  )
  expect(
    (await dialog.getByTestId(accounts.accessTokenInput).inputValue()) ===
      credentials.apiKey,
  ).toBe(true)
  expect(
    (await dialog.getByLabel(/^Console token\*?$/).inputValue()) ===
      credentials.consoleToken,
  ).toBe(true)
  await dialog.getByTestId(accounts.accessTokenInput).scrollIntoViewIfNeeded()
  await dialog.screenshot({
    path: `${evidenceDir}/reopened-${checkpoint}.png`,
    animations: "disabled",
  })
  await closeAccountDraft(page)

  const before = (await getAccounts(serviceWorker)).find(
    (item) => item.id === account.id,
  ).last_sync_time
  const expectedBearer = `Bearer ${credentials.apiKey || credentials.consoleToken}`
  const balanceResponses = []
  let sawUnexpectedBearer = false
  const observeBalanceRequest = (request) => {
    const url = new URL(request.url())
    if (
      url.origin !== TEAMO_ROUTER_ORIGIN ||
      url.pathname !== "/v1/billing/me/balance"
    )
      return
    if (request.headers().authorization !== expectedBearer)
      sawUnexpectedBearer = true
  }
  const observeBalanceResponse = (response) => {
    const url = new URL(response.url())
    if (
      url.origin !== TEAMO_ROUTER_ORIGIN ||
      url.pathname !== "/v1/billing/me/balance" ||
      url.searchParams.get("org_id") !== orgId ||
      response.request().headers().authorization !== expectedBearer
    )
      return
    balanceResponses.push(response)
  }
  try {
    // The balance button intentionally has no title when its full-amount hint
    // is active; the ordinary action menu provides a stable refresh control.
    await row.getByTestId(accounts.rowMoreActionsButton).click()
    page.on("request", observeBalanceRequest)
    page.on("response", observeBalanceResponse)
    await page.getByTestId(accounts.rowRefreshMenuItem).click()
    await expect
      .poll(() => balanceResponses.length, { timeout: 90_000 })
      .toBe(1)
    const response = balanceResponses[0]
    expect(response.status()).toBe(200)
    const balance = readConsolePayload(
      await response.json(),
      "/v1/billing/me/balance",
    )
    const availableUsd = parseDecimal(balance?.available_balance)
    if (availableUsd === undefined)
      throw new Error("Refresh wallet does not publish an available amount")
    await expect
      .poll(
        async () => {
          const updated = (await getAccounts(serviceWorker)).find(
            (item) => item.id === account.id,
          )
          const available = updated?.account_info?.balance?.positions?.find(
            (position) => position.id === "available_balance",
          )
          return {
            refreshed: updated?.last_sync_time > before,
            status: updated?.health?.status,
            currency: available?.asset?.code,
            value: available?.amount?.value,
            organizationId: available?.scope?.organizationId,
          }
        },
        { timeout: 90_000 },
      )
      .toEqual({
        refreshed: true,
        status: "healthy",
        currency: "USD",
        value: availableUsd,
        organizationId: orgId,
      })
    expect(
      sawUnexpectedBearer,
      "Refresh must not send the credential envelope or its companion",
    ).toBe(false)
  } finally {
    page.off("request", observeBalanceRequest)
    page.off("response", observeBalanceResponse)
  }
  await row.screenshot({
    path: `${evidenceDir}/saved-refreshed-${checkpoint}.png`,
    animations: "disabled",
  })
}

/** Exercise both credential fields on the account created by normal detection. */
export async function runTeamorouterDualCredentials({
  context,
  extensionId,
  serviceWorker,
  console_,
  account,
  apiKey,
  evidenceDir,
  onPairedAccount,
}) {
  const identity = await console_.identity()
  const orgId = await console_.orgId()
  const balance = await console_.read(
    `/v1/billing/me/balance?org_id=${encodeURIComponent(orgId)}`,
  )
  const availableUsd = parseDecimal(balance.available_balance)
  if (availableUsd === undefined)
    throw new Error("Console wallet is unavailable")
  const initial = parseTeamorouterCredentials(account.account_info.access_token)
  expect(Boolean(initial.consoleToken) && !initial.apiKey).toBe(true)
  const page = await openExtensionPage({
    context,
    extensionId,
    route: "options.html#account",
    language: "en",
    dismissUpdateLog: true,
  })
  try {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.bringToFront()
    const dialog = page.getByTestId(accounts.accountDialog)
    const consoleField = dialog.getByLabel(/^Console token\*?$/)
    const apiKeyField = dialog.getByTestId(accounts.accessTokenInput)
    const openEditor = async () => {
      const row = page.getByTestId(
        `account-management-account-list-item-${account.id}`,
      )
      await row.waitFor({ state: "visible", timeout: 60_000 })
      await dismissModals(page)
      await row.getByTestId(accounts.rowEditButton).click()
      await consoleField.waitFor({ state: "visible" })
    }
    const saveAndVerify = async (expectedCredentials, checkpoint) => {
      await saveTeamorouterAccountDraft(page)
      const saved = (await getAccounts(serviceWorker)).find(
        (item) => item.id === account.id,
      )
      if (!saved) throw new Error("Test account disappeared after saving")
      await verifySavedTeamorouterAccount({
        page,
        serviceWorker,
        account: saved,
        identity,
        orgId,
        expectedCredentials,
        credentialClass:
          expectedCredentials.apiKey && expectedCredentials.consoleToken
            ? TEAMO_ROUTER_CREDENTIAL_CLASSES.Paired
            : expectedCredentials.apiKey
              ? TEAMO_ROUTER_CREDENTIAL_CLASSES.ApiKey
              : TEAMO_ROUTER_CREDENTIAL_CLASSES.Console,
        checkpoint,
        evidenceDir,
      })
    }
    // Pair a key created by this run with the console credential captured by detection.
    await openEditor()
    await apiKeyField.fill(apiKey)
    expect((await consoleField.inputValue()) === initial.consoleToken).toBe(
      true,
    )
    await saveAndVerify(
      { apiKey, consoleToken: initial.consoleToken },
      TEAMO_ROUTER_CREDENTIAL_CLASSES.Paired,
    )
    await verifyPairedCredentialAvailability({
      page,
      serviceWorker,
      accountId: account.id,
      availableUsd,
      orgId,
      evidenceDir,
    })
    await onPairedAccount?.()

    // Reacquisition must update only the console part, preserving the explicit key.
    await openEditor()
    await consoleField.fill("")
    const acquire = dialog.getByRole("button", {
      name: "Get console credential",
      exact: true,
    })
    await acquire.click()
    await expect(consoleField).not.toHaveValue("", { timeout: 60_000 })
    await expect(acquire).toBeEnabled({ timeout: 60_000 })
    await expect(dialog.getByTestId(accounts.userIdInput)).toHaveValue(
      identity.user_id,
    )
    await expect(
      dialog.getByTestId(accounts.autoDetectErrorMessage),
    ).not.toBeVisible()
    const consoleToken = await consoleField.inputValue()
    expect(Boolean(consoleToken)).toBe(true)
    expect((await apiKeyField.inputValue()) === apiKey).toBe(true)
    await saveAndVerify({ apiKey, consoleToken }, "paired-redetected")

    // Clearing the API key retains a usable console-only account.
    await openEditor()
    await apiKeyField.fill("")
    expect((await consoleField.inputValue()) === consoleToken).toBe(true)
    await saveAndVerify({ apiKey: "", consoleToken }, "cleared-api-key")

    // Re-add the key, then clear the console token; API-only refresh remains usable.
    await openEditor()
    await apiKeyField.fill(apiKey)
    expect((await consoleField.inputValue()) === consoleToken).toBe(true)
    await consoleField.fill("")
    expect((await apiKeyField.inputValue()) === apiKey).toBe(true)
    await saveAndVerify({ apiKey, consoleToken: "" }, "cleared-console-token")

    // Re-adding the console token retains the API key through another persisted edit.
    await openEditor()
    await consoleField.fill(consoleToken)
    expect((await apiKeyField.inputValue()) === apiKey).toBe(true)
    await saveAndVerify({ apiKey, consoleToken }, "paired-restored")

    // The key suite revokes its key next; keep its account valid for later checks.
    await openEditor()
    await apiKeyField.fill("")
    await saveAndVerify({ apiKey: "", consoleToken }, "console-restored")
  } finally {
    await page.close().catch(() => {})
  }
}

/** Paste a disposable API key through Manual Add and complete normal saving. */
export async function runTeamorouterManualOnboarding({
  context,
  extensionId,
  serviceWorker,
  console_,
  apiKey,
  evidenceDir,
}) {
  const identity = await console_.identity()
  const orgId = await console_.orgId()
  const page = await openExtensionPage({
    context,
    extensionId,
    route: "options.html#account",
    language: "en",
    dismissUpdateLog: true,
  })
  try {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.bringToFront()
    const dialog = await openAccountAddDialog({
      page,
      targetUrl: TEAMO_ROUTER_ORIGIN,
    })
    await dialog.getByTestId(accounts.manualAddButton).click()
    await dialog.getByTestId(accounts.siteTypeTrigger).click()
    await page
      .getByTestId("account-management-site-type-option-teamorouter")
      .click()
    await expect(dialog.getByTestId(accounts.userIdInput)).toHaveValue("")
    await expect(dialog.getByTestId(accounts.usernameInput)).toHaveValue("")
    await dialog.getByTestId(accounts.accessTokenInput).fill(apiKey)
    await dialog.getByTestId(accounts.exchangeRateInput).fill("7.2")
    await withUiCreatedAccount(
      serviceWorker,
      async (name) => {
        await dialog.getByTestId(accounts.siteNameInput).fill(name)
        await saveTeamorouterAccountDraft(page)
      },
      (account) =>
        verifySavedTeamorouterAccount({
          page,
          serviceWorker,
          account,
          identity,
          orgId,
          credentialClass: TEAMO_ROUTER_CREDENTIAL_CLASSES.ApiKey,
          evidenceDir,
        }),
    )
  } finally {
    await page.close().catch(() => {})
  }
}
