import { SITE_TYPES } from "~/constants/siteType"
import { CHANNEL_DIALOG_TEST_IDS } from "~/features/ManagedSiteChannels/editor/ChannelDialog/testIds"
import {
  getManagedSiteChannelRowEditActionTestId,
  getManagedSiteChannelRowSelectTestId,
  MANAGED_SITE_CHANNELS_TEST_IDS,
} from "~/features/ManagedSiteChannels/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  AXON_HUB_PRIMARY_ID,
  DONE_HUB_PRIMARY_ID,
  getInterceptedAxonHubDeleteRequestCount,
  getInterceptedAxonHubListRequestCount,
  getInterceptedAxonHubUpdateVariables,
  getInterceptedNewApiDeleteRequestCount,
  getInterceptedNewApiFetchModelsRequestCount,
  getInterceptedNewApiListRequestCount,
  getInterceptedNewApiSecretRequestCount,
  getInterceptedNewApiUpdatePayload,
  getInterceptedOctopusCookieHeader,
  getInterceptedOctopusRootRequestCount,
  getInterceptedOctopusStatusRequestCount,
  INTERCEPTED_OCTOPUS_ORIGIN,
  NEW_API_CREATED_ID,
  openInterceptedAxonHubManagedSiteChannels,
  openInterceptedDoneHubManagedSiteChannels,
  openInterceptedNewApiManagedSiteChannels,
  openInterceptedOctopusManagedSiteChannels,
} from "~~/e2e/fixtures/managedSiteChannelsIntercepted"
import {
  channelRowByName,
  getChannelRowTestToken,
  openManagedSiteChannelRowActions,
  runManagedSiteChannelsCrudScenario,
} from "~~/e2e/scenarios/managedSiteChannels"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { checkSelectionDock } from "~~/e2e/utils/selectionDock"
import { readVisualThemeRoleColor } from "~~/e2e/utils/visualTheme"

test.use({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
  locale: "en-US",
  timezoneId: "UTC",
  contextOptions: { reducedMotion: "reduce" },
})

