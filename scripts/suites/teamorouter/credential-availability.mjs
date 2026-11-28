import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import { ACCOUNT_MANAGEMENT_TEST_IDS as accounts } from "../../../src/features/AccountManagement/testIds.ts"
import { parseDecimal } from "../../../src/services/amounts/decimal.ts"
import { parseTeamorouterCredentials } from "../../../src/services/apiService/teamorouter/credentials.ts"
import { getAccounts } from "../../cdp/sandbox.mjs"
import { closeAccountDraft } from "../../flows/auto-detect.mjs"
import { saveTeamorouterAccountDraft } from "./account-fixture.mjs"
import { readConsolePayload, TEAMO_ROUTER_ORIGIN } from "./console.mjs"

/** A rejected API key may recover reads without changing the saved credential. */
export async function verifyPairedCredentialAvailability({
  page,
  serviceWorker,
  accountId,
  orgId,
  evidenceDir,
}) {
  await page.bringToFront()
  const stored = async () =>
    (await getAccounts(serviceWorker)).find((item) => item.id === accountId)
  const baseline = await stored()
  const { apiKey, consoleToken } = parseTeamorouterCredentials(
    baseline.account_info.access_token,
  )
  const row = page.getByTestId(
    `account-management-account-list-item-${accountId}`,
  )
  const dialog = page.getByTestId(accounts.accountDialog)
  const requestPattern = `${TEAMO_ROUTER_ORIGIN}/**`
  const warning =
    "API Key authentication failed. Account data was updated using the console credential; update your API Key."
  const evidence = {
    accountId,
    rejectedApiKeyReads: 0,
    consoleReads: 0,
    unexpectedCredentials: 0,
    mutationRequests: 0,
    refreshes: [],
    refreshResponses: [],
  }
  const rejectApiKey = async (route) => {
    const request = route.request()
    if (request.method() !== "GET") {
      if (!["OPTIONS", "HEAD"].includes(request.method())) {
        evidence.mutationRequests++
        return route.abort()
      }
      return route.continue()
    }
    const authorization = request.headers().authorization
    if (authorization === `Bearer ${apiKey}`) {
      evidence.rejectedApiKeyReads++
      return route.fulfill({
        status: 401,
        json: {
          error: { type: "invalid_api_key", code: 401 },
        },
      })
    }
    if (authorization === `Bearer ${consoleToken}`) evidence.consoleReads++
    else evidence.unexpectedCredentials++
    return route.continue()
  }
  const refresh = async (status) => {
    const before = (await stored()).last_sync_time
    const balanceResponses = []
    const observeResponse = (response) => {
      const url = new URL(response.url())
      if (url.origin !== TEAMO_ROUTER_ORIGIN) return
      const authorization = response.request().headers().authorization
      evidence.refreshResponses.push({
        expectedHealth: status,
        path: url.pathname,
        method: response.request().method(),
        credential:
          authorization === `Bearer ${apiKey}`
            ? "api-key"
            : authorization === `Bearer ${consoleToken}`
              ? "console"
              : "other",
        status: response.status(),
      })
      if (
        url.pathname === "/v1/billing/me/balance" &&
        url.searchParams.get("org_id") === orgId &&
        response.status() === 200 &&
        authorization ===
          `Bearer ${status === "warning" ? consoleToken : apiKey}`
      )
        balanceResponses.push(response)
    }
    await runScenarioWithCleanup({
      run: async () => {
        await row.getByTestId(accounts.rowMoreActionsButton).click()
        page.on("response", observeResponse)
        await page.getByTestId(accounts.rowRefreshMenuItem).click()
        await expect
          .poll(() => balanceResponses.length, { timeout: 90_000 })
          .toBe(1)
        const response = readConsolePayload(
          await balanceResponses[0].json(),
          "/v1/billing/me/balance",
        )
        const availableUsd = parseDecimal(response?.available_balance)
        if (availableUsd === undefined)
          throw new Error("Refresh wallet does not publish an available amount")
        await expect
          .poll(
            async () => {
              const updated = await stored()
              const available = updated?.account_info?.balance?.positions?.find(
                (position) => position.id === "available_balance",
              )
              return {
                refreshed: updated.last_sync_time > before,
                status: updated.health?.status,
                currency: available?.asset?.code,
                value: available?.amount?.value,
                organizationId: available?.scope?.organizationId,
              }
            },
            { timeout: 90_000 },
          )
          .toEqual({
            refreshed: true,
            status,
            currency: "USD",
            value: availableUsd,
            organizationId: orgId,
          })
      },
      finalizers: [
        async () => {
          page.off("response", observeResponse)
          const updated = await stored()
          evidence.refreshes.push({
            expected: status,
            status: updated?.health?.status,
            reason: updated?.health?.reason,
            lastSync: updated?.last_sync_time,
          })
          await fs.writeFile(
            path.join(evidenceDir, "credential-availability.json"),
            JSON.stringify(evidence, null, 2),
          )
        },
      ],
      cleanupMessage: "Credential refresh evidence failed",
      failureMessage: "Credential refresh and evidence both failed",
    })
  }
  const assertCredentialsUnchanged = async () => {
    expect(
      (await stored()).account_info.access_token ===
        baseline.account_info.access_token,
      "Recovery must preserve the exact persisted credential envelope",
    ).toBe(true)
  }
  await page.route(requestPattern, rejectApiKey)
  await runScenarioWithCleanup({
    run: async () => {
      await refresh("warning")
      expect(
        evidence.rejectedApiKeyReads,
        "Refresh chooses a working credential once for the entire operation",
      ).toBe(1)
      expect(evidence.consoleReads).toBeGreaterThan(0)
      expect(evidence.unexpectedCredentials).toBe(0)
      expect(evidence.mutationRequests).toBe(0)
      expect((await stored()).health.reason).toBe(warning)
      await assertCredentialsUnchanged()
      await row
        .getByRole("button", {
          name: "Click to refresh health status",
          exact: true,
        })
        .hover()
      await expect(page.getByText(warning, { exact: false })).toBeVisible()
      await page.screenshot({
        path: `${evidenceDir}/credential-fallback-warning-panel.png`,
        animations: "disabled",
      })
      await row.screenshot({
        path: `${evidenceDir}/credential-fallback-warning-row.png`,
        animations: "disabled",
      })
      // Leave the interactive tooltip before clicking the controls beneath it.
      await page
        .getByRole("heading", { name: "Account Management", exact: true })
        .hover()
      await expect(page.getByText(warning, { exact: false })).toBeHidden()
      await row.getByTestId(accounts.rowEditButton).click()
      expect(
        (await dialog.getByTestId(accounts.accessTokenInput).inputValue()) ===
          apiKey,
      ).toBe(true)
      expect(
        (await dialog.getByLabel(/^Console token\*?$/).inputValue()) ===
          consoleToken,
      ).toBe(true)
      await dialog
        .getByTestId(accounts.accountFormSectionAuth)
        .scrollIntoViewIfNeeded()
      await dialog.screenshot({
        path: `${evidenceDir}/credential-fallback-preserved-editor.png`,
        animations: "disabled",
        mask: [
          dialog.getByTestId(accounts.accessTokenInput),
          dialog.getByLabel(/^Console token\*?$/),
        ],
      })
      await closeAccountDraft(page)
      evidence.fallbackRefreshVerified = true
    },
    finalizers: [
      () => page.unroute(requestPattern, rejectApiKey),
      () =>
        fs.writeFile(
          path.join(evidenceDir, "credential-availability.json"),
          JSON.stringify(evidence, null, 2),
        ),
    ],
    cleanupMessage: "Credential fallback route cleanup failed",
    failureMessage: "Credential fallback acceptance or cleanup failed",
  })
  await refresh("healthy")
  await assertCredentialsUnchanged()
  evidence.healthyRecoveryVerified = true

  // Metadata edits must persist even when credential identity validation would
  // fail. The normal post-save refresh is independent of the save outcome.
  const identityPattern = `${TEAMO_ROUTER_ORIGIN}/api/user/me*`
  const note = `Credential availability check ${accountId}`
  let identityAttemptsBeforeSave = 0
  let identityAttemptsAfterSave = 0
  const rejectIdentity = async (route) => {
    if (route.request().method() !== "GET") return route.continue()
    if ((await stored()).notes === note) identityAttemptsAfterSave++
    else identityAttemptsBeforeSave++
    return route.fulfill({
      status: 401,
      json: {
        code: "unauthorized",
        message: "Injected identity rejection during metadata save",
      },
    })
  }
  await page.route(identityPattern, rejectIdentity)
  await runScenarioWithCleanup({
    run: async () => {
      await row.getByTestId(accounts.rowEditButton).click()
      const notes = dialog.getByPlaceholder("Optional, enter notes", {
        exact: true,
      })
      if (!(await notes.isVisible()))
        await dialog
          .getByTestId(accounts.accountFormSectionTagsNotes)
          .getByRole("button")
          .first()
          .click()
      const beforeSaveRefresh = (await stored()).last_sync_time
      await notes.fill(note)
      await saveTeamorouterAccountDraft(page)
      await expect
        .poll(async () => (await stored()).notes, { timeout: 30_000 })
        .toBe(note)
      await assertCredentialsUnchanged()
      expect(
        identityAttemptsBeforeSave,
        "An unchanged-credential metadata save must not perform identity validation",
      ).toBe(0)
      // The normal deferred refresh may now fail identity, independently of the
      // successful metadata save. Settle it before removing the injection.
      await expect
        .poll(
          async () => {
            const updated = await stored()
            return {
              requested: identityAttemptsAfterSave > 0,
              refreshed: updated.last_sync_time > beforeSaveRefresh,
              status: updated.health?.status,
              reasonHas401: updated.health?.reason?.includes("401") === true,
            }
          },
          { timeout: 90_000 },
        )
        .toEqual({
          requested: true,
          refreshed: true,
          status: "warning",
          reasonHas401: true,
        })
      evidence.metadataRefreshHealth = (await stored()).health
      await assertCredentialsUnchanged()
      await row.getByTestId(accounts.rowEditButton).click()
      await expect(
        dialog.getByPlaceholder("Optional, enter notes", { exact: true }),
      ).toHaveValue(note)
      await dialog
        .getByPlaceholder("Optional, enter notes", { exact: true })
        .scrollIntoViewIfNeeded()
      await dialog.screenshot({
        path: `${evidenceDir}/credential-metadata-save.png`,
        animations: "disabled",
        mask: [
          dialog.getByTestId(accounts.accessTokenInput),
          dialog.getByLabel(/^Console token\*?$/),
        ],
      })
      await closeAccountDraft(page)
      evidence.unchangedCredentialNoteSaveVerified = true
      evidence.metadataIdentityRequestsBeforeSave = identityAttemptsBeforeSave
      evidence.metadataIdentityRequestsAfterSave = identityAttemptsAfterSave
    },
    finalizers: [
      () => page.unroute(identityPattern, rejectIdentity),
      async () => {
        evidence.metadataIdentityRequestsBeforeSave = identityAttemptsBeforeSave
        evidence.metadataIdentityRequestsAfterSave = identityAttemptsAfterSave
        evidence.metadataRefreshHealth = (await stored())?.health
        await fs.writeFile(
          path.join(evidenceDir, "credential-availability.json"),
          JSON.stringify(evidence, null, 2),
        )
      },
    ],
    cleanupMessage: "Metadata-save route cleanup failed",
    failureMessage: "Metadata-save acceptance or cleanup failed",
  })
  await refresh("healthy")
  evidence.finalHealthyRestored = true
  await fs.writeFile(
    path.join(evidenceDir, "credential-availability.json"),
    JSON.stringify(evidence, null, 2),
  )
}
