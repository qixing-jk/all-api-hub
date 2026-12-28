import { http, HttpResponse } from "msw"
import { describe, expect, it, onTestFinished, vi } from "vitest"

import { runApiVerificationProbe } from "~/services/verification/aiApiVerification/apiVerificationService"
import {
  API_TYPES,
  API_VERIFICATION_MODES as MODES,
  API_VERIFICATION_PROBE_IDS as PROBES,
  API_VERIFICATION_REQUEST_PROFILES as PROFILES,
} from "~/services/verification/aiApiVerification/types"
import { server } from "~~/tests/msw/server"
import {
  eventStream,
  textResponse,
  textResponseEvents,
} from "~~/tests/test-utils/responsesApi"

function requireStreamingResponses(events: unknown[]) {
  const requestBodies: Record<string, unknown>[] = []
  server.use(
    http.post(
      "https://responses-stream.example.invalid/v1/responses",
      async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        requestBodies.push(body)
        if (body.stream !== true) {
          return HttpResponse.json(
            { error: { message: "Stream must be set to true" } },
            { status: 400 },
          )
        }
        return eventStream(events)
      },
    ),
  )
  return requestBodies
}

describe("OpenAI Responses verification HTTP behavior", () => {
  it("keeps successful non-streaming requests to one attempt", async () => {
    const requestBodies: unknown[] = []
    server.use(
      http.post(
        "https://responses-stream.example.invalid/v1/responses",
        async ({ request }) => {
          const body = (await request.json()) as { stream?: boolean }
          requestBodies.push(body)
          if (body.stream === true) {
            return HttpResponse.json(
              { error: { message: "Streaming is not supported" } },
              { status: 400 },
            )
          }
          return HttpResponse.json(textResponse("OK"))
        },
      ),
    )

    const result = await runApiVerificationProbe({
      baseUrl: "https://responses-stream.example.invalid",
      apiKey: "sk-synthetic",
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
      probeId: PROBES.TextGeneration,
      mode: MODES.NonStreaming,
    })

    expect(result, result.summary).toMatchObject({
      status: "pass",
      output: { text: "OK" },
    })
    expect(requestBodies).toHaveLength(1)
    expect(requestBodies[0]).not.toHaveProperty("stream", true)
  })

  describe.each([undefined, PROFILES.Codex] as const)(
    "profile %s",
    (requestProfile) => {
      it.each([
        {
          probeId: PROBES.TextGeneration,
          text: "OK",
          output: { text: "OK" },
        },
        {
          probeId: PROBES.StructuredOutput,
          text: '{"ok":true}',
          output: { output: { ok: true } },
        },
      ] as const)(
        "verifies streamed $probeId output directly",
        async ({ probeId, text, output }) => {
          vi.stubEnv("BROWSER", "firefox")
          onTestFinished(() => {
            vi.unstubAllEnvs()
          })
          const requestBodies = requireStreamingResponses(
            textResponseEvents(text),
          )

          const result = await runApiVerificationProbe({
            baseUrl: "https://responses-stream.example.invalid",
            apiKey: "sk-synthetic",
            apiType: API_TYPES.OPENAI,
            modelId: "gpt-test",
            probeId,
            requestProfile,
          })

          expect(result, result.summary).toMatchObject({
            id: probeId,
            status: "pass",
            output,
          })
          expect(requestBodies).toHaveLength(1)
          if (!requestProfile) {
            expect(requestBodies[0]).not.toHaveProperty("tools")
            expect(requestBodies[0]).toHaveProperty("stream", true)
          } else
            expect(requestBodies[0]).toMatchObject({
              stream: true,
              tools: [{ name: "verify_tool" }],
              tool_choice: "auto",
            })
        },
      )
    },
  )
  it("executes tool calls returned by a streaming test", async () => {
    const toolCall = {
      type: "function_call",
      id: "fc-test",
      call_id: "call-test",
      name: "verify_tool",
      arguments: "{}",
      status: "completed",
    }
    const response = { ...textResponse(""), output: [toolCall] }
    const requestBodies = requireStreamingResponses([
      {
        type: "response.created",
        response: {
          ...response,
          status: "in_progress",
          output: [],
          usage: null,
        },
      },
      {
        type: "response.output_item.added",
        output_index: 0,
        item: { ...toolCall, status: "in_progress", arguments: "" },
      },
      {
        type: "response.function_call_arguments.delta",
        item_id: toolCall.id,
        output_index: 0,
        delta: "{}",
      },
      { type: "response.output_item.done", output_index: 0, item: toolCall },
      { type: "response.completed", response },
    ])

    const result = await runApiVerificationProbe({
      baseUrl: "https://responses-stream.example.invalid",
      apiKey: "sk-synthetic",
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
      probeId: PROBES.ToolCalling,
    })

    expect(result, result.summary).toMatchObject({
      status: "pass",
      output: {
        toolCalls: [{ toolName: "verify_tool", input: {} }],
        toolResults: [
          { toolName: "verify_tool", output: { now: expect.any(String) } },
        ],
      },
    })
    expect(requestBodies).toHaveLength(1)
    expect(requestBodies[0]).toHaveProperty("stream", true)
  })

  it.each([
    { status: 400, message: "Unknown model" },
    { status: 422, message: "stream must be set to false" },
    { status: 401, message: "Stream must be set to true" },
    { status: 403, message: "Stream must be set to true" },
    { status: 429, message: "Stream must be set to true" },
    { status: 500, message: "Stream must be set to true" },
  ])(
    "does not change response mode for $status: $message",
    async ({ status, message }) => {
      const requestBodies: Record<string, unknown>[] = []
      server.use(
        http.post(
          "https://responses-stream.example.invalid/v1/responses",
          async ({ request }) => {
            requestBodies.push(
              (await request.json()) as Record<string, unknown>,
            )
            return HttpResponse.json(
              { error: { message } },
              { status, headers: { "Retry-After": "0" } },
            )
          },
        ),
      )

      const result = await runApiVerificationProbe({
        baseUrl: "https://responses-stream.example.invalid",
        apiKey: "sk-synthetic",
        apiType: API_TYPES.OPENAI,
        modelId: "gpt-test",
        probeId: PROBES.TextGeneration,
      })

      expect(result.status).toBe("fail")
      expect(requestBodies.length).toBeGreaterThan(0)
      for (const body of requestBodies) {
        expect(body).toHaveProperty("stream", true)
      }
    },
  )

  it("preserves sources returned by a streaming web-search test", async () => {
    const textEvents = textResponseEvents("AI SDK news")
    const requestBodies = requireStreamingResponses([
      {
        type: "response.output_item.added",
        output_index: 1,
        item: {
          id: "search-test",
          type: "web_search_call",
          status: "in_progress",
        },
      },
      {
        type: "response.output_item.done",
        output_index: 1,
        item: {
          id: "search-test",
          type: "web_search_call",
          status: "completed",
          action: { type: "search", query: "AI SDK news" },
        },
      },
      ...textEvents.slice(0, -2),
      {
        type: "response.output_text.annotation.added",
        item_id: "msg-test",
        output_index: 0,
        content_index: 0,
        annotation_index: 0,
        annotation: {
          type: "url_citation",
          start_index: 0,
          end_index: 11,
          url: "https://news.example.invalid/ai-sdk",
          title: "AI SDK news",
        },
      },
      ...textEvents.slice(-2),
    ])

    const result = await runApiVerificationProbe({
      baseUrl: "https://responses-stream.example.invalid",
      apiKey: "sk-synthetic",
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
      probeId: PROBES.WebSearch,
    })

    expect(result, result.summary).toMatchObject({
      status: "pass",
      output: {
        sourcesCount: 1,
        sourcesPreview: [
          {
            sourceType: "url",
            url: "https://news.example.invalid/ai-sdk",
            title: "AI SDK news",
          },
        ],
      },
    })
    expect(requestBodies).toHaveLength(1)
    expect(requestBodies[0]).toHaveProperty("stream", true)
  })

  it("preserves the upstream failure when a streaming test is rejected", async () => {
    const requestBodies: unknown[] = []
    server.use(
      http.post(
        "https://responses-stream.example.invalid/v1/responses",
        async ({ request }) => {
          const body = (await request.json()) as { stream?: boolean }
          requestBodies.push(body)
          return HttpResponse.json(
            {
              error: {
                message: body.stream
                  ? "Access denied sk-synthetic"
                  : "Stream must be set to true",
              },
            },
            { status: body.stream ? 403 : 400 },
          )
        },
      ),
    )

    const result = await runApiVerificationProbe({
      baseUrl: "https://responses-stream.example.invalid",
      apiKey: "sk-synthetic",
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
      probeId: PROBES.TextGeneration,
    })

    expect(result).toMatchObject({
      status: "fail",
      summaryKey: "verifyDialog.summaries.forbidden",
      output: { inferredHttpStatus: 403 },
    })
    expect(result.summary).toContain("Access denied")
    expect(result.summary).not.toContain("sk-synthetic")
    expect(requestBodies).toHaveLength(1)
  })

  it("rejects partial output without replaying an errored stream", async () => {
    const requestBodies = requireStreamingResponses([
      ...textResponseEvents("OK").slice(0, -2),
      {
        type: "error",
        sequence_number: 4,
        error: {
          type: "server_error",
          code: "server_error",
          message: "Generation failed sk-synthetic",
        },
      },
    ])

    const result = await runApiVerificationProbe({
      baseUrl: "https://responses-stream.example.invalid",
      apiKey: "sk-synthetic",
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
      probeId: PROBES.TextGeneration,
    })

    expect(result.status).toBe("fail")
    expect(result.summary).not.toContain("sk-synthetic")
    expect(requestBodies).toHaveLength(1)
  })
})