test("keeps the New API native presentation stable and loads editor models on demand", async ({
  context,
  extensionId,
  page,
}) => {
  await openInterceptedNewApiManagedSiteChannels({
    context,
    extensionId,
    page,
  })
  await waitForExtensionRoot(page)

  await expect(page.getByRole("table")).toBeVisible()
  await expect(
    page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.refreshButton),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Status" }).first(),
  ).toBeVisible()
  await expect(page.getByRole("button", { name: "Columns" })).toBeVisible()
  await expect(
    page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.addChannelButton),
  ).toBeVisible()
  await expect(page.getByRole("columnheader", { name: "ID" })).toBeVisible()
  await expect(
    page.getByRole("columnheader", { name: "Channel" }),
  ).toBeVisible()
  await expect(page.getByRole("columnheader", { name: "Type" })).toBeVisible()
  await page
    .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.searchInput)
    .fill("secondary")
  await expect(page.getByText("Example secondary")).toBeVisible()
  await page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.searchInput).fill("")
  const { rowTestToken: primaryRowToken } =
    await openManagedSiteChannelRowActions(page, "Example primary")
  const editAction = page.getByTestId(
    getManagedSiteChannelRowEditActionTestId(primaryRowToken),
  )
  await expect(editAction).toBeVisible()
  await editAction.click()

  await expect(page.getByTestId(CHANNEL_DIALOG_TEST_IDS.nameInput)).toHaveValue(
    "Example primary",
  )
  await expect(
    page.getByTestId(CHANNEL_DIALOG_TEST_IDS.baseUrlInput),
  ).toBeVisible()
  await expect(
    page.getByTestId(CHANNEL_DIALOG_TEST_IDS.modelsInput),
  ).toBeVisible()
  await expect(page.getByText("Edit Channel", { exact: true })).toHaveCount(1)
  await expect(page.getByTestId(CHANNEL_DIALOG_TEST_IDS.form)).toHaveCount(1)
  await expect(
    page.getByTestId(CHANNEL_DIALOG_TEST_IDS.submitButton),
  ).toBeEnabled()
  expect(getInterceptedNewApiFetchModelsRequestCount()).toBe(0)
  expect(getInterceptedNewApiSecretRequestCount()).toBe(0)
  await page
    .getByRole("button", { name: "Load Available Models", exact: true })
    .click()
  await expect.poll(getInterceptedNewApiFetchModelsRequestCount).toBe(1)
  await page
    .getByRole("combobox", { name: "Available Models", exact: true })
    .click()
  await expect(
    page.getByRole("option", { name: "model-from-credential", exact: true }),
  ).toBeVisible()
  expect(getInterceptedNewApiSecretRequestCount()).toBe(0)
  await page
    .getByRole("combobox", { name: "Available Models", exact: true })
    .press("Escape")
  await page.getByRole("button", { name: "Cancel", exact: true }).click()
  await page
    .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.migrationModeButton)
    .click()
  await openManagedSiteChannelRowActions(page, "Example primary")
  await page.getByRole("menuitem", { name: "Migrate" }).click()

  const migrationDialog = page.getByRole("dialog", { name: "Dialog" })
  await expect(migrationDialog).toContainText("Migrate channels")
  await expect(
    migrationDialog.getByRole("combobox", { name: "Migration target" }),
  ).toBeVisible()
  await expect(
    migrationDialog.getByRole("button", { name: "Refresh preview" }),
  ).toBeVisible()
  await expect(
    migrationDialog.getByRole("button", { name: "Start migration" }),
  ).toBeEnabled()
  await migrationDialog.getByRole("button", { name: /Example primary/ }).click()
  await expect(
    migrationDialog.getByText("Base URL", { exact: true }),
  ).toBeVisible()
  await expect(
    migrationDialog.getByText("Channel Type", { exact: true }),
  ).toBeVisible()
  await expect(
    migrationDialog.getByText("Available Models", { exact: true }),
  ).toBeVisible()
  await expect(
    migrationDialog.getByText("Channel Groups", { exact: true }),
  ).toBeVisible()

  await expect(migrationDialog.getByText("Migration limitations")).toBeVisible()
})

test("offers managed-site groups while editing a New API channel", async ({
  context,
  extensionId,
  page,
}) => {
  await openInterceptedNewApiManagedSiteChannels({
    context,
    extensionId,
    page,
  })
  await waitForExtensionRoot(page)

  const { rowTestToken: secondaryRowToken } =
    await openManagedSiteChannelRowActions(page, "Example secondary")
  await page
    .getByTestId(getManagedSiteChannelRowEditActionTestId(secondaryRowToken))
    .click()

  await page.getByRole("combobox", { name: "Channel Groups" }).click()
  await expect(page.getByRole("option", { name: "example" })).toBeVisible()
})

test("runs New API native CRUD through the shared UI", async ({
  context,
  extensionId,
  page,
}) => {
  test.setTimeout(120_000)
  const runPrefix = "AAH E2E New API intercepted"

  await openInterceptedNewApiManagedSiteChannels({
    context,
    extensionId,
    page,
  })

  await runManagedSiteChannelsCrudScenario({
    page,
    extensionId,
    siteType: SITE_TYPES.NEW_API,
    label: "New API intercepted",
    runPrefix,
    beforeDeleteConfirm: () => {
      expect(getInterceptedNewApiDeleteRequestCount()).toBe(0)
    },
  })

  expect(getInterceptedNewApiDeleteRequestCount()).toBe(1)
  const updatePayload = getInterceptedNewApiUpdatePayload()
  expect(updatePayload).toMatchObject({
    id: NEW_API_CREATED_ID,
    name: `${runPrefix} CRUD edited`,
    models: "gpt-4o-mini,gpt-4.1-mini",
  })
  expect(updatePayload).not.toHaveProperty("key")
})

