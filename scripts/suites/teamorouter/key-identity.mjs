/* global chrome */
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import { API_CREDENTIAL_PROFILES_TEST_IDS as profiles } from "../../../src/features/ApiCredentialProfiles/testIds.ts"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "../../../src/features/KeyManagement/testIds.ts"
import { TOKEN_PROVISIONING_TEST_IDS as provisioning } from "../../../src/features/TokenProvisioning/testIds.ts"
import { dismissModals, openExtensionPage } from "../../cdp/ui-driver.mjs"

/** Read the real profile/link result; never synthesize an association for acceptance. */
export async function readCredentialConfig(serviceWorker) {
  return serviceWorker.evaluate(async () => {
    const raw = (await chrome.storage.local.get("api_credential_profiles"))
      .api_credential_profiles
    const config = typeof raw === "string" ? JSON.parse(raw) : raw
    return { profiles: config?.profiles ?? [], links: config?.links ?? [] }
  })
}

/** Remove a run-owned copied key without overwriting any later clipboard data. */
export async function clearOwnedClipboard({ page, context, apiKey }) {
  if (!apiKey) return
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  await page.bringToFront()
  await page.evaluate(async (ownedSecret) => {
    if ((await navigator.clipboard.readText()) === ownedSecret)
      await navigator.clipboard.writeText("")
  }, apiKey)
}

