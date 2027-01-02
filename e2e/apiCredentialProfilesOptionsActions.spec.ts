import fs from "node:fs/promises"
import type { BrowserContext, Locator, Page, Worker } from "@playwright/test"

import { OPTIONS_PAGE_PATH, POPUP_PAGE_PATH } from "~/constants/extensionPages"
import { ChannelType } from "~/constants/newApi"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { MANAGED_SITE_TYPES, SITE_TYPES } from "~/constants/siteType"
import { POPUP_TEST_IDS } from "~/entrypoints/popup/testIds"
import {
  API_CREDENTIAL_PROFILES_TEST_IDS,
  getApiCredentialProfileRowTestId,
  getApiCredentialProfileVerifyProbeTestId,
} from "~/features/ApiCredentialProfiles/testIds"
import { CC_SWITCH_EXPORT_TEST_IDS } from "~/features/CredentialExport/CCSwitchExportDialog.testIds"
import { KILO_CODE_EXPORT_TEST_IDS } from "~/features/KiloCodeExport/kiloCodeExportTestIds"
import {
  getManagedSiteChannelRowDeleteActionTestId,
  getManagedSiteChannelRowEditActionTestId,
  MANAGED_SITE_CHANNELS_TEST_IDS,
} from "~/features/ManagedSiteChannels/testIds"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  API_TYPES,
  API_VERIFICATION_PROBE_STATUSES,
} from "~/services/verification/aiApiVerification/types"
import { API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION } from "~/services/verification/verificationResultHistory/types"
import {
  createProfileModelVerificationHistoryTarget,
  createVerificationHistorySummary,
} from "~/services/verification/verificationResultHistory/utils"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { verifyApiCredentialProfileCcSwitchModelPickerScenario } from "~~/e2e/scenarios/apiCredentialProfileVerification"
import {
  channelRowByName,
  openManagedSiteChannelRowActions,
} from "~~/e2e/scenarios/managedSiteChannels"
import {
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedApiCredentialProfiles,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  checkKiloProviderCopy,
  checkLegacyConfigCopy,
  downloadExportJson,
  installClipboardRecorder,
  readClipboardWrites,
} from "~~/e2e/utils/exportOutput"
import {
  expectPermissionOnboardingHidden,
  getPlasmoStorageRawValue,
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import {
  captureVisualViews,
  lightAndDarkViews,
} from "~~/e2e/utils/visualCapture"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

async function openProfilesPage(page: Page, extensionId: string) {
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
}

async function openProfilesPopup(page: Page, extensionId: string) {
  await page.goto(`chrome-extension://${extensionId}/${POPUP_PAGE_PATH}`)
  await waitForExtensionRoot(page)
  await page.getByTestId(POPUP_TEST_IDS.apiCredentialProfilesTab).click()
}

async function installOpenAiCompatibleModelsRoute(
  context: BrowserContext,
  params: {
    baseUrl: string
    modelId: string
    onRequest?: () => void
  },
) {
  const normalizedBaseUrl = params.baseUrl.replace(/\/+$/, "")
  await context.route(`${normalizedBaseUrl}/v1/models`, async (route) => {
    params.onRequest?.()
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [{ id: params.modelId }],
      }),
    })
  })
}

test.beforeEach(async ({ context, page }) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await installClipboardRecorder(page)
  await stubLlmMetadataIndex(context)
})

const BATCH_GATEWAY = {
  baseUrl: "https://gateway.example.invalid",
  adminToken: "fixture-admin",
  userId: "1",
}

type BatchChannel = { key: string; base_url: string; name: string }

function batchImportDialog(page: Page) {
  return page
    .getByRole("dialog")
    .filter({ hasText: "Batch import to self-hosted AI gateway" })
}

function kiloBatchDialog(page: Page) {
  return page.getByRole("dialog", { name: "Export Kilo Code JSON" })
}

function kiloModelSearch(page: Page) {
  return page.getByPlaceholder("Search...", { exact: true })
}

function kiloBatchButton(page: Page) {
  return page.getByRole("button", {
    name: /^Batch export to Kilo Code \(\d+\)$/,
  })
}

function rejectFirstBackupWrite(pending?: Promise<void>) {
  let rejected = false
  return async (key: string) => {
    if (pending) await pending
    if (key !== "sk-backup" || rejected) return false
    rejected = true
    return true
  }
}

async function installBatchGateway(
  context: BrowserContext,
  rejectWrite?: (key: string) => Promise<boolean>,
) {
  const writes: BatchChannel[] = []
  const channels: (BatchChannel & { id: number; status: number })[] = []
  await context.route(BATCH_GATEWAY.baseUrl + "/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === "POST" && path === "/api/channel/") {
      const { channel }: { channel: BatchChannel } = request.postDataJSON()
      writes.push(channel)
      if (await rejectWrite?.(channel.key)) {
        return route.fulfill({
          json: { success: false, message: "Channel name already exists" },
        })
      }
      channels.push({ ...channel, id: channels.length + 1, status: 1 })
      return route.fulfill({ json: { success: true, message: "created" } })
    }
    if (
      request.method() === "GET" &&
      ["/api/channel/", "/api/channel/search"].includes(path)
    ) {
      return route.fulfill({
        json: {
          success: true,
          data: { items: channels, total: channels.length, type_counts: {} },
        },
      })
    }
    const created = channels.find(
      (channel) => path === "/api/channel/" + channel.id,
    )
    if (request.method() === "GET" && created) {
      return route.fulfill({ json: { success: true, data: created } })
    }
    throw new Error("Unexpected gateway request " + path)
  })
  // This is the fixture's persisted gateway manifest, also returned by its list endpoint.
  return { writes, readChannels: () => [...channels] }
}

async function readStoredApiCredentialProfiles(worker: Worker) {
  const raw = await getPlasmoStorageRawValue<string>(
    worker,
    STORAGE_KEYS.API_CREDENTIAL_PROFILES,
  )
  return JSON.parse(raw) as {
    profiles: Array<{ id: string; apiKey: string }>
  }
}

test("batch imports selected credentials across endpoints and retries only failed writes", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 1050 })
  const worker = await getServiceWorker(context)
  const primary = "https://primary.example.invalid"
  const backup = "https://backup.example.invalid"
  await seedUserPreferences(worker, {
    managedSiteType: SITE_TYPES.NEW_API,
    newApi: BATCH_GATEWAY,
  })
  await seedApiCredentialProfiles(worker, [
    createStoredApiCredentialProfile({
      id: "primary",
      name: "Team primary",
      baseUrl: primary,
      apiKey: "sk-primary",
    }),
    createStoredApiCredentialProfile({
      id: "unused",
      name: "Unused",
      baseUrl: primary,
      apiKey: "sk-unused",
    }),
    createStoredApiCredentialProfile({
      id: "backup",
      name: "Team backup",
      baseUrl: backup,
      apiType: API_TYPES.ANTHROPIC,
      apiKey: "sk-backup",
    }),
  ])
  for (const baseUrl of [primary, backup]) {
    await installOpenAiCompatibleModelsRoute(context, {
      baseUrl,
      modelId: "gpt-4o-mini",
    })
  }
  const { promise: pending, resolve: resumeWrites } = createDeferred<void>()
  const { writes } = await installBatchGateway(
    context,
    rejectFirstBackupWrite(pending),
  )
  await openProfilesPage(page, extensionId)
  const open = page.getByRole("button", { name: /Batch import to New API/ })
  await expect(open).toHaveCount(0)
  const all = page.getByRole("checkbox", { name: /credentials selected/ })
  await page.getByRole("button", { name: primary, exact: true }).click()
  const first = page.getByRole("checkbox", { name: /Select Team primary/ })
  await first.check()
  await expect(all).toBeChecked({ indeterminate: true })
  await all.click()
  await expect(all).toBeChecked()
  await page.getByRole("button", { name: "Clear selection" }).click()
  await expect(open).toHaveCount(0)
  await first.check()
  await page.getByRole("button", { name: backup, exact: true }).click()
  await expect(all).not.toBeChecked()
  await all.check()
  await expect(open).toHaveAccessibleName(/\(2\)/)
  const search = page.getByPlaceholder(/name, base URL/)
  await search.fill("no matching credentials")
  await expect(open).toHaveAccessibleName(/\(2\)/)
  await search.fill("Team")
  await expect(all).toBeChecked()
  const capture = async (id: string, ready: Locator, focusDialog = false) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready,
      captureTarget: focusDialog ? ready : undefined,
      views: lightAndDarkViews(1440, 1050),
    })
  const group = page.getByRole("checkbox", {
    name: "Select " + primary,
  })
  await expect(group).toBeChecked()
  await group.uncheck()
  await expect(open).toHaveAccessibleName(/\(1\)/)
  await expect(first).not.toBeChecked()
  await group.check()
  await capture("batch-selection", open)
  await open.click()
  const dialog = batchImportDialog(page)
  const start = dialog.getByRole("button", { name: "Start import" })
  await expect(start).toBeEnabled()
  await expect(dialog).toContainText(BATCH_GATEWAY.baseUrl)
  await expect(dialog).not.toContainText("sk-")
  await expect(dialog).not.toContainText("Unused")
  await expect(dialog).not.toContainText("Team backup | Team backup")
  await capture("batch-preview", dialog, true)
  await dialog.getByRole("combobox", { name: "Change target" }).click()
  const alternative = page.getByRole("option", {
    name: "Done Hub",
    exact: true,
  })
  await expect(alternative).toBeVisible()
  await capture("batch-targets", alternative)
  await page.keyboard.press("Escape")
  await start.click()
  const confirm = page.getByRole("dialog", { name: "Import selected keys" })
  await expect(confirm).toContainText(BATCH_GATEWAY.baseUrl)
  await expect(confirm).toContainText("New API")
  await expect(confirm).toContainText("Import the selected keys (2)?")
  await capture("batch-confirm", confirm, true)
  await confirm.getByRole("button", { name: "Cancel" }).click()
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(open).toHaveAccessibleName(/\(2\)/)
  expect(writes).toEqual([])
  await capture("batch-cancel", open)
  await open.click()
  const submit = async () => {
    await start.click()
    await confirm.getByRole("button", { name: "Start import" }).click()
  }
  await submit()
  try {
    await expect.poll(() => writes.length).toBeGreaterThan(0)
    await expect(dialog).not.toContainText("Preview:")
    await expect(dialog.getByText("Ready", { exact: true })).toHaveCount(0)
    await capture("batch-running", dialog, true)
  } finally {
    resumeWrites()
  }
  await expect(dialog).toContainText("1 imported, 1 failed")
  await capture("batch-partial", dialog, true)
  expect(writes).toHaveLength(2)
  expect(writes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        key: "sk-primary",
        base_url: primary,
        type: ChannelType.OpenAI,
      }),
      expect.objectContaining({
        key: "sk-backup",
        base_url: backup,
        type: ChannelType.Anthropic,
      }),
    ]),
  )
  await dialog.getByRole("button", { name: "Retry failed keys" }).click()
  await expect(start).toBeEnabled()
  await expect(dialog).toContainText("Preview: 1 ready")
  await expect(dialog).toContainText("Review the selected keys (1)")
  await capture("batch-retry", dialog, true)
  await submit()
  await expect(dialog).toContainText("2 imported, 0 failed")
  expect(writes).toHaveLength(3)
  expect(writes[2]).toMatchObject({
    key: "sk-backup",
    base_url: backup,
    type: ChannelType.Anthropic,
  })
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(0)
  await capture("batch-success", dialog, true)
})

