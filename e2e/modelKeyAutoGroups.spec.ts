import { mkdir } from "node:fs/promises"
import path from "node:path"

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
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { buildNewApiToken } from "~~/tests/test-utils/newApiToken"

test.use({ isolatedProfile: true })
const model = "gpt-auto-group"
const origin = "https://auto-group.example.invalid"
const auto = buildNewApiToken({
  id: 1,
  name: "Auto fast key",
  key: "sk-fixture-auto",
  group: "auto",
  auto_groups: ["fast"],
  cross_group_retry: true,
  status: 1,
})
const vip = buildNewApiToken({
  id: 2,
  name: "VIP key",
  key: "sk-fixture-vip",
  group: "vip",
  status: 1,
})
const inheritedAuto = { ...auto, name: "Inherited auto key", auto_groups: null }
const scenarios = [
  {
    id: "explicit-match",
    tokens: [{ ...auto, name: "Auto VIP key", auto_groups: ["vip"] }],
    label: "Auto VIP key",
    secret: auto.key,
  },
  {
    id: "inherited",
    tokens: [{ ...auto, name: "Inherited auto key", auto_groups: null }],
    label: "Inherited auto key",
    secret: auto.key,
  },
  { id: "explicit-mismatch", tokens: [auto], label: null, secret: null },
  { id: "auto-first", tokens: [auto, vip], label: vip.name, secret: vip.key },
  { id: "vip-first", tokens: [vip, auto], label: vip.name, secret: vip.key },
  {
    id: "inherited-auto-first",
    tokens: [inheritedAuto, vip],
    label: vip.name,
    secret: vip.key,
    evidenceModes: ["s3", "fixed"],
    expectedSecretByMode: {
      s3: inheritedAuto.key,
      fixed: vip.key,
    },
    expectedOptionNamesByMode: {
      s3: [inheritedAuto.name, vip.name],
      fixed: [vip.name, inheritedAuto.name],
    },
  },
  {
    id: "inherited-vip-first",
    tokens: [vip, inheritedAuto],
    label: vip.name,
    secret: vip.key,
    evidenceModes: ["s3", "fixed"],
    expectedSecretByMode: {
      s3: vip.key,
      fixed: vip.key,
    },
    expectedOptionNamesByMode: {
      s3: [vip.name, inheritedAuto.name],
      fixed: [vip.name, inheritedAuto.name],
    },
  },
]
type EvidenceMode = "fixed" | "main" | "r1" | "s3"
const evidenceMode = (process.env.AAH_AUTO_GROUP_EVIDENCE_MODE ??
  "fixed") as EvidenceMode

