import { http, HttpResponse } from "msw"
import { describe, expect, it, onTestFinished, vi } from "vitest"

import {
  API_TYPES,
  API_VERIFICATION_REQUEST_PROFILES,
} from "~/services/verification/aiApiVerification/types"
import {
  IDENTITY_COMPLETION_ERRORS as COMPLETION,
  IDENTITY_MODES as MODE,
} from "~/services/verification/modelQuality/identityConstants"
import { createIdentityDiagnostics } from "~/services/verification/modelQuality/identityDiagnostics"
import { runIdentityProbe } from "~/services/verification/modelQuality/identityProbe"
import type { IdentityRetry } from "~/services/verification/modelQuality/modelAuthenticity"
import { server } from "~~/tests/msw/server"
import { createDeferred } from "~~/tests/test-utils/deferred"

import { serveFingerprintDownloads } from "./fingerprintFixtures"
import { digits, mockBank } from "./mockFingerprints"

vi.mock("~~/vendor/model-fingerprints", () => import("./mockScorers"))

/** Isolate cold-start and failure scenarios from the shared, warm scoring fixtures. */
async function coldProbe() {
  vi.resetModules()
  return (await import("~/services/verification/modelQuality/identityProbe"))
    .runIdentityProbe
}

const target = {
  baseUrl: "https://identity.example.invalid",
  apiType: API_TYPES.OPENAI_COMPATIBLE,
  apiKey: "sk-test-key",
  requestHeaders: { "x-route": "private-route" },
  modelId: "gpt-5.4",
} as const
const route = target.baseUrl + "/v1/chat/completions"
function completion(model?: string, text = "OK") {
  return HttpResponse.json({
    model,
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: text },
        finish_reason: "stop",
      },
    ],
  })
}
describe("Model authenticity screening", () => {
  it("keeps the OpenCode profile off a different gateway's Responses requests", async ({
    onTestFinished,
  }) => {
    serveFingerprintDownloads()
    vi.stubEnv("BROWSER", "firefox")
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    const headers: Headers[] = []
    server.use(
      http.post(target.baseUrl + "/v1/responses", ({ request }) => {
        headers.push(request.headers)
        return completion(target.modelId, digits.match[headers.length - 1])
      }),
    )

    await runIdentityProbe({
      ...target,
      apiType: API_TYPES.OPENAI,
      requestProfile: API_VERIFICATION_REQUEST_PROFILES.OpenCode,
    })

    expect(headers).toHaveLength(3)
    for (const observed of headers) {
      expect(observed.get("authorization")).toBe("Bearer sk-test-key")
      expect(observed.get("x-route")).toBe("private-route")
      expect(observed.has("x-opencode-session")).toBe(false)
      expect(observed.get("user-agent") ?? "").not.toContain(
        "OpenCode-compatible",
      )
    }
  })

  it("uses one batch for both scorers, comparing the wire IDs only as evidence", async ({
    onTestFinished,
  }) => {
    serveFingerprintDownloads()
    vi.stubEnv("BROWSER", "firefox")
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    const bodies: Record<string, unknown>[] = []
    const headers: Headers[] = []
    server.use(
      http.post(route, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        const i = bodies.length
        bodies.push(body)
        headers.push(request.headers)
        return completion(i === 2 ? undefined : "alias", digits.match[i])
      }),
    )
    const progress = vi.fn()
    const report = await runIdentityProbe(
      { ...target, requestProfile: API_VERIFICATION_REQUEST_PROFILES.Codex },
      progress,
    )
    expect(bodies).toHaveLength(3)
    expect(
      headers.every(
        (h) =>
          h.get("x-route") === "private-route" &&
          h.get("originator") === "codex_cli_rs",
      ),
    ).toBe(true)
    expect(
      bodies.every(
        (b) =>
          b.model === target.modelId && b.stream === true && !b.temperature,
      ),
    ).toBe(true)
    expect(
      new Set(
        bodies.map(
          (b) =>
            JSON.stringify(b.messages).match(
              /\b(29[2-9]|3[0-2]\d|33[0-2])\b/,
            )?.[0],
        ),
      ).size,
    ).toBe(3)
    expect(progress.mock.calls.map((c) => c[0])).toEqual([1, 2, 3])
    expect(report).toMatchObject({
      verdict: "pass",
      valid: 3,
      ids: [
        { model: "alias", count: 2, match: false },
        { count: 1, match: false },
      ],
      dubias: { candidate: "gpt-5.4" },
      modelTrace: { candidate: "gpt-5.4" },
    })
    expect(JSON.stringify(report)).not.toContain(digits.match[0]!)
    expect(report.requests).toBeUndefined()
  })
})

function batch(replies: string[], model: string = target.modelId) {
  let i = 0
  server.use(http.post(route, () => completion(model, replies[i++])))
}

it("loads both banks and completes a cancellable check without AbortSignal.any", async ({
  onTestFinished,
}) => {
  const runCold = await coldProbe()
  const reads = serveFingerprintDownloads()
  batch(digits.match)
  const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, "any")!
  Reflect.deleteProperty(AbortSignal, "any")
  onTestFinished(() => {
    Object.defineProperty(AbortSignal, "any", descriptor)
  })

  const report = await runCold({
    ...target,
    abortSignal: new AbortController().signal,
  })
  expect(reads.sort()).toEqual(["dubias.bin", "modeltrace.json"])
  expect(report).toMatchObject({ verdict: "pass", valid: 3 })
})

it("downloads once and reuses banks across models but scores each new set of replies", async () => {
  const runCold = await coldProbe()
  const reads = serveFingerprintDownloads()
  batch([...digits.match, ...digits.close])
  expect(await runCold(target)).toMatchObject({ verdict: "pass" })
  expect(await runCold({ ...target, modelId: "gpt-5.5" })).toMatchObject({
    reason: "close",
    valid: 3,
  })
  expect(reads.sort()).toEqual(["dubias.bin", "modeltrace.json"])
})

it("checks both banks on first use even when only one covers the selected model", async () => {
  const runCold = await coldProbe()
  const reads = serveFingerprintDownloads()
  batch([...digits.conflict, ...digits.match])
  const first = await runCold({ ...target, modelId: "gpt-6.3-astra" })
  expect(first).toMatchObject({
    verdict: "pass",
    modelTrace: { status: "unsupported" },
  })
  expect(reads.sort()).toEqual(["dubias.bin", "modeltrace.json"])
  expect(await runCold(target)).toMatchObject({
    verdict: "pass",
    modelTrace: { status: "ranked" },
  })
  expect(reads).toHaveLength(2)
})

it("uses new ModelTrace coverage on the first run even when Dubias already covers the model", async () => {
  const runCold = await coldProbe()
  const modelId = "gpt-6.3-astra"
  server.use(
    http.get("https://raw.githubusercontent.com/*", ({ request }) =>
      HttpResponse.arrayBuffer(mockBank(request.url, modelId)),
    ),
  )
  batch(digits.conflict, modelId)
  expect(await runCold({ ...target, modelId })).toMatchObject({
    verdict: "unknown",
    reason: "conflict",
    dubias: { candidate: modelId },
    modelTrace: { candidate: "gpt-5.4" },
  })
})

it("expires the banks after five idle minutes and keeps active reads warm", async ({
  onTestFinished,
}) => {
  const runCold = await coldProbe()
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const reads = serveFingerprintDownloads()
  server.use(http.post(route, () => completion()))
  await runCold(target)
  vi.advanceTimersByTime(4 * 60_000)
  await runCold(target)
  vi.advanceTimersByTime(2 * 60_000)
  await runCold(target)
  expect(reads).toHaveLength(2)
  vi.advanceTimersByTime(5 * 60_000)
  await runCold(target)
  expect(reads).toHaveLength(4)
})

it("refreshes after 24 hours even for an active bank and keeps valid data on a bad update", async ({
  onTestFinished,
}) => {
  const runCold = await coldProbe()
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const reads = serveFingerprintDownloads()
  batch([...digits.match, ...digits.match, ...digits.match, ...digits.match])
  expect(await runCold(target)).toMatchObject({ verdict: "pass" })
  vi.setSystemTime(Date.now() + 23 * 3_600_000)
  expect(await runCold(target)).toMatchObject({ verdict: "pass" })
  expect(reads).toHaveLength(2)
  vi.setSystemTime(Date.now() + 3_600_000)
  let attempts = 0
  server.use(
    http.get("https://raw.githubusercontent.com/*", ({ request }) => {
      attempts++
      return request.url.endsWith(".bin")
        ? HttpResponse.error()
        : HttpResponse.json({ schema: "unknown" })
    }),
  )
  expect(await runCold(target)).toMatchObject({
    verdict: "pass",
    dubias: { status: "ranked" },
    modelTrace: { status: "ranked" },
  })
  expect(attempts).toBe(2)
  server.resetHandlers()
  const retries = serveFingerprintDownloads()
  batch(digits.match)
  expect(await runCold(target)).toMatchObject({ verdict: "pass" })
  expect(retries).toHaveLength(2)
})