test("keeps DoneHub channel deep links editable in the native table", async ({
  context,
  extensionId,
  page,
}) => {
  await openInterceptedDoneHubManagedSiteChannels({
    context,
    extensionId,
    page,
    channelId: DONE_HUB_PRIMARY_ID,
  })
  await waitForExtensionRoot(page)

  const primaryRow = channelRowByName(page, "DoneHub primary")
  await expect(primaryRow).toBeVisible()
  await expect(channelRowByName(page, "DoneHub secondary")).toHaveCount(0)
  await expect(
    page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.paginationSummary),
  ).toHaveAttribute("data-total", "1")

  const { rowTestToken } = await openManagedSiteChannelRowActions(
    page,
    "DoneHub primary",
  )
  await page
    .getByTestId(getManagedSiteChannelRowEditActionTestId(rowTestToken))
    .click()
  await page
    .getByTestId(CHANNEL_DIALOG_TEST_IDS.nameInput)
    .fill("DoneHub primary edited")
  await page.getByTestId(CHANNEL_DIALOG_TEST_IDS.submitButton).click()

  await expect(channelRowByName(page, "DoneHub primary edited")).toBeVisible()
  await expect(channelRowByName(page, "DoneHub secondary")).toHaveCount(0)

  const searchInput = page.getByTestId(
    MANAGED_SITE_CHANNELS_TEST_IDS.searchInput,
  )
  await searchInput.fill("DoneHub primary edited")
  await expect(channelRowByName(page, "DoneHub primary edited")).toBeVisible()
  await searchInput.fill("no-matching-channel")
  await expect(channelRowByName(page, "DoneHub primary edited")).toHaveCount(0)
  await searchInput.fill("  PRIMARY EDITED  ")
  await expect(channelRowByName(page, "DoneHub primary edited")).toBeVisible()
  await searchInput.fill("")
  await expect(channelRowByName(page, "DoneHub primary edited")).toBeVisible()
  await expect(channelRowByName(page, "DoneHub secondary")).toBeVisible()
})

test("reconciles confirmed New API edits and deletes without reloading the collection", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await openInterceptedNewApiManagedSiteChannels({
    context,
    extensionId,
    page,
  })
  await waitForExtensionRoot(page)

  const { rowTestToken: originalRowToken } =
    await openManagedSiteChannelRowActions(page, "Example primary")
  await page
    .getByTestId(getManagedSiteChannelRowEditActionTestId(originalRowToken))
    .click()

  await expect(
    page.getByTestId(CHANNEL_DIALOG_TEST_IDS.submitButton),
  ).toBeVisible()
  const listRequestsBeforeSave = getInterceptedNewApiListRequestCount()
  await page
    .getByTestId(CHANNEL_DIALOG_TEST_IDS.nameInput)
    .fill("Example primary edited locally")
  await page.getByTestId(CHANNEL_DIALOG_TEST_IDS.submitButton).click()

  const editedRow = channelRowByName(page, "Example primary edited locally")
  await expect(editedRow).toBeVisible()
  expect(getInterceptedNewApiListRequestCount()).toBe(listRequestsBeforeSave)

  const editedRowToken = await getChannelRowTestToken(editedRow)
  await editedRow
    .getByTestId(getManagedSiteChannelRowSelectTestId(editedRowToken))
    .click()
  await checkSelectionDock(
    page.getByRole("button", { name: "Sync selected channel models" }),
    extensionDir,
    "channels-sync",
    editedRow,
  )
  await page
    .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.deleteSelectedButton)
    .click()
  const confirmDelete = page.getByTestId(
    MANAGED_SITE_CHANNELS_TEST_IDS.deleteChannelConfirmButton,
  )
  await expect(confirmDelete).toBeEnabled()
  const listRequestsBeforeDelete = getInterceptedNewApiListRequestCount()
  await confirmDelete.click()

  await expect(editedRow).toHaveCount(0)
  expect(getInterceptedNewApiDeleteRequestCount()).toBe(1)
  expect(getInterceptedNewApiListRequestCount()).toBe(listRequestsBeforeDelete)
})

