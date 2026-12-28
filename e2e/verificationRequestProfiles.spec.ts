import fs from "node:fs/promises"
import http from "node:http"
import type { AddressInfo } from "node:net"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import {
  getApiCredentialProfileVerifyProbeTestId,
  API_CREDENTIAL_PROFILES_TEST_IDS as IDS,
} from "~/features/ApiCredentialProfiles/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  seedApiCredentialProfiles,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { expectTooltipUnobstructed } from "~~/e2e/utils/tooltipVisibility"
import { createDrawingServer } from "~~/e2e/utils/verificationDrawingServer"
import {
  expectVerificationWorkspaceFlush,
  showVerificationSettings,
  showVerificationTest,
} from "~~/e2e/utils/verificationWorkspace"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test("CLI enhancement stays below the fields and temporary protocol is a field note", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const fixture = createDrawingServer()
  await new Promise<void>((resolve) =>
    fixture.server.listen(0, "127.0.0.1", resolve),
  )
  try {
    await stubLlmMetadataIndex(context)
    await forceExtensionLanguage(page, "zh-CN")
    await seedApiCredentialProfiles(await getServiceWorker(context), [
      createStoredApiCredentialProfile({
        id: "cli-layout",
        name: "CLI 模拟布局",
        apiType: "openai-compatible",
        baseUrl: `http://127.0.0.1:${(fixture.server.address() as AddressInfo).port}`,
        apiKey: "synthetic-key",
        telemetryConfig: { mode: "disabled" },
      }),
    ])
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
    )
    await waitForExtensionRoot(page)
    await page.getByTestId(IDS.verifyButton).click()
    await expect(page.getByTestId(IDS.verifyModelId)).toContainText(
      "gpt-quality",
    )
    const selector = page.getByRole("combobox", {
      name: "客户端模拟",
      exact: true,
    })
    await selector.click()
    await page.getByRole("option", { name: "Codex CLI", exact: true }).click()
    const protocol = page.getByRole("combobox", {
      name: "接口类型",
      exact: true,
    })
    await protocol.click()
    await page.getByRole("option", { name: "Anthropic", exact: true }).click()
    const enhanced = page.getByRole("switch", {
      name: "增强 CLI 模拟",
      exact: true,
    })
    await expect(enhanced).toBeChecked()
    const config = page.getByTestId("verification-config")
    await captureVisualViews({
      page,
      ready: config,
      id: "cli-settings",
      extensionDir,
    })
    const fieldBoxes = await Promise.all(
      [
        selector,
        protocol,
        page.getByTestId(IDS.verifyModelId),
        page.getByRole("combobox", { name: "测试方式", exact: true }),
      ].map((field) => field.boundingBox()),
    )
    expect(
      Math.max(...fieldBoxes.map((box) => box!.x)) -
        Math.min(...fieldBoxes.map((box) => box!.x)),
    ).toBeLessThanOrEqual(2)
    const help = page.getByRole("button", { name: "客户端模拟", exact: true })
    await expect(help).toHaveAccessibleDescription(
      "选择客户端会匹配其默认协议，之后仍可手动修改协议。模拟对应客户端的 API 请求，不会启动本机 CLI。",
    )
    const workspace = page.getByTestId("verification-workspace")
    const heightBeforeHelp = (await workspace.boundingBox())!.height
    await help.focus()
    await expect(page.getByRole("tooltip")).toContainText(
      "选择客户端会匹配其默认协议",
    )
    await captureVisualViews({
      page,
      ready: help,
      id: "client-help-desktop",
      extensionDir,
    })
    await expectTooltipUnobstructed(page.getByRole("tooltip"))
    expect((await workspace.boundingBox())!.height).toBeCloseTo(
      heightBeforeHelp,
      0,
    )
    await expectVerificationWorkspaceFlush(
      page.getByTestId("verification-workspace"),
    )
    await selector.focus()
    await expect(config.getByRole("alert")).toContainText(
      "与客户端默认协议（OpenAI）不同，可能不兼容。",
    )
    await expect(
      page.getByText(
        "点击「运行」开始验证；模型相关探测需要填写模型 ID。会在可能时自动尝试获取模型建议（也可手动输入）。",
        { exact: true },
      ),
    ).toHaveCount(0)
    const runAll = page.getByRole("button", {
      name: "运行常规测试",
      exact: true,
    })
    await expect(runAll).toHaveAccessibleDescription(
      "仅运行常规测试；按需测试需单独启动。",
    )
    await runAll.focus()
    await expect(page.getByRole("tooltip")).toContainText("按需测试需单独启动")
    await selector.focus()
    const mode = (await page
      .getByRole("combobox", { name: "测试方式", exact: true })
      .boundingBox())!
    expect((await enhanced.boundingBox())!.y).toBeGreaterThanOrEqual(
      mode.y + mode.height,
    )
    await expect(protocol).toHaveAccessibleDescription(
      "仅用于本次测试，已保存类型仍为 OpenAI 兼容。",
    )
    await expect(
      page.getByRole("alert").filter({ hasText: "临时 API 类型" }),
    ).toHaveCount(0)
    await enhanced.click()
    await expect(enhanced).not.toBeChecked()
    await enhanced.click()
    await expect(enhanced).toBeChecked()
    await page.setViewportSize({ width: 380, height: 800 })
    await showVerificationSettings(page)
    for (const width of [380, 320]) {
      await page.setViewportSize({ width, height: 800 })
      await selector.focus()
      await help.scrollIntoViewIfNeeded()
      const beforeHelp = (await workspace.boundingBox())!.height
      await help.focus()
      await expectTooltipUnobstructed(page.getByRole("tooltip"))
      expect((await workspace.boundingBox())!.height).toBeCloseTo(beforeHelp, 0)
      await expectVerificationWorkspaceFlush(workspace)
      await captureVisualViews({
        page,
        ready: help,
        id: `client-help-${width}`,
        extensionDir,
      })
    }
    await page.setViewportSize({ width: 380, height: 800 })
    await selector.focus()
    const enhancementHelp = page.getByRole("button", {
      name: "增强 CLI 模拟",
      exact: true,
    })
    await expectVerificationWorkspaceFlush(
      page.getByTestId("verification-workspace"),
    )
    await enhancementHelp.click()
    await expect(page.getByRole("tooltip")).toContainText("SDK 请求头")
    await expectTooltipUnobstructed(page.getByRole("tooltip"))
    await expect(enhanced).toBeChecked()
    await captureVisualViews({
      page,
      ready: enhancementHelp,
      id: "cli-enhancement-help",
      extensionDir,
    })
    await selector.focus()
    expect(
      await config.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    ).toBeLessThanOrEqual(1)
    await captureVisualViews({
      page,
      ready: enhanced,
      id: "cli-settings-narrow",
      extensionDir,
    })
    await protocol.click()
    await page.getByRole("option", { name: "OpenAI 兼容", exact: true }).click()
    await expect(protocol).not.toHaveAttribute("aria-describedby")
    await selector.click()
    await page.getByRole("option", { name: "普通 API", exact: true }).click()
    await expect(enhanced).toHaveCount(0)
    await expect(config.getByRole("alert")).toHaveCount(0)
  } finally {
    fixture.server.closeAllConnections()
    await new Promise<void>((resolve) => fixture.server.close(() => resolve()))
  }
})