it("checks again for new coverage without repeatedly downloading both banks on a miss", async ({
  onTestFinished,
}) => {
  const runCold = await coldProbe()
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const reads = serveFingerprintDownloads()
  const next = { ...target, modelId: "gpt-9.9" }
  expect(await runCold(next)).toMatchObject({ reason: "unsupported", valid: 0 })
  expect(await runCold(next)).toMatchObject({ reason: "unsupported", valid: 0 })
  expect(reads).toHaveLength(2)
  vi.setSystemTime(Date.now() + 5 * 60_000)
  server.use(
    http.get("https://raw.githubusercontent.com/*/unified_bank.json", () =>
      HttpResponse.arrayBuffer(mockBank("modeltrace.json", next.modelId)),
    ),
  )
  batch([...digits.match, ...digits.match])
  expect(await runCold(next)).toMatchObject({
    valid: 3,
    modelTrace: { status: "ranked" },
  })
  // Once either source covers the new model, the other bank also gets the full 24 hours.
  const downloads = reads.length
  vi.setSystemTime(Date.now() + 6 * 60_000)
  expect(await runCold(next)).toMatchObject({ valid: 3 })
  expect(reads).toHaveLength(downloads)
})

it("shares pending reads without letting a stopped run cancel another run", async () => {
  const runCold = await coldProbe()
  const reads = serveFingerprintDownloads()
  const started = createDeferred<void>()
  const release = createDeferred<void>()
  let attempts = 0
  server.use(
    http.get(
      "https://raw.githubusercontent.com/Ikaleio/dubias/HEAD/data/shared_detector.bin",
      async () => {
        attempts++
        started.resolve()
        await release.promise
        return HttpResponse.error()
      },
    ),
  )
  batch(digits.match)
  const controller = new AbortController()
  const stopped = runCold({ ...target, abortSignal: controller.signal })
  const continued = runCold(target)
  await started.promise
  controller.abort()
  await expect(stopped).rejects.toMatchObject({ name: "AbortError" })
  release.resolve()
  expect(await continued).toMatchObject({
    verdict: "pass",
    dubias: { status: "unavailable" },
  })
  expect(attempts).toBe(1)
  expect(reads).toEqual(["modeltrace.json"])
})

it.each([
  ["gpt-5.5", digits.match, "suspect", undefined, "gpt-5.4"],
  ["gpt-5.4", digits.close, "unknown", "close", undefined],
  ["gpt-5.4", digits.conflict, "unknown", "conflict", undefined],
  ["gpt-6.1-sol", digits.group, "unknown", "group", undefined],
  ["gpt-6.3-astra", digits.conflict, "pass", undefined, "gpt-6.3-astra"],
] as const)(
  "compares %s only with decisive, compatible candidates",
  async (modelId, replies, verdict, reason, candidate) => {
    serveFingerprintDownloads()
    batch(replies)
    const report = await runIdentityProbe({ ...target, modelId })
    expect(report.verdict).toBe(verdict)
    expect(report.reason).toBe(reason)
    expect(report.candidate).toBe(candidate)
    if (modelId === "gpt-6.3-astra")
      expect(report.modelTrace.status).toBe("unsupported")
  },
)
it("attributes an outside selection only to the shared Astra / Sol group", async () => {
  serveFingerprintDownloads()
  batch(digits.group)
  const report = await runIdentityProbe(target)
  expect(report).toMatchObject({
    verdict: "suspect",
    candidate: "gpt-6-astra / gpt-6.1-sol",
  })
  expect(report.dubias.ranking?.[0]).toBe(report.candidate)
})
it("does not split the shared Astra / Sol group on ModelTrace fallback", async () => {
  const runCold = await coldProbe()
  serveFingerprintDownloads()
  server.use(
    http.get(
      "https://raw.githubusercontent.com/Ikaleio/dubias/HEAD/data/shared_detector.bin",
      () => HttpResponse.error(),
    ),
  )
  batch(digits.group)
  const report = await runCold({ ...target, modelId: "gpt-6-astra" })
  expect(report).toMatchObject({
    verdict: "unknown",
    reason: "group",
    dubias: { status: "unavailable" },
    modelTrace: { candidate: "gpt-6.1-sol" },
  })
  expect(report.candidate).toBeUndefined()
})
it("retries only the failed bank after falling back to ModelTrace", async () => {
  const runCold = await coldProbe()
  const reads = serveFingerprintDownloads()
  server.use(
    http.get(
      "https://raw.githubusercontent.com/Ikaleio/dubias/HEAD/data/shared_detector.bin",
      () => HttpResponse.error(),
      { once: true },
    ),
  )
  batch(digits.match)
  expect(await runCold(target)).toMatchObject({
    verdict: "pass",
    candidate: "gpt-5.4",
    dubias: { status: "unavailable" },
    modelTrace: { status: "ranked" },
  })
  batch(digits.match)
  expect(await runCold(target)).toMatchObject({
    dubias: { status: "ranked" },
    modelTrace: { status: "ranked" },
  })
  expect(reads).toEqual(["modeltrace.json", "dubias.bin"])
})
it.each([
  "deepseek/deepseek-v4-pro",
  "x-ai/grok-4.5",
  "z-ai/glm-5.3",
  "qwen/qwen3.8-flash",
  "moonshotai/kimi-k3",
  "tencent/hy4-preview",
  "xiaomi/mimo-v2.5",
  "meta/muse-spark-1.2",
  "bytedance-seed/seed-2.0-mini",
  "minimax/minimax-m4",
  "stepfun/step-5",
  "amazon/ergo-1.0",
])(
  "uses downloaded references for the verified vendor ID %s without rewriting requests",
  async (modelId) => {
    serveFingerprintDownloads()
    const sent: unknown[] = []
    server.use(
      http.post(route, async ({ request }) => {
        sent.push(((await request.json()) as { model: string }).model)
        return completion(modelId)
      }),
    )
    const report = await runIdentityProbe({ ...target, modelId })
    expect(sent).toEqual([modelId, modelId, modelId])
    expect(report.dubias.status).toBe("partial")
    expect(report.ids).toEqual([{ model: modelId, count: 3, match: true }])
  },
)
it.each(["private-model", "private/gpt-5.4", "deepseek/gpt-5.4"])(
  "checks both public data files without credentials or paid calls for unknown %s",
  async (modelId) => {
    const runCold = await coldProbe()
    const seen: Request[] = []
    server.use(
      http.get("https://raw.githubusercontent.com/*", ({ request }) => {
        seen.push(request)
        return HttpResponse.arrayBuffer(mockBank(request.url))
      }),
    )
    const progress = vi.fn()
    const report = await runCold({ ...target, modelId }, progress)
    expect(seen).toHaveLength(2)
    for (const request of seen) {
      expect(request.credentials).toBe("omit")
      expect(request.headers.has("authorization")).toBe(false)
      expect(request.headers.has("x-route")).toBe(false)
      expect(request.url).not.toContain(modelId)
    }
    expect(progress).not.toHaveBeenCalled()
    expect(report).toMatchObject({
      verdict: "unknown",
      reason: "unsupported",
      valid: 0,
    })
  },
)
it("counts hidden wire IDs separately from missing IDs before redacting", async () => {
  serveFingerprintDownloads()
  const ids = ["gpt-4.1", "gpt-4.1-mini", undefined]
  let i = 0
  server.use(http.post(route, () => completion(ids[i], digits.match[i++])))
  const report = await runIdentityProbe({
    ...target,
    requestHeaders: { "x-tenant-id": "1" },
  })
  expect(report.ids).toEqual([
    { hidden: true, count: 1, match: false },
    { hidden: true, count: 1, match: false },
    { count: 1, match: false },
  ])
  expect(JSON.stringify(report)).not.toContain("gpt-4.1")
  expect(report.verdict).toBe("pass")
})
it("retains a match and repeat count for a hidden wire ID", async () => {
  serveFingerprintDownloads()
  batch(digits.match)
  const report = await runIdentityProbe({
    ...target,
    requestHeaders: { "x-tenant-id": "5" },
  })
  expect(report.ids).toEqual([{ hidden: true, count: 3, match: true }])
})
it("preserves provider echoes of original and overridden keys in live diagnostics", async () => {
  serveFingerprintDownloads()
  const authorization = "bEaReR sk-test-key-override"
  const apiKeyHeader = "sk-project-override"
  const response = {
    error: { message: "Invalid credential test-key-override" },
    authorization,
    keys: [
      "sk-test-key-override",
      "test-key-override",
      apiKeyHeader,
      "project-override",
      target.apiKey,
    ],
    trace: "keep-this-trace",
  }
  const sent: (string | null)[] = []
  server.use(
    http.post(route, ({ request }) => {
      sent.push(request.headers.get("authorization"))
      if (sent.length === 2)
        return completion("test-key-override", "project-override")
      return HttpResponse.json(response, { status: 401 })
    }),
  )
  const report = await runIdentityProbe({
    ...target,
    requestHeaders: { Authorization: authorization, "X-API-Key": apiKeyHeader },
  })
  expect(sent).toEqual([authorization, authorization, authorization])
  const [failed, successful] = report.requests ?? []
  expect(failed?.message).toBe(response.error.message)
  expect(failed?.output).toEqual({ status: 401, body: response })
  expect(failed?.input).not.toHaveProperty("headers")
  expect(successful?.message).toBe("project-override")
  expect(successful?.output.body).toEqual({ text: "project-override" })
  expect(report.ids).toEqual([{ hidden: true, match: false, count: 1 }])
})

