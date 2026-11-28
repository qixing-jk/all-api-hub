/**
 * TeamoRouter key/resource parity, the invite link and the announcement feed in
 * the real extension UI.
 *
 * The console only ever exposes a masked prefix and a single "name" field, so
 * parity means: inventory row count equals the provider's, the create editor
 * offers exactly that one field, the one-time secret is shown once, revoke is
 * offered while edit is not, and revocation is read back from the provider.
 */
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import { ACCOUNT_MANAGEMENT_TEST_IDS as accounts } from "../../../src/features/AccountManagement/testIds.ts"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "../../../src/features/KeyManagement/testIds.ts"
import { TOKEN_PROVISIONING_TEST_IDS as provisioning } from "../../../src/features/TokenProvisioning/testIds.ts"
import { TEAMO_ROUTER_KEY_STATUSES } from "../../../src/services/apiService/teamorouter/constants.ts"
import { dismissModals, openExtensionPage } from "../../cdp/ui-driver.mjs"
import {
  openNativeKeyEditor,
  submitNativeKeyEditor,
} from "../../flows/native-key-editor.mjs"
import { withDetectedTeamorouterAccount } from "./account-fixture.mjs"
import { openConsole } from "./console.mjs"
import {
  cleanupTeamorouterCredentialProfile,
  clearOwnedClipboard,
  readCredentialConfig,
  verifyTeamorouterKeyIdentity,
} from "./key-identity.mjs"
import {
  runTeamorouterDualCredentials,
  runTeamorouterManualOnboarding,
} from "./saved-account.mjs"

const readInventory = async (console_, knownOrgId) => {
  const orgId = knownOrgId ?? (await console_.orgId())
  const endpoint = `/v1/orgs/${orgId}/api-keys?page_size=100`
  const first = await console_.read(endpoint)
  if (!Array.isArray(first?.items))
    throw new Error("Native key inventory is missing its items")
  const items = [...first.items]
  const count = first.total_count
  const total =
    typeof count === "string" && /^\d+$/.test(count.trim())
      ? Number(count)
      : (count ?? items.length)
  if (!Number.isSafeInteger(total) || total < 0)
    throw new Error("Native key inventory has an invalid count")
  for (let page = 2; page <= Math.ceil(total / 100); page++) {
    const next = await console_.read(`${endpoint}&page=${page}`)
    if (!Array.isArray(next?.items))
      throw new Error("Native key inventory is missing its items")
    items.push(...next.items)
  }
  expect(items.length, "Native key inventory must be complete").toBe(total)
  return { ...first, items }
}

/**
 * Navigate to an Options route with its query parameters.
 *
 * A hash-only change stays in the same document and drops `accountId`, leaving
 * Key Management with no selected account, so the route is opened as a fresh
 * document like the ordinary in-app links do.
 */
async function openRoute(page, extensionId, route) {
  await page.goto(`chrome-extension://${extensionId}/options.html${route}`, {
    waitUntil: "domcontentloaded",
    timeout: 90_000,
  })
  await page.locator("main").waitFor({ state: "visible", timeout: 90_000 })
}

export async function runTeamorouterKeys({
  context,
  extensionId,
  serviceWorker,
  evidenceDir,
  keyName,
  ownership = {},
  simulateReadbackFailure = false,
}) {
  const console_ = await openConsole({ context, evidenceDir })
  try {
    ownership.orgId = await console_.orgId()
    const starting = await readInventory(console_, ownership.orgId)
    const startingStatuses = starting.items.map((key) => ({
      id: key.api_key_record_id,
      status: key.status,
    }))

    // The saved account comes from this run's own detection, so a stale id or
    // another profile's account can never stand in for it.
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
      const originalConfig = await readCredentialConfig(serviceWorker)
      const ownedCredential = {}
      const identity = await console_.identity()
      await runScenarioWithCleanup({
        run: () =>
          withDetectedTeamorouterAccount({
            page,
            serviceWorker,
            identity,
            work: async (account) =>
              await exerciseAccount({
                page,
                context,
                console_,
                account,
                evidenceDir,
                startingStatuses,
                ownership,
                extensionId,
                serviceWorker,
                keyName,
                simulateReadbackFailure,
                ownedCredential,
              }),
          }),
        finalizers: [
          () =>
            clearOwnedClipboard({
              page,
              context,
              apiKey: ownedCredential.apiKey,
            }),
          () =>
            cleanupTeamorouterCredentialProfile({
              page,
              extensionId,
              serviceWorker,
              originalConfig,
              apiKey: ownedCredential.apiKey,
              evidenceDir,
            }),
          () => context.clearPermissions(),
        ],
        cleanupMessage: "TeamoRouter credential profile cleanup failed",
        failureMessage: "TeamoRouter key acceptance or profile cleanup failed",
      })
    } finally {
      await page.close().catch(() => {})
    }
    return { ok: true }
  } finally {
    await console_.close()
  }
}

