import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

import { runApiVerificationProbe } from "~/services/verification/aiApiVerification/apiVerificationService"
import { translateApiVerificationSummary } from "~/services/verification/aiApiVerification/i18n"
import {
  API_TYPES,
  API_VERIFICATION_MODES as MODES,
  API_VERIFICATION_PROBE_IDS as PROBES,
  API_VERIFICATION_PROBE_STATUSES as STATUS,
} from "~/services/verification/aiApiVerification/types"
import { server } from "~~/tests/msw/server"

function anthropicEventStream(events: unknown[]) {
  return new HttpResponse(
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  )
}

describe("AI API verification HTTP routing", () => {
  it.each(Object.values(MODES))(
    "reports the last HTTP status after SDK retries for %s",
    async (mode) => {
      let attempts = 0
      const baseUrl = "https://retry-status.example.invalid"
      const message = "This endpoint only allows Claude Code clients"
      server.use(
        http.post(baseUrl + "/v1/chat/completions", () => {
          attempts++
          return HttpResponse.json(
            { error: { message } },
            {
              status: attempts === 1 ? 502 : 503,
              headers: { "retry-after-ms": "1" },
            },
          )
        }),
      )
      const result = await runApiVerificationProbe({
        baseUrl,
        apiKey: "synthetic",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        modelId: "test",
        probeId: PROBES.TextGeneration,
        mode,
      })
      expect(attempts).toBe(3)
      expect(result).toMatchObject({
        status: STATUS.Fail,
        summary: expect.stringContaining(message),
        output: { inferredHttpStatus: 503 },
      })
    },
  )

  it.each(Object.values(MODES))(
    "preserves Vercel credit-card recovery details in the displayed %s failure",
    async (mode) => {
      const message =
        "AI Gateway requires a valid credit card on file to service requests. Please visit https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai%3Fmodal%3Dadd-credit-card to add a card and unlock your free credits."
      const safeMessage =
        "AI Gateway requires a valid credit card on file to service requests. Please visit https://vercel.com/d to add a card and unlock your free credits."
      server.use(
        http.post(
          "https://vercel-gateway.example.invalid/v1/chat/completions",
          () =>
            HttpResponse.json(
              { error: { message, type: "customer_verification_required" } },
              { status: 403 },
            ),
        ),
      )
      const result = await runApiVerificationProbe({
        baseUrl: "https://vercel-gateway.example.invalid",
        apiKey: "sk-synthetic",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        modelId: "openai/gpt-test",
        probeId: PROBES.TextGeneration,
        mode,
      })
      expect(result).toMatchObject({
        status: STATUS.Fail,
        summary: safeMessage,
        summaryKey: "verifyDialog.summaries.forbidden",
        output: { inferredHttpStatus: 403 },
      })
      const displayed = translateApiVerificationSummary(
        (() => "Forbidden (403): access denied") as any,
        result.summaryKey!,
        result.summaryParams,
        result.summary,
      )
      expect(displayed).toContain(safeMessage)
    },
  )

  it("keeps the upstream model order instead of preferring known model brands", async () => {
    server.use(
      http.get("https://model-order.example.com/v1/models", () =>
        HttpResponse.json({
          data: [{ id: "custom-deployment" }, { id: "gpt-4o" }],
        }),
      ),
    )
    const result = await runApiVerificationProbe({
      baseUrl: "https://model-order.example.com",
      apiKey: "test",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      probeId: PROBES.Models,
    })
    expect(result).toMatchObject({
      status: "pass",
      output: {
        suggestedModelId: "custom-deployment",
        modelIdsPreview: ["custom-deployment", "gpt-4o"],
      },
    })
  })

  it("classifies an HTTP 200 model list business error with network wording as upstream", async () => {
    const message = "Failed to fetch model list from upstream: HTTP 503"
    const baseUrl = "https://model-list.example.invalid"
    server.use(
      http.get(`${baseUrl}/v1/models`, () =>
        HttpResponse.json(
          { success: false, message, data: null },
          { status: 200 },
        ),
      ),
    )

    const result = await runApiVerificationProbe({
      baseUrl,
      apiKey: "test",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      probeId: PROBES.Models,
    })

    expect(result).toMatchObject({
      status: STATUS.Fail,
      summary: message,
      output: { failureKind: "upstream" },
    })
  })

  it("uses streaming directly when a Chat Completions endpoint requires it", async () => {
    const requestBodies: unknown[] = []
    server.use(
      http.post(
        "https://chat-stream.example.invalid/v1/chat/completions",
        async ({ request }) => {
          const body = (await request.json()) as { stream?: boolean }
          requestBodies.push(body)
          if (!body.stream) {
            return HttpResponse.json(
              { error: { message: "'stream' must be true" } },
              { status: 400 },
            )
          }
          const chunks = [
            {
              id: "chatcmpl-test",
              object: "chat.completion.chunk",
              created: 0,
              model: "chat-model",
              choices: [
                {
                  index: 0,
                  delta: { role: "assistant", content: "OK" },
                  finish_reason: null,
                },
              ],
            },
            {
              id: "chatcmpl-test",
              object: "chat.completion.chunk",
              created: 0,
              model: "chat-model",
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            },
          ]
          return new HttpResponse(
            chunks
              .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
              .join("") + "data: [DONE]\n\n",
            { headers: { "Content-Type": "text/event-stream" } },
          )
        },
      ),
    )

    const result = await runApiVerificationProbe({
      baseUrl: "https://chat-stream.example.invalid",
      apiKey: "sk-synthetic",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      modelId: "chat-model",
      probeId: PROBES.TextGeneration,
    })

    expect(result, result.summary).toMatchObject({
      status: "pass",
      output: { text: "OK" },
    })
    expect(requestBodies).toHaveLength(1)
    expect(requestBodies[0]).toMatchObject({
      stream: true,
      model: "chat-model",
    })
  })

  it("sends Volcengine Ark Coding Plan text generation below its complete OpenAI-compatible prefix", async () => {
    const hit = vi.fn()
    server.use(
      http.post(
        "https://volcengine-coding-plan.example.invalid/api/coding/v3/chat/completions",
        () => {
          hit()
          return HttpResponse.json({
            id: "chatcmpl-test",
            object: "chat.completion",
            created: 0,
            model: "coding-model",
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "OK" },
                finish_reason: "stop",
              },
            ],
            usage: {
              prompt_tokens: 1,
              completion_tokens: 1,
              total_tokens: 2,
            },
          })
        },
      ),
    )

    await expect(
      runApiVerificationProbe({
        baseUrl: "https://volcengine-coding-plan.example.invalid/api/coding/v3",
        mode: MODES.NonStreaming,
        apiKey: "sk-synthetic",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        modelId: "coding-model",
        probeId: PROBES.TextGeneration,
      }),
    ).resolves.toMatchObject({
      id: "text-generation",
      status: "pass",
    })
    expect(hit).toHaveBeenCalledOnce()
  })

  it("sends Volcengine Ark Anthropic text generation through its compatible prefix", async () => {
    const authHeaders: Array<{
      authorization: string | null
      apiKey: string | null
    }> = []
    server.use(
      http.post(
        "https://ark.cn-beijing.volces.com/api/compatible/v1/messages",
        ({ request }) => {
          authHeaders.push({
            authorization: request.headers.get("authorization"),
            apiKey: request.headers.get("x-api-key"),
          })
          if (!request.headers.has("authorization")) {
            return HttpResponse.json(
              { error: { message: "use bearer authentication" } },
              { status: 401 },
            )
          }
          return HttpResponse.json(
            { error: { message: "synthetic rejection" } },
            { status: 400 },
          )
        },
      ),
    )

    await runApiVerificationProbe({
      baseUrl: "https://ark.cn-beijing.volces.com/api/compatible",
      apiKey: "sk-synthetic",
      apiType: API_TYPES.ANTHROPIC,
      modelId: "claude-test",
      probeId: PROBES.TextGeneration,
    })

    await runApiVerificationProbe({
      baseUrl: "https://ark.cn-beijing.volces.com/api/compatible",
      apiKey: "sk-synthetic",
      apiType: API_TYPES.ANTHROPIC,
      modelId: "claude-test",
      probeId: PROBES.TextGeneration,
    })

    expect(authHeaders).toEqual([
      { authorization: null, apiKey: "sk-synthetic" },
      { authorization: "Bearer sk-synthetic", apiKey: null },
      { authorization: "Bearer sk-synthetic", apiKey: null },
    ])
  })

  it("does not replay non-401 Anthropic failures with another credential", async () => {
    const authHeaders: Array<{
      authorization: string | null
      apiKey: string | null
    }> = []
    server.use(
      http.post(
        "https://anthropic-compatible.example.invalid/v1/messages",
        ({ request }) => {
          authHeaders.push({
            authorization: request.headers.get("authorization"),
            apiKey: request.headers.get("x-api-key"),
          })
          return HttpResponse.json(
            { error: { message: "synthetic rejection" } },
            { status: 403 },
          )
        },
      ),
    )

    await runApiVerificationProbe({
      baseUrl: "https://anthropic-compatible.example.invalid",
      apiKey: "sk-synthetic",
      apiType: API_TYPES.ANTHROPIC,
      modelId: "claude-test",
      probeId: PROBES.TextGeneration,
    })

    expect(authHeaders).toEqual([
      { authorization: null, apiKey: "sk-synthetic" },
    ])
  })

  it("uses Anthropic streaming for text responses with unsigned thinking blocks", async () => {
    let requestBody: unknown
    server.use(
      http.post(
        "https://anthropic-stream.example.invalid/v1/messages",
        async ({ request }) => {
          requestBody = await request.json()
          return anthropicEventStream([
            {
              type: "message_start",
              message: {
                id: "msg-test",
                type: "message",
                role: "assistant",
                model: "deepseek-test",
                content: [],
                stop_reason: null,
                stop_sequence: null,
                usage: { input_tokens: 88, output_tokens: 0 },
              },
            },
            {
              type: "content_block_start",
              index: 0,
              content_block: { type: "thinking", thinking: "" },
            },
            {
              type: "content_block_delta",
              index: 0,
              delta: {
                type: "thinking_delta",
                thinking: "Reply exactly OK.",
              },
            },
            { type: "content_block_stop", index: 0 },
            {
              type: "content_block_start",
              index: 1,
              content_block: { type: "text", text: "" },
            },
            {
              type: "content_block_delta",
              index: 1,
              delta: { type: "text_delta", text: "OK" },
            },
            { type: "content_block_stop", index: 1 },
            {
              type: "message_delta",
              delta: { stop_reason: "end_turn", stop_sequence: null },
              usage: { output_tokens: 16 },
            },
            { type: "message_stop" },
          ])
        },
      ),
    )

    await expect(
      runApiVerificationProbe({
        baseUrl: "https://anthropic-stream.example.invalid",
        apiKey: "sk-synthetic",
        apiType: API_TYPES.ANTHROPIC,
        modelId: "deepseek-test",
        probeId: PROBES.TextGeneration,
      }),
    ).resolves.toMatchObject({
      id: "text-generation",
      status: "pass",
      output: { text: "OK" },
    })
    expect(requestBody).toMatchObject({ stream: true })
  })

  it("uses Anthropic streaming for tool calls with unsigned thinking blocks", async () => {
    let requestBody: unknown
    server.use(
      http.post(
        "https://anthropic-tool-stream.example.invalid/v1/messages",
        async ({ request }) => {
          requestBody = await request.json()
          return anthropicEventStream([
            {
              type: "message_start",
              message: {
                id: "msg-tool-test",
                type: "message",
                role: "assistant",
                model: "deepseek-test",
                content: [],
                stop_reason: null,
                stop_sequence: null,
                usage: { input_tokens: 354, output_tokens: 0 },
              },
            },
            {
              type: "content_block_start",
              index: 0,
              content_block: { type: "thinking", thinking: "" },
            },
            {
              type: "content_block_delta",
              index: 0,
              delta: {
                type: "thinking_delta",
                thinking: "Call the tool once.",
              },
            },
            { type: "content_block_stop", index: 0 },
            {
              type: "content_block_start",
              index: 1,
              content_block: {
                type: "tool_use",
                id: "call-test",
                name: "verify_tool",
                input: {},
              },
            },
            { type: "content_block_stop", index: 1 },
            {
              type: "message_delta",
              delta: { stop_reason: "tool_use", stop_sequence: null },
              usage: { output_tokens: 51 },
            },
            { type: "message_stop" },
          ])
        },
      ),
    )

    await expect(
      runApiVerificationProbe({
        baseUrl: "https://anthropic-tool-stream.example.invalid",
        apiKey: "sk-synthetic",
        apiType: API_TYPES.ANTHROPIC,
        modelId: "deepseek-test",
        probeId: PROBES.ToolCalling,
      }),
    ).resolves.toMatchObject({
      id: "tool-calling",
      status: "pass",
      output: {
        toolCalls: [expect.objectContaining({ toolName: "verify_tool" })],
      },
    })
    expect(requestBody).toMatchObject({ stream: true })
  })
})