it.each(["1", "true"])(
  "preserves JSON types and original strings when a custom header contains %s",
  async (value) => {
    serveFingerprintDownloads()
    const response = {
      error: { message: "Access denied" },
      trace: [
        1,
        101,
        true,
        false,
        null,
        { tenant: value, [target.apiKey]: true },
      ],
    }
    server.use(
      http.post(route, () => HttpResponse.json(response, { status: 401 })),
    )
    const report = await runIdentityProbe({
      ...target,
      requestHeaders: { "x-tenant-id": value },
    })
    expect(report.requests?.[0]?.input.body).toMatchObject({ stream: true })
    expect(report.requests?.[0]?.output.body).toEqual(response)
  },
)

it.each([
  [API_TYPES.ANTHROPIC, "x-api-key"],
  [API_TYPES.GOOGLE, "x-goog-api-key"],
] as const)(
  "limits %s exploration to three attempts without changing later authentication",
  async (apiType, nativeHeader) => {
    serveFingerprintDownloads()
    const connection = {
      ...target,
      apiType,
      baseUrl: "https://budget.example.invalid",
    }
    const attempts: string[] = []
    let standard = false
    server.use(
      http.post(connection.baseUrl + "/*", ({ request }) => {
        const native = request.headers.has(nativeHeader)
        const bearer = request.headers
          .get("authorization")
          ?.startsWith("Bearer ")
        attempts.push(native ? "native" : bearer ? "bearer" : "missing")
        if (!standard && !native) return HttpResponse.json({}, { status: 500 })
        if (native) return HttpResponse.json({}, { status: 401 })
        return HttpResponse.json({})
      }),
    )
    const explore = { ...connection, modelId: "unlisted", mode: MODE.Explore }
    const report = await runIdentityProbe(explore)
    expect.soft(attempts).toEqual(["native", "native", "native"])
    expect.soft(report.errorCategory).toBe("auth")
    expect
      .soft(report.requests?.map((r) => r.output.status))
      .toEqual([401, 401, 401])

    // A later standard check still starts with the native header and can learn Bearer.
    attempts.length = 0
    standard = true
    const other = { ...connection, apiKey: "other-test-key" }
    await runIdentityProbe(other)
    expect(attempts.filter((mode) => mode === "native")).toHaveLength(3)
    expect(attempts.filter((mode) => mode === "bearer")).toHaveLength(3)
    attempts.length = 0
    await runIdentityProbe({ ...explore, apiKey: other.apiKey })
    expect(attempts).toEqual(["bearer", "bearer", "bearer"])
  },
)

it.each([401, 429, 500])(
  "keeps partial evidence and safe error categories on HTTP %i",
  async (status) => {
    serveFingerprintDownloads()
    let i = 0
    let failedBody: unknown
    server.use(
      http.post(route, async ({ request }) => {
        if (++i !== 1)
          return completion(
            i === 2 ? "private-route" : "alias",
            digits.match[i - 1],
          )
        failedBody = await request.json()
        return HttpResponse.json(
          {
            error: {
              message: `Upstream denied ${target.apiKey} via private-route`,
              code: "denied",
            },
            request_id: "trace-42",
            key_echo: "test-key",
            client_metadata: {
              session: "job-123",
              origin: "https://example.test/path?region=eu",
            },
          },
          { status },
        )
      }),
    )
    const report = await runIdentityProbe(target)
    expect(report).toMatchObject({
      verdict: "unknown",
      valid: 2,
      reason: "partial",
      errorCategory:
        status === 401 ? "auth" : status === 429 ? "rate_limit" : "server",
      dubias: { status: "partial" },
    })
    expect(
      report.requests?.map(({ sample, failed, output }) => [
        sample,
        failed,
        output.status,
      ]),
    ).toEqual([
      [1, true, status],
      [2, false, 200],
      [3, false, 200],
    ])
    expect(report.requests?.[1]?.output.body).toEqual({ text: digits.match[1] })
    expect(report.requests?.filter((r) => r.failed)).toEqual([
      expect.objectContaining({
        sample: 1,
        latencyMs: expect.any(Number),
        message: `Upstream denied ${target.apiKey} via private-route`,
        input: { method: "POST", url: route, body: failedBody },
        output: {
          status,
          body: {
            error: {
              message: `Upstream denied ${target.apiKey} via private-route`,
              code: "denied",
            },
            request_id: "trace-42",
            key_echo: "test-key",
            client_metadata: {
              session: "job-123",
              origin: "https://example.test/path?region=eu",
            },
          },
        },
      }),
    ])
    expect(i).toBe(3)
    expect(report.ids).toHaveLength(2)
  },
)
it("limits just the summary and retains the full plain response and reflected property names", async () => {
  serveFingerprintDownloads()
  const text =
    "Upstream capacity exhausted. " + "retry later ".repeat(200) + target.apiKey
  let i = 0
  server.use(
    http.post(route, () =>
      ++i === 1
        ? HttpResponse.text(text, { status: 503 })
        : HttpResponse.json(
            { error: { message: "Request denied" }, [target.apiKey]: true },
            { status: 403 },
          ),
    ),
  )
  const report = await runIdentityProbe(target)
  expect(report.requests?.[0]?.message).toMatch(/^Upstream capacity exhausted/)
  expect(report.requests?.[0]?.message.length).toBeLessThanOrEqual(400)
  expect(report.requests?.[0]?.output.body).toBe(text)
  expect(report.requests?.[1]?.output.body).toEqual({
    error: { message: "Request denied" },
    [target.apiKey]: true,
  })
})

it("pairs each interrupted request with its actual profile body and no invented HTTP response", async ({
  onTestFinished,
}) => {
  serveFingerprintDownloads()
  vi.stubEnv("BROWSER", "firefox")
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  const sent: unknown[] = []
  server.use(
    http.post(target.baseUrl + "/v1/responses", async ({ request }) => {
      sent.push(await request.json())
      return HttpResponse.error()
    }),
  )
  const report = await runIdentityProbe({
    ...target,
    apiType: API_TYPES.OPENAI,
    requestProfile: API_VERIFICATION_REQUEST_PROFILES.Codex,
    requestProfileEnhanced: true,
    requestHeaders: { "session-id": "private-session" },
  })
  expect(sent).toHaveLength(3)
  expect(report.requests?.map((failure) => failure.sample)).toEqual([1, 2, 3])
  for (const failure of report.requests!) {
    expect(failure.input.body).toMatchObject({ store: false, stream: true })
    expect(sent).toContainEqual(failure.input.body)
    expect(failure.input.body).toMatchObject({
      client_metadata: { session_id: "private-session" },
      tools: [{ name: "verify_tool", type: "function" }],
      tool_choice: "auto",
    })
    expect(failure.output).toEqual({ error: expect.stringMatching(/fetch/i) })
    expect(failure.message).toBe(failure.output.error)
  }
})

it.each([
  {
    apiType: API_TYPES.ANTHROPIC,
    requestProfile: API_VERIFICATION_REQUEST_PROFILES.Claude,
    modelId: "claude-opus-4-7",
    path: "/v1/messages",
    expected: {
      tools: [{ name: "verify_tool", input_schema: { type: "object" } }],
      tool_choice: { type: "auto" },
      stream: true,
    },
  },
  {
    apiType: API_TYPES.GOOGLE,
    requestProfile: API_VERIFICATION_REQUEST_PROFILES.Gemini,
    modelId: "gemini-2.5-pro",
    path: "/v1beta/models/gemini-2.5-pro:streamGenerateContent",
    expected: {
      tools: [
        {
          functionDeclarations: [
            { name: "verify_tool", parametersJsonSchema: { type: "object" } },
          ],
        },
      ],
      toolConfig: { functionCallingConfig: { mode: "AUTO" } },
    },
  },
] as const)(
  "offers the clock on raw $requestProfile challenges without extra attempts",
  async ({ apiType, requestProfile, modelId, path, expected }) => {
    serveFingerprintDownloads()
    vi.stubEnv("BROWSER", "firefox")
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    const sent: unknown[] = []
    server.use(
      http.post(target.baseUrl + path, async ({ request }) => {
        sent.push(await request.json())
        return HttpResponse.error()
      }),
    )
    const result = await runIdentityProbe({
      ...target,
      apiType,
      requestProfile,
      modelId,
    })
    expect(result.valid).toBe(0)
    expect(sent).toHaveLength(3)
    for (const body of sent) expect(body).toMatchObject(expected)
  },
)

