import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { API_CREDENTIAL_PROFILES_TEST_IDS as IDS } from "~/features/ApiCredentialProfiles/testIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import en from "~/locales/en/aiApiVerification.json" with { type: "json" }
import zh from "~/locales/zh-CN/aiApiVerification.json" with { type: "json" }
import {
  API_TYPES,
  API_VERIFICATION_PROBE_IDS as PROBE,
} from "~/services/verification/aiApiVerification/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  seedApiCredentialProfiles,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { buildNewApiToken } from "~~/tests/test-utils/newApiToken"

test.use({ isolatedProfile: true })
const exclusive =
  "本站当前仅开放 OpenAI Responses 协议（/v1/responses），请在客户端切换到 Responses 接口模式（如 Codex CLI / OpenCode）"

test("account Responses recovery follows the failed model and runtime key", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  const baseUrl = "https://responses-account.example.test"
  const message = "本站已停用 Chat，请改用 Responses"
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await stubNewApiSiteRoutes(context, {
    baseUrl,
    models: ["gpt-first"],
    initialTokens: [1, 2].map((id) =>
      buildNewApiToken({ id, key: "synthetic-key-" + id, name: "Key " + id }),
    ),
  })
  const requests: string[] = []
  await context.route(baseUrl + "/v1/**", (route) => {
    requests.push(new URL(route.request().url()).pathname)
    return route.fulfill({
      status: 400,
      json: { error: { message } },
    })
  })
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({ site_url: baseUrl }),
  ])
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(
    "chrome-extension://" +
      extensionId +
      "/options.html?accountId=e2e-account-1#" +
      MENU_ITEM_IDS.MODELS,
  )
  await waitForExtensionRoot(page)
  await page.getByTestId(MODEL_LIST_TEST_IDS.verifyApiButton).first().click()
  const probe = page.getByTestId(`verify-probe-${PROBE.TextGeneration}`)
  await probe
    .getByRole("button", { name: "Text generation", exact: true })
    .click()
  const key = page.getByRole("combobox", { name: "Key", exact: true })
  const selectKey = async (id: number) => {
    await key.click()
    await page.getByRole("option", { name: new RegExp("Key " + id) }).click()
    await expect(key).toContainText("Key " + id)
  }
  await selectKey(1)
  await probe
    .locator("[data-verification-summary]")
    .getByRole("button", { name: "Run", exact: true })
    .click()
  const change = page.getByRole("button", {
    name: en.verifyDialog.responsesOnly.switch,
    exact: true,
  })
  await expect(change).toBeEnabled()
  const model = page.getByRole("textbox", { name: "Model", exact: true })
  const checkStale = async (name: string) => {
    await expect(probe.locator("[data-verification-summary]")).toContainText(
      en.verifyDialog.status.pending,
    )
    const diagnostic = page.getByRole("alert").filter({ hasText: message })
    await expect(diagnostic).toBeVisible()
    await expect(diagnostic).toContainText(
      en.verifyDialog.history.previousTargetError,
    )
    await expect(change, name).toHaveCount(0)
    await expect(
      page.getByText(en.verifyDialog.responsesOnly.title),
    ).toHaveCount(0)
    await expect(
      page.getByText(en.verifyDialog.generation.partial),
    ).toHaveCount(0)
    await captureVisualViews({
      page,
      extensionDir,
      id: name,
      ready: diagnostic,
      captureTarget: page.locator('[data-slot="modal-panel"]'),
    })
  }
  await model.fill("gpt-next")
  await checkStale("account-model")
  const header = page.getByTestId("verification-header")
  await expect(header).not.toContainText(en.verifyDialog.status.fail)
  await model.fill("gpt-first")
  await expect(change).toBeEnabled()
  await selectKey(2)
  await checkStale("account-key")
  await expect(header).toContainText(en.verifyDialog.history.sharedAcrossKeys)
  await selectKey(1)
  await change.click()
  await expect(
    page.getByText(en.verifyDialog.responsesOnly.switched),
  ).toBeVisible()
  expect(requests).toEqual(["/v1/chat/completions"])
})