for (const scenario of scenarios) {
  if (scenario.evidenceModes && !scenario.evidenceModes.includes(evidenceMode))
    continue

  test(`auto-group model keys ${scenario.id}`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    await forceExtensionLanguage(page, "en")
    await installClipboardRecorder(page)
    await stubLlmMetadataIndex(context)
    await seedStoredAccounts(await getServiceWorker(context), [
      createStoredAccount({
        id: "auto-group-account",
        site_name: "Auto Group Account",
        site_url: origin,
      }),
    ])
    await stubNewApiSiteRoutes(context, {
      baseUrl: origin,
      models: [model],
      initialTokens: scenario.tokens,
      pricingModels: [
        {
          model_name: model,
          model_description: "Controlled New API auto-group selection",
          quota_type: 0,
          model_ratio: 1,
          model_price: 0,
          owner_by: "openai",
          completion_ratio: 1,
          enable_groups: ["vip"],
          supported_endpoint_types: ["chat_completions"],
        },
      ],
      groups: {
        vip: { desc: "VIP", ratio: 1 },
        fast: { desc: "Fast", ratio: 1 },
      },
    })
    await runModelListCatalogScenario({
      page,
      extensionId,
      source: { accountId: "auto-group-account" },
      expectations: { modelNames: [model], totalModels: 1 },
    })
    await page.getByTestId(ids.modelKeyDialogButton).first().click()
    const dialog = page.getByTestId(ids.modelKeyDialog)
    await expect(dialog).toBeVisible()
    await expect(
      dialog.getByText("Loading keys...", { exact: true }),
    ).toBeHidden()
    const expectedLabel =
      scenario.id === "auto-first" || scenario.id === "vip-first"
        ? evidenceMode === "r1"
          ? null
          : vip.name
        : evidenceMode === "main" &&
            ["explicit-match", "inherited", "explicit-mismatch"].includes(
              scenario.id,
            )
          ? null
          : evidenceMode === "r1" && scenario.id === "explicit-mismatch"
            ? auto.name
            : scenario.label
    const expectedCandidateCount =
      scenario.expectedOptionNamesByMode !== undefined
        ? scenario.expectedOptionNamesByMode[
            evidenceMode === "s3" ? "s3" : "fixed"
          ].length
        : scenario.id === "auto-first" || scenario.id === "vip-first"
          ? evidenceMode === "r1"
            ? 2
            : 1
          : expectedLabel
            ? 1
            : 0
    await captureVisualViews({
      page,
      ready: dialog,
      captureTarget: dialog,
      id: scenario.id,
      extensionDir,
      views: [
        { id: "wide", theme: "light", width: 1280, height: 900 },
        { id: "narrow", theme: "light", width: 390, height: 844 },
      ],
    })
    const select = dialog.getByRole("combobox", { name: "Compatible key" })
    if (
      scenario.expectedOptionNamesByMode !== undefined &&
      scenario.expectedSecretByMode !== undefined
    ) {
      const comparisonMode = evidenceMode === "s3" ? "s3" : "fixed"
      const expectedOptionNames =
        scenario.expectedOptionNamesByMode[comparisonMode]
      await expect(select).toHaveText("Select a key")
      await expect(select).toBeEnabled()
      const defaultSelection = (await select.textContent())?.trim() ?? ""
      await select.click()
      const options = page.getByRole("option")
      const observedOptions = (await options.allTextContents()).map((text) =>
        text.trim(),
      )
      const observedOptionNames = observedOptions.map(
        (text) => text.split(" · ")[0]?.trim() ?? "",
      )
      const screenshotDirectory =
        process.env.AAH_AUTO_GROUP_EVIDENCE_CAPTURE_DIR
      if (screenshotDirectory) {
        await mkdir(screenshotDirectory, { recursive: true })
        await page.screenshot({
          path: path.join(screenshotDirectory, `${scenario.id}-options.png`),
          animations: "disabled",
        })
      }
      expect(observedOptionNames).toEqual(expectedOptionNames)
      const firstOptionName = expectedOptionNames[0]
      if (!firstOptionName) {
        throw new Error(`No expected key options for ${scenario.id}`)
      }
      await options.first().click()
      await expect(select).toContainText(firstOptionName)
      const expectedSecret = scenario.expectedSecretByMode[comparisonMode]
      await dialog
        .getByRole("button", { name: "Copy Key", exact: true })
        .click()
      await expect
        .poll(() => readClipboardWrites(page))
        .toEqual([expectedSecret])
      console.log(
        `[model-key-evidence] ${JSON.stringify({
          mode: evidenceMode,
          scenario: scenario.id,
          browser: context.browser()?.version() ?? "unknown",
          defaultSelection,
          options: observedOptions,
          chosen: firstOptionName,
          copied: await readClipboardWrites(page),
        })}`,
      )
    } else if (expectedLabel) {
      await expect(select).toContainText(expectedLabel)
      if (expectedCandidateCount === 1) await expect(select).toBeDisabled()
      const expectedSecret =
        scenario.secret ??
        (scenario.id === "auto-first" || scenario.id === "vip-first"
          ? vip.key
          : null)
      if (expectedSecret && expectedLabel === scenario.label) {
        await dialog
          .getByRole("button", { name: "Copy Key", exact: true })
          .click()
        await expect
          .poll(() => readClipboardWrites(page))
          .toEqual([expectedSecret])
      }
    } else if (expectedCandidateCount === 2) {
      await expect(select).toContainText("Select a key")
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
