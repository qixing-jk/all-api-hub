import http from "node:http"
import type { AddressInfo } from "node:net"
import type { BrowserContext, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import {
  getApiCredentialProfileVerifyProbeTestId,
  API_CREDENTIAL_PROFILES_TEST_IDS as IDS,
} from "~/features/ApiCredentialProfiles/testIds"
import { API_TYPES } from "~/services/verification/aiApiVerification/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  seedApiCredentialProfiles,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import {
  showVerificationSettings,
  showVerificationTest,
} from "~~/e2e/utils/verificationWorkspace"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.use({ isolatedProfile: true })

const CLIENT_REJECTION = {
  error: {
    message:
      "unauthorized client detected, contact support for assistance at https://discord.gg/HgekCyHJqB",
  },
  message: "UNAUTHENTICATED",
  success: false,
  type: "unauthorized_client_error",
}

function createModelListServer() {
  const userAgents: string[] = []
  const paths: string[] = []
  const responses: Array<{ path: string; status: number; userAgent: string }> =
    []
  const server = http.createServer((request, response) => {
    const userAgent = request.headers["user-agent"]
    const requestUserAgent = Array.isArray(userAgent)
      ? (userAgent[0] ?? "")
      : (userAgent ?? "")
    const isCodexRequest = requestUserAgent.startsWith("codex_cli_rs/")
    userAgents.push(requestUserAgent)
    const requestPath = request.url ?? ""
    paths.push(requestPath)
    response.once("finish", () => {
      responses.push({
        path: requestPath,
        status: response.statusCode,
        userAgent: requestUserAgent,
      })
    })
    response.setHeader("Content-Type", "application/json")
    if (request.method !== "GET" || request.url !== "/v1/models") {
      response.statusCode = 404
      response.end(JSON.stringify({ error: { message: "Not found" } }))
      return
    }
    if (isCodexRequest) {
      response.statusCode = 200
      response.end(JSON.stringify({ data: [{ id: "agent-visible-model" }] }))
      return
    }
    response.statusCode = 401
    response.end(JSON.stringify(CLIENT_REJECTION))
  })

  return {
    server,
    userAgents,
    paths,
    responses,
    async listen() {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject)
        server.listen(0, "127.0.0.1", resolve)
      })
      const address = server.address() as AddressInfo
      return `http://127.0.0.1:${address.port}`
    },
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

