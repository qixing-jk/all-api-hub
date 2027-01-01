import { SITE_TYPES } from "~/constants/siteType"
import { MODEL_LIST_TEST_IDS as ids } from "~/features/ModelList/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { runModelListCatalogScenario } from "~~/e2e/scenarios/modelListCatalog"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  installClipboardRecorder,
  readClipboardWrites,
} from "~~/e2e/utils/exportOutput"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { buildNewApiToken } from "~~/tests/test-utils/newApiToken"

test.use({ isolatedProfile: true })

const model = "claude-haiku-5-5"
const origin = "https://laozhang-fallback.example.invalid"
const fallbackKey = {
  ...buildNewApiToken({
    id: 1,
    name: "Backup-only LaoZhang key",
    key: "sk-fixture-laozhang-backup",
    group: "claude_code_saver",
  }),
  models: "",
  ip_whitelist: "",
}
const scenarios = [
  { id: "empty-fallback", fallback_groups: "", expectedKey: null },
  {
    id: "backup-only-match",
    fallback_groups: "claude_code",
    expectedKey: "Backup-only LaoZhang key",
  },
] as const

for (const scenario of scenarios) {
  test(`LaoZhang model key selection respects ${scenario.id}`, async ({
    context,
    page,
    extensionId,
  }) => {
    await forceExtensionLanguage(page, "en")
    await installClipboardRecorder(page)
    await stubLlmMetadataIndex(context)
    await seedStoredAccounts(await getServiceWorker(context), [
      createStoredAccount({
        id: "laozhang-fallback-account",
        site_name: "LaoZhang fallback account",
        site_url: origin,
        site_type: SITE_TYPES.LAOZHANG,
      }),
    ])
    const token = { ...fallbackKey, fallback_groups: scenario.fallback_groups }
    await stubNewApiSiteRoutes(context, {
      baseUrl: origin,
      models: [model],
      initialTokens: [token],
      pricingModels: [
        {
          model_name: model,
          model_description:
            "Public LaoZhang catalog groups in a controlled fixture",
          quota_type: 0,
          model_ratio: 1,
          model_price: 0,
          owner_by: "anthropic",
          completion_ratio: 1,
          enable_groups: ["claude_code", "default"],
          supported_endpoint_types: ["anthropic"],
        },
      ],
      groups: {
        claude_code: { desc: "Claude Code", ratio: 1 },
        default: { desc: "Default", ratio: 1 },
      },
    })
    // LaoZhang uses a zero-based, bare-array inventory.
    await context.route(
      (url) => url.origin === origin && url.pathname === "/api/token/",
      async (route) => {
        if (route.request().method() !== "GET") return route.fallback()
        const params = new URL(route.request().url()).searchParams
        await route.fulfill({
          json: { success: true, data: params.get("p") === "0" ? [token] : [] },
        })
      },
    )
    await runModelListCatalogScenario({
      page,
      extensionId,
      source: { accountId: "laozhang-fallback-account" },
      expectations: { modelNames: [model], totalModels: 1 },
    })
    await page.getByTestId(ids.modelKeyDialogButton).first().click()
    const dialog = page.getByTestId(ids.modelKeyDialog)
    await expect(dialog).toBeVisible()
    await expect(
      dialog.getByText("Loading keys...", { exact: true }),
    ).toBeHidden()

    const select = dialog.getByRole("combobox", { name: "Compatible key" })
    if (scenario.expectedKey) {
      await expect(select).toContainText(scenario.expectedKey)
      await expect(select).toBeDisabled()
      await dialog
        .getByRole("button", { name: "Copy Key", exact: true })
        .click()
      await expect
        .poll(() => readClipboardWrites(page))
        .toEqual(["sk-fixture-laozhang-backup"])
    } else {
      await expect(
        dialog.getByText(`No compatible keys for ${model}`, { exact: true }),
      ).toBeVisible()
      await expect(
        dialog.getByRole("button", { name: "Quick create", exact: true }),
      ).toBeEnabled()
    }
  })
}
