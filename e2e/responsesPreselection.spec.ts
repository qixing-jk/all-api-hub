import type { Locator, Page, Worker } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { CONTENT_UI_HOST_TAG } from "~/entrypoints/content/shared/contentUi"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import {
  getWebAiApiCheckProbeTestId,
  WEB_AI_API_CHECK_TEST_IDS,
} from "~/features/WebAiApiCheck/content/testIds"
import { WEB_AI_API_CHECK_STORAGE_KEYS } from "~/services/core/storageKeys"
import { API_TYPES } from "~/services/verification/aiApiVerification/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedApiCredentialProfiles,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { showVerificationSettings } from "~~/e2e/utils/verificationWorkspace"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { createDeferred } from "~~/tests/test-utils/deferred"

/**
 * A new webpage test and a new credential profile start on OpenAI only when the
 * opening address is a complete /responses endpoint. Every other address keeps
 * the compatible default.
 */

const DESKTOP_WIDTH = 1440
const NARROW_WIDTH = 390
const HEIGHT = 900
const PAGE_URL = "https://gateway.example.test/console"
const GATEWAY = "https://gateway.example.test/api"
const RESPONSES_ENDPOINT = `${GATEWAY}/v1/responses`
const VERSION_MOUNT = `${GATEWAY}/v1`
const MODELS_ENDPOINT = `${GATEWAY}/v1/models`
const OPENCODE_ADDRESS = "https://opencode.ai/zen/v1"
const API_KEY = "sk-preselection-fixture"

const historyTestTitle = (width: number) =>
  "history supplies only a gateway at " + width + "px"

const delayedHistoryTitle = (width: number, order: string) =>
  `manual protocol ${order} delayed history prefill at ${width}px`

const openCodePreselectionTitle = (width: number) =>
  `webpage test preselects OpenCode and preserves manual profile choices at ${width}px`

function apiTypeCombobox(scope: Page | Locator) {
  return scope.getByRole("combobox", { name: "API type", exact: true })
}

async function openWebCheck(
  page: Page,
  baseUrl: string,
  expectedBaseUrl = GATEWAY,
) {
  if (page.url() !== PAGE_URL) await page.goto(PAGE_URL)
  const worker = await getServiceWorker(page.context())
  await expect
    .poll(() =>
      worker.evaluate(
        async ({ url, action, selectionText }) => {
          const tab = (await chrome.tabs.query({})).find(
            (entry) => entry.url === url,
          )
          if (tab?.id == null) return false
          return new Promise<boolean>((resolve) =>
            chrome.tabs.sendMessage(
              tab.id!,
              { action, pageUrl: url, selectionText },
              () => {
                const error = chrome.runtime.lastError?.message
                resolve(!error || error.includes("message port closed"))
              },
            ),
          )
        },
        {
          url: PAGE_URL,
          action: RuntimeActionIds.ApiCheckContextMenuTrigger,
          selectionText: baseUrl
            ? `base_url=${baseUrl}\napi_key=${API_KEY}`
            : "api_key=sk-key-only-fixture",
        },
      ),
    )
    .toBe(true)

  const modal = page
    .locator(CONTENT_UI_HOST_TAG)
    .getByTestId(WEB_AI_API_CHECK_TEST_IDS.modal)
  await expect(modal).toBeVisible()
  if (!baseUrl && expectedBaseUrl) await showVerificationSettings(page)
  // The stored base URL never keeps the operation path or the version segment,
  // which is why the endpoint has to be read before normalization.
  await expect(modal.getByLabel("Base URL", { exact: true })).toHaveValue(
    expectedBaseUrl,
  )
  return modal
}

/** Hold the actual history lookup until the test has observed the empty field. */
function holdHistoryRead(worker: Worker) {
  return worker.evaluateHandle((historyKey) => {
    const area = chrome.storage.local
    const original = area.get
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let waiting = false
    area.get = new Proxy(original, {
      apply(target, receiver, args) {
        const keys = args[0]
        if (
          keys === historyKey ||
          (Array.isArray(keys) && keys.includes(historyKey))
        ) {
          waiting = true
          return gate.then(() => Reflect.apply(target, receiver, args))
        }
        return Reflect.apply(target, receiver, args)
      },
    })
    return {
      waiting: () => waiting,
      restore: () => {
        area.get = original
        release()
      },
    }
  }, WEB_AI_API_CHECK_STORAGE_KEYS.BASE_URL_HISTORY)
}