test("uses the current Octopus cookie session in a real extension browser", async ({
  context,
  extensionId,
  page,
}) => {
  const { getChannelKey } = await openInterceptedOctopusManagedSiteChannels({
    context,
    extensionId,
    page,
  })
  await waitForExtensionRoot(page)

  const originalKey = getChannelKey()
  expect(originalKey).not.toBe("")
  await expect(page.getByRole("table")).toBeVisible()
  await expect
    .poll(async () =>
      (await context.cookies(INTERCEPTED_OCTOPUS_ORIGIN)).find(
        (cookie) => cookie.name === "auth",
      ),
    )
    .toBeTruthy()
  await expect.poll(getInterceptedOctopusCookieHeader).toContain("auth=")
  await expect.poll(getInterceptedOctopusStatusRequestCount).toBeGreaterThan(0)
  expect(getInterceptedOctopusRootRequestCount()).toBe(0)
  await expect(page.getByText("Unable to load channels")).toBeHidden()
  await expect(channelRowByName(page, "Example outbound")).toContainText(
    "Anthropic",
  )
  const focusedUrl = new URL(page.url())
  focusedUrl.searchParams.set("channelId", "17")
  focusedUrl.searchParams.set("search", "stale-search")
  await page.goto(focusedUrl.toString())
  await expect(channelRowByName(page, "Example outbound")).toBeVisible()
  const searchInput = page.getByTestId(
    MANAGED_SITE_CHANNELS_TEST_IDS.searchInput,
  )
  await searchInput.fill("no-matching-channel")
  await expect(channelRowByName(page, "Example outbound")).toHaveCount(0)
  await searchInput.fill("  EXAMPLE OUTBOUND  ")
  await expect(channelRowByName(page, "Example outbound")).toBeVisible()
  await searchInput.fill("")
  const { rowTestToken } = await openManagedSiteChannelRowActions(
    page,
    "Example outbound",
  )
  await page
    .getByTestId(getManagedSiteChannelRowEditActionTestId(rowTestToken))
    .click()
  await expect(
    page.getByTestId(CHANNEL_DIALOG_TEST_IDS.typeSelect),
  ).toContainText("Anthropic")
  await expect(page.getByTestId(CHANNEL_DIALOG_TEST_IDS.keyInput)).toHaveValue(
    "",
  )
  await page
    .getByTestId(CHANNEL_DIALOG_TEST_IDS.nameInput)
    .fill("Example outbound renamed")
  await page.getByTestId(CHANNEL_DIALOG_TEST_IDS.submitButton).click()
  await expect(page.getByTestId(CHANNEL_DIALOG_TEST_IDS.form)).toBeHidden()
  await expect(
    channelRowByName(page, "Example outbound renamed"),
  ).toContainText("Anthropic")
  await page.reload()
  await expect(channelRowByName(page, "Example outbound renamed")).toBeVisible()
  expect(getChannelKey()).toBe(originalKey)

  const unauthorizedStatus = await page.evaluate(async (origin) => {
    const response = await fetch(`${origin}/api/v1/channel/update`, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: 17, name: "Unauthorized edit", key: "" }),
    })
    return response.status
  }, INTERCEPTED_OCTOPUS_ORIGIN)
  expect(unauthorizedStatus).toBe(401)
  expect(getChannelKey()).toBe(originalKey)
  await page.reload()
  await expect(channelRowByName(page, "Example outbound renamed")).toBeVisible()
})