/** Verify prefix-only identity, then capture the actual one-time key via the UI. */
export async function verifyTeamorouterKeyIdentity({
  context,
  extensionId,
  serviceWorker,
  accountId,
  resourceId,
  apiKey,
  oneTimePage,
  evidenceDir,
  unattributedSecret = false,
}) {
  const page = await openExtensionPage({
    context,
    extensionId,
    route: `options.html?accountId=${accountId}&workspace=account#keys`,
    language: "en",
    dismissUpdateLog: true,
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  const row = page
    .getByTestId(keys.nativeKeyRow)
    .and(page.locator(`[data-resource-id="${resourceId}"]`))
  const badge = (text) =>
    row.getByTestId(keys.keyResourceBadge).filter({ hasText: text })
  const secret = row.getByTestId(keys.keyResourceSecretDisplay)
  const secretValue = secret.locator(".font-mono")
  const evidence = { accountId, resourceId }
  let clipboardUsed = false
  return runScenarioWithCleanup({
    run: async () => {
      await expect(row).toBeVisible({ timeout: 90_000 })
      if (!unattributedSecret) {
        await expect(
          badge("Possibly used for account authentication"),
        ).toBeVisible()
        evidence.maskedCandidateOnly = true
      }
      await expect(badge("Used by this account")).toHaveCount(0)
      await expect(
        row.getByRole("button", { name: "Show Key", exact: true }),
      ).toHaveCount(0)
      await row.screenshot({
        path: `${evidenceDir}/key-identity-candidate.png`,
        animations: "disabled",
      })

      await oneTimePage.bringToFront()
      await oneTimePage.getByTestId(provisioning.oneTimeKeySaveButton).click()
      let savedProfile
      await expect
        .poll(
          async () => {
            savedProfile = (
              await readCredentialConfig(serviceWorker)
            ).profiles.find((profile) => profile.apiKey === apiKey)
            return Boolean(savedProfile)
          },
          { timeout: 60_000 },
        )
        .toBe(true)
      const config = await readCredentialConfig(serviceWorker)
      const association = config.links.find(
        (link) => link.profileId === savedProfile.id,
      )
      if (unattributedSecret) {
        expect(
          association,
          "Unattributed create must not fabricate a resource link",
        ).toBeUndefined()
        evidence.unattributedSecretSavedWithoutLink = true
      } else {
        expect(
          Boolean(association),
          "One-time save must preserve the resource association",
        ).toBe(true)
        expect(association.locator.ref.accountId).toBe(accountId)
        expect(String(association.locator.ref.resourceId)).toBe(
          String(resourceId),
        )
        expect(association.state).toBe("active")
        expect(association.linkedBy).toBe("creation-response")
      }
      // Persist only non-secret association evidence; plaintext comparisons stay in memory.
      evidence.profileId = savedProfile.id
      evidence.association = association
      await oneTimePage.getByTestId(provisioning.oneTimeKeyCloseButton).click()
      const confirmClose = oneTimePage.getByTestId(
        provisioning.oneTimeKeyConfirmCloseButton,
      )
      if (await confirmClose.isVisible()) await confirmClose.click()
      await expect(
        oneTimePage.getByTestId(provisioning.oneTimeKeyInput),
      ).toBeHidden()
      await page.bringToFront()

      if (unattributedSecret) {
        await page.reload({ waitUntil: "domcontentloaded" })
        await expect(row).toBeVisible({ timeout: 90_000 })
        await expect(
          badge("Possibly used for account authentication"),
        ).toHaveCount(0)
        await expect(badge("Used by this account")).toHaveCount(0)
        await expect(
          row.getByRole("button", { name: "Show Key", exact: true }),
        ).toHaveCount(0)
        return
      }

      for (const checkpoint of ["linked", "reopened"]) {
        await page.reload({ waitUntil: "domcontentloaded" })
        await expect(badge("Used by this account")).toBeVisible({
          timeout: 90_000,
        })
        await expect(
          badge("Possibly used for account authentication"),
        ).toHaveCount(0)
        await row.getByRole("button", { name: "Show Key", exact: true }).click()
        await expect
          .poll(
            async () => (await secretValue.textContent())?.trim() === apiKey,
            {
              message: `The ${checkpoint} key display must contain exactly the created API key`,
            },
          )
          .toBe(true)
        await row.screenshot({
          path: `${evidenceDir}/key-identity-${checkpoint}.png`,
          mask: [secret],
          animations: "disabled",
        })
        await row.getByRole("button", { name: "Hide Key", exact: true }).click()
        expect((await secretValue.textContent())?.trim() === apiKey).toBe(false)
        if (checkpoint === "reopened") {
          await page.screenshot({
            path: `${evidenceDir}/key-identity-panel.png`,
            animations: "disabled",
          })
          await row.screenshot({
            path: `${evidenceDir}/key-identity-linked-masked.png`,
            animations: "disabled",
          })
        }
      }
      // Chromium rejects per-origin grants for chrome-extension origins.
      await context.grantPermissions(["clipboard-read", "clipboard-write"])
      clipboardUsed = true
      await page.bringToFront()
      await clearOwnedClipboard({ page, context, apiKey })
      await page.bringToFront()
      expect(
        (await page.evaluate(() => navigator.clipboard.readText())) === apiKey,
      ).toBe(false)
      await row.getByRole("button", { name: "Copy Key", exact: true }).click()
      await expect
        .poll(async () => {
          try {
            return (
              (await page.evaluate(() => navigator.clipboard.readText())) ===
              apiKey
            )
          } catch {
            return false
          }
        })
        .toBe(true)
      evidence.revealCopyHidePersistedApiKey = true

      await row.getByRole("button", { name: "Revoke key", exact: true }).click()
      await expect(
        page.getByTestId(keys.nativeDeleteCredentialWarning),
      ).toBeVisible()
      await expect(
        page.getByTestId(keys.nativeDeleteConfirmButton),
      ).toBeDisabled()
      await page.getByTestId(keys.nativeDeleteCredentialAcknowledge).click()
      await expect(
        page.getByTestId(keys.nativeDeleteConfirmButton),
      ).toBeEnabled()
      await page.getByRole("dialog").screenshot({
        path: `${evidenceDir}/key-identity-revoke-warning.png`,
        animations: "disabled",
      })
      await page.getByRole("button", { name: "Cancel", exact: true }).click()
      evidence.currentCredentialRevokeAcknowledgement = true
    },
    finalizers: [
      async () => {
        if (!clipboardUsed) return
        await clearOwnedClipboard({ page, context, apiKey })
      },
      () =>
        fs.writeFile(
          path.join(evidenceDir, "key-identity.json"),
          JSON.stringify(evidence, null, 2),
        ),
      () => context.clearPermissions(),
      () => page.close(),
    ],
    cleanupMessage: "TeamoRouter key identity cleanup failed",
    failureMessage: "TeamoRouter key identity acceptance or cleanup failed",
  })
}

/** Remove only this run's newly saved key profile through its normal UI action. */
export async function cleanupTeamorouterCredentialProfile({
  page,
  extensionId,
  serviceWorker,
  originalConfig,
  apiKey,
  evidenceDir,
}) {
  const beforeIds = new Set(
    originalConfig.profiles.map((profile) => profile.id),
  )
  const ownedProfiles = (
    await readCredentialConfig(serviceWorker)
  ).profiles.filter(
    (profile) =>
      !beforeIds.has(profile.id) && apiKey && profile.apiKey === apiKey,
  )
  for (const profile of ownedProfiles) {
    await page.goto(
      `chrome-extension://${extensionId}/options.html#apiCredentialProfiles`,
      { waitUntil: "domcontentloaded" },
    )
    await dismissModals(page)
    const endpoint = page
      .getByTestId(profiles.endpointNavigation)
      .getByRole("button", { name: profile.baseUrl, exact: true })
    if (await endpoint.isVisible()) await endpoint.click()
    const row = page.getByTestId(
      `api-credential-profile-row-${encodeURIComponent(profile.id)}`,
    )
    await row
      .getByTestId(profiles.deleteTriggerButton)
      .click({ timeout: 60_000 })
    await page.getByTestId(profiles.deleteConfirmButton).click()
    await expect
      .poll(async () => {
        const config = await readCredentialConfig(serviceWorker)
        return (
          config.profiles.some((item) => item.id === profile.id) ||
          config.links.some((link) => link.profileId === profile.id)
        )
      })
      .toBe(false)
  }
  const remaining = await readCredentialConfig(serviceWorker)
  expect(
    originalConfig.profiles.every((profile) =>
      remaining.profiles.some((item) => item.id === profile.id),
    ),
    "Original profiles must survive cleanup",
  ).toBe(true)
  expect(
    originalConfig.links.every((link) =>
      remaining.links.some(
        (item) => JSON.stringify(item) === JSON.stringify(link),
      ),
    ),
    "Original associations must survive cleanup",
  ).toBe(true)
  await fs.writeFile(
    path.join(evidenceDir, "key-identity-cleanup.json"),
    JSON.stringify(
      {
        removedProfileIds: ownedProfiles.map((profile) => profile.id),
        originalProfilesPreserved: true,
        originalLinksPreserved: true,
        ownedProfilesAndLinksRemoved: true,
      },
      null,
      2,
    ),
  )
}
