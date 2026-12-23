import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import {
  getAccountManagementSiteTypeOptionTestId,
  ACCOUNT_MANAGEMENT_TEST_IDS as ids,
} from "~/features/AccountManagement/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"

test("keeps the unrecognized hint readable and focuses the type below the site URL on narrow screens", async ({
  context,
  page,
  extensionId,
}) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 340, height: 820 })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, { themeMode: "dark" })
  await seedStoredAccounts(worker, [
    createStoredAccount({ id: "unknown", site_type: SITE_TYPES.UNKNOWN }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  const badge = page.getByRole("button", { name: "Unrecognized", exact: true })
  await badge.hover()
  const hint = page
    .getByRole("tooltip")
    .filter({ hasText: /Unrecognized site type/ })
  await expect(hint).toBeVisible()
  await expect(hint).toHaveCSS("opacity", "1")
  await expect(hint).toBeInViewport({ ratio: 1 })
  await badge.click()
  const trigger = page.getByTestId(ids.siteTypeTrigger)
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveCSS("outline-style", "solid")
  await expect(trigger).toHaveCSS("outline-width", "2px")
  await expect(trigger).toBeInViewport({ ratio: 1 })
  const heading = page
    .getByTestId(ids.accountFormSectionSiteInfo)
    .getByRole("heading")
    .first()
  await expect(heading).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId(ids.siteUrlInput)).toBeInViewport({ ratio: 1 })
})

test("saves a compatible account and recovers the type from the overview", async ({
  context,
  page,
  extensionId,
}) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoProvisionKeyOnAccountAdd: false,
    autoCheckin: { globalEnabled: false },
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "first",
      site_name: "Other relay",
      site_type: SITE_TYPES.UNKNOWN,
    }),
    createStoredAccount({
      id: "known",
      site_name: "Known site",
      site_url: "https://known.example.org",
    }),
  ])
  const baseUrl = "https://gateway.example.org"
  await stubNewApiSiteRoutes(context)
  await stubNewApiSiteRoutes(context, {
    baseUrl,
    title: "Gateway",
    systemName: "Gateway",
  })
  const options = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`
  await page.goto(`${options}#account`)
  await page.getByTestId(ids.addAccountButton).click()
  await page.getByTestId(ids.siteUrlInput).fill(baseUrl)
  await page.getByTestId(ids.manualAddButton).click()
  const type = page.getByTestId(ids.siteTypeTrigger)
  const guidance = page.getByTestId(ids.siteTypeGuidance)
  await guidance.getByRole("button", { name: "Select manually" }).click()
  await page
    .getByTestId(getAccountManagementSiteTypeOptionTestId(SITE_TYPES.NEW_API))
    .click()
  await type.click()
  await page
    .getByRole("combobox", { name: "Search site types" })
    .fill(SITE_TYPES.UNKNOWN)
  await page.getByRole("option", { name: /compatibility mode/i }).click()
  await expect(type).toHaveAttribute("data-site-type", SITE_TYPES.UNKNOWN)
  await page.getByTestId(ids.siteNameInput).fill("Gateway")
  await page.getByTestId(ids.usernameInput).fill("e2e-user")
  await page.getByTestId(ids.userIdInput).fill("1")
  await page.getByTestId(ids.exchangeRateInput).fill("7")
  await page.getByTestId(ids.accessTokenInput).fill("e2e-token")
  const save = page.getByTestId(ids.confirmAddButton)
  await expect(save).toBeEnabled()
  await expect(
    guidance.getByRole("button", { name: "Auto Detect" }),
  ).toBeEnabled()
  await save.click()
  await expect(page.getByText(/Saved Gateway.*unrecognized/)).toBeVisible()
  await expect
    .poll(
      async () =>
        (await readStoredAccounts(worker)).find(
          (account) => account.site_name === "Gateway",
        )?.site_type,
    )
    .toBe(SITE_TYPES.UNKNOWN)
  await page.goto(`${options}#overview`)
  await page
    .getByRole("button", { name: /Filter unrecognized accounts/ })
    .click()
  const filter = page.getByTestId(ids.siteTypeFilter)
  const rows = page.getByTestId(ids.rowOpenButton)
  const unknownLabel = "Unrecognized (unknown)"
  await expect(filter).toHaveText(unknownLabel)
  await expect(rows).toHaveCount(2)
  const allTypes = page.getByRole("option", { name: /All site types/ })
  await filter.click()
  await allTypes.click()
  await expect(rows).toHaveCount(3)
  await page
    .getByRole("button", { name: "Account Management", exact: true })
    .click()
  await expect(page).toHaveURL(`${options}#account`)
  await page.goBack()
  await expect(filter).toHaveText(unknownLabel)
  await expect(rows).toHaveCount(2)
  for (const remaining of [1, 0]) {
    await page
      .getByRole("button", { name: "Unrecognized", exact: true })
      .first()
      .click()
    await expect(type).toBeFocused()
    await expect(
      guidance.getByRole("button", { name: "Re-detect" }),
    ).toBeEnabled()
    await type.click()
    await page
      .getByTestId(getAccountManagementSiteTypeOptionTestId(SITE_TYPES.NEW_API))
      .click()
    await page
      .getByRole("button", { name: "Save Changes", exact: true })
      .click()
    await expect(page.getByTestId(ids.accountDialog)).toBeHidden()
    await expect(rows).toHaveCount(remaining)
    await expect(filter).toHaveText(unknownLabel)
    await expect(filter).toHaveAttribute("title", unknownLabel)
  }

  await filter.click()
  const unknownOption = page.getByRole("option", { name: /Unrecognized/ })
  await expect(unknownOption).toHaveText(/Unrecognized \(unknown\)\s*0$/)
  await allTypes.click()
  await expect(rows).toHaveCount(3)
  await expect(filter).toHaveText("All site types")
  await filter.click()
  await expect(allTypes).toBeVisible()
  await expect(unknownOption).toHaveCount(0)
})
