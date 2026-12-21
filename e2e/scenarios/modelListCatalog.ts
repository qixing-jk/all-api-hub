import type { Page } from "@playwright/test"
import { escapeRegExp } from "lodash-es"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { expect } from "~~/e2e/fixtures/extensionTest"
import { expectPermissionOnboardingHidden } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

const CATALOG_TIMEOUT_MS = 30_000
const KEY_ACTION_TIMEOUT_MS = 10_000

type ModelListCatalogSourceTarget =
  | {
      accountId: string
      profileId?: never
    }
  | {
      accountId?: never
      profileId: string
    }

export type ModelListCatalogExpectations = {
  sourceLabel?: string
  modelNames?: string[]
  totalModels?: number
  allowEmptyCatalog?: boolean
  runtimeKeyName?: string
}

function createModelListCatalogUrl(params: {
  extensionId: string
  source?: ModelListCatalogSourceTarget
}) {
  const url = new URL(
    `chrome-extension://${params.extensionId}/${OPTIONS_PAGE_PATH}`,
  )

  if (params.source?.accountId) {
    url.searchParams.set("accountId", params.source.accountId)
  }

  if (params.source?.profileId) {
    url.searchParams.set("profileId", params.source.profileId)
  }

  url.hash = MENU_ITEM_IDS.MODELS
  return url.toString()
}

async function openModelListCatalogPage(params: {
  page: Page
  extensionId: string
  source?: ModelListCatalogSourceTarget
}) {
  await params.page.goto(createModelListCatalogUrl(params))
  await waitForExtensionRoot(params.page)
  await expectPermissionOnboardingHidden(params.page)
  await expect(params.page.getByTestId(MODEL_LIST_TEST_IDS.page)).toBeVisible()
  await expect(
    params.page.getByRole("heading", { name: "Model List", exact: true }),
  ).toBeVisible()

  return params.page
}

async function expectModelListCatalog(params: {
  page: Page
  expectations?: ModelListCatalogExpectations
}) {
  const { page, expectations } = params

  await expect(page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)).toBeVisible({
    timeout: CATALOG_TIMEOUT_MS,
  })
  if (!expectations?.allowEmptyCatalog) {
    await expect(
      page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay),
    ).toBeVisible()
  }

  if (expectations?.sourceLabel) {
    await expect(page.getByRole("combobox").first()).toContainText(
      expectations.sourceLabel,
    )
  }

  const expectedModelNames = expectations?.modelNames ?? []
  if (expectedModelNames.length > 0) {
    const searchInput = page.getByRole("textbox", {
      name: "Search Models",
      exact: true,
    })

    for (const modelName of expectedModelNames) {
      await searchInput.fill(modelName)
      await expect(page.getByText(modelName)).toBeVisible()
    }

    await searchInput.fill("")
  }

  if (typeof expectations?.totalModels === "number") {
    const modelCountPattern = new RegExp(`${expectations.totalModels} models?`)

    await expect(
      page.getByText(new RegExp(`Total ${modelCountPattern.source}`)),
    ).toBeVisible()
    await expect(
      page
        .getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
        .getByRole("status")
        .getByText(new RegExp(`^${modelCountPattern.source}(?: ·|$)`)),
    ).toBeVisible()
  }
}

/** Load the named key only when the primary catalog offers fallback. */
async function loadFallbackCatalog(page: Page, runtimeKeyName: string) {
  const picker = { name: "Key for fallback loading", exact: true }
  const buttons = page.getByRole("group", picker)
  const select = page.getByRole("combobox", picker)
  const panel = page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
  await expect(buttons.or(select).or(panel)).toBeVisible({
    timeout: CATALOG_TIMEOUT_MS,
  })
  if (await panel.isVisible()) return

  if (await buttons.isVisible()) {
    await buttons
      .getByRole("button")
      .filter({ has: page.getByText(runtimeKeyName, { exact: true }) })
      .click({ timeout: KEY_ACTION_TIMEOUT_MS })
  } else {
    await select.click({ timeout: KEY_ACTION_TIMEOUT_MS })
    // SearchableSelect appends masked key details after the name.
    await page
      .getByRole("option", {
        name: new RegExp(`^${escapeRegExp(runtimeKeyName)} · `, "u"),
      })
      .click({ timeout: KEY_ACTION_TIMEOUT_MS })
  }
  // Even a preselected key needs an explicit load after a plaza failure.
  await page
    .getByRole("button", { name: "Load with selected key", exact: true })
    .click({ timeout: KEY_ACTION_TIMEOUT_MS })
}

export async function runModelListCatalogScenario(params: {
  page: Page
  extensionId: string
  source?: ModelListCatalogSourceTarget
  expectations?: ModelListCatalogExpectations
}) {
  const page = await openModelListCatalogPage(params)
  if (params.expectations?.runtimeKeyName) {
    await loadFallbackCatalog(page, params.expectations.runtimeKeyName)
  }
  await expectModelListCatalog({
    page,
    expectations: params.expectations,
  })
  return page
}

export async function verifyAccountModelCatalog(params: {
  page: Page
  extensionId: string
  accountId: string
  expectations?: ModelListCatalogExpectations
}) {
  return runModelListCatalogScenario({
    page: params.page,
    extensionId: params.extensionId,
    source: { accountId: params.accountId },
    expectations: params.expectations,
  })
}
