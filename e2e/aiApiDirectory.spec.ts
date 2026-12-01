import { writeFile } from "node:fs/promises"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
} from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { DIRECTORY_TARGET_IDS } from "~/features/ImportExport/searchTargets"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageRawValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import {
  directoryFlags,
  directorySite,
} from "~~/tests/services/integrations/aiApiDirectory/fixtures"

test("manual observation contribution uses opt-in and sends the reviewed body", async ({
  context,
  page,
  extensionId,
  extensionDir,
}, testInfo) => {
  let enabled = false
  let response: number | "offline" = 201
  const destination = "https://directory.ai/api/observations"
  const bodies: string[] = []
  await context.route("https://directory.ai/api/directory/flags", (route) =>
    route.fulfill({
      json: {
        ...directoryFlags(),
        directoryImportEnabled: false,
        observationContributionEnabled: enabled,
      },
    }),
  )
  await context.route(destination, async (route) => {
    expect(route.request().method()).toBe("POST")
    expect(route.request().headers()["content-type"]).toBe("application/json")
    expect(route.request().headers()).not.toHaveProperty("authorization")
    expect(route.request().headers()).not.toHaveProperty("cookie")
    bodies.push(route.request().postData() ?? "")
    if (response === "offline") await route.abort()
    else await route.fulfill({ status: response, json: {} })
  })
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      message.location().url === destination &&
      (response === "offline"
        ? message.text().includes("net::ERR_FAILED")
        : response >= 400 && message.text().includes(String(response))),
  })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 960 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.IMPORT_EXPORT}`,
  )

  const panel = page.locator(`#${DIRECTORY_TARGET_IDS.root}`)
  const section = panel.getByRole("region", {
    name: "Contribute sanitized site observations",
  })
  const capture = (id: string) =>
    captureVisualViews({
      page,
      ready: section,
      captureTarget: section,
      id,
      extensionDir,
    })
  const recheck = panel.getByRole("button", { name: "Recheck status" })
  const optIn = section.getByRole("checkbox", {
    name: "Allow manual observation contributions on this device",
  })
  const preview = section.getByRole("button", { name: "Generate JSON preview" })
  const json = section.getByRole("textbox", { name: "Complete JSON to send" })
  const submit = section.getByRole("button", {
    name: "Send reviewed observations",
  })
  const paused = section.getByText(
    "The directory has paused observation contributions.",
  )

  await panel
    .getByLabel("Directory address (HTTPS)")
    .fill("https://directory.ai")
  await panel.getByRole("button", { name: "Save and check" }).click()
  await expect(paused).toBeVisible()
  await expect(optIn).toHaveCount(0)
  await capture("observation-remote-off")

  enabled = true
  await recheck.click()
  await expect(optIn).toBeEnabled()
  await expect(optIn).not.toBeChecked()
  await expect(preview).toHaveCount(0)
  await capture("observation-local-off")

  await optIn.click()
  await expect(optIn).toBeChecked()
  await preview.click()
  await expect(
    section.getByText(
      "No eligible public sites were found in your enabled accounts.",
    ),
  ).toBeVisible()
  await capture("observation-empty")
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [
    createStoredAccount({
      site_url: "https://public-provider.com/console?userId=12345",
      site_name: "private@example.com",
      account_info: { access_token: "sk-synthetic-test-value" },
      checkIn: {
        methodKnowledge: {
          methods: {
            [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
              detection: {
                outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
                evidence: {
                  source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
                  observedAt: Date.parse("2026-05-26T00:00:00Z"),
                },
              },
            },
          },
        },
      },
    }),
  ])

  await preview.click()
  await expect(json).toBeVisible()
  const body = await json.inputValue()
  expect(JSON.parse(body)).toMatchObject({
    source: "all_api_hub_extension",
    consent: { state: "explicit" },
    observations: [
      {
        kind: "site",
        origin: "https://public-provider.com",
        siteType: "relay",
      },
      { kind: "capability", capability: "check_in", status: "supported" },
    ],
  })
  expect(body).not.toMatch(/sk-|12345|console|private@example/)
  expect(bodies).toHaveLength(0)
  if (process.env.AAH_VISUAL_CAPTURE_DIR) {
    const reviewedBody = testInfo.outputPath("reviewed-observation.json")
    await writeFile(reviewedBody, body)
    await testInfo.attach("reviewed-observation.json", {
      path: reviewedBody,
      contentType: "application/json",
    })
  }
  await capture("observation-preview")
  await json.evaluate((input) => {
    input.scrollTop = input.scrollHeight
  })
  await capture("observation-preview-sites")
  await json.evaluate((input) => {
    input.scrollTop = 0
  })
  await page.setViewportSize({ width: 390, height: 900 })
  await capture("observation-preview-mobile")
  await page.setViewportSize({ width: 1280, height: 960 })

  response = "offline"
  await submit.click()
  await expect(
    section.getByText("The directory could not be reached.", { exact: false }),
  ).toBeVisible()
  await capture("observation-network")
  response = 503
  await submit.click()
  await expect(
    section.getByText("The directory cannot accept observations right now.", {
      exact: false,
    }),
  ).toBeVisible()
  await capture("observation-unavailable")
  response = 200
  await submit.click()
  await expect(
    section.getByText("The directory already received this batch."),
  ).toBeVisible()
  expect(bodies).toEqual([body, body, body])
  await capture("observation-duplicate")

  for (const [status, message, id] of [
    [400, "The batch failed validation.", "invalid"],
    [403, "The directory denied this submission.", "forbidden"],
    [201, "The directory accepted the observations for review.", "accepted"],
  ] as const) {
    response = status
    await preview.click()
    await submit.click()
    await expect(section.getByText(message, { exact: false })).toBeVisible()
    await expect(submit).toBeDisabled()
    await capture(`observation-${id}`)
  }

  await preview.click()
  await expect(submit).toBeEnabled()
  enabled = false
  const requestsBeforePause = bodies.length
  await submit.click()
  await expect(paused).toBeVisible()
  await expect(json).toHaveCount(0)
  expect(bodies).toHaveLength(requestsBeforePause)
  await capture("observation-paused-before-send")
  await optIn.click()
  await expect(optIn).toHaveCount(0)
  enabled = true
  await recheck.click()
  await expect(optIn).not.toBeChecked()
  await expect(preview).toHaveCount(0)
})