for (const [scenario, language, width, theme] of [
  ["desktop", "zh-CN", 1440, "light"],
  ["narrow", "en", 390, "dark"],
  ["normal", "en", 1440, "light"],
  ["weak", "zh-CN", 1440, "dark"],
  ["models", "en", 1440, "light"],
  ["disabled-desktop", "zh-CN", 1440, "light"],
  ["disabled-narrow", "en", 390, "dark"],
  ["disabled-code", "en", 1440, "light"],
] as const)
  test(
    "Responses recovery " + scenario,
    async ({ page, context, extensionId, extensionDir }) => {
      const copy = (language === "en" ? en : zh).verifyDialog
      const baseUrl = "https://responses.example.test"
      const requests: string[] = []
      const offersRecovery =
        scenario === "desktop" ||
        scenario === "narrow" ||
        scenario.startsWith("disabled-")
      const message =
        scenario === "normal"
          ? "Invalid request: unsupported parameter 'temperature'"
          : scenario === "weak"
            ? "Invalid JSON schema for parameter 'response_format'. Note: /v1/responses uses 'text.format'."
            : scenario === "disabled-desktop"
              ? "本站已停用 Chat，请改用 Responses"
              : scenario === "disabled-narrow"
                ? "Chat completions are disabled. Please use the Responses API instead."
                : scenario === "disabled-code"
                  ? "This endpoint is unavailable."
                  : exclusive
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme })
      await forceExtensionLanguage(page, language)
      await stubLlmMetadataIndex(context)
      await context.route(baseUrl + "/**", async (route) => {
        const path = new URL(route.request().url()).pathname
        requests.push(path)
        if (path.endsWith("/models")) {
          if (scenario === "models" && requests.length > 1)
            return route.fulfill({
              status: 404,
              json: { error: { message: "Model list endpoint unavailable" } },
            })
          return route.fulfill({ json: { data: [{ id: "gpt-5-codex" }] } })
        }
        expect(route.request().postDataJSON().model).toBe("gpt-5-codex")
        return route.fulfill({
          status: 400,
          json: {
            error: {
              type: "invalid_request_error",
              message,
              code:
                scenario === "disabled-code"
                  ? "chat_completions_disabled"
                  : "invalid_request",
            },
          },
        })
      })
      await seedApiCredentialProfiles(await getServiceWorker(context), [
        createStoredApiCredentialProfile({
          name: "Responses",
          apiType: API_TYPES.OPENAI_COMPATIBLE,
          baseUrl,
          apiKey: "synthetic-key",
          telemetryConfig: { mode: "disabled" },
        }),
      ])
      await page.goto(
        "chrome-extension://" +
          extensionId +
          "/options.html#" +
          MENU_ITEM_IDS.API_CREDENTIAL_PROFILES,
      )
      await waitForExtensionRoot(page)
      await page.getByTestId(IDS.verifyButton).click()
      const workspace = page.getByTestId("verification-workspace")
      const probe = scenario === "models" ? PROBE.Models : PROBE.TextGeneration
      await workspace
        .getByRole("button", { name: copy.probes[probe], exact: true })
        .click()
      const detail = workspace.locator(
        '[data-verification-detail-probe="' + probe + '"]',
      )
      const run = detail
        .getByRole("button", { name: copy.actions.runOne, exact: true })
        .last()
      const capture = async (name: string) => {
        await page.evaluate(async (dark) => {
          await document.fonts.ready
          document.documentElement.classList.toggle("dark", dark)
        }, theme === "dark")
        const panel = page.locator('[data-slot="modal-panel"]')
        await captureVisualViews({
          page,
          extensionDir,
          id: scenario + "-" + name,
          ready: panel,
          captureTarget: panel,
        })
      }
      await run.click({ timeout: 8000 })
      const alert = detail.getByRole("alert")
      if (scenario === "models") {
        await expect(detail).toContainText("404")
      } else {
        await expect(alert).toContainText(message)
        await expect(alert).toContainText("400")
      }
      await capture("error")
      const change = detail.getByRole("button", {
        name: copy.responsesOnly.switch,
        exact: true,
      })
      if (!offersRecovery) {
        await expect(change).toHaveCount(0)
        return
      }
      await expect(change).toBeEnabled()
      await expect(change).toBeInViewport()
      await expect(detail.getByText(copy.generation.partial)).toHaveCount(0)
      await expect(alert).toContainText(copy.responsesOnly.title)
      if (width === 390) {
        await detail
          .getByRole("button", { name: copy.responsesOnly.goToApiType })
          .click()
        const type = workspace.getByLabel(copy.meta.apiType, { exact: true })
        await expect(type).toBeFocused()
        await capture("focus")
        await type.press("Escape")
        await expect(type).toBeHidden()
      } else {
        await expect(
          detail.getByRole("button", { name: copy.responsesOnly.goToApiType }),
        ).toHaveCount(0)
        const details = detail.getByRole("button", {
          name: copy.generation.requestDetails,
        })
        await details.click()
        await expect(
          detail.locator("[data-verification-request]"),
        ).toContainText("openai-compatible")
        await capture("details")
        await details.click()
      }
      await change.click()
      await expect(alert).toHaveCount(0)
      await expect(
        detail.getByRole("status").filter({ hasText: "/v1/responses" }),
      ).toBeVisible()
      await expect(
        detail.getByText(copy.responsesOnly.switched),
      ).toBeInViewport()
      await capture("switched")
      expect(requests).toEqual(["/v1/models", "/v1/chat/completions"])
      await run.click()
      await expect(alert).toContainText(message)
      await expect(change).toHaveCount(0)
      await capture("already")
      expect(requests).toEqual([
        "/v1/models",
        "/v1/chat/completions",
        "/v1/responses",
      ])
      if (scenario === "desktop" || scenario === "disabled-desktop") {
        await page.getByTestId(IDS.verifyDialogCloseButton).click()
        await page.getByTestId(IDS.verifyButton).click()
        await expect(
          page.getByLabel(copy.meta.apiType, { exact: true }),
        ).toHaveText(copy.apiTypes.openaiCompatible)
        await expect(
          workspace.getByText(copy.responsesOnly.switched),
        ).toHaveCount(0)
      }
    },
  )