test("switches from a missing target to a configured gateway popup and recovers a partial import", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 360, height: 600 })
  const worker = await getServiceWorker(context)
  const baseUrl = "https://team.example.invalid"
  await seedUserPreferences(worker, {
    managedSiteType: SITE_TYPES.DONE_HUB,
    newApi: BATCH_GATEWAY,
  })
  await seedApiCredentialProfiles(
    worker,
    ["primary", "backup"].map((key) =>
      createStoredApiCredentialProfile({
        id: key,
        name: "Team " + key,
        apiKey: "sk-" + key,
        baseUrl,
      }),
    ),
  )
  await installOpenAiCompatibleModelsRoute(context, {
    baseUrl,
    modelId: "gpt-4o-mini",
  })
  const { writes } = await installBatchGateway(
    context,
    rejectFirstBackupWrite(),
  )
  await openProfilesPopup(page, extensionId)
  await page.getByRole("checkbox", { name: /credentials selected/ }).check()
  const capture = async (id: string, ready: Locator) =>
    captureVisualViews({
      page,
      extensionDir,
      ready,
      id: "batch-popup-" + id,
      views: lightAndDarkViews(360, 600),
    })
  const open = page.getByRole("button", { name: /Batch import to Done Hub/ })
  await capture("toolbar", open)
  const dock = page.getByRole("group", { name: "2 credentials selected" })
  await expect(
    dock.getByRole("button", { name: "Export", exact: true }),
  ).toHaveCount(0)
  await expect(
    dock.getByRole("button", { name: "2 credentials selected" }),
  ).toHaveText("2 selected")
  await dock
    .getByRole("button", { name: "Batch export to Kilo Code (2)" })
    .click()
  const kilo = kiloBatchDialog(page)
  await expect(
    kilo.getByRole("button", { name: "Download Kilo 7.x settings" }),
  ).toBeEnabled()
  await capture("kilo", kilo)
  await page.keyboard.press("Escape")
  await expect(kilo).toHaveCount(0)
  await open.click()
  const dialog = batchImportDialog(page)
  await expect(dialog).toContainText("2 blocked")
  const switcher = dialog.getByRole("combobox", { name: "Change target" })
  await switcher.click()
  const newApi = page.getByRole("option", { name: "New API", exact: true })
  await capture("targets", newApi)
  await newApi.click()
  const start = dialog.getByRole("button", { name: "Start import" })
  await expect(start).toBeEnabled()
  await expect(dialog).toContainText(BATCH_GATEWAY.baseUrl)
  const notices = page.locator('[data-slot="toaster-portal-host"]')
  await expect(notices.getByText(/Gateway type Update successful/)).toHaveCount(
    0,
  )
  await capture("preview", switcher)
  const models = dialog.getByLabel(/Edit models for Team backup/)
  await expect(models).toBeVisible()
  await capture("models", models)
  const confirm = page.getByRole("dialog", { name: "Import selected keys" })
  const submit = confirm.getByRole("button", { name: "Start import" })
  await start.click()
  await expect(confirm).toContainText(BATCH_GATEWAY.baseUrl)
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeHidden()
  await capture("confirm", confirm)
  await submit.click()
  const retry = dialog.getByRole("button", { name: "Retry failed keys" })
  await expect(retry).toBeInViewport()
  await expect(
    dialog.getByRole("button", { name: "View channels" }),
  ).toBeInViewport()
  await expect(dialog).toContainText("1 imported, 1 failed")
  await expect(notices.getByText(/1 imported, 1 failed/)).toHaveCount(0)
  await expect(
    dialog.getByRole("group").getByRole("button", { name: "Close" }),
  ).toBeInViewport()
  await capture("partial", dialog.getByText(/Channel name already exists/))
  await retry.click()
  await expect(start).toBeEnabled()
  await expect(dialog).toContainText("Preview: 0 ready, 1 flagged")
  await expect(dialog).toContainText("1 total.")
  const warning = dialog.getByText(/A similar channel exists/)
  await expect(warning).toBeVisible()
  await capture("retry", models)
  await start.click()
  await submit.click()
  await expect(dialog).toContainText("2 imported, 0 failed")
  expect(writes).toHaveLength(3)
  expect(writes[2]).toMatchObject({
    key: "sk-backup",
    name: "Team backup (auto)",
  })
  await expect(notices.getByText(/2 imported, 0 failed/)).toHaveCount(0)
  await expect(warning).toHaveCount(0)
  await capture("success", dialog.getByText("Imported", { exact: true }).last())
})

test("invalidates credential batch confirmation when another context deletes and rotates keys", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const worker = await getServiceWorker(context)
  const baseUrl = "https://team.example.invalid"
  const first = createStoredApiCredentialProfile({
    id: "first",
    name: "First",
    baseUrl,
    apiKey: "sk-first",
  })
  const second = createStoredApiCredentialProfile({
    id: "second",
    name: "Second",
    baseUrl,
    apiKey: "sk-second",
  })
  await seedUserPreferences(worker, {
    managedSiteType: SITE_TYPES.NEW_API,
    newApi: BATCH_GATEWAY,
  })
  await seedApiCredentialProfiles(worker, [first, second])
  await installOpenAiCompatibleModelsRoute(context, {
    baseUrl,
    modelId: "gpt-4o-mini",
  })
  const { writes } = await installBatchGateway(context)
  await openProfilesPage(page, extensionId)
  await page.getByRole("checkbox", { name: /credentials selected/ }).check()
  const open = page.getByRole("button", { name: /Batch import to New API/ })
  await open.click()
  const preview = batchImportDialog(page)
  const start = preview.getByRole("button", { name: "Start import" })
  await start.click()
  const confirm = page.getByRole("dialog", { name: "Import selected keys" })
  await expect(confirm).toBeVisible()
  await seedApiCredentialProfiles(worker, [second])
  await expect(confirm).toHaveCount(0)
  await expect(preview).toHaveCount(0)
  await expect(open).toHaveAccessibleName(/\(1\)/)
  expect(writes).toEqual([])
  await captureVisualViews({
    page,
    extensionDir,
    id: "batch-invalidated",
    ready: open,
  })
  await open.click()
  await expect(start).toBeEnabled()
  const latest = { ...second, apiKey: "sk-latest" }
  await seedApiCredentialProfiles(worker, [latest])
  await expect(preview).toHaveCount(0)
  expect(writes).toEqual([])
  await open.click()
  await expect(preview).not.toContainText("First")
  await start.click()
  // A new, unselected entry and a notes update do not change the approved draft.
  await seedApiCredentialProfiles(worker, [
    { ...latest, notes: "updated" },
    first,
  ])
  await expect(
    page.getByTestId(getApiCredentialProfileRowTestId(first.id)),
  ).toBeAttached()
  await confirm.getByRole("button", { name: "Start import" }).click()
  await expect(preview).toContainText("1 imported, 0 failed")
  expect(writes).toEqual([
    expect.objectContaining({ key: "sk-latest", base_url: baseUrl }),
  ])
})

test("drops a queued credential write when its key rotates during another create", async ({
  context,
  extensionId,
  page,
}) => {
  const worker = await getServiceWorker(context)
  const baseUrl = "https://team.example.invalid"
  const profiles = ["First", "Second", "Third", "Fourth", "Fifth"].map((name) =>
    createStoredApiCredentialProfile({
      id: name,
      name,
      baseUrl,
      apiKey: "sk-" + name,
    }),
  )
  await seedUserPreferences(worker, {
    managedSiteType: SITE_TYPES.NEW_API,
    newApi: BATCH_GATEWAY,
  })
  await seedApiCredentialProfiles(worker, profiles)
  await installOpenAiCompatibleModelsRoute(context, {
    baseUrl,
    modelId: "gpt-4o-mini",
  })
  const { promise: pending, resolve: release } = createDeferred<void>()
  const { writes, readChannels } = await installBatchGateway(
    context,
    async () => {
      await pending
      return false
    },
  )
  await openProfilesPage(page, extensionId)
  const dialog = batchImportDialog(page)
  const submit = async (count: number) => {
    await page.getByRole("button", { name: /Batch import to New API/ }).click()
    // A similar channel may already exist after the first write.
    await dialog.getByRole("checkbox", { name: /selected$/ }).check()
    await expect(dialog).toContainText(`${count}/${count} selected`)
    await dialog.getByRole("button", { name: "Start import" }).click()
    await page
      .getByRole("dialog", { name: "Import selected keys" })
      .getByRole("button", { name: "Start import" })
      .click()
  }
  await page.getByRole("checkbox", { name: /credentials selected/ }).check()
  await submit(5)
  let queuedProfile = profiles[0]!
  try {
    await expect.poll(() => writes.length).toBe(4)
    queuedProfile = profiles.find(
      (profile) => !writes.some(({ key }) => key === profile.apiKey),
    )!
    await seedApiCredentialProfiles(
      worker,
      profiles.map((profile) =>
        profile.id === queuedProfile.id
          ? { ...profile, apiKey: "sk-rotated" }
          : profile,
      ),
    )
    expect(writes.map(({ key }) => key)).not.toContain(queuedProfile.apiKey)
  } finally {
    release()
  }

  await expect.poll(() => writes.length).toBe(4)
  // A fresh import uses the rotated credential after the queued write is dropped.
  await page.getByRole("button", { name: "Clear selection" }).click()
  const rotated = queuedProfile
  await page.getByRole("checkbox", { name: "Select " + rotated.name }).check()
  await submit(1)
  await expect(dialog).toContainText("1 imported, 0 failed")
  expect(writes.map(({ key }) => key)).toHaveLength(5)
  expect(writes.map(({ key }) => key)).toContain("sk-rotated")
  expect(writes.map(({ key }) => key)).not.toContain(queuedProfile.apiKey)
  expect(
    readChannels()
      .map(({ key }) => key)
      .sort(),
  ).toEqual(
    [
      "sk-rotated",
      ...profiles
        .filter((profile) => profile.id !== queuedProfile.id)
        .map((profile) => profile.apiKey),
    ].sort(),
  )

  const storedProfileConfig = await readStoredApiCredentialProfiles(worker)
  expect(
    storedProfileConfig.profiles.find(({ id }) => id === queuedProfile.id),
  ).toMatchObject({ apiKey: "sk-rotated" })
})