test("runs the AxonHub native edit and migration preview through the shared UI", async ({
  context,
  extensionId,
  page,
}) => {
  await openInterceptedAxonHubManagedSiteChannels({
    context,
    extensionId,
    page,
  })
  await waitForExtensionRoot(page)

  await expect(page.getByRole("table")).toBeVisible()
  await expect(
    page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.refreshButton),
  ).toBeVisible()
  await expect(
    page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.addChannelButton),
  ).toBeVisible()
  // Canonical tables carry no placeholder ID column: the value was hard-coded
  // to an empty string, so the column is gone rather than rendering "—" on
  // every row.
  await expect(page.getByRole("columnheader", { name: "ID" })).toHaveCount(0)
  await expect(
    page.getByRole("columnheader", { name: "Channel" }),
  ).toBeVisible()
  await expect(page.getByRole("columnheader", { name: "Type" })).toBeVisible()
  await expect(page.getByRole("columnheader", { name: "Tags" })).toBeVisible()
  await page
    .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.searchInput)
    .fill("secondary")
  await expect(page.getByText("Example secondary")).toBeVisible()
  await expect(page.getByText("Example primary")).toBeHidden()
  await page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.searchInput).fill("")
  await expect(page.getByText("Example primary")).toBeVisible()

  const channelUrl = new URL(page.url())
  channelUrl.searchParams.set("channelId", AXON_HUB_PRIMARY_ID)
  channelUrl.searchParams.set("search", "stale-search")
  await page.goto(channelUrl.toString())
  await waitForExtensionRoot(page)
  await expect(channelRowByName(page, "Example primary")).toBeVisible()
  await expect(channelRowByName(page, "Example secondary")).toHaveCount(0)
  await expect(
    page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.paginationSummary),
  ).toHaveAttribute("data-total", "1")

  await openManagedSiteChannelRowActions(page, "Example primary")
  const editAction = page.getByRole("menuitem", { name: "Edit" })
  await expect(editAction).toBeVisible()
  await editAction.click()

  await expect(page.getByTestId(CHANNEL_DIALOG_TEST_IDS.nameInput)).toHaveValue(
    "Example primary",
  )
  await expect(
    page.getByTestId(CHANNEL_DIALOG_TEST_IDS.baseUrlInput),
  ).toHaveValue("https://upstream.example.invalid/v1")
  await page
    .getByTestId(CHANNEL_DIALOG_TEST_IDS.nameInput)
    .fill("Example primary edited")
  const tagsInput = page.getByRole("combobox", { name: "Tags" })
  await tagsInput.scrollIntoViewIfNeeded()
  await tagsInput.fill("edited-tag")
  await tagsInput.press("Enter")
  await tagsInput.press("Escape")
  const listRequestsBeforeSave = getInterceptedAxonHubListRequestCount()
  const saveChangesButton = page.getByRole("button", {
    name: "Save Changes",
    exact: true,
  })
  await saveChangesButton.click()
  await expect(saveChangesButton).toBeHidden()
  await expect(page.getByText("Example primary edited")).toBeVisible()
  expect(getInterceptedAxonHubListRequestCount()).toBe(listRequestsBeforeSave)
  await expect.poll(getInterceptedAxonHubUpdateVariables).toEqual({
    id: "gid://axonhub/Channel/opaque-primary",
    input: {
      name: "Example primary edited",
      tags: ["fixture-tag", "edited-tag"],
    },
  })
  expect(JSON.stringify(getInterceptedAxonHubUpdateVariables())).not.toContain(
    "credentials",
  )

  await page
    .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.migrationModeButton)
    .click()
  await openManagedSiteChannelRowActions(page, "Example primary edited")
  await page.getByRole("menuitem", { name: "Migrate" }).click()

  const migrationDialog = page.getByRole("dialog", { name: "Dialog" })
  await expect(migrationDialog).toContainText("Migrate channels")
  const migrationControls = page.getByTestId(
    MANAGED_SITE_CHANNELS_TEST_IDS.migrationControls,
  )
  await expect(migrationControls).toHaveCount(1)
  await expect(migrationControls).toBeVisible()
  const migrationTarget = migrationControls.getByRole("combobox", {
    name: "Migration target",
  })
  await expect(migrationTarget).toHaveCount(1)
  await expect(migrationTarget).toHaveText("Done Hub")
  const refreshPreview = migrationControls.getByRole("button", {
    name: "Refresh preview",
    exact: true,
  })
  await expect(refreshPreview).toHaveCount(1)
  await expect(refreshPreview).toBeEnabled()
  const startMigration = migrationDialog.getByRole("button", {
    name: "Start migration",
    exact: true,
  })
  await expect(startMigration).toHaveCount(1)
  await expect(startMigration).toBeEnabled()
  await expect(migrationDialog.getByText("Migration limitations")).toBeVisible()
  const previewRow = migrationDialog.getByRole("button", {
    name: /Example primary edited/,
  })
  const warnings = previewRow.getByText("2 warnings", { exact: true })
  await warnings.click()
  await expect(previewRow).toHaveAttribute("aria-expanded", "true")
  await expect(
    migrationDialog.getByText("Base URL", { exact: true }),
  ).toBeVisible()
  await expect(
    migrationDialog.getByText("Available Models", { exact: true }),
  ).toBeVisible()
})