test("directory browsing, explicit import, JSON recovery and remote suspension", async ({
  context,
  page,
  extensionId,
  extensionDir,
}, testInfo) => {
  let enabled = true
  let unavailable = false
  let minimumVersion: string | null = null
  const second = {
    ...directorySite,
    slug: "deepseek",
    name: "DeepSeek",
    homepageUrl: "https://www.deepseek.com",
    consoleUrl: "https://platform.deepseek.com",
    apiBaseUrl: "https://api.deepseek.com/v1",
  }
  await context.route("https://directory.ai/api/directory/flags", (route) =>
    route.fulfill({
      status: unavailable ? 503 : 200,
      json: {
        ...directoryFlags(),
        directoryImportEnabled: enabled,
        minExtensionVersion: minimumVersion,
      },
    }),
  )
  await context.route("https://directory.ai/api/directory", (route) =>
    route.fulfill({
      json: {
        schemaVersion: "1",
        generatedAt: directorySite.updatedAt,
        sites: [directorySite, second],
      },
    }),
  )
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      unavailable &&
      message.location().url === "https://directory.ai/api/directory/flags" &&
      message.text().includes("503"),
  })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.IMPORT_EXPORT}`,
  )
  const panel = page.locator(`#${DIRECTORY_TARGET_IDS.root}`)
  const capture = async (id: string) =>
    captureVisualViews({
      page,
      ready: panel,
      captureTarget: panel,
      id,
      extensionDir,
      directory: testInfo.outputPath("screenshots"),
    })
  await panel
    .getByLabel("Directory address (HTTPS)")
    .fill("https://directory.ai")
  await panel.getByRole("button", { name: "Save and check" }).click()
  const optIn = panel.getByRole("switch")
  await expect(optIn).toBeEnabled()
  await expect(optIn).not.toBeChecked()
  await capture("local-off")
  await optIn.click()
  await expect(panel.getByText("Groq", { exact: true })).toBeVisible()
  await panel.getByText("View public addresses").first().click()
  await expect(
    panel.getByText("https://api.groq.com/openai/v1", { exact: true }),
  ).toBeVisible()
  await capture("directory-list")
  const worker = await getServiceWorker(context)
  const readBookmarks = async () => {
    const raw = await getPlasmoStorageRawValue<string>(
      worker,
      STORAGE_KEYS.ACCOUNTS,
    )
    return raw ? (JSON.parse(raw).bookmarks ?? []) : []
  }
  await panel
    .getByRole("button", { name: "+ Add bookmark", exact: true })
    .first()
    .click()
  await expect.poll(async () => (await readBookmarks()).length).toBe(1)
  await panel.getByRole("button", { name: "Save all as bookmarks" }).click()
  await expect(
    panel.getByText("Saved: 1 · Skipped: 1 · Failed or blocked: 0"),
  ).toBeVisible()
  await expect.poll(async () => (await readBookmarks()).length).toBe(2)
  await capture("partial-result")
  await panel.getByText("Advanced / offline JSON import").click()
  await panel.getByLabel("Paste directory JSON").fill("{broken")
  await expect(panel.getByText(/Unrecognized directory data/)).toBeVisible()
  await capture("invalid-json")
  await panel.getByRole("button", { name: "Clear and retry" }).click()
  await expect(panel.getByLabel("Paste directory JSON")).toHaveValue("")
  await panel.getByLabel("Upload directory JSON").setInputFiles({
    name: "groq.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(directorySite)),
  })
  await panel.getByRole("button", { name: "Review sites", exact: true }).click()
  await expect(panel.getByText("Groq", { exact: true })).toBeVisible()
  await expect(panel.getByText("DeepSeek", { exact: true })).toHaveCount(0)
  await panel.getByText("Advanced / offline JSON import").click()
  enabled = false
  await panel.getByRole("button", { name: "Recheck status" }).click()
  await expect(
    panel.getByText(
      "The server has temporarily paused this feature. Your local data is unaffected.",
    ),
  ).toBeVisible()
  await expect(optIn).toBeChecked()
  await expect(optIn).toBeDisabled()
  await capture("remote-off")
  await page.setViewportSize({ width: 390, height: 900 })
  await capture("remote-off-mobile")
  unavailable = true
  await panel.getByRole("button", { name: "Recheck status" }).click()
  await expect(
    panel.getByText(
      "Remote status is unavailable. This feature is disabled until a valid status can be retrieved.",
    ),
  ).toBeVisible()
  await expect(optIn).toBeDisabled()
  await capture("unavailable-mobile")
  unavailable = false
  enabled = true
  minimumVersion = "99.0.0"
  await panel.getByRole("button", { name: "Recheck status" }).click()
  await expect(
    panel.getByText(
      "This extension version is not supported. Update All API Hub and check again.",
    ),
  ).toBeVisible()
  await capture("version-mobile")
})