test("keeps a dispatched create in the final list after rotation and uses the new key in a fresh batch", async ({
  context,
  extensionId,
  page,
}) => {
  const worker = await getServiceWorker(context)
  const baseUrl = "https://team.example.invalid"
  const profiles = ["First", "Second", "Third", "Fourth", "Fifth"].map((name) =>
    createStoredApiCredentialProfile({
      id: name,
      name,
      baseUrl,
      apiKey: "sk-" + name,
    }),
  )
  await seedUserPreferences(worker, {
    managedSiteType: SITE_TYPES.NEW_API,
    newApi: BATCH_GATEWAY,
  })
  await seedApiCredentialProfiles(worker, profiles)
  await installOpenAiCompatibleModelsRoute(context, {
    baseUrl,
    modelId: "gpt-4o-mini",
  })

  const gates = new Map(
    profiles.map((profile) => [profile.apiKey, createDeferred<void>()]),
  )
  const { writes, readChannels } = await installBatchGateway(
    context,
    async (key) => {
      await gates.get(key)?.promise
      return false
    },
  )
  await openProfilesPage(page, extensionId)
  const dialog = batchImportDialog(page)
  const submit = async (count: number) => {
    await page.getByRole("button", { name: /Batch import to New API/ }).click()
    await dialog.getByRole("checkbox", { name: /selected$/ }).check()
    await expect(dialog).toContainText(`${count}/${count} selected`)
    await dialog.getByRole("button", { name: "Start import" }).click()
    await page
      .getByRole("dialog", { name: "Import selected keys" })
      .getByRole("button", { name: "Start import" })
      .click()
  }

  await page.getByRole("checkbox", { name: /credentials selected/ }).check()
  await submit(5)
  await expect.poll(() => writes.length).toBe(4)
  gates.get(writes[0]!.key)!.resolve()
  await expect.poll(() => writes.length).toBe(5)
  const dispatchedProfile = profiles.find(
    (profile) => profile.apiKey === writes[4]!.key,
  )!
  await seedApiCredentialProfiles(
    worker,
    profiles.map((profile) =>
      profile.id === dispatchedProfile.id
        ? { ...profile, apiKey: "sk-rotated" }
        : profile,
    ),
  )
  for (const gate of gates.values()) gate.resolve()

  // Rotation closes the stale batch dialog, so verify dispatched effects from the gateway list.
  await expect.poll(() => readChannels().length).toBe(5)
  expect(writes).toHaveLength(5)
  expect(
    writes.filter(({ key }) => key === dispatchedProfile.apiKey),
  ).toHaveLength(1)
  expect(
    readChannels()
      .map(({ key }) => key)
      .sort(),
  ).toEqual(profiles.map(({ apiKey }) => apiKey).sort())
  const storedProfileConfig = await readStoredApiCredentialProfiles(worker)
  expect(
    storedProfileConfig.profiles.find(({ id }) => id === dispatchedProfile.id),
  ).toMatchObject({ apiKey: "sk-rotated" })

  await page.getByRole("button", { name: "Clear selection" }).click()
  await page
    .getByRole("checkbox", { name: "Select " + dispatchedProfile.name })
    .check()
  await submit(1)
  await expect(dialog).toContainText("1 imported, 0 failed")
  expect(writes).toHaveLength(6)
  expect(writes.filter(({ key }) => key === "sk-rotated")).toHaveLength(1)
  expect(
    readChannels()
      .map(({ key }) => key)
      .sort(),
  ).toEqual([...profiles.map(({ apiKey }) => apiKey), "sk-rotated"].sort())
  const finalProfileConfig = await readStoredApiCredentialProfiles(worker)
  expect(
    finalProfileConfig.profiles.find(({ id }) => id === dispatchedProfile.id),
  ).toMatchObject({ apiKey: "sk-rotated" })
})

test("creates an API credential profile from the options page and persists it", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)

  await openProfilesPage(page, extensionId)

  await page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.addButton).click()
  const profileDialog = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.dialog,
  )
  await expect(profileDialog).toBeVisible()
  await expect(
    profileDialog.getByRole("heading", { name: "Save API credential" }),
  ).toBeVisible()

  await page.locator("#api-credential-profile-name").fill("Options Profile")
  await page
    .locator("#api-credential-profile-baseUrl")
    .fill("https://options-api.example.com/v1")
  await page.locator("#api-credential-profile-apiKey").fill("sk-options-page")
  await page
    .locator("#api-credential-profile-notes")
    .fill("Created from options E2E")
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.dialogSaveButton)
    .click()

  await expect(
    page.getByRole("heading", { name: "Options Profile" }),
  ).toBeVisible()

  await expect
    .poll(async () => {
      const raw = await getPlasmoStorageRawValue<unknown>(
        serviceWorker,
        STORAGE_KEYS.API_CREDENTIAL_PROFILES,
      )

      if (typeof raw !== "string") return null

      try {
        const parsed = JSON.parse(raw) as {
          profiles?: Array<{
            name?: string
            baseUrl?: string
            apiKey?: string
            notes?: string
          }>
        }
        return (
          parsed.profiles?.find(
            (profile) => profile.name === "Options Profile",
          ) ?? null
        )
      } catch {
        return null
      }
    })
    .toMatchObject({
      name: "Options Profile",
      baseUrl: "https://options-api.example.com",
      apiKey: "sk-options-page",
      notes: "Created from options E2E",
    })
})

for (const width of [1280, 420]) {
  test(`reveals a targeted credential and expires its highlight at ${width}px`, async ({
    context,
    extensionId,
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: "reduce" })
    await seedApiCredentialProfiles(
      await getServiceWorker(context),
      Array.from({ length: 6 }, (_, index) =>
        createStoredApiCredentialProfile({
          id: `navigation-profile-${index}`,
          name: `Navigation Profile ${index}`,
          baseUrl: "https://navigation.example.com",
          apiKey: `synthetic-navigation-key-${index}`,
        }),
      ),
    )
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?profileId=navigation-profile-5#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
    )
    await waitForExtensionRoot(page)
    await expectPermissionOnboardingHidden(page)
    const target = page.getByTestId(
      getApiCredentialProfileRowTestId("navigation-profile-5"),
    )
    await expect(target).toBeFocused()
    await expect(target).toBeInViewport()
    await expect(target).toHaveClass(/ring-theme-500/)
    await page.screenshot({
      path: testInfo.outputPath("profile-target.png"),
      animations: "disabled",
    })
    await expect(target).not.toHaveClass(/ring-theme-500/)
    await expect(target).toBeFocused()
  })
}

test("filters options-page profiles and copies reusable credentials", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedApiCredentialProfiles(serviceWorker, [
    createStoredApiCredentialProfile({
      id: "profile-primary",
      name: "Reusable Profile",
      baseUrl: "https://reusable.example.com",
      apiKey: "sk-reusable-profile",
      notes: "daily driver",
    }),
    createStoredApiCredentialProfile({
      id: "profile-secondary",
      name: "Archive Profile",
      baseUrl: "https://archive.example.com",
      apiKey: "sk-archive-profile",
      notes: "rarely used",
    }),
  ])
  const verifiedAt = Date.now()
  const historyTarget = createProfileModelVerificationHistoryTarget(
    "profile-primary",
    "example-model",
  )
  if (!historyTarget) throw new Error("Expected a valid verification target")
  const historySummary = createVerificationHistorySummary({
    target: historyTarget,
    apiType: API_TYPES.OPENAI_COMPATIBLE,
    preferredModelId: "example-model",
    verifiedAt,
    results: [
      {
        id: "text-generation",
        status: API_VERIFICATION_PROBE_STATUSES.Pass,
        latencyMs: 12,
        summary: "Generated text",
      },
    ],
  })
  if (!historySummary) throw new Error("Expected a verification summary")
  await setPlasmoStorageValue(
    serviceWorker,
    STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
    {
      version: API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION,
      lastUpdated: verifiedAt,
      summaries: [historySummary],
    },
  )

  await openProfilesPage(page, extensionId)
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.endpointNavigation)
    .getByRole("button", {
      name: "https://reusable.example.com",
      exact: true,
    })
    .click()

  await expect(page.getByText("Pass", { exact: true })).toBeVisible()
  await expect(page.getByText("Not tested", { exact: true })).toHaveCount(0)

  const endpointBaseUrl = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.endpointBaseUrl,
  )
  const endpointCredentialCount = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.endpointCredentialCount,
  )
  await expect
    .poll(async () => {
      const [baseUrlBox, countBox] = await Promise.all([
        endpointBaseUrl.boundingBox(),
        endpointCredentialCount.boundingBox(),
      ])
      return Boolean(
        baseUrlBox &&
        countBox &&
        baseUrlBox.x < countBox.x &&
        baseUrlBox.y < countBox.y + countBox.height &&
        countBox.y < baseUrlBox.y + baseUrlBox.height,
      )
    })
    .toBe(true)

  await page
    .getByRole("region", {
      name: "Credentials for https://reusable.example.com",
    })
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.endpointAddCredentialButton)
    .click()
  const addToEndpointDialog = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.dialog,
  )
  await expect(addToEndpointDialog).toBeVisible()
  await expect(page.locator("#api-credential-profile-baseUrl")).toHaveValue(
    "https://reusable.example.com",
  )
  await addToEndpointDialog.getByRole("button", { name: "Close" }).click()
  await expect(addToEndpointDialog).toHaveCount(0)

  const searchInput = page.getByPlaceholder(/name, base URL/)
  await searchInput.fill("daily driver")

  await expect(
    page.getByRole("heading", { name: "Reusable Profile" }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "Archive Profile" }),
  ).toHaveCount(0)

  const copyBundleButton = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.copyBundleButton,
  )
  const deleteButton = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.deleteTriggerButton,
  )
  await expect
    .poll(async () => {
      const [firstButtonBox, lastButtonBox] = await Promise.all([
        copyBundleButton.boundingBox(),
        deleteButton.boundingBox(),
      ])
      return Boolean(
        firstButtonBox &&
        lastButtonBox &&
        firstButtonBox.x < lastButtonBox.x &&
        firstButtonBox.y < lastButtonBox.y + lastButtonBox.height &&
        lastButtonBox.y < firstButtonBox.y + firstButtonBox.height,
      )
    })
    .toBe(true)

  const telemetryToggle = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.telemetryToggle,
  )
  await expect(telemetryToggle).toHaveAttribute("aria-expanded", "false")
  await expect(
    page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
  ).toHaveCount(0)
  await telemetryToggle.click()
  await expect(telemetryToggle).toHaveAttribute("aria-expanded", "true")
  await expect(
    page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.telemetryBalance),
  ).toBeVisible()

  await page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.showKeyButton).click()
  await expect(page.getByText("sk-reusable-profile")).toBeVisible()

  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.endpointCopyBaseUrlButton)
    .click()
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.copyApiKeyButton)
    .click()
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.copyBundleButton)
    .click()

  await expect
    .poll(() => readClipboardWrites(page))
    .toEqual([
      "https://reusable.example.com",
      "sk-reusable-profile",
      "BASE_URL=https://reusable.example.com\nAPI_KEY=sk-reusable-profile",
    ])
})

