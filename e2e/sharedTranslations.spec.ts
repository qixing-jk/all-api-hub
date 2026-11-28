import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedApiCredentialProfiles,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

for (const copy of [
  {
    language: "es-419",
    failure: "Error al copiar",
    tags: "Seleccionar etiquetas",
    searchTags: "Buscar etiquetas...",
    exportTitle: "Exportar JSON de Kilo Code",
    cancel: "Cancelar",
  },
  {
    language: "pt-BR",
    failure: "Falha ao copiar",
    tags: "Selecione tags",
    searchTags: "Pesquisar tags...",
    exportTitle: "Exportar JSON do Kilo Code",
    cancel: "Cancelar",
  },
  {
    language: "ru",
    failure: "Не удалось скопировать",
    tags: "Выберите теги",
    searchTags: "Поиск по тегам...",
    exportTitle: "Экспорт Kilo Code JSON",
    cancel: "Отмена",
  },
]) {
  test(`loads shared feedback, tags and client export copy in ${copy.language}`, async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    installExtensionPageGuards(page)
    await forceExtensionLanguage(page, copy.language)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ reducedMotion: "reduce" })
    await stubLlmMetadataIndex(context)
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async () => {
            throw new DOMException("Clipboard unavailable", "NotAllowedError")
          },
        },
      })
    })
    const worker = await getServiceWorker(context)
    await seedApiCredentialProfiles(worker, [
      createStoredApiCredentialProfile({
        id: "shared-copy",
        name: "Example API",
        baseUrl: "https://shared-copy.example.invalid",
        apiKey: "sk-synthetic-translation-check",
      }),
    ])
    await context.route(
      "https://shared-copy.example.invalid/v1/models",
      (route) => route.fulfill({ json: { data: [{ id: "example-model" }] } }),
    )
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
    )
    await waitForExtensionRoot(page)
    await expect(page.locator("html")).toHaveAttribute("lang", copy.language)
    await page
      .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.copyApiKeyButton)
      .click()
    const feedback = page.getByText(copy.failure, { exact: true })
    await expect(feedback).toBeVisible()
    await captureVisualViews({
      page,
      ready: feedback,
      id: `shared-copy-${copy.language}`,
      extensionDir,
    })

    await page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.editButton).click()
    const editor = page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.dialog)
    await editor.getByRole("button", { name: copy.tags, exact: true }).click()
    await expect(page.getByPlaceholder(copy.searchTags)).toBeVisible()
    await page.keyboard.press("Escape")
    await captureVisualViews({
      page,
      ready: editor,
      captureTarget: editor,
      id: `shared-tags-${copy.language}`,
      extensionDir,
    })
    await editor.getByRole("button", { name: copy.cancel, exact: true }).click()
    await expect(editor).not.toBeVisible()

    await page
      .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.exportMenuButton)
      .click()
    await page
      .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.exportToKiloCodeMenuItem)
      .click()
    const exportTitle = page.getByText(copy.exportTitle, { exact: true })
    await expect(exportTitle).toBeVisible()
    await expect(page.getByRole("dialog")).not.toContainText(
      /(?:common|ui|exportTools):[a-zA-Z]/,
    )
    await captureVisualViews({
      page,
      ready: exportTitle,
      captureTarget: page.getByRole("dialog"),
      id: `shared-export-${copy.language}`,
      extensionDir,
    })
  })
}