async function openNewCredential(
  page: Page,
  extensionId: string,
  baseUrl: string,
) {
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?action=add&name=Preselection&baseUrl=${encodeURIComponent(baseUrl)}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
  const dialog = page.getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.dialog)
  await expect(dialog).toBeVisible()
  await expect(
    dialog.getByRole("heading", { name: "Save API credential" }),
  ).toBeVisible()
  return dialog
}

test.beforeEach(async ({ context, page }) => {
  await stubLlmMetadataIndex(context)
  installExtensionPageGuards(
    page,
    [
      historyTestTitle(NARROW_WIDTH),
      delayedHistoryTitle(NARROW_WIDTH, "before"),
      delayedHistoryTitle(NARROW_WIDTH, "after"),
      openCodePreselectionTitle(NARROW_WIDTH),
    ].includes(test.info().title)
      ? {
          // The settings sheet title lives inside the content script shadow root.
          ignoreConsoleErrorPatterns: [
            /^`DialogContent` requires a `DialogTitle` for the component to be accessible for screen reader users\./,
          ],
        }
      : undefined,
  )
  await forceExtensionLanguage(page, "en")
  await seedUserPreferences(await getServiceWorker(context), {
    language: "en",
    webAiApiCheck: { enabled: true, contextMenu: { enabled: true } },
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: DESKTOP_WIDTH, height: HEIGHT })
  await context.route(PAGE_URL, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<html><body><p>Gateway console</p></body></html>",
    }),
  )
  await context.route(MODELS_ENDPOINT, (route) =>
    route.fulfill({
      json: { data: [{ id: "gpt-4o-mini" }] },
    }),
  )
})

for (const width of [DESKTOP_WIDTH, NARROW_WIDTH]) {
  test(
    openCodePreselectionTitle(width),
    async ({ context, page, extensionDir }) => {
      await context.route("https://opencode.ai/**", (route) =>
        route.fulfill({ json: { data: [{ id: "opencode-fixture-model" }] } }),
      )

      for (const manualFirst of [false, true]) {
        // A reload starts a fresh workspace at the same entry and address.
        await page.setViewportSize({ width: DESKTOP_WIDTH, height: HEIGHT })
        if (manualFirst) await page.reload()
        const modal = await openWebCheck(page, GATEWAY)
        await page.setViewportSize({ width, height: HEIGHT })
        await showVerificationSettings(page)
        const profile = modal.getByRole("combobox", {
          name: "Client simulation",
          exact: true,
        })
        const address = modal.getByLabel("Base URL", { exact: true })
        const choose = async (name: string) => {
          await profile.click()
          await page.getByRole("option", { name, exact: true }).click()
          await expect(profile).toHaveText(name)
        }
        const capture = (state: string) =>
          captureVisualViews({
            page,
            ready: profile,
            id: `opencode-${state}-${width}`,
            extensionDir,
            useConfiguredViews: false,
          })

        await expect(profile).toHaveText("Ordinary API")
        if (!manualFirst) await capture("other-gateway")
        if (manualFirst) await choose("Codex CLI")
        await address.fill(OPENCODE_ADDRESS)
        await expect(profile).toHaveText(manualFirst ? "Codex CLI" : "OpenCode")
        await expect(
          modal.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId).first(),
        ).toContainText("opencode-fixture-model")
        await capture(manualFirst ? "manual-before-address" : "address-first")

        if (!manualFirst) {
          await choose("Codex CLI")
          await expect(profile).toHaveText("Codex CLI")
          await capture("manual-after-address")
          await choose("Ordinary API")
          await address.fill(GATEWAY)
          await address.fill(OPENCODE_ADDRESS)
          await expect(profile).toHaveText("Ordinary API")
          await capture("manual-ordinary-api")
        }
      }
    },
  )
}

test("selecting the current address from history clears the previous OpenCode result", async ({
  context,
  page,
}) => {
  const baseUrl = "https://opencode.ai/zen"
  await context.route(OPENCODE_ADDRESS + "/models", (route) =>
    route.fulfill({ json: { data: [{ id: "opencode-fixture-model" }] } }),
  )
  const modal = await openWebCheck(page, OPENCODE_ADDRESS, baseUrl)
  const profile = modal.getByRole("combobox", {
    name: "Client simulation",
    exact: true,
  })
  await expect(profile).toHaveText("OpenCode")
  const probe = modal.getByTestId(getWebAiApiCheckProbeTestId("models"))
  const summary = probe.locator("[data-verification-summary]")
  await summary.getByRole("button", { name: "Run", exact: true }).click()
  await expect(summary).toContainText("Pass")
  await modal
    .getByRole("button", { name: "Choose from Base URL history" })
    .click()
  await page
    .getByRole("list", { name: "Recent Base URLs" })
    .getByRole("button", { name: baseUrl, exact: true })
    .click()

  await expect(modal.getByLabel("Base URL", { exact: true })).toHaveValue(
    baseUrl,
  )
  await expect(profile).toHaveText("Ordinary API")
  await expect(
    summary.getByRole("button", { name: "Run", exact: true }),
  ).toBeVisible()
  await expect(summary).not.toContainText("Pass")
})