async function openVerificationDialog(params: {
  context: BrowserContext
  extensionId: string
  page: Page
  baseUrl: string
}) {
  await stubLlmMetadataIndex(params.context)
  await forceExtensionLanguage(params.page, "zh-CN")
  await params.page.emulateMedia({ reducedMotion: "reduce" })
  await params.page.setViewportSize({ width: 1280, height: 850 })
  await seedApiCredentialProfiles(await getServiceWorker(params.context), [
    createStoredApiCredentialProfile({
      id: "unauthorized-client-profile",
      name: "Client rejection fixture",
      baseUrl: params.baseUrl,
      apiKey: "synthetic-key",
      apiType: API_TYPES.OPENAI,
    }),
  ])
  await params.page.goto(
    `chrome-extension://${params.extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
  )
  await waitForExtensionRoot(params.page)
  await params.page.getByTestId(IDS.verifyButton).click()
  const dialog = params.page.getByRole("dialog", { name: "API 测试" })
  await expect(dialog).toBeVisible()
  return dialog
}

async function selectSimulation(page: Page, label: string) {
  await showVerificationSettings(page)
  const client = page.getByRole("combobox", {
    name: "客户端模拟",
    exact: true,
  })
  await expect(client).toBeVisible()
  await client.click()
  await page.getByRole("option", { name: label, exact: true }).click()
  await showVerificationTest(page, "模型列表")
}

test("recovers from the exact unauthorized-client model-list response by switching simulation", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const fixture = createModelListServer()
  const baseUrl = await fixture.listen()
  try {
    const dialog = await openVerificationDialog({
      context,
      extensionId,
      page,
      baseUrl,
    })
    const models = page.getByTestId(
      getApiCredentialProfileVerifyProbeTestId("models"),
    )
    const run = models.getByTestId(IDS.verifyProbeRunButton)
    const sidebarModelAlert = dialog
      .getByTestId(IDS.verifyModelId)
      .locator("xpath=..")
      .getByRole("alert")
    await run.click()
    const alert = models.getByRole("alert")
    await expect(alert).toBeVisible()
    await captureVisualViews({
      page,
      ready: alert,
      captureTarget: dialog,
      id: "unauthorized-client-model-list-failure",
      extensionDir,
      views: [{ id: "wide", width: 1280, height: 850, theme: "light" }],
    })

    await expect(alert).toContainText("当前客户端身份")
    await expect(alert).toContainText("客户端模拟")
    await expect(alert).not.toContainText("鉴权失败（401）")
    await expect(alert).not.toContainText("检查 API 密钥或 API 类型")
    await expect(alert).not.toContainText("UNAUTHENTICATED")
    const firstRequestCount = fixture.paths.length
    expect(firstRequestCount).toBeGreaterThan(0)
    expect(fixture.responses.length).toBeGreaterThan(0)
    expect(
      fixture.responses
        .slice(0, firstRequestCount)
        .every(
          ({ path, status, userAgent }) =>
            path === "/v1/models" &&
            status === 401 &&
            !userAgent.startsWith("codex_cli_rs/"),
        ),
    ).toBe(true)
    expect(fixture.paths.slice(0, firstRequestCount)).toEqual(
      Array.from({ length: firstRequestCount }, () => "/v1/models"),
    )
    expect(
      fixture.userAgents
        .slice(0, firstRequestCount)
        .every((userAgent) => !userAgent.startsWith("codex_cli_rs/")),
    ).toBe(true)

    await selectSimulation(page, "Codex CLI")
    const beforeFirstAgentRequest = fixture.paths.length
    const beforeFirstAgentResponse = fixture.responses.length
    await run.click()
    await expect
      .poll(() => fixture.responses.length)
      .toBeGreaterThan(beforeFirstAgentResponse)
    await expect(run).toBeEnabled()
    await expect(models).toContainText("agent-visible-model")
    await expect(models.getByRole("alert")).toHaveCount(0)
    await expect(sidebarModelAlert).toHaveCount(0)
    expect(
      fixture.responses
        .slice(beforeFirstAgentResponse)
        .every(
          ({ path, status, userAgent }) =>
            path === "/v1/models" &&
            status === 200 &&
            userAgent.startsWith("codex_cli_rs/"),
        ),
    ).toBe(true)
    expect(fixture.paths.length).toBeGreaterThan(beforeFirstAgentRequest)
    expect(
      fixture.paths
        .slice(beforeFirstAgentRequest)
        .every((path) => path === "/v1/models"),
    ).toBe(true)
    expect(
      fixture.userAgents
        .slice(beforeFirstAgentRequest)
        .every((userAgent) => userAgent.startsWith("codex_cli_rs/")),
    ).toBe(true)
    await selectSimulation(page, "普通 API")
    await expect(sidebarModelAlert).toBeVisible()
    await selectSimulation(page, "Codex CLI")
    // Switching clears that profile's prior result. Its successful retry must
    // replace ordinary lookup feedback, which remains valid until then.
    const beforeFinalRequest = fixture.paths.length
    const beforeFinalResponse = fixture.responses.length
    await run.click()
    await expect
      .poll(() => fixture.responses.length)
      .toBeGreaterThan(beforeFinalResponse)
    await expect(run).toBeEnabled()
    expect(fixture.paths.length).toBeGreaterThan(beforeFinalRequest)
    expect(fixture.responses.at(-1)).toMatchObject({
      path: "/v1/models",
      status: 200,
    })
    expect(fixture.responses.at(-1)?.userAgent).toMatch(/^codex_cli_rs\//)
    await expect(models).toContainText("agent-visible-model")
    await expect(models.getByRole("alert")).toHaveCount(0)
    await expect(sidebarModelAlert).toHaveCount(0)
    await captureVisualViews({
      page,
      ready: models,
      captureTarget: dialog,
      id: "unauthorized-client-model-list-recovered",
      extensionDir,
      views: [{ id: "wide", width: 1280, height: 850, theme: "light" }],
    })
    expect(fixture.paths.every((path) => path === "/v1/models")).toBe(true)
    expect(
      fixture.userAgents
        .slice(0, firstRequestCount)
        .every((userAgent) => !userAgent.startsWith("codex_cli_rs/")),
    ).toBe(true)
    expect(
      fixture.userAgents
        .slice(firstRequestCount)
        .every((userAgent) => userAgent.startsWith("codex_cli_rs/")),
    ).toBe(true)
  } finally {
    await fixture.close()
  }
})