test("opens model management for an options-page API credential profile", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedApiCredentialProfiles(serviceWorker, [
    createStoredApiCredentialProfile({
      id: "profile-models",
      name: "Model Source Profile",
      baseUrl: "https://api.example.com",
      apiKey: "sk-model-source",
    }),
  ])

  await context.route("https://api.example.com/v1/models", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        message: "ok",
        data: [{ id: "gpt-options-model" }],
      }),
    }),
  )

  await openProfilesPage(page, extensionId)

  const toolbar = page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.toolbar)
  const quickActionsGroup = toolbar.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.toolbarQuickActionsGroup,
  )
  const integrationsGroup = toolbar.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.toolbarIntegrationsGroup,
  )
  const diagnosticsGroup = toolbar.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.toolbarDiagnosticsGroup,
  )
  const managementGroup = toolbar.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.toolbarManagementGroup,
  )
  await expect(toolbar).toHaveRole("toolbar")
  await expect(toolbar).toHaveAccessibleName("Key actions")
  await expect(quickActionsGroup).toHaveRole("group")
  await expect(quickActionsGroup).toHaveAccessibleName("Quick actions")
  await expect(integrationsGroup).toHaveRole("group")
  await expect(integrationsGroup).toHaveAccessibleName(
    "Integrations and export",
  )
  await expect(diagnosticsGroup).toHaveRole("group")
  await expect(diagnosticsGroup).toHaveAccessibleName("Diagnostics")
  await expect(managementGroup).toHaveRole("group")
  await expect(managementGroup).toHaveAccessibleName("Management")
  await expect(
    quickActionsGroup.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.copyBundleButton,
    ),
  ).toBeVisible()
  await expect(
    integrationsGroup.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.importToManagedSiteButton,
    ),
  ).toBeVisible()
  await expect(
    integrationsGroup.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.exportMenuButton,
    ),
  ).toBeVisible()
  await expect(
    diagnosticsGroup.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyButton),
  ).toBeVisible()
  await expect(
    managementGroup.getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.openModelManagementButton,
    ),
  ).toBeVisible()

  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.openModelManagementButton)
    .click()

  await expect(page).toHaveURL((url) => {
    return (
      url.hash === `#${MENU_ITEM_IDS.MODELS}` &&
      url.searchParams.get("profileId") === "profile-models"
    )
  })
  await waitForExtensionRoot(page)

  await expect(page.getByText("gpt-options-model")).toBeVisible()
})

test("exports the default CC Switch API format for an API credential profile", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedApiCredentialProfiles(serviceWorker, [
    createStoredApiCredentialProfile({
      id: "profile-cc-switch",
      name: "CC Switch Profile",
      baseUrl: "https://cc-switch-profile.example.com",
      apiKey: "sk-cc-switch-profile",
    }),
  ])

  await context.route(
    "https://cc-switch-profile.example.com/v1/models",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: "gpt-cc-switch-profile" }],
        }),
      }),
  )

  await openProfilesPage(page, extensionId)

  await verifyApiCredentialProfileCcSwitchModelPickerScenario({
    page,
    profileName: "CC Switch Profile",
    modelName: "gpt-cc-switch-profile",
    apiFormat: "anthropic",
    initialApiFormat: "anthropic",
    expectedBaseUrl: "https://cc-switch-profile.example.com",
    expectedApiKey: "sk-cc-switch-profile",
    onFormatSelected: async () => {
      const dialog = page.getByTestId(CC_SWITCH_EXPORT_TEST_IDS.dialog)
      const formatSelect = dialog.getByTestId(
        CC_SWITCH_EXPORT_TEST_IDS.formatSelect,
      )
      await expect(formatSelect).toContainText("Anthropic Messages")
      await page.emulateMedia({ reducedMotion: "reduce" })
      await captureVisualViews({
        page,
        ready: formatSelect,
        captureTarget: dialog,
        id: "ccswitch-export-default-anthropic",
        extensionDir,
        views: [
          { id: "compact-light", width: 320, height: 900, theme: "light" },
          { id: "desktop-light", width: 1280, height: 900, theme: "light" },
        ],
      })
      const formatOption = page.getByTestId(
        CC_SWITCH_EXPORT_TEST_IDS.formatAnthropic,
      )
      await captureVisualViews({
        page,
        ready: formatSelect,
        captureTarget: page.getByRole("listbox"),
        beforeCapture: async () => {
          if ((await formatSelect.getAttribute("aria-expanded")) !== "true") {
            await formatSelect.click()
          }
          await expect(formatOption).toBeVisible()
        },
        id: "ccswitch-export-default-anthropic-options",
        extensionDir,
        views: [
          { id: "compact-light", width: 320, height: 900, theme: "light" },
          { id: "desktop-light", width: 1280, height: 900, theme: "light" },
        ],
      })
      if ((await formatSelect.getAttribute("aria-expanded")) === "true") {
        await page.keyboard.press("Escape")
      }
    },
  })
})

test("exports a cross-endpoint credential selection to both Kilo Code formats", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 900 })
  const worker = await getServiceWorker(context)
  const profiles = ["Atlas", "Boreal", "Unused"].map((name) =>
    createStoredApiCredentialProfile({
      id: name,
      name,
      baseUrl:
        "https://" + (name === "Boreal" ? "b" : "a") + ".example.invalid",
      apiKey: "sk-" + name,
    }),
  )
  const atlas = atIndex(profiles, 0)
  const boreal = atIndex(profiles, 1)
  await seedApiCredentialProfiles(worker, profiles)
  for (const profile of [atlas, boreal]) {
    await installOpenAiCompatibleModelsRoute(context, {
      baseUrl: profile.baseUrl,
      modelId: "model-" + profile.name,
    })
  }
  await openProfilesPage(page, extensionId)
  const capture = (id: string, ready: Locator, narrow = false) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready,
      beforeCapture: async () => {
        await expect(
          page.getByText(
            /Settings file downloaded|Export configuration copied/,
          ),
        ).toHaveCount(0)
      },
      views: lightAndDarkViews(narrow ? 360 : 1440, narrow ? 600 : 900),
      useConfiguredViews: !narrow,
    })
  const select = async (profile: typeof atlas) => {
    await page
      .getByRole("button", { name: profile.baseUrl, exact: true })
      .click()
    await page.getByRole("checkbox", { name: "Select " + profile.name }).check()
  }
  await select(atlas)
  const single = page.getByRole("group", { name: "1 credential selected" })
  await expect(
    single.getByRole("button", { name: "1 credential selected" }),
  ).toHaveText("1 selected")
  await capture("dock-single", single)
  await select(boreal)
  const summary = page.getByRole("button", {
    name: "2 credentials selected across 2 endpoints",
  })
  await expect(summary).toBeInViewport()
  const dock = page.getByRole("group", {
    name: "2 credentials selected across 2 endpoints",
  })
  await captureVisualViews({
    page,
    extensionDir,
    id: "dock-cross",
    ready: summary,
    captureTarget: dock,
    views: lightAndDarkViews(1440, 900),
  })
  await summary.click()
  const details = page.getByRole("dialog", {
    name: "2 credentials selected across 2 endpoints",
  })
  await expect(details).toContainText(atlas.baseUrl)
  await expect(details).toContainText(boreal.baseUrl)
  await expect(details).not.toContainText("sk-")
  await capture("dock-details", details)
  await page.keyboard.press("Escape")
  const kilo = kiloBatchButton(page)
  await expect(kilo).toBeVisible()
  await kilo.click()
  const dialog = kiloBatchDialog(page)
  const download = dialog.getByRole("button", {
    name: "Download Kilo 7.x settings",
  })
  await expect(download).toBeEnabled()
  await expect(dialog).not.toContainText("sk-")
  await expect(dialog).not.toContainText("Unused")
  const provider = dialog.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultProvider)
  await provider.click()
  await page.getByRole("option", { name: /Boreal/ }).click()
  await expect(
    dialog.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel),
  ).toContainText("model-Boreal")
  await capture("dock-kilo", dialog)
  await capture("dock-kilo-narrow", dialog, true)
  const settings = await downloadExportJson(download, "kilo-settings.json")
  await checkKiloProviderCopy(dialog, settings)
  const providers = Object.entries(settings.provider)
  expect(providers).toHaveLength(2)
  for (const profile of [atlas, boreal]) {
    const entry = providers.find(([, value]) => value.name === profile.name)
    expect(entry?.[1]).toMatchObject({
      options: { apiKey: profile.apiKey, baseURL: profile.baseUrl + "/v1" },
      models: { ["model-" + profile.name]: { name: "model-" + profile.name } },
    })
    if (profile === boreal)
      expect(settings.model).toBe(entry?.[0] + "/model-Boreal")
  }
  await dialog.getByRole("combobox", { name: "Export target" }).click()
  await page.getByRole("option", { name: /Roo Code/ }).click()
  const legacy = dialog.getByRole("button", {
    name: "Download legacy settings",
  })
  await expect(legacy).toBeEnabled()
  await expect(dialog.getByText("Model ID", { exact: true })).toHaveCount(2)
  await capture("dock-legacy", dialog)
  const { providerProfiles } = await downloadExportJson(
    legacy,
    "kilo-code-settings.json",
  )
  const legacyCopy = await checkLegacyConfigCopy(dialog, providerProfiles)
  expect(Object.values(providerProfiles.apiConfigs)).toHaveLength(2)
  for (const profile of [atlas, boreal]) {
    expect(legacyCopy[profile.name + " - API Key"]).toMatchObject({
      openAiApiKey: profile.apiKey,
      openAiModelId: "model-" + profile.name,
    })
    expect(
      providerProfiles.apiConfigs[profile.name + " - API Key"],
    ).toMatchObject({
      openAiApiKey: profile.apiKey,
      openAiModelId: "model-" + profile.name,
    })
  }
  await seedApiCredentialProfiles(worker, [
    atlas,
    { ...boreal, apiKey: "sk-replaced" },
  ])
  await expect(dialog).toHaveCount(0)
  await expect(summary).toBeVisible()
  await dock.getByRole("button", { name: "Change target" }).click()
  const targetMenu = page.getByRole("dialog", { name: "Change target" })
  await capture("dock-targets", targetMenu)
  await targetMenu.getByRole("button", { name: "Done Hub" }).click()
  const batch = batchImportDialog(page)
  await expect(
    batch.getByRole("combobox", { name: "Change target" }),
  ).toContainText("Done Hub")
  await expect(batch).toContainText("2 blocked")
})