it("handles an empty ranking and incomplete output", async () => {
  serveFingerprintDownloads()
  batch(digits.invalid)
  expect(await runIdentityProbe(target)).toMatchObject({
    verdict: "unknown",
    reason: "invalid",
  })
  batch(["OK", "no numbers", "123"])
  expect(await runIdentityProbe(target)).toMatchObject({
    verdict: "unknown",
    reason: "partial",
    valid: 0,
  })
})
it.each([
  [
    API_TYPES.ANTHROPIC,
    "claude-opus-4-7",
    "/v1/messages",
    {
      model: "wire",
      content: [{ type: "text", text: "OK" }],
      stop_reason: "end_turn",
    },
  ],
  [
    API_TYPES.OPENAI,
    "gpt-5.4",
    "/v1/responses",
    {
      model: "wire",
      output: [
        { type: "message", content: [{ type: "output_text", text: "OK" }] },
      ],
      status: "completed",
    },
  ],
  [
    API_TYPES.GOOGLE,
    "models/gemini-2.5-pro",
    "/v1beta/models/gemini-2.5-pro:streamGenerateContent",
    {
      modelVersion: "gemini-2.5-pro",
      candidates: [
        { content: { parts: [{ text: "OK" }] }, finishReason: "STOP" },
      ],
    },
  ],
] as const)(
  "uses actual %s response metadata on short answers",
  async (apiType, modelId, path, body) => {
    serveFingerprintDownloads()
    server.use(http.post(target.baseUrl + path, () => HttpResponse.json(body)))
    expect(
      await runIdentityProbe({ ...target, apiType, modelId }),
    ).toMatchObject({
      valid: 0,
      ids: [
        {
          model: apiType === API_TYPES.GOOGLE ? "gemini-2.5-pro" : "wire",
          match: apiType === API_TYPES.GOOGLE,
          count: 3,
        },
      ],
    })
  },
)
it("aborts before dispatching any challenge when cancelled", async () => {
  const controller = new AbortController()
  controller.abort()
  const callback = vi.fn()
  await expect(
    runIdentityProbe({ ...target, abortSignal: controller.signal }, callback),
  ).rejects.toMatchObject({ name: "AbortError" })
  expect(callback).not.toHaveBeenCalled()
})

it("does not promote ModelTrace's leading candidate after a rejection", async () => {
  const runCold = await coldProbe()
  serveFingerprintDownloads()
  server.use(
    http.get(
      "https://raw.githubusercontent.com/Ikaleio/dubias/HEAD/data/shared_detector.bin",
      () => HttpResponse.error(),
    ),
  )
  batch(digits.close)
  const report = await runCold(target)
  expect(report).toMatchObject({
    verdict: "unknown",
    reason: "rejected",
    valid: 3,
    modelTrace: { status: "rejected" },
  })
  expect(report.candidate).toBeUndefined()
})
it("uses a compatible download when the other schema is invalid, with no extra generations", async () => {
  const runCold = await coldProbe()
  server.use(
    http.get("https://raw.githubusercontent.com/*", ({ request }) =>
      request.url.endsWith(".bin")
        ? HttpResponse.arrayBuffer(mockBank(request.url))
        : HttpResponse.json({ schema: "unsupported" }),
    ),
  )
  batch(digits.match)
  const progress = vi.fn()
  expect(await runCold(target, progress)).toMatchObject({
    verdict: "pass",
    valid: 3,
    dubias: { candidate: "gpt-5.4" },
    modelTrace: { status: "unavailable" },
  })
  expect(progress).toHaveBeenCalledTimes(3)
})
it("keeps a loaded bank visible on a coverage miss even if the other download fails", async () => {
  const run = await coldProbe()
  serveFingerprintDownloads()
  server.use(
    http.get("https://raw.githubusercontent.com/*/unified_bank.json", () =>
      HttpResponse.error(),
    ),
  )
  const progress = vi.fn()
  expect(
    await run({ ...target, modelId: "private/gpt-5.4" }, progress),
  ).toMatchObject({
    reason: "unsupported",
    valid: 0,
    dubias: { status: "unsupported", version: expect.any(String) },
    modelTrace: { status: "unavailable" },
  })
  expect(progress).not.toHaveBeenCalled()
})

const alias = { ...target, modelId: "private/GPT-5.4" }
it("explores an unlisted route with exactly three shared streamed samples and no authenticity verdict", async () => {
  const run = await coldProbe()
  serveFingerprintDownloads()
  const sent: unknown[] = []
  server.use(
    http.post(route, async ({ request }) => {
      sent.push(await request.json())
      return completion("alias", digits.match[sent.length - 1])
    }),
  )
  await run(alias)
  expect(sent).toHaveLength(0)
  const report = await run({ ...alias, mode: MODE.Explore })
  expect(sent).toHaveLength(3)
  for (const body of sent)
    expect(body).toMatchObject({ model: alias.modelId, stream: true })
  expect(report).toMatchObject({
    verdict: "unknown",
    candidate: "gpt-5.4",
    valid: 3,
    dubias: { ranking: ["gpt-5.4", "gpt-5.5", "claude-opus-4.7"] },
    modelTrace: { ranking: ["gpt-5.4", "gpt-5.5", "claude-opus-4-7"] },
  })
})

it("rechecks coverage without authorizing generation even when the library adds the route", async ({
  onTestFinished,
}) => {
  const run = await coldProbe()
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  serveFingerprintDownloads()
  const progress = vi.fn()
  expect(await run(alias)).toMatchObject({ reason: "unsupported" })
  vi.setSystemTime(Date.now() + 300000)
  server.use(
    http.get("https://raw.githubusercontent.com/*/unified_bank.json", () =>
      HttpResponse.arrayBuffer(mockBank("modeltrace.json", alias.modelId)),
    ),
  )
  expect(await run({ ...alias, mode: MODE.Coverage }, progress)).toMatchObject({
    reason: "covered",
    valid: 0,
    modelTrace: { status: "covered" },
  })
  expect(progress).not.toHaveBeenCalled()
})

it("never promotes a single library rejection and still preserves its ranked evidence", async () => {
  const run = await coldProbe()
  serveFingerprintDownloads()
  server.use(
    http.get("https://raw.githubusercontent.com/*/shared_detector.bin", () =>
      HttpResponse.error(),
    ),
  )
  batch(digits.close)
  const report = await run({ ...alias, mode: MODE.Explore })
  expect(report).toMatchObject({
    verdict: "unknown",
    reason: "rejected",
    valid: 3,
    dubias: { status: "unavailable" },
    modelTrace: { status: "rejected" },
  })
  expect(report.modelTrace.ranking).toHaveLength(3)
  expect(report.candidate).toBeUndefined()
})

it("does not turn an exploration into verification if new coverage appears", async () => {
  const run = await coldProbe()
  serveFingerprintDownloads()
  batch([...digits.match, ...digits.conflict])
  expect(await run({ ...target, mode: MODE.Explore })).toMatchObject({
    verdict: "unknown",
    candidate: "gpt-5.4",
  })
  expect(await run({ ...target, mode: MODE.Explore })).toMatchObject({
    verdict: "unknown",
    reason: "conflict",
  })
})

it("distinguishes a failed refresh from an unsupported model without generation", async () => {
  const runCold = await coldProbe()
  server.use(
    http.get("https://raw.githubusercontent.com/*", () => HttpResponse.error()),
  )
  const progress = vi.fn()
  expect(
    await runCold({ ...target, modelId: "not-in-bank" }, progress),
  ).toMatchObject({ verdict: "unknown", reason: "unavailable", valid: 0 })
  expect(progress).not.toHaveBeenCalled()
})

const geminiTarget = {
  ...target,
  apiType: API_TYPES.GOOGLE,
  modelId: "gemini-2.5-pro",
} as const
const geminiRoute =
  target.baseUrl + "/v1beta/models/gemini-2.5-pro:streamGenerateContent"

