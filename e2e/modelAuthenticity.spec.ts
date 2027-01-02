import http from "node:http"
import type { AddressInfo } from "node:net"
import type { Page, Route } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { API_CREDENTIAL_PROFILES_TEST_IDS as IDS } from "~/features/ApiCredentialProfiles/testIds"
import {
  VERIFICATION_RAIL_STATUS_VARIANTS as RAIL,
  type VerificationRailStatusVariant,
} from "~/features/Verification/api/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  seedApiCredentialProfiles,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { createRequestSlotAssigner } from "~~/e2e/utils/requestSlotAssigner"
import { serveFingerprintBanks } from "~~/e2e/utils/verificationResultContract"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { digits } from "~~/tests/services/modelQuality/mockFingerprints"

// Start with the fixture's language and empty banks, then exercise cache reuse on reload.
test.use({ isolatedProfile: true })

const DESKTOP = { width: 1440, height: 1000 }
const identityDetail = (page: Page) =>
  page.locator("[data-verification-detail]:visible")

/** Save the dialog and its active panel separately, including narrow layouts. */
async function captureIdentityPanel(
  page: Page,
  extensionDir: string,
  name: string,
) {
  const detail = identityDetail(page)
  const dialog = page.getByRole("dialog", {
    name: /^(API 测试|API Testing)$/,
  })
  await expect(dialog).toBeVisible()
  const capture = (target: typeof dialog, id: string) =>
    captureVisualViews({
      page,
      extensionDir,
      ready: target,
      captureTarget: target,
      id: "identity-" + id,
      useConfiguredViews: false,
    })
  await capture(dialog, name)
  if (name !== "workspace") {
    await expect(detail).toBeVisible()
    expect(
      await detail.evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
    ).toBe(true)
    await capture(detail, name + "-detail")
  }
}