test("keeps duplicate credential labels aligned with each key across the dock and Kilo selectors", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 900 })
  const worker = await getServiceWorker(context)
  const baseUrl = "https://shared.example.invalid"
  // Storage lists the newest first, opposite to stable ID order.
  const first = createStoredApiCredentialProfile({
    id: "z-id",
    name: "Shared",
    baseUrl,
    apiKey: "sk-second-private",
    updatedAt: 2000,
  })
  const second = createStoredApiCredentialProfile({
    id: "a-id",
    name: "Shared",
    baseUrl,
    apiKey: "sk-first-private",
    updatedAt: 1000,
  })
  await seedApiCredentialProfiles(worker, [first, second])
  await installOpenAiCompatibleModelsRoute(context, {
    baseUrl,
    modelId: "same-model",
  })
  await openProfilesPage(page, extensionId)
  const capture = (id: string, ready: Locator) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready,
      beforeCapture: async () => {
        await expect(
          page.getByText("Export configuration copied to clipboard"),
        ).toHaveCount(0)
      },
      views: [
        { id: "light", width: 1440, height: 900, theme: "light" },
        { id: "narrow", width: 360, height: 600, theme: "dark" },
      ],
    })
  const row = (id: string) =>
    page.getByTestId(getApiCredentialProfileRowTestId(id))
  await page.getByRole("checkbox", { name: /credentials selected/ }).check()
  const summary = page.getByRole("button", { name: "2 credentials selected" })
  await summary.click()
  const details = page.getByRole("dialog", { name: "2 credentials selected" })
  await expect(
    details.getByRole("button", { name: "Remove Shared #2" }),
  ).toBeVisible()
  await expect(
    details.getByRole("button", { name: "Remove Shared #1" }),
  ).toBeVisible()
  await expect(details).not.toContainText(/private|sk-|a-id|z-id/)
  await capture("duplicate-dock", details)
  await details.getByRole("button", { name: "Remove Shared #2" }).click()
  await expect(
    page
      .getByRole("dialog", { name: "1 credential selected" })
      .getByRole("button", { name: "Remove Shared #1" }),
  ).toBeVisible()
  await page.keyboard.press("Escape")
  const newest = row(first.id).getByRole("checkbox", {
    name: "Select Shared #2",
  })
  await expect(newest).not.toBeChecked()
  await expect(
    row(second.id).getByRole("checkbox", { name: "Select Shared #1" }),
  ).toBeChecked()
  await newest.check()
  await kiloBatchButton(page).click()
  const dialog = kiloBatchDialog(page)
  const provider = dialog.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultProvider)
  await expect(provider).toBeEnabled()
  await expect(dialog).not.toContainText(/private|sk-|a-id|z-id/)
  await expect(dialog.getByRole("listitem").first()).toContainText("Shared #2")
  await dialog.getByRole("combobox", { name: "API protocol Shared #2" }).click()
  await page.getByRole("option", { name: "OpenAI Responses" }).click()
  await provider.click()
  await page.getByRole("option", { name: "Shared #1", exact: true }).click()
  await expect(provider).toContainText("Shared #1")
  await capture("duplicate-kilo", dialog)
  await dialog.getByRole("button", { name: "Copy provider config" }).click()
  await expect.poll(() => readClipboardWrites(page)).toHaveLength(1)
  const output = JSON.parse(atIndex(await readClipboardWrites(page), 0))
  const selectedId = output.model.split("/")[0]
  expect(output.provider[selectedId]).toMatchObject({
    name: "Shared #1",
    options: { apiKey: second.apiKey },
    npm: "@ai-sdk/openai-compatible",
  })
  expect(Object.values(output.provider)).toContainEqual(
    expect.objectContaining({
      name: "Shared #2",
      options: expect.objectContaining({ apiKey: first.apiKey }),
      npm: "@ai-sdk/openai",
    }),
  )
  await dialog.getByRole("combobox", { name: "Export target" }).click()
  await page.getByRole("option", { name: /Roo Code/ }).click()
  await expect(
    dialog.getByRole("combobox", { name: "Model ID Shared #2" }),
  ).toBeVisible()
  await dialog.getByText("Shared #1 - API Key", { exact: true }).click()
  await page.getByRole("option", { name: "Shared #2 - API Key" }).click()
  await capture("duplicate-legacy", dialog)
  const { providerProfiles } = await downloadExportJson(
    dialog.getByRole("button", { name: "Download legacy settings" }),
    "kilo-code-settings.json",
  )
  expect(providerProfiles.currentApiConfigName).toBe("Shared #2 - API Key")
  expect(
    atIndex(providerProfiles.apiConfigs, providerProfiles.currentApiConfigName)
      .openAiApiKey,
  ).toBe(first.apiKey)
})

test("shows cross-endpoint details and opens the gateway list directly in the popup", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 360, height: 600 })
  const worker = await getServiceWorker(context)
  const profiles = ["Atlas", "Boreal"].map((name) =>
    createStoredApiCredentialProfile({
      id: name,
      name,
      baseUrl: "https://" + name.toLowerCase() + ".example.invalid",
      apiKey: "sk-" + name,
    }),
  )
  await seedUserPreferences(worker, { managedSiteType: SITE_TYPES.NEW_API })
  await seedApiCredentialProfiles(worker, profiles)
  await openProfilesPopup(page, extensionId)
  for (const profile of profiles) {
    await page
      .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.endpointSelector)
      .click()
    await page
      .getByRole("option")
      .filter({ hasText: profile.name.toLowerCase() })
      .click()
    await page.getByRole("checkbox", { name: "Select " + profile.name }).check()
  }
  const capture = (id: string, ready: Locator, width = 360) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready,
      views: lightAndDarkViews(width, 600),
      useConfiguredViews: width !== 320,
    })
  const name = "2 credentials selected across 2 endpoints"
  const dock = page.getByRole("group", { name })
  const summary = dock.getByRole("button", { name })
  await expect(
    summary.getByText("2 selected", { exact: true }),
  ).toBeInViewport()
  const scope = summary.getByText("across 2 endpoints")
  await page.setViewportSize({ width: 320, height: 600 })
  await expect(scope).toBeInViewport()
  expect(await scope.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  await capture("batch-popup-cross-compact", summary, 320)
  await page.setViewportSize({ width: 360, height: 600 })
  await capture("batch-popup-cross", summary)
  await summary.click()
  const details = page.getByRole("dialog", { name })
  for (const profile of profiles) {
    await expect(details.getByText(profile.baseUrl)).toBeInViewport()
    await expect(
      details.getByRole("button", { name: "Remove " + profile.name }),
    ).toBeInViewport()
  }
  await expect(summary).toHaveAttribute("aria-expanded", "true")
  await capture("batch-popup-details", details)
  await page.keyboard.press("Escape")
  await expect(summary).toHaveAttribute("aria-expanded", "false")
  const change = dock.getByRole("button", { name: "Change target" })
  await change.click()
  const sites = page.getByRole("dialog", { name: "Change target" })
  await expect(
    sites.getByText("Self-hosted AI gateway", { exact: true }),
  ).toBeVisible()
  await expect(
    sites.getByText(/set it as the default and preview the import/),
  ).toBeVisible()
  await expect(sites.getByRole("button")).toHaveCount(MANAGED_SITE_TYPES.length)
  await expect(sites.locator('[aria-current="true"]')).toContainText("New API")
  await expect(sites.getByRole("button", { name: /Done Hub/ })).toBeInViewport()
  await capture("batch-popup-gateways", sites)
  await page.keyboard.press("Escape")
  await expect(change).toBeFocused()
  await expect(dock).toBeVisible()
})

for (const action of ["confirm", "dismiss"] as const) {
  test(`keeps a Kilo model draft when discovery returns models before ${action}`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1440, height: 900 })
    const worker = await getServiceWorker(context)
    const baseUrl = "https://slow.example.invalid"
    await seedApiCredentialProfiles(worker, [
      createStoredApiCredentialProfile({
        id: "slow",
        name: "Slow",
        baseUrl,
        apiKey: "sk-slow",
      }),
    ])
    const { promise: pending, resolve: release } = createDeferred<void>()
    await context.route(baseUrl + "/v1/models", async (route) => {
      await pending
      await route.fulfill({ json: { data: [{ id: "upstream" }] } })
    })
    await openProfilesPage(page, extensionId)
    await page.getByRole("checkbox", { name: /credentials selected/ }).check()
    await kiloBatchButton(page).click()
    const dialog = kiloBatchDialog(page)
    const model = dialog.getByRole("combobox", { name: "Model ID Slow" })
    const draft = kiloModelSearch(page)
    try {
      await expect(model).toHaveAttribute("aria-busy", "true")
      await model.click()
      await draft.fill("custom-draft")
      await expect(draft).toBeFocused()
    } finally {
      release()
    }
    await expect(dialog.getByText("1 model", { exact: true })).toBeVisible()
    if (action === "confirm") {
      await captureVisualViews({
        page,
        extensionDir,
        ready: dialog,
        id: "dock-draft",
        views: lightAndDarkViews(1440, 900),
      })
    }
    await expect(draft).toHaveValue("custom-draft")
    await expect(draft).toBeFocused()
    if (action === "confirm") {
      await page.getByRole("option", { name: /custom-draft/ }).click()
      await expect(model).toContainText("custom-draft")
    } else {
      await page.keyboard.press("Escape")
      await expect(model).toHaveCount(0)
    }
    await expect(draft).toHaveCount(0)
    await dialog.getByRole("button", { name: "Copy provider config" }).click()
    await expect.poll(() => readClipboardWrites(page)).toHaveLength(1)
    const config = JSON.parse(atIndex(await readClipboardWrites(page), 0))
    expect(Object.values(config.provider)).toEqual([
      expect.objectContaining({
        models: {
          upstream: { name: "upstream" },
          ...(action === "confirm"
            ? { "custom-draft": { name: "custom-draft" } }
            : {}),
        },
      }),
    ])
  })
}