it("bounds provider finish reasons without losing other Gemini diagnostics", async () => {
  serveFingerprintDownloads()
  const prefix = "X".repeat(400)
  const replies = [
    {
      candidates: [
        {
          finishReason: prefix + "overflow",
          content: { parts: [{ text: "42" }] },
        },
      ],
    },
    { candidates: [{}] },
    { error: { message: "Model is temporarily unavailable" } },
  ]
  server.use(http.post(geminiRoute, () => HttpResponse.json(replies.shift())))

  const report = await runIdentityProbe(geminiTarget)
  expect(report.valid).toBe(0)
  expect(report.requests).toHaveLength(3)
  expect(report.requests?.map(({ output }) => output)).toEqual(
    expect.arrayContaining([
      {
        status: 200,
        error: "incomplete",
        body: { finishReason: prefix, textLength: 2 },
      },
      { status: 200, error: "incomplete", body: { textLength: 0 } },
      { status: 200, error: "Model is temporarily unavailable" },
    ]),
  )
  expect(JSON.stringify(report)).not.toContain("overflow")
})

it.each([
  ["MAX_TOKENS", "", COMPLETION.Truncated, "length", "incomplete"],
  // Even enough numbers for every challenge cannot override a length stop.
  [
    "MAX_TOKENS",
    Array(350).fill("1").join(","),
    COMPLETION.Truncated,
    "length",
    "incomplete",
  ],
  ["STOP", "", COMPLETION.Empty, "stop", "incomplete"],
  ["OTHER", "1,2", COMPLETION.Truncated, "OTHER", "incomplete"],
  ["SAFETY", "", COMPLETION.Refused, "content_filter", "refused"],
  ["BLOCKLIST", "", COMPLETION.Refused, "content_filter", "refused"],
] as const)(
  "explains Gemini %s replies and keeps per-request diagnostics (case %#)",
  async (finishReason, text, errorCategory, finish, diagnosticCode) => {
    serveFingerprintDownloads()
    server.use(
      http.post(geminiRoute, () =>
        HttpResponse.json({
          modelVersion: "gemini-2.5-pro",
          candidates: [
            {
              content: {
                parts: [{ text: "private reasoning", thought: true }, { text }],
              },
              finishReason,
            },
          ],
        }),
      ),
    )
    const report = await runIdentityProbe(geminiTarget)
    expect(report).toMatchObject({
      errorCategory,
      valid: 0,
      ids: [{ count: 3, match: true }],
    })
    expect(report.requests).toHaveLength(3)
    for (const request of report.requests!) {
      expect(request.message).toContain(finish)
      expect(request.output).toMatchObject({
        status: 200,
        error: diagnosticCode,
        body: { finishReason: finish, textLength: text.length },
      })
      expect(JSON.stringify(request)).not.toMatch(/入库|private reasoning/)
    }
  },
)

it("reports incomplete replies with wire IDs and no score", async () => {
  serveFingerprintDownloads()
  server.use(
    http.post(route, () =>
      HttpResponse.json({
        model: "replied",
        choices: [
          { message: { content: digits.match[0] }, finish_reason: "length" },
        ],
      }),
    ),
  )
  const report = await runIdentityProbe(target)
  expect(report).toMatchObject({
    valid: 0,
    ids: [{ model: "replied", count: 3 }],
    requests: [
      expect.objectContaining({ failed: true }),
      expect.anything(),
      expect.anything(),
    ],
  })
  expect(report.requests?.[0]?.output).toMatchObject({
    status: 200,
    error: expect.any(String),
  })
})

it("retains HTTP status text on an unreadable response and never invents a request", async () => {
  const diagnostics = createIdentityDiagnostics(target, 1)
  expect(
    await diagnostics.exchange({ error: new Error("invalid base") }),
  ).toBeUndefined()
  const response = new Response("service down", {
    status: 503,
    statusText: "Unavailable",
  })
  await response.text()
  await diagnostics.observe(async () => response)(route)
  expect(
    await diagnostics.exchange({ error: new Error("failed") }),
  ).toMatchObject({
    input: { body: "" },
    message: "Unavailable",
    output: { status: 503, body: "" },
  })
})

it("distinguishes an event-stream header from a missing response or content type", async () => {
  const diagnostics = createIdentityDiagnostics(target, 1)
  expect(diagnostics.isEventStream()).toBe(false)
  await diagnostics.observe(async () => new Response(null))(route)
  expect(diagnostics.isEventStream()).toBe(false)
  await diagnostics.observe(
    async () =>
      new Response(null, {
        headers: { "Content-Type": "text/event-stream; charset=utf-8" },
      }),
  )(route)
  expect(diagnostics.isEventStream()).toBe(true)
})

it("keeps a failed clone read from discarding the actual response", async () => {
  const diagnostics = createIdentityDiagnostics(target, 1)
  const input = new Request(route, {
    method: "POST",
    body: new ReadableStream({
      start(c) {
        c.error(new Error("closed"))
      },
    }),
    duplex: "half",
  } as RequestInit)
  await diagnostics.observe(async () => new Response("OK"))(input)
  expect(await diagnostics.exchange({ text: "OK" })).toMatchObject({
    input: { url: route, body: "" },
    output: { status: 200, body: { text: "OK" } },
  })
})

it("does not invent diagnostics when the endpoint is invalid before dispatch", async () => {
  serveFingerprintDownloads()
  const report = await runIdentityProbe({ ...target, baseUrl: "" })
  expect(report).toMatchObject({ valid: 0, ids: [], verdict: "unknown" })
  expect(report.requests).toBeUndefined()
})

it("keeps every HTTP 200 reply when the batch is refused or not numeric", async () => {
  serveFingerprintDownloads()
  const replies = [
    "I'm limited to verification tasks, so I can't generate the sequence.",
    "Sure! Here are some tips on how random numbers work in Python...",
    digits.match[0],
  ]
  let i = 0
  server.use(http.post(route, () => completion("alias", replies[i++])))
  const report = await runIdentityProbe(target)
  expect(report).toMatchObject({ valid: 1, verdict: "unknown" })
  expect(report.requests).toHaveLength(3)
  expect(
    report.requests?.map(({ sample, failed, valid, output }) => [
      sample,
      failed,
      valid,
      output.status,
    ]),
  ).toEqual([
    [1, false, false, 200],
    [2, false, false, 200],
    [3, false, true, 200],
  ])
  // Every reply keeps its preview so the panel can show all three rows.
  expect(report.requests?.[0]?.message).toContain("limited to verification")
  expect(report.requests?.[1]?.message).toContain("Python")
  expect(report.requests?.[2]?.output.body).toEqual({ text: digits.match[0] })
})

it("keeps no raw exchange when every sample is usable", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(http.post(route, () => completion("alias", digits.match[i++])))
  const report = await runIdentityProbe(target)
  expect(report).toMatchObject({ valid: 3, verdict: "pass" })
  expect(report.requests).toBeUndefined()
})

it("keeps a failed sample marked invalid next to usable replies in a partial batch", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(
    http.post(route, () => {
      const index = i++
      return index === 1
        ? HttpResponse.json(
            { error: { message: "Slow down" } },
            { status: 429 },
          )
        : completion("alias", digits.match[index])
    }),
  )
  const report = await runIdentityProbe(target)
  expect(report).toMatchObject({ valid: 2, errorCategory: "rate_limit" })
  expect(
    report.requests?.map(({ sample, valid, output }) => [
      sample,
      valid,
      output.status,
    ]),
  ).toEqual([
    [1, true, 200],
    [2, false, 429],
    [3, true, 200],
  ])
})

it("keeps an HTTP 200 stream failure without completion metadata as a transfer failure", async () => {
  serveFingerprintDownloads()
  const serverState = { replies: [digits.match[0], null, digits.match[2]] }
  server.use(
    http.post(route, () => {
      const reply = serverState.replies.shift()
      if (reply) return completion("alias", reply)
      return new HttpResponse("data: {not-json}\n\n", {
        headers: { "Content-Type": "text/event-stream" },
      })
    }),
  )
  const report = await runIdentityProbe(target)
  expect(report).toMatchObject({ valid: 2 })
  const failed = report.requests?.find(({ sample }) => sample === 2)
  expect(failed).toMatchObject({
    failed: true,
    valid: false,
    output: { status: 200 },
  })
  expect(failed?.output.body).toBeUndefined()
  expect(failed?.output.error).toContain("JSON")
})

it("keeps HTTP 200 refusal metadata distinguishable from a stream failure", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(
    http.post(route, () => {
      const index = i++
      if (index === 1)
        return new HttpResponse(
          'data: {"choices":[{"delta":{"refusal":"no"}}]}\n\ndata: [DONE]\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        )
      return completion("alias", digits.match[index])
    }),
  )
  const report = await runIdentityProbe(target)
  expect(report).toMatchObject({ valid: 2 })
  const refused = report.requests?.find(({ sample }) => sample === 2)
  expect(refused).toMatchObject({
    failed: true,
    valid: false,
    output: { status: 200, error: "refused" },
  })
  expect(refused?.output.body).toMatchObject({ textLength: expect.any(Number) })
})