test("ordinary probes can opt into actual CLI headers and return to ordinary requests", async ({
  context,
  extensionId,
  page,
}) => {
  const captures: Array<{
    path: string
    headers: http.IncomingHttpHeaders
    body: Record<string, unknown>
  }> = []
  const server = http.createServer(async (request, response) => {
    if (request.method !== "POST") {
      response.writeHead(200, { "Content-Type": "application/json" })
      const id = request.headers["anthropic-version"]
        ? "claude-other"
        : "gpt-test"
      response.end(JSON.stringify({ data: [{ id }] }))
      return
    }
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    captures.push({ path: request.url!, headers: request.headers, body })
    if (
      request.url?.startsWith(
        "/v1beta/models/gemini-2.5-flash-lite:streamGenerateContent",
      )
    ) {
      const candidate = {
        content: { role: "model", parts: [{ text: '{"ok":true}' }] },
        finishReason: "STOP",
      }
      response.writeHead(200, { "Content-Type": "text/event-stream" })
      response.end(`data: ${JSON.stringify({ candidates: [candidate] })}\n\n`)
      return
    }
    if (request.url?.startsWith("/v1beta/models/")) {
      response.writeHead(400, { "Content-Type": "application/json" })
      response.end(
        JSON.stringify({
          error: {
            code: 400,
            status: "INVALID_ARGUMENT",
            message: "Gemini request received",
          },
        }),
      )
      return
    }
    if (request.url?.startsWith("/v1/messages")) {
      const bearer = request.headers.authorization
      response.writeHead(bearer ? 400 : 401, {
        "Content-Type": "application/json",
      })
      response.end(
        JSON.stringify({
          error: { message: bearer ? "Bearer request received" : "Use Bearer" },
        }),
      )
      return
    }
    if (
      request.headers.originator !== "codex_cli_rs" ||
      body.tools?.[0]?.name !== "verify_tool" ||
      body.tool_choice !== "auto"
    ) {
      if (captures.length > 1) {
        response.writeHead(403, { "Content-Type": "application/json" })
        response.end(
          JSON.stringify({ error: { message: "CLI client required" } }),
        )
        return
      }
      response.writeHead(400, { "Content-Type": "application/json" })
      response.end(
        JSON.stringify({
          error: {
            message:
              "Use a coding agent with tool calls. Plain chat and requests without tools are not supported. This request did not use any quota.",
          },
        }),
      )
      return
    }
    const item = {
      id: "msg-test",
      type: "message",
      role: "assistant",
      status: "completed",
      content: [{ type: "output_text", text: "OK", annotations: [] }],
    }
    const result = {
      id: "resp-test",
      object: "response",
      created_at: 0,
      model: "gpt-test",
      status: "completed",
      output: [item],
      usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
    }
    const events = [
      {
        type: "response.created",
        response: { ...result, status: "in_progress", output: [], usage: null },
      },
      {
        type: "response.output_item.added",
        output_index: 0,
        item: { ...item, status: "in_progress", content: [] },
      },
      {
        type: "response.output_text.delta",
        item_id: item.id,
        output_index: 0,
        content_index: 0,
        delta: "OK",
      },
      { type: "response.output_item.done", output_index: 0, item },
      { type: "response.completed", response: result },
    ]
    response.writeHead(200, { "Content-Type": "text/event-stream" })
    response.end(
      events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    const worker = await getServiceWorker(context)
    await stubLlmMetadataIndex(context)
    await forceExtensionLanguage(page, "en")
    await seedApiCredentialProfiles(worker, [
      createStoredApiCredentialProfile({
        id: "simulation",
        name: "Client simulation",
        apiType: "openai",
        baseUrl,
        apiKey: "synthetic-key",
        telemetryConfig: { mode: "disabled" },
      }),
    ])
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
    )
    await waitForExtensionRoot(page)
    await page.getByTestId(IDS.verifyButton).click()
    await expect(page.getByTestId(IDS.verifyModelId)).toContainText("gpt-test")
    const selector = page.getByRole("combobox", {
      name: "Client simulation",
      exact: true,
    })
    const probe = page.getByTestId(
      getApiCredentialProfileVerifyProbeTestId("text-generation"),
    )
    const run = probe.getByTestId(IDS.verifyProbeRunButton)
    await expect(selector).toContainText("Ordinary API")
    await probe
      .getByRole("button", { name: "Text generation", exact: true })
      .click()
    await run.click()
    const failure = page
      .getByRole("alert")
      .filter({ hasText: "Use a coding agent with tool calls" })
    await expect(failure).toBeVisible()
    await expect(failure.getByRole("button")).toHaveCount(0)
    const panel = page.getByRole("region", {
      name: /Retry this test with enhanced simulation/,
    })
    const choices = panel.getByRole("button")
    await expect(choices).toHaveCount(3)
    await expect(panel).toContainText("From OpenAI Responses")
    const codex = panel.getByRole("button", {
      name: "Codex CLI OpenAI Responses Retry",
    })
    await expect(codex).not.toContainText("→")
    await expect(choices.nth(1)).toContainText("→")
    await page.setViewportSize({ width: 390, height: 844 })
    await showVerificationTest(page, "Text generation")
    await expect(panel).toBeVisible()
    const client = await codex.getByText("Codex CLI").boundingBox()
    const protocol = await codex.getByText("OpenAI Responses").boundingBox()
    expect(protocol!.x).toBeCloseTo(client!.x, 0)
    expect(protocol!.y).toBeGreaterThanOrEqual(client!.y + client!.height)
    expect(captures).toHaveLength(1)
    await codex.click()
    await expect(page.getByText(/Original · Ordinary API/)).toBeVisible()
    await expect(
      page.getByText(/Use a coding agent with tool calls/),
    ).toBeVisible()
    const enhanced = page.getByRole("switch", {
      name: "Enhanced CLI simulation",
      exact: true,
    })
    const workspace = page.getByTestId("verification-workspace")
    await expect(workspace.getByText("OK", { exact: true })).toBeVisible()
    await expect(workspace).toContainText("Codex CLI · Enhanced")
    const original = page.getByRole("region", {
      name: /Original · Ordinary API/,
    })
    const code = original.getByText("HTTP 400", { exact: true })
    await expect(code).toBeVisible()
    expect(
      await code.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1)
    await page.setViewportSize({ width: 1440, height: 1000 })
    await expect(workspace).not.toHaveAttribute("data-layout", "stacked")
    await showVerificationSettings(page)
    await expect(selector).toContainText("Ordinary API")
    await page.getByRole("button", { name: /Expand test list/ }).click()
    await original
      .getByRole("button", { name: /Original · Ordinary API/ })
      .click()
    await expect(
      original.locator('[data-verification-field="output"]'),
    ).toContainText("This request did not use any quota.")
    expect(captures[1]).toMatchObject({
      headers: {
        "user-agent": "codex_cli_rs/0.164.0 (Windows 10.0; x86_64)",
        authorization: "Bearer synthetic-key",
      },
      body: {
        store: false,
        stream: true,
        tools: [{ name: "verify_tool", type: "function" }],
        tool_choice: "auto",
        include: ["reasoning.encrypted_content"],
      },
    })
    expect(captures[1]!.body.client_metadata).toMatchObject({
      session_id: captures[1]!.headers["session-id"],
    })
    const turn = JSON.parse(
      String(captures[1]!.headers["x-codex-turn-metadata"]),
    )
    expect(captures[1]!.body.client_metadata).toMatchObject({
      "x-codex-installation-id": turn.installation_id,
    })
    expect(captures[1]!.body.input).toEqual(
      expect.arrayContaining([expect.objectContaining({ role: "developer" })]),
    )
    await selector.click()
    await page.getByRole("option", { name: "Codex CLI", exact: true }).click()
    await expect(enhanced).toBeChecked()
    await selector.click()
    await page.getByRole("option", { name: "Claude Code", exact: true }).click()
    await expect(enhanced).toBeChecked()
    await enhanced.click()
    await expect(page.getByTestId("verification-config")).not.toContainText(
      "Changing clients turned off enhanced CLI simulation.",
    )
    await selector.click()
    await page.getByRole("option", { name: "Codex CLI", exact: true }).click()
    await expect(enhanced).not.toBeChecked()
    await enhanced.click()
    await selector.click()
    await page
      .getByRole("option", { name: "Ordinary API", exact: true })
      .click()
    await run.click()
    await expect(probe).toContainText("CLI client required")
    await expect(panel).toHaveCount(0)
    expect(captures[2]!.headers["user-agent"]).not.toContain("codex_cli_rs")
    expect(captures[2]!.body).not.toHaveProperty("client_metadata")
    expect(captures[2]!.body).not.toHaveProperty("tools")
    await selector.click()
    await page.getByRole("option", { name: "Claude Code", exact: true }).click()
    await expect(enhanced).toBeChecked()
    await run.click()
    await expect(probe).toContainText("Fail")
    await expect.poll(() => captures.length).toBe(5)
    expect(
      captures.slice(3).map(({ headers }) => ({
        apiKey: headers["x-api-key"],
        bearer: headers.authorization,
      })),
    ).toEqual([
      { apiKey: "synthetic-key", bearer: undefined },
      { apiKey: undefined, bearer: "Bearer synthetic-key" },
    ])
    for (const capture of captures.slice(3)) {
      expect(capture.body).toMatchObject({
        model: "gpt-test",
        tools: [{ name: "verify_tool" }],
        tool_choice: { type: "auto" },
      })
    }
    expect(captures[4]).toMatchObject({
      path: "/v1/messages?beta=true",
      headers: {
        "user-agent": "claude-cli/2.1.306 (external, cli)",
        "x-app": "cli",
        "x-stainless-package-version": "0.128.0",
      },
    })
    expect(
      (captures[4]!.body.system as Array<{ text: string }>)[0]!.text,
    ).toContain("x-anthropic-billing-header:")
    await selector.click()
    await page.getByRole("option", { name: "Gemini CLI", exact: true }).click()
    await expect(enhanced).toBeChecked()
    await enhanced.click()
    await expect(enhanced).not.toBeChecked()
    await run.click()
    await expect(probe).toContainText("Gemini request received")
    expect(captures.slice(5)).toMatchObject([
      {
        path: expect.stringContaining(
          "/v1beta/models/gpt-test:streamGenerateContent",
        ),
        body: {
          tools: [{ functionDeclarations: [{ name: "verify_tool" }] }],
          toolConfig: { functionCallingConfig: { mode: "AUTO" } },
        },
      },
    ])
    await page.getByTestId(IDS.verifyModelId).click()
    await page.locator("[cmdk-input]").fill("gemini-2.5-flash-lite")
    await page
      .getByRole("option")
      .filter({ hasText: "gemini-2.5-flash-lite" })
      .first()
      .click()
    const structured = page.getByTestId(
      getApiCredentialProfileVerifyProbeTestId("structured-output"),
    )
    await structured.getByTestId(IDS.verifyProbeRunButton).click()
    await expect(structured).toContainText("Pass")
    expect(captures.slice(6)).toMatchObject([
      {
        body: {
          generationConfig: {
            responseMimeType: "application/json",
            responseJsonSchema: { required: ["ok"] },
          },
        },
      },
    ])
    expect(captures[6]!.body).not.toHaveProperty("tools")
    const rules = await worker.evaluate(async () =>
      (globalThis as any).chrome.declarativeNetRequest.getSessionRules(),
    )
    expect(rules.some((rule: { id: number }) => rule.id === 3_000_000)).toBe(
      false,
    )
    const evidencePath = test
      .info()
      .outputPath("receiving-server-request-features.json")
    await fs.writeFile(evidencePath, JSON.stringify(captures, null, 2))
    await test.info().attach("receiving-server-request-features", {
      path: evidencePath,
      contentType: "application/json",
    })
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test("owned Sub2API rejects ordinary requests and admits simulated Claude requests", async ({
  context,
  page,
  extensionId,
}) => {
  test.skip(
    process.env.AAH_CLI_PROFILE_LIVE !== "1",
    "Requires the disposable owned Sub2API fixture",
  )
  const fixture = JSON.parse(
    await fs.readFile(
      new URL(
        `../.scratch/cli-request-simulation/artifacts/${process.env.AAH_CLI_PROFILE_EXPERIMENT ?? "live-sub2api"}/state.private.json`,
        import.meta.url,
      ),
      "utf8",
    ),
  )
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await seedApiCredentialProfiles(await getServiceWorker(context), [
    createStoredApiCredentialProfile({
      id: "live-cli",
      name: "Owned gateway client gate",
      apiType: "anthropic",
      baseUrl: fixture.baseUrl,
      apiKey: fixture.credentials.outerApiKey,
      telemetryConfig: { mode: "disabled" },
    }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
  )
  await waitForExtensionRoot(page)
  await page.getByTestId(IDS.verifyButton).click()
  const picker = page.getByTestId(IDS.verifyModelId)
  await picker.click()
  await page.locator("[cmdk-input]").fill(fixture.modelId)
  await page
    .getByRole("option")
    .filter({ hasText: fixture.modelId })
    .first()
    .click()
  const probe = page.getByTestId(
    getApiCredentialProfileVerifyProbeTestId("text-generation"),
  )
  const run = probe.getByTestId(IDS.verifyProbeRunButton)
  const ordinaryDispatched = page.waitForResponse(
    (response) =>
      response.url().includes("/messages") &&
      response.request().method() === "POST",
  )
  await run.click()
  const ordinaryResponse = await ordinaryDispatched
  const ordinaryStatus = ordinaryResponse.status()
  const ordinaryBody = await ordinaryResponse.text()
  const restriction = "only allows Claude Code clients"
  expect(ordinaryStatus).toBe(503)
  expect(ordinaryBody).toContain(restriction)
  await expect(probe).toContainText("Fail")
  await page
    .getByRole("combobox", { name: "Client simulation", exact: true })
    .click()
  await page.getByRole("option", { name: "Claude Code", exact: true }).click()
  await expect(
    page.getByRole("switch", { name: "Enhanced CLI simulation", exact: true }),
  ).toBeChecked()
  const dispatched = page.waitForResponse(
    (response) =>
      response.url().includes("/messages") &&
      response.request().method() === "POST",
  )
  await run.click()
  const response = await dispatched
  expect([200, 502]).toContain(response.status())
  const passedClientRestriction = [200, 502].includes(response.status())
  expect(passedClientRestriction).toBe(true)
  // Admission is the agreed live boundary. Stop here instead of waiting for
  // SDK retries against this fixture's unconfigured inference upstream.
  await run.click()
  await expect(run).not.toHaveText("Stop")
  const evidence = {
    ordinary: {
      status: ordinaryStatus,
      restrictionRejected: ordinaryBody.includes(restriction),
    },
    simulated: {
      status: response.status(),
      enhanced: true,
      passedClientRestriction,
    },
    inferenceSuccessRequired: false,
  }
  const evidencePath = test.info().outputPath("gateway-comparison.json")
  await fs.writeFile(evidencePath, JSON.stringify(evidence, null, 2))
  await test.info().attach("gateway-comparison", {
    path: evidencePath,
    contentType: "application/json",
  })
})