test("runs shared AxonHub CRUD without depending on name-derived row tokens", async ({
  context,
  extensionId,
  page,
}) => {
  test.setTimeout(120_000)

  await openInterceptedAxonHubManagedSiteChannels({
    context,
    extensionId,
    page,
  })

  await runManagedSiteChannelsCrudScenario({
    page,
    extensionId,
    siteType: SITE_TYPES.AXON_HUB,
    label: "AxonHub intercepted",
    runPrefix: "AAH E2E AxonHub intercepted",
    beforeDeleteConfirm: () => {
      expect(getInterceptedAxonHubDeleteRequestCount()).toBe(0)
    },
  })

  expect(getInterceptedAxonHubDeleteRequestCount()).toBe(1)
})

test("cancels native bulk-delete confirmation without dispatching a request", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await openInterceptedAxonHubManagedSiteChannels({
    context,
    extensionId,
    page,
  })
  await waitForExtensionRoot(page)

  const row = channelRowByName(page, "Example primary")
  const rowTestToken = await getChannelRowTestToken(row)
  await page
    .getByTestId(getManagedSiteChannelRowSelectTestId(rowTestToken))
    .click()
  await checkSelectionDock(
    page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.deleteSelectedButton),
    extensionDir,
    "channels",
    row,
  )
  await page
    .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.deleteSelectedButton)
    .click()

  const confirmButton = page.getByTestId(
    MANAGED_SITE_CHANNELS_TEST_IDS.deleteChannelConfirmButton,
  )
  await expect(confirmButton).toBeEnabled()
  expect(getInterceptedAxonHubDeleteRequestCount()).toBe(0)

  await page
    .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.deleteChannelCancelButton)
    .click()
  await expect(confirmButton).toBeHidden()
  await expect(row).toBeVisible()
  expect(getInterceptedAxonHubDeleteRequestCount()).toBe(0)
  await page
    .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.migrationModeButton)
    .click()
  await page
    .getByTestId(getManagedSiteChannelRowSelectTestId(rowTestToken))
    .check()
  await checkSelectionDock(
    page.getByRole("button", { name: "Migrate selected" }),
    extensionDir,
    "migration",
    row,
  )
})