test("model authenticity is opt-in and ties findings to observed signals", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  test.setTimeout(150_000)
  await stubLlmMetadataIndex(context)
  const bankReads = await serveFingerprintBanks(context)
  let modelTraceLoads = 0
  page.on("request", (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith("/chunks/modeltrace-")) modelTraceLoads++
  })
  let model = "gpt-5.4"
  let generations = 0
  let catalogs = 0
  let replies: readonly string[] = digits.match
  let responseIds = ["model-alias", "model-alias"]
  let holdAt = 0
  let status = 200
  let failureMessage = ""
  let partialFailure = false
  let failNext = 0
  const slots = createRequestSlotAssigner(3)
  const sentBodies: string[] = []
  const failedBodies: string[] = []

  const server = http.createServer((request, response) => {
    response.setHeader("Content-Type", "application/json")
    if (request.method === "GET") {
      catalogs++
      response.end(JSON.stringify({ data: model ? [{ id: model }] : [] }))
      return
    }
    const held = ++generations === holdAt
    const chunks: Buffer[] = []
    request.on("data", (chunk) => chunks.push(chunk))
    request.on("end", () => {
      const raw = Buffer.concat(chunks).toString()
      sentBodies.push(raw)
      // A retried sample reuses its original challenge, so its body maps back
      // to the same sample slot as the first dispatch.
      const slot = slots.getSlot(raw)
      if (held) return
      response.statusCode = status
      if (status !== 200 && (failNext > 0 || !partialFailure || slot === 1)) {
        if (failNext > 0) failNext -= 1
        failedBodies.push(raw)
        response.end(
          JSON.stringify({
            error: { message: failureMessage, code: status },
            request_id: "req-123",
            key_echo: "synthetic-key",
          }),
        )
        return
      }
      response.statusCode = 200
      const reply = replies[slot]
      response.setHeader("Content-Type", "text/event-stream")
      const event = {
        model: responseIds[slot],
        choices: [
          { index: 0, delta: { content: reply }, finish_reason: "stop" },
        ],
      }
      response.end("data: " + JSON.stringify(event) + "\n\ndata: [DONE]\n\n")
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  try {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize(DESKTOP)
    await forceExtensionLanguage(page, "zh-CN")
    await seedApiCredentialProfiles(await getServiceWorker(context), [
      createStoredApiCredentialProfile({
        id: "identity",
        name: "Model API",
        baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        apiKey: "synthetic-key",
        apiType: "openai-compatible",
        telemetryConfig: { mode: "disabled" },
      }),
    ])
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
    )
    await waitForExtensionRoot(page)
    await page.getByTestId(IDS.verifyButton).click()
    await expect(page.getByTestId(IDS.verifyModelId)).toContainText(model)
    const detail = identityDetail(page)
    const header = page.getByTestId("verification-active-test")
    const capture = (name: string) =>
      captureIdentityPanel(page, extensionDir, name)
    await capture("workspace")
    const showMobileDetails = async () => {
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(page.getByTestId("verification-workspace")).toHaveAttribute(
        "data-layout",
        "stacked",
      )
    }
    const item = page.getByRole("button", {
      name: "模型真实性检测",
      exact: true,
    })
    const checkRail = async (variant: VerificationRailStatusVariant) => {
      // Use automatic collapse so later mobile checks keep the default list preference.
      await showMobileDetails()
      await expect(
        item.getByTestId("verification-rail-status-" + variant),
      ).toBeVisible()
      await page.setViewportSize(DESKTOP)
      await expect(page.getByTestId("verification-workspace")).toHaveAttribute(
        "data-layout",
        "split",
      )
    }
    await expect(item).toBeVisible()
    await item.click()
    expect(generations).toBe(0)
    const check = page.getByRole("button", { name: "开始检测" })
    const retry = page.getByRole("button", { name: "重新检测" })
    const startFreshBatch = async () => {
      slots.startBatch()
      await retry.click()
    }
    const startFreshCheck = async () => {
      slots.startBatch()
      await check.click()
    }
    const details = detail.getByText("查看详情", { exact: true })
    await check.waitFor({ state: "visible" })
    await expect(detail).toContainText("3 次生成请求")
    await expect(detail).not.toContainText("声明核验")
    const initialCatalogs = catalogs
    await capture("ready")
    await expect(detail).not.toContainText("GitHub")
    expect(bankReads).toEqual([])
    expect(modelTraceLoads).toBe(0)
    await showMobileDetails()
    await capture("mobile-ready")
    await page.setViewportSize(DESKTOP)
    const downloads = "https://raw.githubusercontent.com/**/HEAD/data/*"
    await context.route(downloads, (route) => route.abort("failed"), {
      times: 2,
    })
    await startFreshCheck()
    await expect(detail.getByRole("alert")).toContainText("无法获取指纹库")
    await expect(detail.getByRole("alert")).toContainText("GitHub")
    await expect(detail.getByRole("alert")).toContainText("未发送生成请求")
    await expect(details).toHaveCount(0)
    expect(generations).toBe(0)
    const expectInlineRetry = async () => {
      const message = detail.locator("[data-verification-message]")
      const bounds = (await message.boundingBox())!
      const button = (await retry.boundingBox())!
      expect(button.y).toBeGreaterThanOrEqual(bounds.y + bounds.height)
      expect(button.y - bounds.y - bounds.height).toBeLessThan(48)
      await expect(detail).toContainText("才会发送 3 次生成请求")
    }
    await expectInlineRetry()
    await checkRail(RAIL.Danger)
    await capture("unavailable")
    holdAt = 3
    await startFreshBatch()
    await expect(detail).toContainText("已完成 2/3")
    await expect(detail.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "2",
    )
    await capture("running")
    await showMobileDetails()
    const stop = page.getByRole("button", { name: "停止", exact: true })
    await expect(stop).toBeVisible()
    await capture("mobile-running")
    await stop.click()
    await expect(detail).toContainText("已停止")
    await page.setViewportSize(DESKTOP)
    await checkRail(RAIL.Neutral)
    await capture("stopped")
    await startFreshBatch()
    await expect(detail.getByText("未发现明显偏差")).toBeVisible()
    await expect(detail.getByText("model-alias")).not.toBeVisible()
    await expect(header).toContainText("已完成")
    // A batch where every sample is usable reports its centered conclusion.
    await expect(
      detail.locator(
        '[data-verification-message][data-batch-state="complete"]',
      ),
    ).toContainText("已通过")
    await expect(
      detail.locator(
        '[data-verification-message][data-batch-state="complete"]',
      ),
    ).toContainText("可用回复 3 / 3")
    const trigger = detail.getByRole("button", { name: "查看详情" })
    await trigger.hover()
    const spacing = await trigger.evaluate((button) => {
      const body = button.closest('[data-slot="verification-result"]')!
      const { left, right } = button.getBoundingClientRect()
      const bounds = body.getBoundingClientRect()
      return {
        padding: getComputedStyle(button).paddingInline,
        fits: left >= bounds.left && right <= bounds.right,
      }
    })
    expect(spacing).toEqual({ padding: "8px", fits: true })
    await capture("pass")
    await details.click()
    await expect(detail.getByText("model-alias")).toBeVisible()
    await expect(detail).toContainText("× 2")
    await expect(detail).toContainText("未返回")
    await expect(
      detail.locator("code").filter({ hasText: "未返回" }),
    ).toHaveCount(0)
    await expect(detail.getByText("收起详情")).toBeVisible()
    await expect(detail).toContainText("指纹库日期")
    await expect(detail).toContainText("Dubias · 候选排名")
    await expect(detail).toContainText("ModelTrace · 候选排名")
    await capture("pass-details")
    await showMobileDetails()
    await capture("mobile")
    await detail.getByText("收起详情").click()
    await expect(details).toBeVisible()
    await page.setViewportSize(DESKTOP)
    expect(generations).toBe(6)
    expect(bankReads.sort()).toEqual(["dubias.bin", "modeltrace.json"])
    expect(modelTraceLoads).toBe(1)
    expect(catalogs).toBe(initialCatalogs)
    for (const [fixture, summary, name] of [
      [digits.conflict, "两种方法指向不同的模型", "conflict"],
      [digits.close, "候选过于接近", "close"],
      [["1", "2", "3"], "可用的回复不足", "partial"],
      [digits.invalid, "变化规律不符", "invalid"],
    ] as const) {
      responseIds = name === "partial" ? [] : ["model-alias", "model-alias"]
      replies = fixture
      const before = generations
      await startFreshBatch()
      await expect(detail).toContainText(summary)
      // A non-numeric reply is unusable, so a 0/3 batch needs a retry instead
      // of an inconclusive verdict in the header.
      await expect(header).toContainText(
        name === "partial" ? "需重试" : "无法判断",
      )
      await expect(detail.getByText("model-alias")).not.toBeVisible()
      // A full batch stays complete even when the verdict is inconclusive;
      // unusable replies are the ones that need a retry.
      const batch = detail.locator("[data-verification-message]")
      await expect(batch).toHaveAttribute(
        "data-batch-state",
        name === "partial" ? "retry" : "complete",
      )
      await expect(batch).toContainText(
        name === "partial" ? "可用回复 0 / 3" : "可用回复 3 / 3",
      )
      await capture(name)
      if (name === "partial") {
        // No usable reply means the batch needs a retry, shown as danger.
        await checkRail(RAIL.Danger)
        await details.click()
        await expect(detail).toContainText("未返回 × 3")
        await capture("partial-ids")
        await detail.getByText("收起详情").click()
      }
      expect(generations).toBe(before + 3)
    }
    for (const [code, reason, name, message] of [
      [401, "鉴权失败", "auth", "Invalid API key for this project"],
      [
        429,
        "请求过于频繁",
        "limit",
        "Rate limit exceeded. Retry in 30 seconds.",
      ],
      [500, "模型服务异常", "server", "No healthy upstream for gpt-5.4"],
      [0, "无法连接到模型服务", "network", "Failed to fetch"],
    ] as const) {
      // Chromium can retry a socket closed by the server. Count browser dispatches here.
      if (!code)
        await context.route("**/v1/chat/completions", async (route) => {
          generations++
          await route.abort("failed")
        })
      failureMessage = message
      status = code
      const before = generations
      await startFreshBatch()
      await expect.poll(() => generations).toBe(before + 3)
      await expect(retry).toBeEnabled()
      await expect(detail.getByRole("alert")).toContainText(reason)
      await expect(header).toContainText("需重试")
      await expect(header).not.toContainText("无法判断")
      await expect(details).toHaveCount(0)
      const request = (number: number) =>
        detail.getByRole("region", { name: "请求 " + number, exact: true })
      for (const number of [1, 2, 3]) {
        const row = request(number)
        await expect(row).toBeVisible()
        await expect(row).toContainText(message)
        if (code) await expect(row).toContainText("HTTP " + code)
        else await expect(row).not.toContainText("HTTP")
        // Unusual replies open by default; the raw exchange is already visible.
        await expect(row.getByRole("button", { expanded: true })).toBeVisible()
      }
      const toggle = request(1).getByRole("button", { name: /请求 1/ })
      await capture(name)
      if (!code) {
        await showMobileDetails()
        await capture("mobile-network")
        await page.setViewportSize(DESKTOP)
      }
      // Collapse the default-open row, then reopen it for its raw exchange.
      await toggle.click()
      await expect(request(1).locator("pre")).toHaveCount(0)
      await toggle.click()
      const input = request(1).locator("pre").first()
      const output = request(1).locator("pre").last()
      await expect(input).toContainText("/v1/chat/completions")
      await expect(input).toContainText('"method": "POST"')
      await expect(input).toContainText('"stream": true')
      await expect(output).toContainText(message)
      if (code) {
        await expect(output).toContainText("req-123")
        await expect(output).toContainText('"key_echo": "synthetic-key"')
        await expect(output).toContainText('"status": ' + code)
      } else {
        await expect(output).not.toContainText('"status"')
      }
      await expect(input).not.toContainText("synthetic-key")
      await capture(name + "-details")
      await output.scrollIntoViewIfNeeded()
      await capture(name + "-reply")
      if (!code) {
        await showMobileDetails()
        await capture("mobile-network-details")
        await output.scrollIntoViewIfNeeded()
        await capture("mobile-network-reply")
        await page.setViewportSize(DESKTOP)
      }
      await toggle.click()
      await expect(request(2).locator("pre").last()).toContainText(message)
      await request(2).getByRole("button", { expanded: true }).click()
      await request(3).getByRole("button", { expanded: true }).click()
      await expect(detail.locator("pre")).toHaveCount(0)
      expect(generations).toBe(before + 3)
    }
    await context.unroute("**/v1/chat/completions")
    partialFailure = true
    status = 429
    failureMessage = "Retry in 30 seconds."
    replies = digits.match
    const beforeMixed = generations
    const failedBeforeMixed = failedBodies.length
    await startFreshBatch()
    await expect(detail.getByText("HTTP 200", { exact: true })).toHaveCount(2)
    await expect(detail.getByText("HTTP 429", { exact: true })).toBeVisible()
    await expect(details).toBeVisible()
    const mixed = detail.locator("[data-verification-message]")
    await expect(mixed).toHaveAttribute("data-batch-state", "partial")
    // The usable model result is primary; the batch status and count are secondary.
    await expect(mixed).toContainText("两库均指向 gpt-5.4")
    await expect(mixed).toContainText("部分完成 · 可用回复 2 / 3")
    // Completion copy states that only the failed replies are requested again.
    await expect(mixed).toContainText("补齐结果只重发未成功的回复")
    const mixedRetry = mixed.getByRole("button", {
      name: "补齐结果",
      exact: true,
    })
    await expect(mixedRetry).toBeVisible()
    await expect(mixed).not.toContainText("会重新发送")
    // The 429 reply is classified as a transfer failure and opens by default.
    const requestRows = detail.getByRole("region", { name: /^请求 \d+$/ })
    const failedRow = requestRows.filter({ hasText: "HTTP 429" })
    const usableRows = requestRows.filter({ hasText: "HTTP 200" })
    await expect(failedRow).toHaveCount(1)
    await expect(usableRows).toHaveCount(2)
    expect(
      await failedRow.locator('button[aria-expanded="true"]').count(),
    ).toBe(1)
    await expect(failedRow).toContainText("传输失败")
    const usableRowsBefore = await usableRows.allTextContents()
    await capture("partial-failure")
    await showMobileDetails()
    await expect(mixed).toContainText("两库均指向 gpt-5.4")
    await capture("mobile-partial-failure")
    expect(
      await detail.evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
    ).toBe(true)
    await page.setViewportSize(DESKTOP)
    expect(generations).toBe(beforeMixed + 3)
    expect(failedBodies).toHaveLength(failedBeforeMixed + 1)
    const failedBody = failedBodies.at(-1)
    // Completing the result resends only the failed reply. When that retry
    // still fails, the two usable replies stay in place instead of clearing.
    failNext = 1
    await mixedRetry.click()
    await expect.poll(() => generations).toBe(beforeMixed + 4)
    await expect(mixed).toHaveAttribute("data-batch-state", "partial")
    await expect(mixed).toContainText("两库均指向 gpt-5.4")
    await expect(mixed).toContainText("部分完成 · 可用回复 2 / 3")
    expect(await usableRows.allTextContents()).toEqual(usableRowsBefore)
    expect(sentBodies.at(-1)).toBe(failedBody)
    expect(generations).toBe(beforeMixed + 4)
    await capture("partial-retry-failed")
    // The row retry also sends only its own reply and keeps the usable rows.
    const rowRetry = failedRow.getByRole("button", {
      name: "重试",
      exact: true,
    })
    await expect(rowRetry).toBeVisible()
    await expect(failedRow).not.toContainText("会重新发送")
    await rowRetry.click()
    await expect.poll(() => generations).toBe(beforeMixed + 5)
    await expect(mixed).toHaveAttribute("data-batch-state", "partial")
    await expect(mixed).toContainText("部分完成 · 可用回复 2 / 3")
    expect(await usableRows.allTextContents()).toEqual(usableRowsBefore)
    expect(sentBodies.at(-1)).toBe(failedBody)
    expect(generations).toBe(beforeMixed + 5)
    // Once the provider answers, the retried reply merges with the kept ones.
    partialFailure = false
    status = 200
    failNext = 0
    await mixedRetry.click()
    await expect.poll(() => generations).toBe(beforeMixed + 6)
    await expect(mixed).toHaveAttribute("data-batch-state", "complete")
    await expect(mixed).toContainText("已通过")
    await expect(mixed).toContainText("可用回复 3 / 3")
    await expect(detail.getByText("未发现明显偏差")).toBeVisible()
    await expect(requestRows).toHaveCount(0)
    expect(sentBodies.at(-1)).toBe(failedBody)
    expect(generations).toBe(beforeMixed + 6)
    await capture("partial-completed")
    partialFailure = false
    status = 200
    const reopen = async (id: string) => {
      model = id
      await page.reload()
      await waitForExtensionRoot(page)
      await page.getByTestId(IDS.verifyButton).click()
      if (id)
        await expect(page.getByTestId(IDS.verifyModelId)).toContainText(id)
      await item.click()
    }
    await reopen("")
    await expect(check).toBeDisabled()
    await capture("blocked")
    await reopen("unknown-private-model")
    bankReads.length = 0
    const before = generations
    await startFreshCheck()
    await expect(detail).toContainText("未发送生成请求")
    await expect(header).toContainText("未收录")
    await expect(detail).not.toContainText("预计发送")
    await expect(details).toHaveCount(0)
    expect(bankReads).toEqual([])
    expect(generations).toBe(before)
    await expect(
      detail.getByRole("button", { name: "重新检查覆盖（0 请求）" }),
    ).toBeVisible()
    await checkRail(RAIL.Neutral)
    await capture("unsupported")
    // Both snapshots survive page reload. A failed refresh must not evict either.
    let failures = 0
    await context.route(downloads, (route) => {
      failures++
      return route.abort("failed")
    })
    await reopen("gpt-5.5")
    replies = digits.match
    await startFreshCheck()
    await expect(detail).toContainText("更接近 gpt-5.4")
    await expect(header).toContainText("可疑")
    expect(failures).toBe(0)
    await checkRail(RAIL.Warning)
    await capture("suspect")
    await details.click()
    await expect(detail.getByText(/检测不能证明模型身份/)).toHaveCount(1)
    await capture("suspect-details")
    await reopen("gpt-5.4")
    await page.clock.setFixedTime(new Date(Date.now() + 25 * 3_600_000))
    replies = digits.group
    responseIds = ["synthetic-key-a", "synthetic-key-b"]
    await startFreshCheck()
    await expect(detail).toContainText("更接近 gpt-6-astra / gpt-6.1-sol")
    await expect(header).toContainText("可疑")
    await details.click()
    await expect(detail).toContainText("已隐藏 ID 1 × 1 · 不同")
    await expect(detail).toContainText("已隐藏 ID 2 × 1 · 不同")
    await expect(detail).toContainText("未返回 × 1")
    await expect(detail).not.toContainText("synthetic-key")
    expect(failures).toBe(2)
    await capture("shared-group-hidden-ids")
    await showMobileDetails()
    await capture("shared-group-mobile")
    await page.setViewportSize(DESKTOP)
    responseIds = ["model-alias", "model-alias"]
    await page.clock.setFixedTime(new Date())
    await reopen("gpt-6.1-sol")
    await startFreshCheck()
    await expect(detail).toContainText("归为一组")
    await expect(detail).not.toContainText("Dubias")
    await capture("group")
    model = "gpt-6.3-astra"
    bankReads.length = 0
    modelTraceLoads = 0
    replies = digits.conflict
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" })
    await page.reload()
    await waitForExtensionRoot(page)
    await page.getByTestId(IDS.verifyButton).click()
    await page.evaluate(() => document.documentElement.classList.add("dark"))
    await expect(page.getByTestId(IDS.verifyModelId)).toContainText(model)
    await page
      .getByRole("button", { name: "Model authenticity", exact: true })
      .click()
    await detail.getByTestId("probe-intro-run-button").click()
    await expect(detail.getByText("No clear deviation found")).toBeVisible()
    expect(bankReads).toEqual([])
    expect(modelTraceLoads).toBe(0)
    await capture("dark-collapsed")
    await detail.getByText("View details").click()
    await expect(detail.getByText("Hide details")).toBeVisible()
    await expect(detail).toContainText("Not covered")
    await capture("dark-en")
    await showMobileDetails()
    await capture("mobile-dark-en")
    await page.setViewportSize(DESKTOP)
    status = 500
    failureMessage = "No healthy upstream for gpt-6.3-astra"
    const previous = generations
    await page.getByRole("button", { name: "Check again" }).click()
    const firstRequest = detail.getByRole("region", { name: "Request 1" })
    await expect(firstRequest).toContainText(failureMessage)
    // Failed replies open by default; collapse them so the capture shows the
    // compact summaries, then reopen request 1 for the exchange.
    for (const number of [1, 2, 3]) {
      const row = detail.getByRole("region", { name: "Request " + number })
      await row.getByRole("button", { expanded: true }).click()
    }
    await capture("dark-en-server")
    await firstRequest.getByRole("button", { expanded: false }).click()
    // Exercise clipboard feedback without changing the system clipboard.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text: string) => {
            if (!text.includes("req-123")) throw new Error("Permission denied")
            document.documentElement.dataset.copiedOutput = text
          },
        },
      })
    })
    await firstRequest.getByRole("button", { name: "Copy input" }).click()
    await expect(detail.getByText("Copy failed")).toBeVisible()
    await capture("dark-en-copy-denied")
    await firstRequest.getByRole("button", { name: "Copy output" }).click()
    await expect(detail.getByText("Copied", { exact: true })).toBeVisible()
    await detail.locator("pre").last().scrollIntoViewIfNeeded()
    const copied = await page.evaluate(
      () => document.documentElement.dataset.copiedOutput,
    )
    expect(copied).toEqual(
      await firstRequest.locator("pre").last().textContent(),
    )
    expect(JSON.parse(copied!).body.key_echo).toBe("synthetic-key")
    await capture("dark-en-copied")
    expect(generations).toBe(previous + 3)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test("keeps partial similarity rankings when bank refresh fails and fills only the failed sample on recovery", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  test.setTimeout(150_000)
  await stubLlmMetadataIndex(context)
  await serveFingerprintBanks(context)
  const customModel = "ghost-model-nonexistent"
  const catalog = ["gpt-5.4", "gpt-5.5"]
  const sent: { model?: string; stream?: boolean; messages?: unknown }[] = []
  let generations = 0
  let catalogs = 0
  const server = http.createServer((request, response) => {
    if (request.method === "GET") {
      catalogs++
      response.setHeader("Content-Type", "application/json")
      response.end(JSON.stringify({ data: catalog.map((id) => ({ id })) }))
      return
    }
    let body = ""
    request.on("data", (chunk) => (body += chunk))
    request.on("end", () => {
      sent.push(
        JSON.parse(body) as {
          model?: string
          stream?: boolean
          messages?: unknown
        },
      )
      const attempt = generations++
      if (attempt === 1) {
        response.writeHead(429, { "Content-Type": "application/json" })
        response.end(JSON.stringify({ error: { message: "Slow down" } }))
        return
      }
      const index = attempt === 3 ? 1 : attempt
      response.setHeader("Content-Type", "text/event-stream")
      const event = {
        model: "synthetic-key-alias",
        choices: [
          {
            index: 0,
            delta: { content: digits.match[index] },
            finish_reason: "stop",
          },
        ],
      }
      response.end("data: " + JSON.stringify(event) + "\n\ndata: [DONE]\n\n")
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  try {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize(DESKTOP)
    await forceExtensionLanguage(page, "zh-CN")
    await seedApiCredentialProfiles(await getServiceWorker(context), [
      createStoredApiCredentialProfile({
        id: "identity-unlisted",
        name: "Model API",
        baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        apiKey: "synthetic-key",
        apiType: "openai-compatible",
        telemetryConfig: { mode: "disabled" },
      }),
    ])
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
    )
    await waitForExtensionRoot(page)
    await page.getByTestId(IDS.verifyButton).click()
    const picker = page.getByTestId(IDS.verifyModelId)
    await expect(picker).toBeVisible()
    // Type a model ID that neither fingerprint library contains.
    await picker.click()
    await page.locator("[cmdk-input]").fill(customModel)
    await page
      .getByRole("option", { name: `使用“${customModel}”`, exact: true })
      .click()
    await expect(picker).toContainText(customModel)
    const detail = identityDetail(page)
    const header = page.getByTestId("verification-active-test")
    const capture = (name: string) =>
      captureIdentityPanel(page, extensionDir, name)
    await page
      .getByRole("button", { name: "模型真实性检测", exact: true })
      .click()
    await expect(detail).toBeVisible()
    await detail.getByTestId("probe-intro-run-button").click()
    await expect(detail).toContainText("未发送生成请求")
    await expect(header).toContainText("未收录")
    await expect(detail).not.toContainText("预计发送")
    expect(generations).toBe(0)
    await capture("unlisted")
    // Recheck coverage without sending generation requests; it stays unlisted.
    await detail.getByRole("button", { name: "重新检查覆盖（0 请求）" }).click()
    await expect(detail).toContainText("未发送生成请求")
    await expect(header).toContainText("未收录")
    expect(generations).toBe(0)
    // Opt into exploration. One failure leaves the usable ranking and row evidence.
    await detail
      .getByRole("button", { name: "探测相似模型（3 次请求，可能逐次计费）" })
      .click()
    await expect.poll(() => generations).toBe(3)
    await expect(header).toContainText("探索线索")
    await expect(detail).toContainText("两库均指向 gpt-5.4")
    const requestRows = detail.getByRole("region", { name: /^请求 [123]$/ })
    const failed = requestRows.filter({ hasText: "HTTP 429" })
    const retryRow = failed.getByRole("button", { name: "重试", exact: true })
    await expect(failed).toContainText("HTTP 429")
    await expect(failed).toContainText("传输失败")
    await capture("unlisted-explore-partial")
    await page.setViewportSize({ width: 390, height: 844 })
    await capture("unlisted-explore-partial-mobile")
    await page.setViewportSize(DESKTOP)

    const rankings = detail.locator("ol li")
    await expect(rankings).toHaveCount(6)
    const previousRankings = await rankings.allTextContents()
    const previousRows = await requestRows.allTextContents()
    const downloads = "https://raw.githubusercontent.com/**/HEAD/data/*"
    const failedDownloads: string[] = []
    const failDownload = (route: Route) => {
      const path = new URL(route.request().url()).pathname
      failedDownloads.push(path.slice(path.lastIndexOf("/") + 1))
      return route.abort("failed")
    }
    await context.route(downloads, failDownload)
    // Advance past the recheck interval for models absent from both banks.
    await page.clock.setFixedTime(new Date(Date.now() + 6 * 60_000))
    await retryRow.click()
    await expect
      .poll(() => [...failedDownloads].sort())
      .toEqual(["shared_detector.bin", "unified_bank.json"])
    await expect(detail.getByRole("progressbar")).toHaveCount(0)
    await expect(rankings).toHaveText(previousRankings)
    await expect(detail).toContainText("可用回复 2 / 3")
    await expect(detail).toContainText("两库均指向 gpt-5.4")
    await expect(requestRows).toHaveText(previousRows)
    const retryFailed = detail.getByText(
      "本次重试失败，仍显示上一次的结果。你可以再试一次。",
    )
    await expect(retryFailed).toBeVisible()
    expect(generations).toBe(3)
    await capture("unlisted-explore-refresh-failed")
    await context.unroute(downloads, failDownload)

    await retryRow.click()
    await expect.poll(() => generations).toBe(4)
    await expect(requestRows).toHaveCount(0)
    await expect(header).toContainText("探索线索")
    await expect(detail).toContainText("两库均指向 gpt-5.4")
    await expect(detail).toContainText("Dubias · 候选排名")
    await expect(detail).toContainText("ModelTrace · 候选排名")
    await expect(detail.locator("ol li")).toHaveCount(6)
    await expect(retryFailed).toHaveCount(0)
    await detail.getByRole("button", { name: "响应 ID 与说明" }).click()
    await expect(detail).toContainText("已隐藏 ID 1 × 3 · 不同")
    await expect(detail).not.toContainText("已隐藏 ID 2")
    await expect(detail).not.toContainText("synthetic-key-alias")
    expect(sent).toHaveLength(4)
    expect(sent[3]?.messages).toEqual(sent[1]?.messages)
    for (const body of sent) {
      expect(body.model).toBe(customModel)
      expect(body.stream).toBe(true)
    }
    await capture("unlisted-explore")
    expect(catalogs).toBeGreaterThan(0)
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
