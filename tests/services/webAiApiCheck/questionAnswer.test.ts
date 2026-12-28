import { http, HttpResponse } from "msw"
import { expect, it, onTestFinished, vi } from "vitest"

import {
  API_TYPES,
  API_VERIFICATION_MODES as MODES,
  API_VERIFICATION_REQUEST_PROFILES as PROFILES,
} from "~/services/verification/aiApiVerification/types"
import {
  resolveWebAiApiCheckCancelRunProbeMessage,
  resolveWebAiApiCheckQuestionAnswerMessage,
} from "~/services/verification/webAiApiCheck/background"
import type { ApiCheckQuestionAnswerRequest } from "~/services/verification/webAiApiCheck/types"
import { server } from "~~/tests/msw/server"

it("runs webpage questions through the background and preserves request headers", async () => {
  const sent: unknown[] = []
  const tenants: (string | null)[] = []
  server.use(
    http.post(
      "https://web-question.invalid/v1/chat/completions",
      async ({ request }) => {
        sent.push(await request.json())
        tenants.push(request.headers.get("x-tenant"))
        return HttpResponse.json({
          id: "qa",
          object: "chat.completion",
          created: 0,
          model: "test",
          choices: [
            {
              index: 0,
              finish_reason: "stop",
              message: { role: "assistant", content: "FINAL_ANSWER: 21" },
            },
          ],
        })
      },
    ),
  )
  const response = await resolveWebAiApiCheckQuestionAnswerMessage(
    {
      runId: "qa-run",
      baseUrl: "https://web-question.invalid",
      apiKey: "test-secret",
      modelId: "test",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      mode: MODES.NonStreaming,
      question: "Solve the candy problem.",
      referenceAnswer: "21",
      requestHeaders: { "X-Tenant": "qa-tenant" },
    },
    100,
  )
  expect(response).toMatchObject({
    success: true,
    result: { outcome: "matched", gradingSource: "heuristic" },
  })
  expect(tenants).toEqual(["qa-tenant", "qa-tenant"])
  expect(JSON.stringify(sent[0])).not.toContain("21")
  expect(sent[1]).toMatchObject({
    messages: expect.arrayContaining([
      {
        role: "user",
        content: expect.stringContaining("REFERENCE_ANSWER:\n\n21"),
      },
    ]),
  })
})

it("rejects invalid webpage settings before sending a request", async () => {
  let requests = 0
  server.use(
    http.all("*", () => {
      requests += 1
      return HttpResponse.error()
    }),
  )
  expect(
    await resolveWebAiApiCheckQuestionAnswerMessage({
      runId: "invalid",
      baseUrl: "file:///local",
      apiKey: "key",
      modelId: "test",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      question: "Question",
      referenceAnswer: "",
    }),
  ).toMatchObject({ success: false, error: "Invalid baseUrl" })
  expect(requests).toBe(0)
})

it.each([
  { apiType: "invalid" },
  { mode: "invalid" },
  { requestProfile: "invalid" },
  { question: " " },
  { referenceAnswer: null },
  { apiKey: 123 },
  { modelId: 123 },
  { runId: 123 },
  { runId: " " },
  { baseUrl: 123 },
])(
  "rejects malformed question configuration %j without sending requests",
  async (invalid) => {
    let requests = 0
    server.use(
      http.all("*", () => {
        requests += 1
        return HttpResponse.error()
      }),
    )
    await expect(
      resolveWebAiApiCheckQuestionAnswerMessage({
        runId: "invalid",
        baseUrl: "https://web-question.invalid",
        apiKey: "key",
        modelId: "test",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        question: "Question",
        referenceAnswer: "",
        ...invalid,
      } as unknown as ApiCheckQuestionAnswerRequest),
    ).resolves.toEqual({
      success: false,
      error: "Invalid question test request",
    })
    expect(requests).toBe(0)
  },
)

it.each([false, true])(
  "sanitizes an early question cancellation before generation (custom headers=%s)",
  async (withHeaders) => {
    const runId = "early-question-stop"
    await resolveWebAiApiCheckCancelRunProbeMessage({ runId })
    const result = await resolveWebAiApiCheckQuestionAnswerMessage({
      runId,
      baseUrl: "https://web-question.invalid",
      apiKey: "synthetic-key",
      modelId: "test",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      question: "Question",
      referenceAnswer: "",
      requestHeaders: withHeaders ? { "X-Label": "Probe" } : undefined,
    })
    expect(result).toEqual({
      success: false,
      error: withHeaders ? "[REDACTED] cancelled" : "Probe cancelled",
    })
  },
)

it("sanitizes provider failures without leaking keys or custom header values", async () => {
  server.use(
    http.post("https://web-question.invalid/v1/chat/completions", () =>
      HttpResponse.json(
        { error: { message: "Failed key-secret header-secret" } },
        { status: 500 },
      ),
    ),
  )
  const result = await resolveWebAiApiCheckQuestionAnswerMessage({
    runId: "failure",
    baseUrl: "https://web-question.invalid",
    apiKey: "key-secret",
    modelId: "test",
    apiType: API_TYPES.OPENAI_COMPATIBLE,
    mode: MODES.NonStreaming,
    question: "Question",
    referenceAnswer: "",
    requestHeaders: { "X-Secret": "header-secret" },
  })
  expect(result.success).toBe(false)
  expect(JSON.stringify(result)).toContain("Failed")
  expect(JSON.stringify(result)).not.toContain("key-secret")
  expect(JSON.stringify(result)).not.toContain("header-secret")
})

it.each([
  null,
  "headers",
  [],
  { "X-Test": 123 },
  { " ": "value" },
  { "X-Test\r": "value" },
  { "X-Test": "value\nother" },
])(
  "rejects malformed question headers %j before sending requests",
  async (requestHeaders) => {
    let requests = 0
    server.use(
      http.all("*", () => {
        requests += 1
        return HttpResponse.error()
      }),
    )
    await expect(
      resolveWebAiApiCheckQuestionAnswerMessage({
        runId: "invalid-headers",
        baseUrl: "https://web-question.invalid",
        apiKey: "key",
        modelId: "test",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        question: "Question",
        referenceAnswer: "",
        requestHeaders,
      } as unknown as ApiCheckQuestionAnswerRequest),
    ).resolves.toEqual({
      success: false,
      error: "Invalid request headers",
    })
    expect(requests).toBe(0)
  },
)

it.each([MODES.Streaming, MODES.NonStreaming] as const)(
  "redacts the echoed CLI session in the final %s error without a progress receiver",
  async (mode) => {
    vi.stubEnv("BROWSER", "firefox")
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    let session: string | null = null
    server.use(
      http.post("https://web-question.invalid/v1/responses", ({ request }) => {
        session = request.headers.get("session-id")
        return HttpResponse.json(
          {
            error: {
              message: `Rejected session ${session} key-secret route A Bearer demo1private`,
            },
          },
          { status: 400 },
        )
      }),
    )
    const response = await resolveWebAiApiCheckQuestionAnswerMessage({
      runId: "question-cli-error",
      baseUrl: "https://web-question.invalid",
      apiKey: "key-secret",
      modelId: "test",
      apiType: API_TYPES.OPENAI,
      requestProfile: PROFILES.Codex,
      requestHeaders: { "X-Route": "A", "X-Group": "1" },
      mode,
      question: "Question",
      referenceAnswer: "",
    })
    expect(session).toBeTruthy()
    expect(response).toEqual({
      success: false,
      error:
        "Rejected session [REDACTED] [REDACTED] route [REDACTED] Bearer [REDACTED]",
    })
  },
)