test("recovers missing batch models and invalidates discovery when request headers change", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 900 })
  const worker = await getServiceWorker(context)
  const baseUrl = "https://manual.example.invalid"
  // Storage sorts newest first. Manual must lead the completed catalog.
  const manual = createStoredApiCredentialProfile({
    updatedAt: 2000,
    id: "manual",
    name: "Manual",
    baseUrl,
    apiKey: "sk-manual",
    requestHeaders: { "X-Workspace": "private-fixture" },
  })
  const ready = createStoredApiCredentialProfile({
    updatedAt: 1000,
    id: "ready",
    name: "Ready",
    baseUrl,
    apiKey: "sk-ready",
  })
  await seedApiCredentialProfiles(worker, [manual, ready])
  const seen: string[] = []
  let failManualRetry = false
  await context.route(baseUrl + "/v1/models", async (route) => {
    const headers = route.request().headers()
    seen.push(headers["x-workspace"] ?? "")
    if (failManualRetry && headers["x-workspace"]) {
      await route.fulfill({ json: { error: "Invalid model list" } })
      return
    }
    await route.fulfill({
      json: {
        data:
          headers.authorization === "Bearer sk-ready"
            ? [{ id: "auto-model" }, { id: "b2" }]
            : [],
      },
    })
  })
  await openProfilesPage(page, extensionId)
  await page.getByRole("checkbox", { name: /credentials selected/ }).check()
  await kiloBatchButton(page).click()
  const dialog = kiloBatchDialog(page)
  const download = dialog.getByRole("button", {
    name: "Download Kilo 7.x settings",
  })
  await expect(dialog.getByText("2 models", { exact: true })).toBeVisible()
  await expect(dialog.getByText("0 models", { exact: true })).toBeVisible()
  expect(seen.sort()).toEqual(["", "private-fixture"])
  await expect(download).toBeDisabled()
  const capture = (id: string) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready: dialog,
      captureTarget: dialog,
      views: lightAndDarkViews(1440, 900),
    })
  await capture("dock-missing")
  await expect(dialog.getByText(/deselect this provider/)).toHaveCount(0)
  await expect(dialog.getByText("API protocol", { exact: true })).toHaveCount(2)
  await expect(dialog.getByText("Model ID", { exact: true })).toBeVisible()
  const retry = dialog.getByRole("button", {
    name: "Retry model discovery Manual",
  })
  await expect(retry).toBeInViewport()
  await retry.click()
  await expect
    .poll(() => seen.filter(Boolean))
    .toEqual(["private-fixture", "private-fixture"])
  await expect(retry).toBeEnabled()
  await capture("dock-retry-focus")
  await expect(
    dialog.getByRole("combobox", { name: "API protocol Manual" }),
  ).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await kiloBatchButton(page).click()
  await expect(retry).toBeEnabled()
  await dialog.getByRole("combobox", { name: "API protocol Manual" }).click()
  await page.getByRole("option", { name: "OpenAI Responses" }).click()
  const manualModel = dialog.getByRole("combobox", { name: "Model ID Manual" })
  await manualModel.click()
  await kiloModelSearch(page).fill("manual-model")
  await page.getByRole("option", { name: /manual-model/ }).click()
  await expect(download).toBeEnabled()
  await expect(dialog.getByText("1 model", { exact: true })).toBeVisible()
  await capture("dock-recovery")
  await expect(dialog.getByText("Empty list")).toHaveCount(0)
  await manualModel.click()
  await expect(
    page.getByRole("option", { name: "manual-model", exact: true }),
  ).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(
    dialog.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel),
  ).toContainText("manual-model")
  await dialog.getByRole("button", { name: "Copy provider config" }).click()
  await expect.poll(() => readClipboardWrites(page)).toHaveLength(1)
  const text = atIndex(await readClipboardWrites(page), 0)
  expect(text).not.toContain("private-fixture")
  expect(Object.values(JSON.parse(text).provider)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: "Manual",
        npm: "@ai-sdk/openai",
        models: { "manual-model": { name: "manual-model" } },
      }),
      expect.objectContaining({
        name: "Ready",
        npm: "@ai-sdk/openai-compatible",
        models: { "auto-model": { name: "auto-model" }, b2: { name: "b2" } },
      }),
    ]),
  )
  // A missing model makes the catalog incomplete, but does not invalidate Ready/b2.
  const defaultProvider = dialog.getByTestId(
    KILO_CODE_EXPORT_TEST_IDS.defaultProvider,
  )
  await defaultProvider.click()
  await page.getByRole("option", { name: "Ready" }).click()
  // The closing provider popover can otherwise reclaim focus and dismiss the model list.
  await expect(defaultProvider).toBeFocused()
  const defaultModel = dialog.getByTestId(
    KILO_CODE_EXPORT_TEST_IDS.defaultModel,
  )
  await defaultModel.click()
  await page.getByRole("option", { name: "b2" }).click()
  await expect(defaultModel).toContainText("b2")
  await dialog.getByRole("button", { name: "Remove manual model" }).click()
  await expect(manualModel).toBeFocused()
  await expect(download).toBeDisabled()
  await manualModel.click()
  await kiloModelSearch(page).fill("a2")
  await page.getByRole("option", { name: /a2/ }).click()
  await expect(download).toBeEnabled()
  await dialog.getByRole("button", { name: "Copy provider config" }).click()
  await expect.poll(() => readClipboardWrites(page)).toHaveLength(2)
  const repaired = JSON.parse(atIndex(await readClipboardWrites(page), 1))
  const readyId = Object.keys(repaired.provider).find(
    (id) => repaired.provider[id].name === "Ready",
  )
  expect(readyId).toBeDefined()
  expect(repaired.model).toBe(readyId + "/b2")
  await expect(defaultModel).toContainText("b2")
  failManualRetry = true
  await retry.click()
  const error = manualModel.getByLabel("Failed to fetch the list.")
  await expect(error).toBeVisible()
  await expect(manualModel).toContainText("a2")
  await expect(download).toBeEnabled()
  await capture("dock-retry-error")
  failManualRetry = false
  await retry.click()
  await expect(error).toHaveCount(0)
  await expect(retry).toBeEnabled()
  await expect(manualModel).toContainText("a2")
  await expect(dialog.getByText("Empty list")).toHaveCount(0)
  await dialog.getByRole("combobox", { name: "Export target" }).click()
  await page.getByRole("option", { name: /Roo Code/ }).click()
  await expect(manualModel).toContainText("Empty list")
  await manualModel.click()
  await kiloModelSearch(page).fill("legacy-manual")
  await page.getByRole("option", { name: /legacy-manual/ }).click()
  await expect(manualModel).not.toContainText("Empty list")
  await expect(manualModel).toContainText("legacy-manual")
  await expect(
    dialog.getByRole("button", { name: "Download legacy settings" }),
  ).toBeEnabled()
  await capture("dock-legacy-recovery")
  await seedApiCredentialProfiles(worker, [
    { ...manual, requestHeaders: { "X-Workspace": "replaced" } },
    ready,
  ])
  await expect(dialog).toHaveCount(0)
})

test("downloads Kilo Code settings for an API credential profile", async ({
  context,
  extensionId,
  page,
}) => {
  const profileName = "Example Profile"
  const profileBaseUrl = "https://kilo-export.example.invalid"
  const modelIds = [
    "example-model-a",
    "example-model-b",
    "vendor/example-model-c",
  ] as const
  const serviceWorker = await getServiceWorker(context)
  await seedApiCredentialProfiles(serviceWorker, [
    createStoredApiCredentialProfile({
      id: "profile-kilo-export",
      name: profileName,
      baseUrl: profileBaseUrl,
      apiKey: "sk-kilo-export-profile",
    }),
  ])

  await context.route(`${profileBaseUrl}/v1/models`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: modelIds.map((id) => ({ id })),
      }),
    })
  })

  await openProfilesPage(page, extensionId)

  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.exportMenuButton)
    .click()
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.exportToKiloCodeMenuItem)
    .click()

  await expect(page.getByText("Export Kilo Code JSON")).toBeVisible()
  const slashBearingModel = modelIds[2]
  const defaultModel = page.getByTestId(KILO_CODE_EXPORT_TEST_IDS.defaultModel)
  await expect(defaultModel).toBeEnabled()
  await defaultModel.click()
  const defaultModelSearch = page.getByTestId(
    KILO_CODE_EXPORT_TEST_IDS.defaultModelSearch,
  )
  await defaultModelSearch.fill(slashBearingModel)
  const slashBearingModelOption = page.getByRole("option", {
    name: slashBearingModel,
    exact: true,
  })
  await expect(slashBearingModelOption).toBeVisible()
  await slashBearingModelOption.click({ force: true })
  await expect(defaultModel).toContainText(slashBearingModel)

  const v7Settings = await downloadExportJson(
    page.getByRole("button", { name: "Download Kilo 7.x settings" }),
    "kilo-settings.json",
  )

  expect(v7Settings._meta?.version).toBe(1)
  const providerEntries = Object.entries(v7Settings.provider ?? {})
  expect(providerEntries).toHaveLength(1)
  const [providerId, provider] = atIndex(providerEntries, 0)
  expect(provider.name).toBe(profileName)
  expect(providerId).not.toBe(profileName)
  expect(provider).toMatchObject({
    npm: "@ai-sdk/openai-compatible",
    models: {
      [modelIds[0]]: { name: modelIds[0] },
      [modelIds[1]]: { name: modelIds[1] },
      [modelIds[2]]: { name: modelIds[2] },
    },
    options: {
      apiKey: "sk-kilo-export-profile",
      baseURL: `${profileBaseUrl}/v1`,
    },
  })

  expect(v7Settings.model).toBe(`${providerId}/${slashBearingModel}`)
  expect(
    v7Settings.provider?.[providerId]?.models?.[slashBearingModel],
  ).toEqual({ name: slashBearingModel })

  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByText("Export Kilo Code JSON")).toHaveCount(0)
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.exportMenuButton)
    .click()
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.exportToKiloCodeMenuItem)
    .click()
  await expect(page.getByText("Export Kilo Code JSON")).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Download Kilo 7.x settings" }),
  ).toBeEnabled()

  const exportTarget = page.getByRole("combobox", { name: "Export target" })
  const legacyTargetName = "Roo Code / Kilo Code 5.x (legacy)"
  await exportTarget.click()
  await page.getByRole("option", { name: legacyTargetName }).click()
  await expect(exportTarget).toContainText(legacyTargetName)

  const legacySettings = await downloadExportJson(
    page.getByRole("button", { name: "Download legacy settings" }),
    "kilo-code-settings.json",
  )

  const legacyProfileName = `${profileName} - API Key`
  expect(legacySettings.providerProfiles?.currentApiConfigName).toBe(
    legacyProfileName,
  )
  expect(
    legacySettings.providerProfiles?.apiConfigs?.[legacyProfileName],
  ).toMatchObject({
    apiProvider: "openai",
    openAiBaseUrl: `${profileBaseUrl}/v1`,
    openAiApiKey: "sk-kilo-export-profile",
    openAiModelId: modelIds[0],
  })
  expect(
    legacySettings.providerProfiles?.apiConfigs?.[legacyProfileName]?.id,
  ).toEqual(expect.any(String))
})

