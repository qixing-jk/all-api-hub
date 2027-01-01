import type { Page } from "@playwright/test"

import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { serveFingerprintBanks } from "~~/e2e/utils/verificationResultContract"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import {
  digits,
  mockBank,
} from "~~/tests/services/modelQuality/mockFingerprints"
import { createDeferred } from "~~/tests/test-utils/deferred"

export const SIMILAR_MODEL_SCENARIOS = {
  Account: "account",
  Web: "web",
  Profile: "profile",
  Single: "single",
  Offline: "offline",
} as const

const downloads = "https://raw.githubusercontent.com/**/HEAD/data/*"
export const PRIVATE_ROUTE = "private/GPT-5.4"

// A reused profile can satisfy a lookup from IndexedDB before our routes run.
export const similarModelTest = test.extend({ isolatedProfile: true })

/** Exercise the same explicit opt-in through all three extension hosts. */
export async function expectSimilarModels(
  page: Page,
  extensionDir: string,
  baseUrl: string,
  source: (typeof SIMILAR_MODEL_SCENARIOS)[keyof typeof SIMILAR_MODEL_SCENARIOS],
) {
  const context = page.context()
  const single = source === SIMILAR_MODEL_SCENARIOS.Single
  const offline = source === SIMILAR_MODEL_SCENARIOS.Offline
  const profile = source === SIMILAR_MODEL_SCENARIOS.Profile
  const english =
    source === SIMILAR_MODEL_SCENARIOS.Account ||
    source === SIMILAR_MODEL_SCENARIOS.Web
  const workspace = page.getByTestId("verification-workspace")
  const detail = workspace.locator("[data-verification-detail]:visible")
  const header = workspace.getByTestId("verification-active-test")
  const probe = detail.getByRole("button", {
    name: english
      ? "Probe similar models (3 requests, each may incur a charge)"
      : "探测相似模型（3 次请求，可能逐次计费）",
  })
  const capture = async (state: string) => {
    expect(
      await detail.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true)
    await captureVisualViews({
      page,
      extensionDir,
      ready: detail,
      captureTarget: detail,
      id: "similar-" + source + "-" + state,
      useConfiguredViews: false,
    })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  const { sent, restoreCoverage, stream } = await mockSimilarModelRequests(
    page,
    baseUrl,
    { single, offline },
  )
  await workspace
    .getByRole("button", {
      name: english ? "Model authenticity" : "模型真实性检测",
      exact: true,
    })
    .click()
  await expect(detail).toContainText(PRIVATE_ROUTE)
  await detail.getByTestId("probe-intro-run-button").click()
  await expect(detail).toContainText(
    english ? "No generation requests were sent" : "未发送生成请求",
  )
  expect(sent).toHaveLength(0)
  await capture("initial")
  if (profile) {
    const hint = detail.getByText(/点击后先复核/)
    const lines = await hint.evaluate((el) =>
      Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)),
    )
    expect(lines).toBeLessThanOrEqual(2)
  }
  const setDarkMobile = async (dark: boolean) => {
    await page.setViewportSize(
      dark ? { width: 390, height: 844 } : { width: 1280, height: 960 },
    )
    await page.evaluate(
      (on) => document.documentElement.classList.toggle("dark", on),
      dark,
    )
  }
  if (profile || single) {
    await setDarkMobile(true)
    await capture("mobile")
    await setDarkMobile(false)
  }

  if (offline) {
    await expect(detail.getByRole("alert")).toContainText("GitHub")
    await expect(probe).toHaveCount(0)
    await detail.getByRole("button", { name: "重新检测" }).click()
    await expect(detail.getByRole("alert")).toContainText("未发送生成请求")
    expect(sent).toHaveLength(0)
    await restoreCoverage()
    await detail.getByRole("button", { name: "重新检测" }).click()
    await expect(header).toContainText("可疑")
    expect(sent).toHaveLength(3)
    await capture("recovered")
    stream.replies = digits.broken
    await detail.getByRole("button", { name: "重新检测" }).click()
    await expect(detail.getByRole("alert")).toContainText("无法比对模型指纹")
    await detail.getByRole("button", { name: "查看详情" }).click()
    await expect(detail).toContainText("Dubias · 未收录")
    await expect(detail).toContainText("ModelTrace · 比对失败")
    await capture("scorers")
    expect(sent).toHaveLength(6)
    return
  }
  await expect(probe).toBeEnabled()
  await expect(detail.locator("time")).toHaveCount(single ? 1 : 2)
  if (single) await expect(detail).toContainText("无法交叉印证")
  const recheck = detail.getByRole("button", {
    name: english ? /Recheck coverage/ : /重新检查覆盖/,
  })
  const expectCovered = async (before: number) => {
    await expect(detail).toContainText("现已收录该模型")
    await expect(detail).toContainText("Dubias · 未收录")
    await expect(detail).toContainText("ModelTrace · 已收录")
    await expect(detail.locator("time")).toHaveCount(2)
    await expect(probe).toHaveCount(0)
    await expect(detail).toContainText("预计发送 3 次生成请求")
    const start = detail.getByRole("button", { name: "开始检测" })
    await expect(start).toBeEnabled()
    expect(sent).toHaveLength(before)
    await capture("covered")
    await start.click()
    await expect(header).toContainText("可疑")
    expect(sent).toHaveLength(before + 3)
    await capture("standard")
  }
  await recheck.click()
  await expect(probe).toBeEnabled()
  expect(sent).toHaveLength(0)
  const stopBatch = async () => {
    stream.hold = true
    const started = sent.length
    await probe.click()
    await expect(detail).toContainText("已完成 2/3")
    if (profile) await capture("running")
    await workspace.getByRole("button", { name: "停止", exact: true }).click()
    await expect(detail).toContainText("已发送的请求可能已计费")
    await capture("stopped")
    expect(sent).toHaveLength(started + 3)
    stream.hold = false
  }
  const batch = async () => {
    const before = sent.length
    await probe.click()
    await expect.poll(() => sent.length).toBe(before + 3)
    await expect(probe).toBeEnabled()
    for (const body of sent.slice(before))
      expect(body).toMatchObject({ model: PRIVATE_ROUTE, stream: true })
    await expect(header).not.toContainText(/可疑|已完成|Suspect|Complete/)
    await expect(detail).not.toContainText(/未发现明显偏差|No clear deviation/)
    expect(sent).toHaveLength(before + 3)
  }
  await batch()
  await expect(detail).toContainText(
    english
      ? "Both libraries point to gpt-5.4"
      : single
        ? "最相似的参考模型：gpt-5.4"
        : "两库均指向 gpt-5.4",
  )
  await expect(detail.locator("ol li")).toHaveCount(single ? 3 : 6)
  if (profile) {
    const [left, right] = await detail
      .locator("ol")
      .evaluateAll((lists) =>
        lists.map((list) => list.getBoundingClientRect().top),
      )
    expect(left).toBe(right)
    expect((await recheck.boundingBox())!.y).toBe(
      (await probe.boundingBox())!.y,
    )
  }
  await capture("agree")
  if (single) {
    await stopBatch()
    await expect(detail).toContainText("上次仅一个指纹库可用，无法交叉印证")
    await expect(detail.locator("ol, time")).toHaveCount(0)
    expect(sent).toHaveLength(6)
    // A later probe must follow the current banks, including a ModelTrace rejection.
    await page.clock.setFixedTime(new Date(Date.now() + 360000))
    await context.route(downloads, (r) =>
      r.request().url().endsWith(".bin")
        ? r.abort("failed")
        : r.fulfill({ body: Buffer.from(mockBank("modeltrace.json")) }),
    )
    stream.replies = digits.close
    await batch()
    await expect(detail).toContainText("辅助检测未能可靠识别候选")
    await expect(header).toContainText("无法判断")
    await capture("rejected")
    stream.replies = digits.match
    await page.clock.setFixedTime(new Date(Date.now() + 720000))
    const before = sent.length
    await context.route(downloads, (r) => r.abort("failed"))
    await recheck.click()
    await expect(detail.getByRole("alert")).toContainText("未发送生成请求")
    await expect(probe).toHaveCount(0)
    expect(sent).toHaveLength(before)
    await capture("lost")
    const gate = createDeferred<void>()
    await restoreCoverage(gate.promise)
    await recheck.click()
    try {
      await expect(detail).toContainText("正在检查指纹库收录情况")
      await expect(detail.getByRole("progressbar")).toHaveCount(0)
      await capture("checking")
    } finally {
      gate.resolve()
    }
    await expectCovered(before)
  }
  if (english) {
    await page.setViewportSize({ width: 390, height: 844 })
    await capture("mobile-agree")
  }
  if (!profile) return
  await setDarkMobile(true)
  await capture("mobile-agree")
  await page.evaluate(() => document.documentElement.classList.remove("dark"))
  await capture("light-mobile-agree")
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await detail.getByRole("button", { name: "响应 ID 与说明" }).click()
  await expect(detail).toContainText("已隐藏 ID 1 × 1 · 不同")
  await expect(detail).toContainText("× 1 · 一致")
  await expect(detail).toContainText("未返回 × 1")
  await expect(detail).not.toContainText("synthetic-key")
  await capture("ids")
  await setDarkMobile(false)
  for (const [state, samples, summary] of [
    ["group", digits.group, "gpt-6-astra / gpt-6.1-sol"],
    ["conflict", digits.conflict, "两种方法指向不同的模型"],
    ["close", digits.close, "候选过于接近"],
    ["invalid", digits.invalid, "变化规律不符"],
    ["partial", ["1", "2", "3"], "可用的回复不足"],
  ] as const) {
    stream.replies = [...samples]
    await batch()
    await expect(detail).toContainText(summary)
    await expect(header).toContainText(
      state === "group" ? "探索线索" : "无法判断",
    )
    await capture(state)
    if (state === "conflict") {
      await page.evaluate(() => document.documentElement.classList.add("dark"))
      await capture("dark-conflict")
      await page.evaluate(() =>
        document.documentElement.classList.remove("dark"),
      )
    }
  }
  stream.replies = digits.broken
  const beforeFailure = sent.length
  await probe.click()
  await expect(detail.getByRole("alert")).toContainText("无法比对模型指纹")
  await expect(probe).toHaveCount(0)
  expect(sent).toHaveLength(beforeFailure + 3)
  await capture("scorers")
  await expect(detail).toContainText("Dubias · 比对失败")
  await expect(detail).toContainText("ModelTrace · 比对失败")
  await expect(detail.locator("time")).toHaveCount(2)
  await recheck.click()
  await expect(probe).toBeEnabled()
  expect(sent).toHaveLength(beforeFailure + 3)
  stream.replies = digits.match
  await stopBatch()
  stream.fail = true
  await batch()
  await expect(detail.getByRole("alert")).toContainText("无法判断")
  await expect(detail).toContainText("HTTP 429")
  await capture("failure")
  await setDarkMobile(true)
  await capture("mobile-failure")
  await setDarkMobile(false)
  // The failed reply opens by default now; collapse it so the compact capture
  // is visible, then reopen to show the exchange.
  await detail.getByRole("button", { name: /请求 2/ }).click()
  await capture("failure-collapsed")
  await detail.getByRole("button", { name: /请求 2/ }).click()
  await expect(detail.locator("pre").last()).toContainText("Slow down")
  await detail.locator("pre").last().scrollIntoViewIfNeeded()
  await capture("failure-open")
  await detail.getByRole("button", { name: /请求 2/ }).click()
  await context.route(
    baseUrl + "/v1/chat/completions",
    (r) => {
      sent.push(r.request().postDataJSON())
      return r.fulfill({
        status: 500,
        json: { error: { message: "Upstream unavailable" } },
      })
    },
    { times: 3 },
  )
  stream.fail = false
  await batch()
  await expect(detail.getByRole("alert")).toContainText("模型服务异常")
  await expect(detail.locator("ol li")).toHaveCount(0)
  await capture("failed")
  await recheck.click()
  await expect(probe).toBeEnabled()
  await context.route(downloads, (r) => r.abort("failed"))
  await page.clock.setFixedTime(new Date(Date.now() + 360000))
  const before = sent.length
  await probe.click()
  await expect(detail.getByRole("alert")).toContainText("未发送生成请求")
  await expect(probe).toHaveCount(0)
  expect(sent).toHaveLength(before)
  await capture("lost")
  await restoreCoverage()
  await recheck.click()
  await expectCovered(before)
}