it.each([
  [
    "numeric deltas",
    'data: {"choices":[{"delta":{"content":"101, 1, 1"}}]}\n\n',
  ],
  ["heartbeat only", 'data: {"choices":[{"delta":{}}]}\n\n'],
])(
  "keeps an HTTP 200 SSE stream that ends without an end marker as a transport failure (%s)",
  async (_label, frame) => {
    serveFingerprintDownloads()
    let i = 0
    server.use(
      http.post(route, () => {
        const index = i++
        if (index === 1)
          return new HttpResponse(frame, {
            headers: { "Content-Type": "text/event-stream" },
          })
        return completion("alias", digits.match[index])
      }),
    )
    const report = await runIdentityProbe(target)
    expect(report).toMatchObject({ valid: 2 })
    const interrupted = report.requests?.find(({ sample }) => sample === 2)
    expect(interrupted).toMatchObject({
      failed: true,
      valid: false,
      output: { status: 200 },
    })
    // No completion metadata survives, so the row is a transfer failure.
    expect(interrupted?.output.body).toBeUndefined()
    expect(interrupted?.output.error).toEqual(expect.any(String))
  },
)

it("keeps an explicit length stop as completion evidence on an SSE stream", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(
    http.post(route, () => {
      const index = i++
      if (index === 1)
        return new HttpResponse(
          'data: {"choices":[{"delta":{"content":"101, 1, 1"},"finish_reason":"length"}]}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        )
      return completion("alias", digits.match[index])
    }),
  )
  const report = await runIdentityProbe(target)
  expect(report).toMatchObject({ valid: 2 })
  const truncated = report.requests?.find(({ sample }) => sample === 2)
  expect(truncated).toMatchObject({
    failed: true,
    valid: false,
    output: {
      status: 200,
      error: "incomplete",
      body: { finishReason: "length", textLength: expect.any(Number) },
    },
  })
})

const responsesRoute = target.baseUrl + "/v1/responses"
const responsesTarget = { ...target, apiType: API_TYPES.OPENAI } as const
/** A completed Responses stream carrying one usable number sequence. */
function responsesCompleted(text: string) {
  return new HttpResponse(
    "data: " +
      JSON.stringify({
        type: "response.completed",
        response: {
          status: "completed",
          output: [
            { type: "message", content: [{ type: "output_text", text }] },
          ],
        },
      }) +
      "\n\ndata: [DONE]\n\n",
    { headers: { "Content-Type": "text/event-stream" } },
  )
}

it("keeps a Responses response.failed stream event as a transport error with its message", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(
    http.post(responsesRoute, () => {
      const index = i++
      if (index === 1)
        return new HttpResponse(
          'data: {"type":"response.failed","response":{"status":"failed","error":{"message":"upstream unavailable"}}}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        )
      return responsesCompleted(digits.match[index]!)
    }),
  )
  const report = await runIdentityProbe(responsesTarget)
  expect(report).toMatchObject({ valid: 2 })
  const failed = report.requests?.find(({ sample }) => sample === 2)
  expect(failed).toMatchObject({
    failed: true,
    valid: false,
    output: {
      status: 200,
      error: expect.stringContaining("upstream unavailable"),
    },
  })
  // A failed response is a regular error, not an incomplete/empty content outcome.
  expect(failed?.output.body).toBeUndefined()
  expect(report.errorCategory).not.toBe(COMPLETION.Truncated)
  expect(report.errorCategory).not.toBe(COMPLETION.Empty)
  expect(report.errorCategory).not.toBe(COMPLETION.Refused)
})

it("keeps a Responses response.incomplete stream event as a content outcome", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(
    http.post(responsesRoute, () => {
      const index = i++
      if (index === 1)
        return new HttpResponse(
          'data: {"type":"response.incomplete","response":{"status":"incomplete","output":[{"type":"message","content":[{"type":"output_text","text":"101, 1"}]}],"error":{"message":"Output cut short"}}}\n\n',
          { headers: { "Content-Type": "text/event-stream" } },
        )
      return responsesCompleted(digits.match[index]!)
    }),
  )
  const report = await runIdentityProbe(responsesTarget)
  expect(report).toMatchObject({
    valid: 2,
    errorCategory: COMPLETION.Truncated,
  })
  const incomplete = report.requests?.find(({ sample }) => sample === 2)
  expect(incomplete).toMatchObject({
    failed: true,
    valid: false,
    output: {
      status: 200,
      error: "incomplete",
      body: { finishReason: "incomplete", textLength: "101, 1".length },
    },
  })
})

it.each([
  {
    status: "failed",
    output: [],
    category: undefined,
    body: undefined,
  },
  {
    status: "incomplete",
    output: [],
    category: COMPLETION.Truncated,
    body: { finishReason: "incomplete", textLength: 0 },
  },
  {
    status: "completed",
    output: [],
    category: COMPLETION.Empty,
    body: { finishReason: "completed", textLength: 0 },
  },
])(
  "classifies a Responses JSON reply with status $status",
  async ({ status, output, category, body }) => {
    serveFingerprintDownloads()
    let i = 0
    server.use(
      http.post(responsesRoute, () => {
        const index = i++
        return index === 1
          ? HttpResponse.json({ status, output })
          : responsesCompleted(digits.match[index]!)
      }),
    )
    const report = await runIdentityProbe(responsesTarget)
    const sample = report.requests?.find((row) => row.sample === 2)
    expect(report.valid).toBe(2)
    if (category) expect(report.errorCategory).toBe(category)
    else expect(Object.values(COMPLETION)).not.toContain(report.errorCategory)
    expect(sample).toMatchObject({
      valid: false,
      failed: true,
      output: { status: 200 },
    })
    expect(sample?.output.body).toEqual(body)
  },
)

it("completes only the failed sample and merges the retained replies", async () => {
  serveFingerprintDownloads()
  const bodies: Record<string, unknown>[] = []
  let failedBody: Record<string, unknown> | undefined
  let i = 0
  server.use(
    http.post(route, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      const index = i++
      if (index === 1) {
        failedBody = body
        return HttpResponse.json(
          { error: { message: "Slow down" } },
          { status: 429 },
        )
      }
      bodies.push(body)
      return completion("alias", digits.match[index])
    }),
  )
  const first = await runIdentityProbe(target)
  expect(first).toMatchObject({
    verdict: "unknown",
    reason: "partial",
    valid: 2,
    errorCategory: "rate_limit",
  })
  expect(first.slots?.map(({ sample, valid }) => [sample, valid])).toEqual([
    [1, true],
    [2, false],
    [3, true],
  ])
  expect(first.requests).toHaveLength(3)
  expect(failedBody).toBeDefined()

  const retriedBodies: Record<string, unknown>[] = []
  server.use(
    http.post(route, async ({ request }) => {
      retriedBodies.push((await request.json()) as Record<string, unknown>)
      return completion("alias", digits.match[1])
    }),
  )
  const completed = await runIdentityProbe({
    ...target,
    retry: {
      samples: [2],
      slots: first.slots!,
      requests: first.requests ?? [],
    },
  })
  // Only the unusable sample is dispatched again, with its original challenge.
  expect(retriedBodies).toEqual([failedBody])
  expect(completed).toMatchObject({
    verdict: "pass",
    valid: 3,
    ids: [{ model: "alias", count: 3, match: false }],
  })
  expect(completed.requests).toBeUndefined()
  expect(completed.slots).toBeUndefined()
})

it("keeps the usable replies when the retried sample fails again", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(
    http.post(route, () => {
      const index = i++
      return index === 1
        ? HttpResponse.json(
            { error: { message: "Slow down" } },
            { status: 429 },
          )
        : completion("alias", digits.match[index])
    }),
  )
  const first = await runIdentityProbe(target)
  expect(first.valid).toBe(2)
  const retriedBodies: Record<string, unknown>[] = []
  server.use(
    http.post(route, async ({ request }) => {
      retriedBodies.push((await request.json()) as Record<string, unknown>)
      return HttpResponse.json(
        { error: { message: "Still limited" } },
        { status: 429 },
      )
    }),
  )
  const retried = await runIdentityProbe({
    ...target,
    retry: {
      samples: [2],
      slots: first.slots!,
      requests: first.requests ?? [],
    },
  })
  expect(retriedBodies).toHaveLength(1)
  // The failed retry updates its own row; the two usable replies are kept.
  expect(retried).toMatchObject({
    verdict: "unknown",
    reason: "partial",
    valid: 2,
    errorCategory: "rate_limit",
  })
  expect(
    retried.requests?.map(({ sample, valid, output }) => [
      sample,
      valid,
      output.status,
    ]),
  ).toEqual([
    [1, true, 200],
    [2, false, 429],
    [3, true, 200],
  ])
  expect(retried.requests?.[0]).toEqual(first.requests?.[0])
  expect(retried.requests?.[2]).toEqual(first.requests?.[2])
  expect(retried.requests?.[1]?.message).toBe("Still limited")
  expect(retried.dubias).toMatchObject({
    status: "partial",
    ranking: ["gpt-5.4", "gpt-5.5", "claude-opus-4.7"],
  })
  expect(retried.slots?.map(({ sample, valid }) => [sample, valid])).toEqual([
    [1, true],
    [2, false],
    [3, true],
  ])
  expect(retried.slots?.[0]?.text).toBe(digits.match[0])
  expect(retried.slots?.[2]?.text).toBe(digits.match[2])
})