test("imports an API credential profile into CLIProxyAPI using migrated managed-site credentials", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedUserPreferences(serviceWorker, {
    preferencesVersion: 27,
    managedSiteType: "cli-proxy-api",
    cliProxy: {
      baseUrl: "https://cli-proxy.example.com/v0/management",
      managementKey: "mgmt-cli-proxy",
    },
  })
  await seedApiCredentialProfiles(serviceWorker, [
    createStoredApiCredentialProfile({
      id: "profile-cli-proxy",
      name: "CLIProxyAPI Profile",
      baseUrl: "https://cli-source.example.com",
      apiKey: "sk-cli-proxy-profile",
    }),
  ])
  await installOpenAiCompatibleModelsRoute(context, {
    baseUrl: "https://cli-source.example.com",
    modelId: "gpt-cli-proxy",
  })
  let providers: Record<string, unknown>[] = []
  await context.route(
    "https://cli-proxy.example.com/v0/management/*",
    async (route) => {
      const request = route.request()
      expect(request.headers()["authorization"]).toBe("Bearer mgmt-cli-proxy")
      const kind = new URL(request.url()).pathname.split("/").at(-1)!
      if (request.method() === "GET") {
        await route.fulfill({
          json: { [kind]: kind === "openai-compatibility" ? providers : [] },
        })
      } else {
        expect(kind).toBe("openai-compatibility")
        if (request.method() === "PUT") providers = request.postDataJSON()
        else if (request.method() === "PATCH") {
          const { index, value } = request.postDataJSON()
          providers[index] = { ...providers[index], ...value }
        } else {
          expect(request.method()).toBe("DELETE")
          providers.splice(
            Number(new URL(request.url()).searchParams.get("index")),
            1,
          )
        }
        await route.fulfill({ json: { status: "ok" } })
      }
    },
  )
  await openProfilesPage(page, extensionId)
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.importToManagedSiteButton)
    .click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByLabel("Base URL", { exact: true })).toHaveValue(
    "https://cli-source.example.com/v1",
  )
  await expect(dialog.getByLabel("Channel Name", { exact: true })).toHaveValue(
    "CLIProxyAPI Profile | CLIProxyAPI Profile (auto)",
  )
  await dialog
    .getByRole("button", { name: "Create Channel", exact: true })
    .click()
  await expect(dialog).toBeHidden()
  expect(providers).toEqual([
    expect.objectContaining({
      name: "CLIProxyAPI Profile | CLIProxyAPI Profile (auto)",
      "base-url": "https://cli-source.example.com/v1",
      "api-key-entries": [
        { "api-key": "sk-cli-proxy-profile", "proxy-url": "" },
      ],
      models: [{ name: "gpt-cli-proxy", alias: "gpt-cli-proxy" }],
    }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MANAGED_SITE_CHANNELS}`,
  )
  await waitForExtensionRoot(page)
  const originalName = "CLIProxyAPI Profile | CLIProxyAPI Profile (auto)"
  const { rowTestToken } = await openManagedSiteChannelRowActions(
    page,
    originalName,
  )
  await page
    .getByTestId(getManagedSiteChannelRowEditActionTestId(rowTestToken))
    .click()
  await dialog
    .getByLabel("Channel Name", { exact: true })
    .fill("Renamed CLIProxyAPI provider")
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect(
    channelRowByName(page, "Renamed CLIProxyAPI provider"),
  ).toHaveCount(1)
  await expect(channelRowByName(page, originalName)).toHaveCount(0)
  const renamed = await openManagedSiteChannelRowActions(
    page,
    "Renamed CLIProxyAPI provider",
  )
  await page
    .getByTestId(
      getManagedSiteChannelRowDeleteActionTestId(renamed.rowTestToken),
    )
    .click()
  await page
    .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.deleteChannelConfirmButton)
    .click()
  await expect(
    channelRowByName(page, "Renamed CLIProxyAPI provider"),
  ).toHaveCount(0)
  expect(providers).toEqual([])
})

test("imports an API credential profile into Claude Code Router", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const routerConfigRequests: Array<{
    method: string
    authorization?: string
    body: unknown
  }> = []
  const restartRequests: Array<{ authorization?: string }> = []
  let sourceModelsRequested = false

  await seedUserPreferences(serviceWorker, {
    claudeCodeRouter: {
      baseUrl: "https://router.example.invalid",
      apiKey: "mgmt-claude-router",
    },
  })
  await seedApiCredentialProfiles(serviceWorker, [
    createStoredApiCredentialProfile({
      id: "profile-claude-code-router",
      name: "Claude Router Profile",
      baseUrl: "https://claude-source.example.invalid",
      apiKey: "sk-claude-router-profile",
    }),
  ])

  await installOpenAiCompatibleModelsRoute(context, {
    baseUrl: "https://claude-source.example.invalid",
    modelId: "gpt-claude-router-profile",
    onRequest: () => {
      sourceModelsRequested = true
    },
  })
  await context.route(
    "https://router.example.invalid/api/config",
    async (route) => {
      const request = route.request()

      if (request.method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            LOG: true,
            Providers: [
              {
                name: "Existing Provider",
                api_base_url:
                  "https://existing.example.invalid/v1/chat/completions",
                api_key: "sk-existing",
                models: ["existing-model"],
              },
            ],
          }),
        })
        return
      }

      routerConfigRequests.push({
        method: request.method(),
        authorization: request.headers()["authorization"],
        body: JSON.parse(request.postData() ?? "{}"),
      })
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      })
    },
  )
  await context.route(
    "https://router.example.invalid/api/restart",
    async (route) => {
      restartRequests.push({
        authorization: route.request().headers()["authorization"],
      })
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      })
    },
  )

  await openProfilesPage(page, extensionId)

  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.exportMenuButton)
    .click()
  await page
    .getByTestId(
      API_CREDENTIAL_PROFILES_TEST_IDS.exportToClaudeCodeRouterMenuItem,
    )
    .click()

  const dialog = page.getByRole("dialog")
  await expect(dialog.getByText("Import to Claude Code Router")).toBeVisible()
  await expect(page.getByLabel("Provider name")).toHaveValue(
    "Claude Router Profile",
  )
  await expect(page.getByLabel("Provider API endpoint")).toHaveValue(
    "https://claude-source.example.invalid/v1/chat/completions",
  )

  const modelsInput = dialog.getByPlaceholder("Type to add models")
  await expect(modelsInput).toBeVisible()
  await expect.poll(() => sourceModelsRequested).toBe(true)
  await expect(
    dialog.getByRole("button", { name: "Select all", exact: true }),
  ).toBeEnabled()
  await modelsInput.fill("gpt-claude-router-profile")
  await expect(modelsInput).toHaveValue("gpt-claude-router-profile")
  await modelsInput.press("Enter")
  await expect(
    dialog.getByRole("button", {
      name: "Copy gpt-claude-router-profile",
    }),
  ).toBeVisible()

  await dialog.getByRole("button", { name: "Import", exact: true }).click()

  await expect
    .poll(() => routerConfigRequests)
    .toEqual([
      {
        method: "POST",
        authorization: "Bearer mgmt-claude-router",
        body: {
          LOG: true,
          Providers: [
            {
              name: "Existing Provider",
              api_base_url:
                "https://existing.example.invalid/v1/chat/completions",
              api_key: "sk-existing",
              models: ["existing-model"],
            },
            {
              name: "Claude Router Profile",
              api_base_url:
                "https://claude-source.example.invalid/v1/chat/completions",
              api_key: "sk-claude-router-profile",
              models: ["gpt-claude-router-profile"],
            },
          ],
        },
      },
    ])
  await expect
    .poll(() => restartRequests)
    .toEqual([
      {
        authorization: "Bearer mgmt-claude-router",
      },
    ])
  await expect(
    page.getByText(
      "Successfully imported provider Claude Router Profile to Claude Code Router",
    ),
  ).toBeVisible()
})

// Each configuration field shares a grid row with one sibling, so both label
// rows and both controls must render at the same offsets: API type pairs with
// Model, and Test mode pairs with Client simulation.
test("aligns the credential verification meta fields in the request panel", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const modelRequestUrls: string[] = []
  await context.route(
    (url) =>
      url.origin === "https://aligned-api.example.com" &&
      url.pathname === "/v1/models",
    (route) => {
      modelRequestUrls.push(route.request().url())
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: [] }),
      })
    },
  )
  const serviceWorker = await getServiceWorker(context)
  await seedApiCredentialProfiles(serviceWorker, [
    createStoredApiCredentialProfile({
      id: "profile-aligned",
      name: "Aligned Profile",
      baseUrl: "https://aligned-api.example.com",
    }),
  ])

  await openProfilesPage(page, extensionId)
  await page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyButton).click()
  await expect(
    page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyModelId),
  ).toBeVisible()

  const config = page.getByTestId("verification-config")
  const shortcutHint = page.getByText(
    "Claude Code is selected. Run a test or choose another client.",
    { exact: true },
  )
  await expect(shortcutHint).toHaveCount(0)
  const apiTypeLabel = config.getByText("API type", { exact: true })
  const modelLabel = config.getByText("Model", { exact: true })
  const modeLabel = config.getByText("Test mode", { exact: true })
  const profileLabel = config.getByText("Client simulation", { exact: true })
  const apiTypeTrigger = config.locator(
    '[data-slot="searchable-select-trigger"][aria-label="API type"]',
  )
  const modelTrigger = config.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.verifyModelId,
  )
  const modeTrigger = config.getByRole("combobox", { name: "Test mode" })
  const profileTrigger = config.getByRole("combobox", {
    name: "Client simulation",
    exact: true,
  })

  const apiTypeLabelBox = await apiTypeLabel.boundingBox()
  const modelLabelBox = await modelLabel.boundingBox()
  const modeLabelBox = await modeLabel.boundingBox()
  const profileLabelBox = await profileLabel.boundingBox()
  const apiTypeTriggerBox = await apiTypeTrigger.boundingBox()
  const modelTriggerBox = await modelTrigger.boundingBox()
  const modeTriggerBox = await modeTrigger.boundingBox()
  const profileTriggerBox = await profileTrigger.boundingBox()

  expect(modelLabelBox?.x).toBe(apiTypeLabelBox?.x)
  expect(modelLabelBox!.y).toBeGreaterThan(
    apiTypeTriggerBox!.y + apiTypeTriggerBox!.height,
  )
  expect(modelTriggerBox?.x).toBe(apiTypeTriggerBox?.x)
  expect(modelTriggerBox?.width).toBe(apiTypeTriggerBox?.width)
  expect(modelTriggerBox?.height).toBe(apiTypeTriggerBox?.height)
  expect(profileLabelBox?.x).toBe(modeLabelBox?.x)
  expect(profileTriggerBox!.y + profileTriggerBox!.height).toBeLessThan(
    modeLabelBox!.y,
  )
  expect(profileTriggerBox?.x).toBe(modeTriggerBox?.x)
  expect(profileTriggerBox?.width).toBe(modeTriggerBox?.width)
  expect(profileTriggerBox?.height).toBe(modeTriggerBox?.height)
  await captureVisualViews({
    page,
    ready: page.getByRole("dialog"),
    extensionDir,
    id: "verification-request-profile",
  })
  const selector = page.getByRole("combobox", {
    name: "Client simulation",
    exact: true,
  })
  await selector.click()
  await page.getByRole("option", { name: "Claude Code", exact: true }).click()
  await expect
    .poll(() => modelRequestUrls)
    .toContain("https://aligned-api.example.com/v1/models?limit=200")
  const enhanced = page.getByRole("switch", {
    name: "Enhanced CLI simulation",
    exact: true,
  })
  await expect(enhanced).toBeChecked()
  await expect(shortcutHint).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: page.getByRole("dialog"),
    extensionDir,
    id: "verification-enhanced-profile",
  })
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyDialogCloseButton)
    .click()
  const cliShortcut = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.verifyCliSupportButton,
  )
  await cliShortcut.hover()
  await expect(
    page.getByRole("tooltip", {
      name: "Test this API’s support for CLI clients",
      exact: true,
    }),
  ).toBeVisible()
  await cliShortcut.click()
  await expect(shortcutHint).toBeVisible()
  const cliEnhanced = page.getByRole("switch", {
    name: "Enhanced CLI simulation",
    exact: true,
  })
  await expect(cliEnhanced).toBeChecked()
  await captureVisualViews({
    page,
    ready: page.getByRole("dialog"),
    extensionDir,
    id: "verification-enhanced-cli",
  })
  await selector.click()
  await page.getByRole("option", { name: "Codex CLI", exact: true }).click()
  await expect(shortcutHint).toHaveCount(0)
  await selector.click()
  await page.getByRole("option", { name: "Claude Code", exact: true }).click()
  await expect(shortcutHint).toHaveCount(0)
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyDialogCloseButton)
    .click()
  await cliShortcut.click()
  await expect(shortcutHint).toBeVisible()
  await apiTypeTrigger.click()
  await page
    .getByRole("option", { name: "OpenAI-compatible", exact: true })
    .click()
  await expect(shortcutHint).toHaveCount(0)
  await apiTypeTrigger.click()
  await page.getByRole("option", { name: "Anthropic", exact: true }).click()
  await expect(shortcutHint).toHaveCount(0)
})

test("verifies embedding and image models after changing the selected modality", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await context.route("https://models.dev/models.json", (route) =>
    route.fulfill({
      json: {
        models: [
          ["catalog-chat", "text"],
          ["catalog-vector", "embedding"],
          ["catalog-image", "image"],
        ].map(([id, output]) => ({
          id,
          name: id,
          provider_id: "catalog",
          modalities: { input: ["text"], output: [output] },
        })),
      },
    }),
  )
  const imageBytes = await fs.readFile(
    new URL("./fixtures/verificationMedia/image.png", import.meta.url),
  )
  const requests: {
    model: string
    input?: unknown
    size?: string
    quality?: string
  }[] = []
  await context.route("https://modality-api.example.com/v1/models", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: ["catalog-chat", "catalog-vector", "catalog-image"].map((id) => ({
          id,
          object: "model",
        })),
      }),
    }),
  )
  await context.route(
    "https://modality-api.example.com/v1/embeddings",
    (route) => {
      requests.push(route.request().postDataJSON())
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          object: "list",
          data: [{ object: "embedding", index: 0, embedding: [0.1, 0.2, 0.3] }],
          model: "catalog-vector",
          usage: { prompt_tokens: 1, total_tokens: 1 },
        }),
      })
    },
  )
  await context.route(
    "https://modality-api.example.com/v1/images/generations",
    (route) => {
      requests.push(route.request().postDataJSON())
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ url: "https://modality-api.example.com/preview.png" }],
        }),
      })
    },
  )
  await context.route("https://modality-api.example.com/preview.png", (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/png",
      body: imageBytes,
    }),
  )
  await seedApiCredentialProfiles(await getServiceWorker(context), [
    createStoredApiCredentialProfile({
      id: "profile-modalities",
      name: "Modality Profile",
      baseUrl: "https://modality-api.example.com",
    }),
  ])
  await openProfilesPage(page, extensionId)
  await page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyButton).click()
  const modelPicker = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.verifyModelId,
  )
  await expect(modelPicker).toContainText("catalog-chat")

  await modelPicker.click()
  await page
    .getByRole("option", { name: "catalog-vector", exact: true })
    .click()
  await expect(modelPicker).toContainText("catalog-vector")
  await expect(page.getByRole("combobox", { name: "Test mode" })).toHaveCount(0)
  const embeddingProbe = page.getByTestId(
    getApiCredentialProfileVerifyProbeTestId("embedding"),
  )
  await embeddingProbe
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyProbeRunButton)
    .click()
  await expect(page.getByTestId("verification-active-test")).toContainText(
    "Embedding generated successfully (dimension: 3).",
  )
  expect(requests[0]).toMatchObject({
    model: "catalog-vector",
    input: ["ping"],
  })
  await captureVisualViews({
    page,
    ready: embeddingProbe,
    id: "embedding-verification",
    extensionDir,
  })

  await modelPicker.click()
  await page.getByRole("option", { name: "catalog-image", exact: true }).click()
  await expect(modelPicker).toContainText("catalog-image")
  await expect(embeddingProbe).toHaveCount(0)
  const imageProbe = page.getByTestId(
    getApiCredentialProfileVerifyProbeTestId("image-generation"),
  )
  await imageProbe
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyProbeRunButton)
    .click()
  await expect(page.getByTestId("verification-active-test")).toContainText(
    "Image generation succeeded",
  )
  expect(requests[1]).toMatchObject({
    model: "catalog-image",
  })
  expect(requests[1]).not.toHaveProperty("size")
  expect(requests[1]).not.toHaveProperty("quality")
  await imageProbe
    .getByRole("button", { name: "Image generation", exact: true })
    .click()
  await expect(
    imageProbe.getByRole("img", { name: "Generated image preview" }),
  ).toBeVisible()
  await expect
    .poll(() =>
      imageProbe
        .getByRole("img", { name: "Generated image preview" })
        .evaluate(
          (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
        ),
    )
    .toBe(true)
  await captureVisualViews({
    page,
    ready: imageProbe,
    id: "image-verification",
    extensionDir,
  })
})

test("previews Base64 images and plays completed video tasks", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await context.route("https://models.dev/models.json", (route) =>
    route.fulfill({ json: { models: [] } }),
  )
  const imageBase64 = (
    await fs.readFile(
      new URL("./fixtures/verificationMedia/image.png", import.meta.url),
    )
  ).toString("base64")
  const videoBytes = await fs.readFile(
    new URL("./fixtures/verificationMedia/video.webm", import.meta.url),
  )
  let videoPosts = 0
  let videoPolls = 0
  await context.route("https://media-api.example.com/v1/models", (route) =>
    route.fulfill({
      json: { data: [{ id: "gpt-image-1" }, { id: "sora-1" }] },
    }),
  )
  await context.route(
    "https://media-api.example.com/v1/images/generations",
    (route) => route.fulfill({ json: { data: [{ b64_json: imageBase64 }] } }),
  )
  await context.route(
    "https://media-api.example.com/v1/video/generations",
    (route) => {
      videoPosts += 1
      return route.fulfill({
        json: { task_id: "fixture-video", status: "queued" },
      })
    },
  )
  await context.route(
    "https://media-api.example.com/v1/video/generations/fixture-video",
    (route) => {
      videoPolls += 1
      return route.fulfill({
        json:
          videoPolls === 1
            ? { task_id: "fixture-video", status: "in_progress" }
            : {
                task_id: "fixture-video",
                status: "completed",
                url: "https://media-api.example.com/result.webm",
              },
      })
    },
  )
  await context.route("https://media-api.example.com/result.webm", (route) =>
    route.fulfill({ contentType: "video/webm", body: videoBytes }),
  )
  await seedApiCredentialProfiles(await getServiceWorker(context), [
    createStoredApiCredentialProfile({
      id: "profile-media-preview",
      name: "Media Preview",
      baseUrl: "https://media-api.example.com",
    }),
  ])
  await openProfilesPage(page, extensionId)
  await page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyButton).click()
  const picker = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.verifyModelId,
  )
  await expect(picker).toContainText("gpt-image-1")
  const imageProbe = page.getByTestId(
    getApiCredentialProfileVerifyProbeTestId("image-generation"),
  )
  await imageProbe
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyProbeRunButton)
    .click()
  await expect(page.getByTestId("verification-active-test")).toContainText(
    "Image generation succeeded",
  )
  await imageProbe
    .getByRole("button", { name: "Image generation", exact: true })
    .click()
  const image = imageProbe.getByRole("img", { name: "Generated image preview" })
  await expect(image).toHaveAttribute(
    "src",
    `data:image/png;base64,${imageBase64}`,
  )
  await expect
    .poll(() =>
      image.evaluate(
        (element: HTMLImageElement) =>
          element.complete && element.naturalWidth === 320,
      ),
    )
    .toBe(true)
  expect(
    (await imageProbe.locator("pre").allTextContents()).join(" "),
  ).not.toContain(imageBase64)
  await captureVisualViews({
    page,
    ready: image,
    id: "base64-image-preview",
    extensionDir,
  })

  await picker.click()
  await page.getByRole("option", { name: "sora-1", exact: true }).click()
  const videoProbe = page.getByTestId(
    getApiCredentialProfileVerifyProbeTestId("video-generation"),
  )
  await videoProbe
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyProbeRunButton)
    .click()
  await expect(page.getByTestId("verification-active-test")).toContainText(
    "Video generated successfully.",
  )
  expect(videoPosts).toBe(1)
  expect(videoPolls).toBe(2)
  await videoProbe
    .getByRole("button", { name: "Video task", exact: true })
    .click()
  const player = videoProbe.getByLabel("Generated video preview")
  await expect(player).toBeVisible()
  await expect(player).toHaveAttribute("controls", "")
  await player.evaluate(async (element: HTMLVideoElement) => {
    element.muted = true
    element.loop = true
    await element.play()
  })
  await expect
    .poll(() =>
      player.evaluate(
        (element: HTMLVideoElement) =>
          element.currentTime > 0 && element.videoWidth === 320,
      ),
    )
    .toBe(true)
  await page.getByRole("button", { name: "Model list", exact: true }).click()
  await expect
    .poll(() => player.evaluate((element: HTMLVideoElement) => element.paused))
    .toBe(true)
  await videoProbe
    .getByRole("button", { name: "Video task", exact: true })
    .click()
  await expect(player).toBeVisible()
  expect(
    await player.evaluate((element: HTMLVideoElement) => element.paused),
  ).toBe(true)
  await expect(
    videoProbe.getByRole("link", { name: "Open generated media" }),
  ).toHaveAttribute("href", "https://media-api.example.com/result.webm")
  await captureVisualViews({
    page,
    ready: player,
    id: "video-playback-preview",
    extensionDir,
  })
})