test.describe("mobile New API parity", () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test("keeps common toolbar controls usable", async ({
    context,
    extensionId,
    page,
  }) => {
    await openInterceptedNewApiManagedSiteChannels({
      context,
      extensionId,
      page,
    })
    await waitForExtensionRoot(page)

    await expect(
      page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.searchInput),
    ).toBeVisible()
    await expect(
      page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.addChannelButton),
    ).toBeVisible()
    await expect(page.getByRole("table")).toBeVisible()
    await expect(
      page.getByRole("columnheader", { name: "Channel" }),
    ).toBeVisible()
    await page
      .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.searchInput)
      .fill("secondary")
    await expect(page.getByText("Example secondary")).toBeVisible()
    await expect(page.getByText("Example primary")).toBeHidden()
    await page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.searchInput).fill("")
    await page
      .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.addChannelButton)
      .click()
    await expect(
      page.getByRole("heading", { name: "Create Channel", exact: true }),
    ).toBeVisible()
    await expect(page.getByTestId(CHANNEL_DIALOG_TEST_IDS.form)).toHaveCount(1)
    await expect(
      page.getByTestId(CHANNEL_DIALOG_TEST_IDS.submitButton),
    ).toBeDisabled()
    await page.getByRole("button", { name: "Cancel", exact: true }).click()

    await page
      .getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.migrationModeButton)
      .click()
    await openManagedSiteChannelRowActions(page, "Example primary")
    await page.getByRole("menuitem", { name: "Migrate" }).click()
    const migrationDialog = page.getByRole("dialog", { name: "Dialog" })
    await expect(migrationDialog).toContainText("Migrate channels")
    await expect(
      migrationDialog.getByRole("button", { name: "Start migration" }),
    ).toBeEnabled()
    await migrationDialog
      .getByRole("button", { name: /Example primary/ })
      .click()
    await expect(
      migrationDialog.getByText("Base URL", { exact: true }),
    ).toBeVisible()
    await migrationDialog.getByRole("button", { name: "Cancel" }).click()
    await expect(migrationDialog).toBeHidden()
  })
})

test.describe("mobile AxonHub parity", () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test("keeps AxonHub common controls usable", async ({
    context,
    extensionId,
    page,
  }) => {
    await openInterceptedAxonHubManagedSiteChannels({
      context,
      extensionId,
      page,
    })
    await waitForExtensionRoot(page)

    await expect(
      page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.searchInput),
    ).toBeVisible()
    await expect(
      page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.addChannelButton),
    ).toBeVisible()
    await expect(page.getByRole("table")).toBeVisible()
    await expect(
      page.getByRole("columnheader", { name: "Channel" }),
    ).toBeVisible()
    await expect(page.getByRole("columnheader", { name: "Tags" })).toBeVisible()
  })
})

test("keeps channel surfaces coherent in light and dark modes", async ({
  context,
  extensionId,
  page,
}, testInfo) => {
  await openInterceptedNewApiManagedSiteChannels({ context, extensionId, page })
  await waitForExtensionRoot(page)
  await expect(channelRowByName(page, "Example primary")).toBeVisible()
  for (const mode of ["light", "dark"] as const) {
    await page.evaluate(
      (dark) => document.documentElement.classList.toggle("dark", dark),
      mode === "dark",
    )
    await expect(page.getByRole("table").locator("..").locator("..")).toHaveCSS(
      "background-color",
      await readVisualThemeRoleColor(page, "--background"),
    )
    await openManagedSiteChannelRowActions(page, "Example primary")
    const menu = page.getByRole("menu")
    await expect(menu).toBeVisible()
    await expect(menu).toHaveCSS("opacity", "1")
    await expect(menu).toHaveCSS(
      "background-color",
      await readVisualThemeRoleColor(page, "--popover"),
    )
    await page.screenshot({
      path: testInfo.outputPath(`channels-${mode}.png`),
      fullPage: true,
      animations: "disabled",
    })
    await page.keyboard.press("Escape")
    await expect(menu).toBeHidden()
    const header = page.getByRole("table").locator("thead")
    const headerBackground = await header.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    )
    await expect(page.getByRole("columnheader").last()).toHaveCSS(
      "background-color",
      headerBackground,
    )
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(
    page.getByTestId(MANAGED_SITE_CHANNELS_TEST_IDS.addChannelButton),
  ).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true)
  await page.screenshot({
    path: testInfo.outputPath("channels-mobile.png"),
    fullPage: true,
    animations: "disabled",
  })
})