test("directory webpage bridge opens confirmation and preserves account prefill", async ({
  context,
  page,
  extensionId,
  extensionDir,
}, testInfo) => {
  const site = {
    ...directorySite,
    allApiHub: {
      siteType: "new-api",
      supportStatus: "full_account",
      defaultAuthType: "access_token",
    },
  }
  await context.route("https://directory.ai/api/directory/flags", (route) =>
    route.fulfill({ json: directoryFlags() }),
  )
  await context.route("https://directory.ai/api/directory", (route) =>
    route.fulfill({
      json: {
        schemaVersion: "1",
        generatedAt: directorySite.updatedAt,
        sites: [],
      },
    }),
  )
  await context.route("https://directory.ai/sites/groq", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><title>Directory bridge fixture</title><button id="import">Import to All API Hub</button>',
    }),
  )
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.IMPORT_EXPORT}`,
  )
  const panel = page.locator(`#${DIRECTORY_TARGET_IDS.root}`)
  await panel
    .getByLabel("Directory address (HTTPS)")
    .fill("https://directory.ai")
  await panel.getByRole("button", { name: "Save and check" }).click()
  await expect(panel.getByRole("switch")).toBeEnabled()
  await panel.getByRole("switch").click()
  await expect(
    panel.getByText("No public sites are available in this directory."),
  ).toBeVisible()
  const website = await context.newPage()
  await website.goto("https://directory.ai/sites/groq")
  await website.evaluate((site) => {
    document.getElementById("import")!.onclick = () => {
      window.postMessage(
        {
          type: "ALL_API_HUB_DIRECTORY_IMPORT_REQUEST",
          requestId: "browser-test-1",
          schemaVersion: "1",
          site,
        },
        location.origin,
      )
    }
    window.addEventListener("message", (event) => {
      if (event.data?.type === "ALL_API_HUB_DIRECTORY_IMPORT_ACK")
        document.body.dataset.ack = JSON.stringify(event.data)
    })
  }, site)
  const confirmationPromise = context.waitForEvent("page")
  await website.getByRole("button", { name: "Import to All API Hub" }).click()
  const confirmation = await confirmationPromise
  await expect(website.locator("body")).toHaveAttribute(
    "data-ack",
    /"status":"accepted"/,
  )
  await expect(confirmation.getByText("Groq", { exact: true })).toBeVisible()
  const worker = await getServiceWorker(context)
  const raw = await getPlasmoStorageRawValue<string>(
    worker,
    STORAGE_KEYS.ACCOUNTS,
  )
  expect(raw ? (JSON.parse(raw).bookmarks ?? []) : []).toEqual([])
  await confirmation.emulateMedia({ reducedMotion: "reduce" })
  const confirmationPanel = confirmation.locator(
    `#${DIRECTORY_TARGET_IDS.root}`,
  )
  await captureVisualViews({
    page: confirmation,
    ready: confirmationPanel,
    captureTarget: confirmationPanel,
    id: "bridge-confirmation",
    extensionDir,
    directory: testInfo.outputPath("screenshots"),
  })
  const accountPromise = context.waitForEvent("page")
  await confirmation
    .getByRole("button", { name: "Prefill and add account" })
    .click()
  const accountPage = await accountPromise
  await expect(
    accountPage.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput),
  ).toHaveValue("https://api.groq.com/openai/v1")
  const dialog = accountPage.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog,
  )
  await accountPage.emulateMedia({ reducedMotion: "reduce" })
  await captureVisualViews({
    page: accountPage,
    ready: dialog,
    captureTarget: dialog,
    id: "account-prefill",
    extensionDir,
    directory: testInfo.outputPath("screenshots"),
  })
})