it("retries a single row of an all-failed batch without resending the other rows", async () => {
  serveFingerprintDownloads()
  const bodies: Record<string, unknown>[] = []
  let phase = 0
  server.use(
    http.post(route, async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>)
      return phase === 0
        ? HttpResponse.json(
            { error: { message: "Upstream unavailable" } },
            { status: 500 },
          )
        : completion("alias", digits.match[bodies.length - 1])
    }),
  )
  const failed = await runIdentityProbe(target)
  expect(failed).toMatchObject({ valid: 0, errorCategory: "server" })
  expect(failed.slots?.map(({ valid }) => valid)).toEqual([false, false, false])
  expect(failed.requests).toHaveLength(3)

  phase = 1
  bodies.length = 0
  const retried = await runIdentityProbe({
    ...target,
    retry: {
      samples: [2],
      slots: failed.slots!,
      requests: failed.requests ?? [],
    },
  })
  expect(bodies).toHaveLength(1)
  expect(retried).toMatchObject({
    valid: 1,
    reason: "partial",
    ids: [{ model: "alias", count: 1, match: false }],
  })
  expect(
    retried.requests?.map(({ sample, valid, output }) => [
      sample,
      valid,
      output.status,
    ]),
  ).toEqual([
    [1, false, 500],
    [2, true, 200],
    [3, false, 500],
  ])
  expect(retried.requests?.[0]).toEqual(failed.requests?.[0])
  expect(retried.requests?.[2]).toEqual(failed.requests?.[2])
})

it("never resends a sample marked usable even if a retry names it", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(
    http.post(route, () => {
      const index = i++
      return index === 1
        ? HttpResponse.json(
            { error: { message: "Slow down" } },
            { status: 429 },
          )
        : completion("alias", digits.match[index])
    }),
  )
  const first = await runIdentityProbe(target)
  expect(first.valid).toBe(2)
  const retriedBodies: Record<string, unknown>[] = []
  server.use(
    http.post(route, async ({ request }) => {
      retriedBodies.push((await request.json()) as Record<string, unknown>)
      return completion("alias", digits.match[0])
    }),
  )
  const unchanged = await runIdentityProbe({
    ...target,
    retry: {
      samples: [1],
      slots: first.slots!,
      requests: first.requests ?? [],
    },
  })
  expect(retriedBodies).toHaveLength(0)
  expect(unchanged.valid).toBe(2)
  expect(unchanged.requests?.[0]).toEqual(first.requests?.[0])
})

it("merges the retained response IDs with the retried reply", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(
    http.post(route, () => {
      const index = i++
      return index === 1
        ? HttpResponse.json(
            { error: { message: "Slow down" } },
            { status: 429 },
          )
        : completion("alias", digits.match[index])
    }),
  )
  const first = await runIdentityProbe(target)
  server.use(http.post(route, () => completion("other-model", digits.match[1])))
  const completed = await runIdentityProbe({
    ...target,
    retry: {
      samples: [2],
      slots: first.slots!,
      requests: first.requests ?? [],
    },
  })
  expect(completed.ids).toEqual([
    { model: "alias", count: 2, match: false },
    { model: "other-model", count: 1, match: false },
  ])
})

it("completes a partial similarity exploration in explore mode", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(
    http.post(route, () => {
      const index = i++
      return index === 1
        ? HttpResponse.json(
            { error: { message: "Slow down" } },
            { status: 429 },
          )
        : completion("alias", digits.match[index])
    }),
  )
  const first = await runIdentityProbe({ ...alias, mode: MODE.Explore })
  expect(first).toMatchObject({ valid: 2, reason: "partial" })
  const retriedBodies: Record<string, unknown>[] = []
  server.use(
    http.post(route, async ({ request }) => {
      retriedBodies.push((await request.json()) as Record<string, unknown>)
      return completion("alias", digits.match[1])
    }),
  )
  const completed = await runIdentityProbe({
    ...alias,
    mode: MODE.Explore,
    retry: {
      samples: [2],
      slots: first.slots!,
      requests: first.requests ?? [],
    },
  })
  expect(retriedBodies).toHaveLength(1)
  expect(completed).toMatchObject({
    verdict: "unknown",
    valid: 3,
    candidate: "gpt-5.4",
  })
  expect(completed.requests).toBeUndefined()
})

it("refuses a malformed retry state without dispatching a fresh batch", async () => {
  serveFingerprintDownloads()
  const bodies: Record<string, unknown>[] = []
  server.use(
    http.post(route, async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>)
      return completion("alias", digits.match[0])
    }),
  )
  await expect(
    runIdentityProbe({
      ...target,
      retry: { samples: [2], slots: [], requests: [] },
    }),
  ).rejects.toThrow("Invalid identity retry state")
  expect(bodies).toHaveLength(0)
})

it("rejects a retry without dispatching samples when no fingerprint references are available", async () => {
  serveFingerprintDownloads()
  let i = 0
  server.use(
    http.post(route, () => {
      const index = i++
      return index === 1
        ? HttpResponse.json(
            { error: { message: "Slow down" } },
            { status: 429 },
          )
        : completion(undefined, digits.match[index])
    }),
  )
  const first = await runIdentityProbe(target)
  expect(first.valid).toBe(2)
  expect(first.ids).toEqual([{ count: 2, match: false }])
  const run = await coldProbe()
  server.use(
    http.get("https://raw.githubusercontent.com/*", () => HttpResponse.error()),
  )
  const progress = vi.fn()
  await expect(
    run(
      {
        ...target,
        retry: { samples: [2], slots: first.slots!, requests: first.requests! },
      },
      progress,
    ),
  ).rejects.toThrow("Fingerprint references unavailable for identity retry")
  expect(i).toBe(3)
  expect(progress).not.toHaveBeenCalled()
})

it("rejects an Explore retry when one previously used fingerprint bank is lost", async ({
  onTestFinished,
}) => {
  const run = await coldProbe()
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  serveFingerprintDownloads()
  let sent = 0
  server.use(
    http.post(route, () => {
      const index = sent++
      return index === 1
        ? HttpResponse.json(
            { error: { message: "Slow down" } },
            { status: 429 },
          )
        : completion("alias", digits.match[index])
    }),
  )
  const modelId = "gpt-9.9"
  const first = await run({ ...target, modelId, mode: MODE.Explore })
  expect(first).toMatchObject({
    valid: 2,
    dubias: { ranking: expect.any(Array) },
    modelTrace: { ranking: expect.any(Array) },
  })

  vi.setSystemTime(Date.now() + 6 * 60_000)
  server.use(
    http.get(
      "https://raw.githubusercontent.com/Ikaleio/dubias/HEAD/data/shared_detector.bin",
      () => HttpResponse.error(),
    ),
    http.get(
      "https://raw.githubusercontent.com/xqy2006/ModelTrace/HEAD/data/unified_bank.json",
      () => HttpResponse.arrayBuffer(mockBank("modeltrace.json")),
    ),
  )
  const retryBodies: unknown[] = []
  server.use(
    http.post(route, async ({ request }) => {
      retryBodies.push(await request.json())
      return completion("alias", digits.match[1])
    }),
  )

  await expect(
    run({
      ...target,
      modelId,
      mode: MODE.Explore,
      retry: {
        samples: [2],
        slots: first.slots!,
        requests: first.requests!,
        referenceBanks: ["dubias", "modelTrace"],
      },
    }),
  ).rejects.toThrow("Fingerprint references changed for identity retry")
  expect(retryBodies).toHaveLength(0)
  expect(sent).toBe(3)
})