test("webpage test preselects OpenAI for a complete Responses endpoint", async ({
  page,
  extensionDir,
}) => {
  const modal = await openWebCheck(page, RESPONSES_ENDPOINT)

  await expect(apiTypeCombobox(page)).toHaveText("OpenAI")
  await captureVisualViews({
    page,
    ready: apiTypeCombobox(page),
    captureTarget: modal,
    id: "web-check-responses-endpoint",
    extensionDir,
  })
})

test("webpage test keeps OpenAI-compatible for a version mount", async ({
  page,
  extensionDir,
}) => {
  const modal = await openWebCheck(page, VERSION_MOUNT)
  await expect(apiTypeCombobox(page)).toContainText("OpenAI-compatible")
  await captureVisualViews({
    page,
    ready: apiTypeCombobox(page),
    captureTarget: modal,
    id: "web-check-version-mount",
    extensionDir,
  })
})

test("webpage test keeps OpenAI-compatible for a model list address", async ({
  page,
}) => {
  await openWebCheck(page, MODELS_ENDPOINT)
  await expect(apiTypeCombobox(page)).toContainText("OpenAI-compatible")
})

for (const address of [
  `${GATEWAY}/responses/v1/chat/completions`,
  `${GATEWAY}/responses/v1/models`,
  `${GATEWAY}/responses/v1`,
]) {
  test(`webpage test ignores a derived /responses prefix in ${address}`, async ({
    page,
  }) => {
    await openWebCheck(page, address, `${GATEWAY}/responses`)
    await expect(apiTypeCombobox(page)).toContainText("OpenAI-compatible")
  })
}

test("new credential preselects OpenAI for a prefill that names /responses", async ({
  extensionId,
  page,
  extensionDir,
}) => {
  const dialog = await openNewCredential(page, extensionId, RESPONSES_ENDPOINT)

  await expect(apiTypeCombobox(dialog)).toHaveText("OpenAI")
  await captureVisualViews({
    page,
    ready: apiTypeCombobox(dialog),
    captureTarget: dialog,
    id: "credential-dialog-responses-endpoint",
    extensionDir,
  })
})

test("new credential keeps OpenAI-compatible for a bare gateway", async ({
  extensionId,
  page,
  extensionDir,
}) => {
  const dialog = await openNewCredential(page, extensionId, GATEWAY)

  await expect(apiTypeCombobox(dialog)).toContainText("OpenAI-compatible")
  await captureVisualViews({
    page,
    ready: apiTypeCombobox(dialog),
    captureTarget: dialog,
    id: "credential-dialog-bare-gateway",
    extensionDir,
  })
})

test("new credential preselects OpenAI after a Responses address is typed", async ({
  extensionId,
  page,
  extensionDir,
}) => {
  const dialog = await openNewCredential(page, extensionId, GATEWAY)
  const apiType = apiTypeCombobox(dialog)
  await expect(apiType).toContainText("OpenAI-compatible")

  await page.locator("#api-credential-profile-baseUrl").fill(RESPONSES_ENDPOINT)

  await expect(apiType).toHaveText("OpenAI")
  await captureVisualViews({
    page,
    ready: apiType,
    captureTarget: dialog,
    id: "credential-dialog-typed-responses-endpoint",
    extensionDir,
  })
})