/** Everything below runs against the account this run just saved. */
async function exerciseAccount({
  page,
  context,
  console_,
  account,
  evidenceDir,
  startingStatuses,
  ownership,
  extensionId,
  serviceWorker,
  keyName,
  simulateReadbackFailure,
  ownedCredential,
}) {
  const accountId = account.id
  await dismissModals(page)

  // 1. Inventory parity for the account this run saved.
  await openRoute(
    page,
    extensionId,
    `?accountId=${accountId}&workspace=account#keys`,
  )
  await expect(page.getByTestId(keys.nativeKeyRow)).toHaveCount(
    startingStatuses.length,
    { timeout: 120_000 },
  )
  await page.screenshot({
    path: `${evidenceDir}/03-key-inventory.png`,
    animations: "disabled",
    timeout: 120_000,
  })

  // 2. Create through the native editor: the console's form is name-only.
  if (!keyName) throw new Error("A run-owned key name is required")
  const editor = await openNativeKeyEditor(page, {
    trigger: page
      .getByTestId(keys.addTokenButton)
      .or(page.getByTestId(keys.emptyStateAddTokenButton))
      .first(),
    readyField: page.locator("#resource-editor-name"),
  })
  await editor.locator("#resource-editor-name").fill(keyName)
  expect(
    await editor.locator("input:not(#resource-editor-name)").count(),
    "TeamoRouter exposes exactly the console's name field",
  ).toBe(0)
  await page.screenshot({
    path: `${evidenceDir}/04-key-create-editor.png`,
    animations: "disabled",
    timeout: 120_000,
  })
  const secretDialog = page
    .getByRole("dialog")
    .filter({ has: page.getByTestId(provisioning.oneTimeKeyInput) })
  // Scope live writes to the inventory sampled for this run. If the selected
  // organization changed since then, refuse the POST before it reaches the site.
  const keyRequests = (url) =>
    url.origin === console_.origin &&
    /^\/v1\/orgs\/[^/]+\/api-keys$/.test(url.pathname)
  const expectedCreatePath = `/v1/orgs/${encodeURIComponent(ownership.orgId)}/api-keys`
  let createRequests = 0
  let rejectedReads = 0
  const observeKeyRequest = async (route) => {
    const request = route.request()
    if (request.method() === "POST") {
      if (
        new URL(request.url()).pathname !== expectedCreatePath ||
        request.postDataJSON()?.name !== keyName
      )
        return route.abort()
      ownership.createAttempted = true
      createRequests++
      return route.continue()
    }
    if (
      simulateReadbackFailure &&
      request.method() === "GET" &&
      createRequests > 0
    ) {
      rejectedReads++
      // 403 invokes the transport's temporary-window recovery and may still
      // produce an authoritative readback. A terminal 400 isolates the failed
      // readback contract without changing POST or any other browser page.
      return route.fulfill({
        status: 400,
        json: {
          code: "invalid_request",
          message: "Injected inventory read failure",
        },
      })
    }
    return route.continue()
  }
  await page.route(keyRequests, observeKeyRequest)
  try {
    await submitNativeKeyEditor(page, { waitForClose: false })
    await expect(secretDialog).toBeVisible({ timeout: 120_000 })
    // Creation may automatically copy the secret; register cleanup ownership
    // before assertions, route teardown, or evidence writes can fail.
    ownedCredential.apiKey = await page
      .getByTestId(provisioning.oneTimeKeyInput)
      .inputValue()
    expect(createRequests).toBe(1)
    if (simulateReadbackFailure) {
      expect(rejectedReads).toBeGreaterThan(0)
    }
  } catch (error) {
    await page
      .screenshot({
        path: `${evidenceDir}/key-create-failure.png`,
        animations: "disabled",
        mask: [page.getByTestId(provisioning.oneTimeKeyInput)],
      })
      .catch(() => {})
    throw error
  } finally {
    await page.unroute(keyRequests, observeKeyRequest)
    if (simulateReadbackFailure) {
      await fs.writeFile(
        path.join(evidenceDir, "key-readback-fault.json"),
        JSON.stringify(
          { injected: true, status: 400, createRequests, rejectedReads },
          null,
          2,
        ),
      )
    }
  }
  const apiKey = ownedCredential.apiKey
  expect(/^sk-teamo-/.test(apiKey)).toBe(true)
  await page.screenshot({
    path: `${evidenceDir}/${simulateReadbackFailure ? "secret-after-readback-failure" : "05-created-key-secret"}.png`,
    animations: "disabled",
    timeout: 120_000,
    mask: [page.getByTestId(provisioning.oneTimeKeyInput)],
  })

  let createdKey
  let createdKeyId
  await expect
    .poll(
      async () => {
        const inventory = await readInventory(console_)
        createdKey = inventory.items.find((key) => key.name === keyName)
        createdKeyId = createdKey?.api_key_record_id
        return createdKeyId
      },
      { timeout: 120_000 },
    )
    .toBeTruthy()

  const verifyIdentity = () =>
    verifyTeamorouterKeyIdentity({
      context,
      extensionId,
      serviceWorker,
      accountId,
      resourceId: createdKeyId,
      apiKey,
      oneTimePage: page,
      evidenceDir,
      unattributedSecret: simulateReadbackFailure,
    })
  if (simulateReadbackFailure) {
    // The focused fault scenario saves its unattributed secret directly. The
    // normal run owns the separate manual and paired-credential acceptance.
    await verifyIdentity()
  } else {
    await runTeamorouterManualOnboarding({
      context,
      extensionId,
      serviceWorker,
      console_,
      apiKey,
      evidenceDir,
    })
    await runTeamorouterDualCredentials({
      context,
      extensionId,
      serviceWorker,
      console_,
      account,
      apiKey,
      evidenceDir,
      onPairedAccount: verifyIdentity,
    })
  }

  // 3. Provider readback, then the row's offered actions.
  await expect
    .poll(
      async () => {
        const inventory = await readInventory(console_)
        createdKey = inventory.items.find((key) => key.name === keyName)
        createdKeyId = createdKey?.api_key_record_id
        return createdKeyId
      },
      { timeout: 120_000 },
    )
    .toBeTruthy()
  await openRoute(
    page,
    extensionId,
    `?accountId=${accountId}&workspace=account#keys`,
  )
  const row = page
    .getByTestId(keys.nativeKeyRow)
    .and(page.locator(`[data-resource-id="${createdKeyId}"]`))
  await expect(row).toBeVisible({ timeout: 60_000 })
  await expect(
    row
      .getByTestId(keys.keyResourceBadge)
      .filter({ hasText: "Used by this account" }),
  ).toHaveCount(0)
  await expect(row.getByText("Owner", { exact: true })).toBeVisible()
  await expect(
    row.getByText(createdKey.owner_email, { exact: true }),
  ).toBeVisible()
  const summary = row.getByTestId(keys.keyResourceSummaryFacts)
  const requestCount = createdKey.request_used ?? createdKey.request_count
  if (requestCount != null) {
    await expect(row.getByText("Requests used", { exact: true })).toBeVisible()
    await expect(summary).toContainText(String(requestCount))
  }
  await expect(summary).toContainText("Create Time:")
  await row.screenshot({
    path: `${evidenceDir}/05-created-key-details.png`,
    animations: "disabled",
  })
  await expect(row.getByRole("button", { name: /revoke/i })).toHaveCount(1)
  // No rename/status route exists upstream, so no edit action may appear.
  await expect(row.getByRole("button", { name: /^edit key$/i })).toHaveCount(0)

  // 4. Revoke through the UI and read the native state back.
  await row.getByRole("button", { name: /revoke/i }).click()
  await expect(
    page.getByTestId(keys.nativeDeleteCredentialWarning),
  ).toHaveCount(0)
  await page.getByTestId(keys.nativeDeleteConfirmButton).click()
  await expect
    .poll(
      async () =>
        (await readInventory(console_, ownership.orgId)).items.find(
          (key) => key.api_key_record_id === createdKeyId,
        )?.status,
      { timeout: 120_000 },
    )
    .toBe("revoked")
  const inventory = await readInventory(console_, ownership.orgId)
  expect(
    inventory.items.map((key) => key.api_key_record_id).sort((a, b) => a - b),
    "the revoked record is retained, not deleted",
  ).toEqual(
    [...startingStatuses.map(({ id }) => id), createdKeyId].sort(
      (a, b) => a - b,
    ),
  )
  const afterStatuses = new Map(
    inventory.items.map((key) => [key.api_key_record_id, key.status]),
  )
  for (const { id, status } of startingStatuses)
    expect(afterStatuses.get(id), `Existing key ${id} retains its status`).toBe(
      status,
    )
  await fs.writeFile(
    path.join(evidenceDir, "key-lifecycle.json"),
    JSON.stringify(
      {
        resourceId: createdKeyId,
        revokedAfterRestoringConsoleOnly: true,
        originalInventoryPreserved: true,
      },
      null,
      2,
    ),
  )
  await page.screenshot({
    path: `${evidenceDir}/06-key-revoked.png`,
    animations: "disabled",
    timeout: 120_000,
  })

  // 5. Invite link: copied verbatim from the provider's own summary.
  const referral = await console_.read("/api/referrals/summary")
  await context.grantPermissions(["clipboard-read"])
  await openRoute(page, extensionId, "#account")
  await page.bringToFront()
  const card = page.getByTestId(
    `account-management-account-list-item-${accountId}`,
  )
  await card.waitFor({ state: "visible", timeout: 60_000 })
  await card.getByTestId(accounts.rowMoreActionsButton).click()
  await page.getByRole("menuitem", { name: "Share", exact: true }).hover()
  await page.getByTestId(accounts.rowCopyInviteLinkMenuItem).click()
  await expect(
    page.getByText("Invite link copied", { exact: false }),
  ).toBeVisible({ timeout: 30_000 })
  await expect
    .poll(
      async () => {
        try {
          return await page.evaluate(() => navigator.clipboard.readText())
        } catch {
          return ""
        }
      },
      { timeout: 30_000 },
    )
    .toBe(referral.invite_url)
  await context.clearPermissions()
  await page.screenshot({
    path: `${evidenceDir}/07-invite-link.png`,
    animations: "disabled",
    timeout: 120_000,
  })

  // 6. Announcement feed renders the provider's localized notices.
  const feed = await console_.read("/api/announcement-center/feed")
  const title = feed?.items?.[0]?.title
  const firstTitle =
    typeof title === "string"
      ? title.trim()
      : [title?.en, ...Object.values(title ?? {})]
          .find((text) => typeof text === "string" && text.trim())
          ?.trim()
  expect(firstTitle, "the provider feed carries a readable title").toBeTruthy()
  await openRoute(page, extensionId, "#siteAnnouncements")
  // Wait for the ordinary check action: skipping it during hydration only tests
  // old cached records and fails on a fresh profile. Empty state duplicates it.
  const checkNow = page
    .getByRole("button", { name: /check now|立即检查/i })
    .first()
  await expect(checkNow).toBeEnabled({ timeout: 60_000 })
  await checkNow.click()
  await expect(checkNow).toBeEnabled({ timeout: 120_000 })
  // The page lists every cached site and windows long histories, so the
  // provider's own notice is located through the page search instead of
  // assuming it is the first rendered row.
  const search = page.getByRole("searchbox").first()
  await search.waitFor({ state: "visible", timeout: 120_000 })
  const needle = String(firstTitle).slice(0, 12)
  await search.fill(needle)
  const notice = page
    .locator('[data-slot="card"]')
    .filter({
      has: page.getByRole("heading", { name: firstTitle, exact: true }),
    })
    .filter({ has: page.locator('a[href^="https://teamorouter.com/"]') })
  await expect(notice).toBeVisible({ timeout: 120_000 })
  await page.screenshot({
    path: `${evidenceDir}/08-announcements.png`,
    animations: "disabled",
    timeout: 120_000,
  })
}