it("allows a single-bank Explore retry when the unused bank is unavailable", async ({
  onTestFinished,
}) => {
  const run = await coldProbe()
  vi.useFakeTimers({ toFake: ["Date"] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  serveFingerprintDownloads()
  server.use(
    http.get(
      "https://raw.githubusercontent.com/Ikaleio/dubias/HEAD/data/shared_detector.bin",
      () => HttpResponse.error(),
    ),
  )
  let sent = 0
  server.use(
    http.post(route, () => {
      const index = sent++
      return index === 1
        ? HttpResponse.json(
            { error: { message: "Slow down" } },
            { status: 429 },
          )
        : completion("alias", digits.match[index])
    }),
  )
  const modelId = "gpt-9.9"
  const first = await run({ ...target, modelId, mode: MODE.Explore })
  expect(first).toMatchObject({
    valid: 2,
    dubias: { status: "unavailable" },
    modelTrace: { ranking: expect.any(Array) },
  })

  vi.setSystemTime(Date.now() + 6 * 60_000)
  server.use(
    http.get(
      "https://raw.githubusercontent.com/Ikaleio/dubias/HEAD/data/shared_detector.bin",
      () => HttpResponse.error(),
    ),
    http.get(
      "https://raw.githubusercontent.com/xqy2006/ModelTrace/HEAD/data/unified_bank.json",
      () => HttpResponse.arrayBuffer(mockBank("modeltrace.json")),
    ),
  )
  const retryBodies: unknown[] = []
  server.use(
    http.post(route, async ({ request }) => {
      retryBodies.push(await request.json())
      return completion("alias", digits.match[1])
    }),
  )

  const completed = await run({
    ...target,
    modelId,
    mode: MODE.Explore,
    retry: {
      samples: [2],
      slots: first.slots!,
      requests: first.requests!,
      referenceBanks: ["modelTrace"],
    },
  })
  expect(retryBodies).toHaveLength(1)
  expect(completed).toMatchObject({
    valid: 3,
    dubias: { status: "unavailable" },
    modelTrace: { ranking: expect.any(Array) },
  })
})

it("rejects retry snapshots with duplicate sample positions before sending requests", async () => {
  serveFingerprintDownloads()
  let sent = 0
  server.use(
    http.post(route, () => {
      sent++
      return HttpResponse.json(
        { error: { message: "Slow down" } },
        { status: 429 },
      )
    }),
  )
  const first = await runIdentityProbe(target)
  const [one, , three] = first.slots!
  await expect(
    runIdentityProbe({
      ...target,
      retry: {
        samples: [2],
        slots: [one!, one!, three!],
        requests: first.requests!,
      },
    }),
  ).rejects.toThrow("Invalid identity retry state")
  expect(sent).toBe(3)
})

it("keeps the original row if a retry snapshot repeats it", async () => {
  serveFingerprintDownloads()
  let sent = 0
  server.use(
    http.post(route, () => {
      sent++
      return HttpResponse.json(
        { error: { message: "Slow down" } },
        { status: 429 },
      )
    }),
  )
  const first = await runIdentityProbe(target)
  const [one, two, three] = first.requests!
  const retried = await runIdentityProbe({
    ...target,
    retry: {
      samples: [],
      slots: first.slots!,
      requests: [
        { ...one!, sample: 0 },
        one!,
        { ...one!, message: "duplicate" },
        two!,
        three!,
        { ...three!, sample: 4 },
      ],
    },
  })
  expect(sent).toBe(3)
  expect(retried.requests).toEqual(first.requests)
})

it("does not resend when the retry message lost its sample and row lists", async () => {
  serveFingerprintDownloads()
  let sent = 0
  server.use(
    http.post(route, () => {
      const index = sent++
      return index === 1
        ? HttpResponse.json(
            { error: { message: "Slow down" } },
            { status: 429 },
          )
        : completion("keep-model", digits.match[index])
    }),
  )
  const first = await runIdentityProbe(target)
  const retry = { slots: first.slots! } as IdentityRetry
  const retained = await runIdentityProbe({ ...target, retry })
  expect(sent).toBe(3)
  expect(retained).toMatchObject({
    valid: 2,
    ids: first.ids,
    errorCategory: "rate_limit",
  })
  expect(retained.requests).toBeUndefined()
})

it("retains received replies without model IDs when completing their batch", async () => {
  serveFingerprintDownloads()
  let sent = 0
  server.use(
    http.post(route, () => {
      const index = sent++
      return index === 1
        ? HttpResponse.json(
            { error: { message: "Slow down" } },
            { status: 429 },
          )
        : completion(undefined, digits.match[index])
    }),
  )
  const first = await runIdentityProbe(target)
  expect(first.ids).toEqual([{ count: 2, match: false }])
  server.use(
    http.post(route, () => {
      sent++
      return completion(undefined, digits.match[1])
    }),
  )
  const completed = await runIdentityProbe({
    ...target,
    retry: { samples: [2], slots: first.slots!, requests: first.requests! },
  })
  expect(sent).toBe(4)
  expect(completed.valid).toBe(3)
  expect(completed.ids).toEqual([{ count: 3, match: false }])
  expect(completed.slots).toBeUndefined()
})

it.each([undefined, 1])(
  "retains older hidden-ID snapshots with group %s across another failed retry",
  async (group) => {
    serveFingerprintDownloads()
    const connection = { ...target, requestHeaders: { "x-tenant-id": "1" } }
    let sent = 0
    server.use(
      http.post(route, () => {
        const index = sent++
        return index === 1
          ? HttpResponse.json(
              { error: { message: "Slow down" } },
              { status: 429 },
            )
          : completion("gpt-4.1", digits.match[index])
      }),
    )
    const first = await runIdentityProbe(connection)
    expect(first.ids).toEqual([{ hidden: true, count: 2, match: false }])
    const slots = first.slots!.map((slot) =>
      slot.identity?.hidden
        ? {
            ...slot,
            identity: {
              hidden: true,
              match: false,
              ...(group === undefined ? {} : { group }),
            },
          }
        : slot,
    )
    server.use(
      http.post(route, () => {
        sent++
        return HttpResponse.json(
          { error: { message: "Slow down" } },
          { status: 429 },
        )
      }),
    )
    const retained = await runIdentityProbe({
      ...connection,
      retry: { samples: [2], slots, requests: first.requests! },
    })
    expect(sent).toBe(4)
    expect(retained.valid).toBe(2)
    expect(retained.ids).toEqual(
      group === undefined
        ? [
            { hidden: true, count: 1, match: false },
            { hidden: true, count: 1, match: false },
          ]
        : [{ hidden: true, count: 2, match: false }],
    )
    expect(JSON.stringify(retained)).not.toContain("gpt-4.1")
  },
)

it("retains hidden wire-ID grouping without exposing the raw ID on a retry", async () => {
  serveFingerprintDownloads()
  const failing = () =>
    HttpResponse.json({ error: { message: "Slow down" } }, { status: 429 })
  let i = 0
  server.use(
    http.post(route, () =>
      i++ === 1 ? failing() : completion("gpt-4.1", digits.match[i - 1]),
    ),
  )
  const headers = { "x-tenant-id": "1" }
  const first = await runIdentityProbe({ ...target, requestHeaders: headers })
  expect(first.ids).toEqual([{ hidden: true, count: 2, match: false }])
  expect(JSON.stringify(first)).not.toContain("gpt-4.1")
  server.use(http.post(route, failing))
  const retried = await runIdentityProbe({
    ...target,
    requestHeaders: headers,
    retry: {
      samples: [2],
      slots: first.slots!,
      requests: first.requests ?? [],
    },
  })
  expect(retried.valid).toBe(2)
  expect(retried.ids).toEqual([{ hidden: true, count: 2, match: false }])
  expect(JSON.stringify(retried)).not.toContain("gpt-4.1")
})

it.each([
  { model: "gpt-4.1", counts: [3] },
  { model: "gpt-4.1-mini", counts: [2, 1] },
])(
  "groups a hidden model ID across a successful retry of $model",
  async ({ model, counts }) => {
    serveFingerprintDownloads()
    let i = 0
    server.use(
      http.post(route, () => {
        const index = i++
        return index === 1
          ? HttpResponse.json(
              { error: { message: "Slow down" } },
              { status: 429 },
            )
          : completion("gpt-4.1", digits.match[index])
      }),
    )
    const connection = {
      ...target,
      requestHeaders: { "x-tenant-id": "1" },
    }
    const first = await runIdentityProbe(connection)
    expect(first.ids).toEqual([{ hidden: true, count: 2, match: false }])
    expect(JSON.stringify(first)).not.toContain("gpt-4.1")
    server.use(http.post(route, () => completion(model, digits.match[1])))
    // Extension messaging creates a fresh copy of the retained data.
    const retry = JSON.parse(
      JSON.stringify({
        samples: [2],
        slots: first.slots,
        requests: first.requests,
      }),
    )
    const completed = await runIdentityProbe({ ...connection, retry })
    expect(completed.valid).toBe(3)
    expect(completed.ids).toEqual(
      counts.map((count) => ({ hidden: true, count, match: false })),
    )
    expect(completed.slots).toBeUndefined()
    expect(JSON.stringify(completed)).not.toContain("gpt-4.1")
  },
)