for (const width of [DESKTOP_WIDTH, NARROW_WIDTH]) {
  for (const order of ["normal", "before", "after"]) {
    const title =
      order === "normal"
        ? historyTestTitle(width)
        : delayedHistoryTitle(width, order)
    test(title, async ({ page, context, extensionDir }) => {
      const requests: string[] = []
      await context.route(
        (url) =>
          url.hostname === "gateway.example.test" &&
          url.pathname.endsWith("/models"),
        (route) => {
          requests.push(route.request().method())
          return route.fulfill({ json: { data: [{ id: "gpt-4o-mini" }] } })
        },
      )
      const modal = await openWebCheck(page, RESPONSES_ENDPOINT)
      await expect(apiTypeCombobox(page)).toHaveText("OpenAI")
      await expect(
        modal.getByRole("button", { name: "Choose from Base URL history" }),
      ).toBeEnabled()
      await modal.getByTestId(WEB_AI_API_CHECK_TEST_IDS.closeButton).click()
      await expect(modal).toBeHidden()
      expect(requests).toEqual(["GET"])
      await page.setViewportSize({ width, height: HEIGHT })
      const protocol = apiTypeCombobox(page)
      const address = modal.getByLabel("Base URL", { exact: true })
      const choose = async () => {
        await protocol.click()
        await page
          .getByRole("option", { name: "Anthropic", exact: true })
          .click()
        await expect(protocol).toHaveText("Anthropic")
      }
      const capture = (state: string, ready = protocol) =>
        captureVisualViews({
          page,
          ready,
          id:
            order === "normal"
              ? `${state}-${width}`
              : `delay-${order}-${state}-${width}`,
          extensionDir,
        })

      if (order === "normal") {
        await openWebCheck(page, "")
      } else {
        // With only a key, the initial setup hides the protocol selector.
        // Hold discovery for the temporary address so it cannot seed history.
        const temporary = `${GATEWAY}/temporary`
        const discovery = createDeferred<void>()
        await context.route(`${temporary}/**`, async (route) => {
          await discovery.promise
          await route.fulfill({ json: { data: [] } })
        })
        const read = await holdHistoryRead(await getServiceWorker(context))
        try {
          await openWebCheck(page, "", "")
          await expect
            .poll(() => read.evaluate((gate) => gate.waiting()))
            .toBe(true)
          await address.fill(`${temporary}/v1/responses`)
          await showVerificationSettings(page)
          await expect(protocol).toHaveText("OpenAI")
          if (order === "before") await choose()
          await capture("opening")
          await address.clear()
          await expect(address).toHaveValue("")
          await capture("waiting", address)
        } finally {
          discovery.resolve()
          await read.evaluate((gate) => gate.restore())
          await read.dispose()
        }
        await showVerificationSettings(page)
        await expect(address).toHaveValue(GATEWAY)
      }
      if (order !== "before") {
        await expect(protocol).toHaveText("OpenAI-compatible")
        await capture("history")
        await choose()
      }
      await expect(protocol).toHaveText("Anthropic")
      if (order !== "normal") await capture("selected")
      if (width === NARROW_WIDTH) await page.keyboard.press("Escape")
      await modal.getByTestId(WEB_AI_API_CHECK_TEST_IDS.closeButton).click()
      await expect(modal).toBeHidden()
      await openWebCheck(page, "")
      await expect(protocol).toHaveText("Anthropic")
      await expect(modal).toContainText("Restored the unsaved draft")
      await capture("restored")
      expect(requests).toEqual(["GET"])
      await modal
        .getByRole("button", { name: "Choose from Base URL history" })
        .click()
      await page
        .getByRole("list", { name: "Recent Base URLs" })
        .getByRole("button", { name: GATEWAY, exact: true })
        .click()
      await expect.poll(() => requests).toEqual(["GET", "GET"])
    })
  }

  for (const prefix of ["responses", "other"]) {
    test(`group root /${prefix} is not a literal endpoint at ${width}px`, async ({
      page,
      context,
      extensionId,
      extensionDir,
    }) => {
      const root = `${GATEWAY}/${prefix}`
      await seedApiCredentialProfiles(await getServiceWorker(context), [
        createStoredApiCredentialProfile({
          apiType: API_TYPES.ANTHROPIC,
          baseUrl: `${root}/v1/messages`,
        }),
      ])
      await page.setViewportSize({ width, height: HEIGHT })
      await page.goto(
        `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
      )
      await waitForExtensionRoot(page)
      await page
        .getByTestId(
          API_CREDENTIAL_PROFILES_TEST_IDS.endpointAddCredentialButton,
        )
        .click()
      const input = page.locator("#api-credential-profile-baseUrl")
      await expect(input).toHaveValue(root)
      const protocol = apiTypeCombobox(page)
      await captureVisualViews({
        page,
        ready: protocol,
        id: `group-${prefix}-${width}`,
        extensionDir,
      })
      expect.soft(await protocol.textContent()).toBe("OpenAI-compatible")
      await input.clear()
      await input.fill(`${GATEWAY}/responses`)
      await expect(protocol).toHaveText("OpenAI")
    })
  }
}