/** Control library refreshes and the three streamed answers independently. */
async function mockSimilarModelRequests(
  page: Page,
  baseUrl: string,
  { single, offline }: { single: boolean; offline: boolean },
) {
  const context = page.context()
  await serveFingerprintBanks(context)

  if (single || offline)
    await context.route(downloads, (r) =>
      offline || r.request().url().endsWith(".json")
        ? r.abort("failed")
        : r.fallback(),
    )
  const sent: unknown[] = []
  const restoreCoverage = (gate?: Promise<void>) =>
    context.route(downloads, async (r) => {
      if (gate) await gate
      return r.fulfill({
        body: Buffer.from(mockBank(r.request().url(), PRIVATE_ROUTE)),
      })
    })
  const stream = { replies: digits.match, fail: false, hold: false }
  await context.route(baseUrl + "/v1/chat/completions", (r) => {
    const index = sent.length % 3
    sent.push(r.request().postDataJSON())
    if (stream.hold && index === 2) return
    if (stream.fail && index === 1)
      return r.fulfill({
        status: 429,
        json: { error: { message: "Slow down" } },
      })
    const event = {
      model: ["synthetic-key-redacted", PRIVATE_ROUTE, undefined][index],
      choices: [
        {
          index: 0,
          delta: { content: stream.replies[index] },
          finish_reason: "stop",
        },
      ],
    }
    return r.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify(event) + "\n\ndata: [DONE]\n\n",
    })
  })
  return { sent, restoreCoverage, stream }
}