/** Cleans up only keys this run created; a failed revoke stays visible. */
export async function cleanupTeamorouterKeys({
  context,
  evidenceDir,
  ownedKeyNames,
  ownership,
}) {
  if (!ownedKeyNames?.length || (ownership && !ownership.createAttempted))
    return
  const console_ = await openConsole({ context, evidenceDir })
  try {
    const orgId = ownership?.orgId ?? (await console_.orgId())
    const inventory = await readInventory(console_, orgId)
    const owned = inventory.items.filter((key) =>
      ownedKeyNames.includes(key.name),
    )
    const unresolved = []
    for (const key of owned) {
      if (key.status === TEAMO_ROUTER_KEY_STATUSES.Revoked) continue
      const outcome = await console_.request(
        `/v1/orgs/${orgId}/api-keys/${key.api_key_record_id}/revoke`,
        { method: "POST", body: {} },
      )
      if (outcome.status !== 200)
        unresolved.push(`${key.api_key_record_id} (${outcome.status})`)
    }
    if (unresolved.length)
      throw new Error(`Owned key cleanup failed: ${unresolved.join(", ")}`)
    const readback =
      owned.length > 0 ? await readInventory(console_, orgId) : inventory
    for (const key of owned) {
      expect(
        readback.items.find(
          (item) => item.api_key_record_id === key.api_key_record_id,
        )?.status,
        `Run-owned key ${key.api_key_record_id} must be revoked`,
      ).toBe("revoked")
    }
    if (
      ownership &&
      ownedKeyNames.some((name) => !owned.some((key) => key.name === name))
    )
      throw new Error(
        "Could not locate the run-owned key in its creation organization",
      )
    if (ownership && owned.length !== ownedKeyNames.length)
      throw new Error(
        "Found an unexpected number of run-owned keys after cleanup",
      )
  } finally {
    await console_.close()
  }
}
