import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { runApiVerificationProbe } from "~/services/verification/aiApiVerification/apiVerificationService"
import {
  API_TYPES,
  API_VERIFICATION_MODES as MODES,
  API_VERIFICATION_PROBE_IDS as PROBES,
  API_VERIFICATION_REQUEST_PROFILES as PROFILES,
} from "~/services/verification/aiApiVerification/types"
import { server } from "~~/tests/msw/server"
import { eventStream, textResponse } from "~~/tests/test-utils/responsesApi"

const baseUrl = "https://profile.example.invalid"

const optionalClock = {
  tools: [
    {
      type: "function",
      name: "verify_tool",
      parameters: { type: "object", properties: {} },
    },
  ],
  tool_choice: "auto",
}

const claudeClock = {
  tools: [
    { name: "verify_tool", input_schema: { type: "object", properties: {} } },
  ],
  tool_choice: { type: "auto" },
}

const geminiClock = {
  tools: [
    {
      functionDeclarations: [
        {
          name: "verify_tool",
          parametersJsonSchema: { type: "object", properties: {} },
        },
      ],
    },
  ],
  toolConfig: { functionCallingConfig: { mode: "AUTO" } },
}

function claudeReply(block: { type: string; [key: string]: unknown }) {
  return HttpResponse.json({
    id: "msg-test",
    type: "message",
    role: "assistant",
    model: "claude-test",
    content: [block],
    stop_reason: block.type === "tool_use" ? "tool_use" : "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  })
}

function geminiReply(part: Record<string, unknown>, streaming = false) {
  const response = {
    candidates: [
      { content: { role: "model", parts: [part] }, finishReason: "STOP" },
    ],
  }
  return streaming ? eventStream([response]) : HttpResponse.json(response)
}

describe("verification CLI request profiles", () => {
  it("scopes the OpenCode session and product agent to opencode.ai", async () => {
    const seen: Array<{
      session: string | null
      agent: string | null
      retained?: string | null
    }> = []
    const openCodeBaseUrl = "https://opencode.ai/inference/go"
    const gatewayBaseUrl = "https://gateway.example.invalid"
    server.use(
      http.post(openCodeBaseUrl + "/v1/chat/completions", ({ request }) => {
        seen.push({
          session: request.headers.get("x-opencode-session"),
          agent: request.headers.get("user-agent"),
        })
        return HttpResponse.json(textResponse("OK"))
      }),
      http.post(gatewayBaseUrl + "/v1/chat/completions", ({ request }) => {
        seen.push({
          session: request.headers.get("x-opencode-session"),
          agent: request.headers.get("user-agent"),
        })
        return HttpResponse.json(textResponse("OK"))
      }),
      http.get(openCodeBaseUrl + "/v1/models", ({ request }) => {
        seen.push({
          session: request.headers.get("x-opencode-session"),
          agent: request.headers.get("user-agent"),
          retained: request.headers.get("x-retained-fixture"),
        })
        return HttpResponse.json({ data: [{ id: "test-model" }] })
      }),
    )
    for (const baseUrl of [openCodeBaseUrl, gatewayBaseUrl])
      await runApiVerificationProbe({
        baseUrl,
        apiKey: "synthetic-key",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        probeId: PROBES.TextGeneration,
        modelId: "test-model",
        mode: MODES.NonStreaming,
        requestProfile: PROFILES.OpenCode,
      })
    await runApiVerificationProbe({
      baseUrl: openCodeBaseUrl,
      apiKey: "synthetic-key",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      probeId: PROBES.Models,
      requestProfile: PROFILES.OpenCode,
      requestHeaders: { "x-retained-fixture": "preserve-me" },
    })

    expect(seen[0]?.session).toMatch(/^[0-9a-f-]{36}$/i)
    expect(seen[0]?.agent).toBe("All-API-Hub/4.17.0 (OpenCode-compatible)")
    expect(seen[1]?.session).toBeNull()
    expect(seen[1]?.agent).not.toContain("All-API-Hub")
    expect(seen[2]?.session).toBeNull()
    expect(seen[2]?.agent ?? "").not.toContain("All-API-Hub")
    expect(seen[2]?.retained).toBe("preserve-me")
  })

  it.each([
    { apiType: API_TYPES.OPENAI_COMPATIBLE, path: "/chat/completions" },
    { apiType: API_TYPES.OPENAI, path: "/responses" },
  ])(
    "sends OpenCode $path on Safari without network-rule permission",
    async ({ apiType, path }) => {
      vi.stubEnv("BROWSER", "safari")
      const contains = vi.fn().mockResolvedValue(false)
      const updateSessionRules = vi.fn().mockResolvedValue(undefined)
      vi.stubGlobal("chrome", {
        runtime: { id: "safari-extension-fixture" },
        permissions: { contains },
        declarativeNetRequest: { updateSessionRules },
      })
      const baseUrl = "https://opencode.ai/inference/go"
      const received: Headers[] = []
      server.use(
        http.post(baseUrl + "/v1" + path, ({ request }) => {
          received.push(request.headers)
          return HttpResponse.json(
            apiType === API_TYPES.OPENAI
              ? textResponse("OK")
              : {
                  choices: [
                    {
                      index: 0,
                      message: { role: "assistant", content: "OK" },
                      finish_reason: "stop",
                    },
                  ],
                },
          )
        }),
      )

      const result = await runApiVerificationProbe({
        apiType,
        baseUrl,
        apiKey: "synthetic-key",
        probeId: PROBES.TextGeneration,
        modelId: "gpt-test",
        mode: MODES.NonStreaming,
        requestProfile: PROFILES.OpenCode,
      })

      expect(result, result.summary).toMatchObject({
        status: "pass",
        requestProfile: PROFILES.OpenCode,
      })
      expect(received).toHaveLength(1)
      expect(received[0]?.get("x-opencode-session")).toMatch(/^[0-9a-f-]{36}$/i)
      expect(received[0]?.get("authorization")).toBe("Bearer synthetic-key")
      expect(received[0]?.get("user-agent") ?? "").not.toContain(
        "OpenCode-compatible",
      )
      expect(updateSessionRules).not.toHaveBeenCalled()
    },
  )

  it("keeps OpenCode headers out of OpenAI embeddings", async () => {
    const baseUrl = "https://opencode.ai/inference/go"
    const received: Headers[] = []
    server.use(
      http.post(baseUrl + "/v1/embeddings", ({ request }) => {
        received.push(request.headers)
        return HttpResponse.json({
          object: "list",
          data: [{ object: "embedding", index: 0, embedding: [0.2, 0.4] }],
          usage: { prompt_tokens: 1, total_tokens: 1 },
        })
      }),
    )

    const result = await runApiVerificationProbe({
      apiType: API_TYPES.OPENAI,
      baseUrl,
      apiKey: "synthetic-key",
      probeId: PROBES.Embedding,
      modelId: "text-embedding-fixture",
      requestProfile: PROFILES.OpenCode,
    })

    expect(result, result.summary).toMatchObject({ status: "pass" })
    expect(received).toHaveLength(1)
    expect(received[0]?.get("authorization")).toBe("Bearer synthetic-key")
    expect(received[0]?.has("x-opencode-session")).toBe(false)
    expect(received[0]?.get("user-agent") ?? "").not.toContain(
      "OpenCode-compatible",
    )
  })

  it("keeps an opaque Codex turn override private during model discovery", async () => {
    const turn = "x-codex-turn-metadata"
    const value = "opaque-turn"
    let received: string | null = null
    server.use(
      http.get(baseUrl + "/v1/models", ({ request }) => {
        received = request.headers.get(turn)
        return HttpResponse.json(
          { error: { message: `Rejected ${received}` } },
          { status: 400 },
        )
      }),
    )
    const result = await runApiVerificationProbe({
      baseUrl,
      apiKey: "synthetic-key",
      apiType: API_TYPES.OPENAI,
      probeId: PROBES.Models,
      requestProfile: PROFILES.Codex,
      requestProfileEnhanced: true,
      requestHeaders: { [turn]: value },
    })
    expect(received).toBe(value)
    expect(result.summary).toContain("Rejected [REDACTED]")
    expect(JSON.stringify(result)).not.toContain(value)
  })

  it("does not send a placeholder model in the Gemini CLI discovery header", async () => {
    let agent: string | null = null
    server.use(
      http.get(baseUrl + "/v1beta/models", ({ request }) => {
        agent = request.headers.get("user-agent")
        return HttpResponse.json({ models: [{ name: "models/gemini-test" }] })
      }),
    )
    const result = await runApiVerificationProbe({
      baseUrl,
      apiKey: "synthetic-key",
      apiType: API_TYPES.GOOGLE,
      probeId: PROBES.Models,
      requestProfile: PROFILES.Gemini,
    })
    expect(result.status).toBe("pass")
    expect(agent).toMatch(/^GeminiCLI\/[^/]+\/ \(/)
  })

  it.each([PROBES.Models, PROBES.StructuredOutput, PROBES.WebSearch] as const)(
    "redacts overridden fingerprints and session IDs in %s diagnostics",
    async (probeId) => {
      const reason = "Agent clients are required (10020)"
      server.use(
        http.all(baseUrl + "/v1/*", ({ request }) => {
          const sessionId = request.headers.get("x-claude-code-session-id")
          const custom = request.headers.get("x-stainless-lang")
          return HttpResponse.json(
            {
              type: "error",
              error: {
                type: "invalid_request_error",
                message: `${reason} ${sessionId} ${custom}`,
              },
            },
            { status: 400 },
          )
        }),
      )
      const result = await runApiVerificationProbe({
        baseUrl,
        apiKey: "synthetic-key",
        requestHeaders: { "X-Stainless-Lang": "private-override" },
        apiType:
          probeId === PROBES.WebSearch ? API_TYPES.OPENAI : API_TYPES.ANTHROPIC,
        modelId: "test-model",
        probeId,
        requestProfile: PROFILES.Claude,
        requestProfileEnhanced: true,
        mode: MODES.NonStreaming,
      })
      expect(result.summary).toContain(reason + " [REDACTED] [REDACTED]")
      expect(JSON.stringify(result)).not.toContain("private-override")
      if (probeId !== PROBES.Models)
        expect(result.generation?.parts?.at(-1)).toMatchObject({
          type: "error",
          text: result.summary,
        })
    },
  )

  describe.each([PROBES.TextGeneration, PROBES.ToolCalling] as const)(
    "Claude %s gateway failures",
    (probeId) => {
      describe.each([
        ["X-App", "cli", "Agent [REDACTED]ents are required"],
        ["X-Private", "Bearer private-value", "Agent clients are required"],
        ["X-Group", "1", "Agent clients are required"],
        ["X-Route", "A", "[REDACTED]gent clients are required"],
      ] as const)("custom header %s", (header, value, display) => {
        it.each([
          [MODES.Streaming, false],
          [MODES.NonStreaming, false],
          [MODES.Streaming, true],
          [MODES.NonStreaming, true],
        ] as const)(
          "keeps %s errors safe (enhanced %s)",
          async (mode, requestProfileEnhanced) => {
            const onProgress = vi.fn()
            const headers: Record<string, string> = { [header]: value }
            if (header === "X-Group")
              headers["X-Private"] = "Bearer demo1private"
            const echoed: Record<string, string | null> = {}
            let session: string | null = null
            server.use(
              http.post(`${baseUrl}/v1/messages`, ({ request }) => {
                for (const name of Object.keys(headers))
                  echoed[name] = request.headers.get(name)
                session = request.headers.get("x-claude-code-session-id")
                const echo = echoed["X-Private"] ?? echoed[header]
                return HttpResponse.json(
                  {
                    type: "error",
                    error: {
                      type: "invalid_request_error",
                      message:
                        header === "X-Route"
                          ? "Agent clients are required"
                          : `Agent clients are required: ${echo} ${session} synthetic-key token=unknown-token`,
                    },
                  },
                  { status: 400 },
                )
              }),
            )
            const result = await runApiVerificationProbe({
              baseUrl,
              apiKey: "synthetic-key",
              requestHeaders: headers,
              apiType: API_TYPES.ANTHROPIC,
              modelId: "claude-test",
              probeId,
              requestProfile: PROFILES.Claude,
              requestProfileEnhanced,
              mode,
              onProgress,
            })
            expect(echoed).toEqual(headers)
            expect(session).toBeTruthy()
            const expected =
              header === "X-Route"
                ? display
                : `${display}: [REDACTED] [REDACTED] [REDACTED] token=[REDACTED]`
            expect.soft(result.summary).toBe(expected)
            const error = { type: "error", text: expected }
            expect.soft(result.generation?.parts).toMatchObject([error])
            expect
              .soft(onProgress.mock.calls.at(-1)?.[0].parts)
              .toMatchObject([error])
            for (const [progress] of onProgress.mock.calls)
              if (progress.parts.length)
                expect.soft(progress.parts).toMatchObject([error])
            const published = JSON.stringify([result, onProgress.mock.calls])
            if (value.length > 1) expect(published).not.toContain(value)
            expect(published).not.toContain(session)
            expect(published).not.toMatch(
              /synthetic-key|Bearer demo1private|demo|private|unknown-token/,
            )
          },
        )
      })

      it.each([
        [MODES.Streaming, false, "Agent clients are required"],
        [MODES.NonStreaming, false, "Agent clients are required"],
        [MODES.Streaming, true, "Agent clients are required"],
        [MODES.NonStreaming, true, "Agent clients are required"],
        [MODES.Streaming, true, "需要 agents 客户端，编号 10020"],
        [MODES.NonStreaming, true, "需要 agents 客户端，编号 10020"],
      ] as const)(
        "keeps %s diagnostics consistent (enhanced %s): %s",
        async (mode, requestProfileEnhanced, reason) => {
          server.use(
            http.post(`${baseUrl}/v1/messages`, () =>
              HttpResponse.json(
                {
                  type: "error",
                  error: {
                    type: "invalid_request_error",
                    message: reason + " synthetic-key private-header",
                  },
                },
                { status: 400 },
              ),
            ),
          )
          const result = await runApiVerificationProbe({
            baseUrl,
            apiKey: "synthetic-key",
            requestHeaders: { "x-custom": "private-header" },
            apiType: API_TYPES.ANTHROPIC,
            modelId: "claude-test",
            probeId,
            requestProfile: PROFILES.Claude,
            requestProfileEnhanced,
            mode,
          })
          expect(result.summary).toBe(reason + " [REDACTED] [REDACTED]")
          expect(result.generation?.parts?.at(-1)).toMatchObject({
            type: "error",
            text: result.summary,
          })
          expect(JSON.stringify(result)).not.toMatch(
            /synthetic-key|private-header/,
          )
        },
      )
    },
  )

  it("retains client identity on an enhanced model-list result", async () => {
    server.use(
      http.get(`${baseUrl}/v1/models`, () =>
        HttpResponse.json({ data: [{ id: "model" }] }),
      ),
    )
    const result = await runApiVerificationProbe({
      apiType: API_TYPES.OPENAI,
      baseUrl,
      apiKey: "synthetic-key",
      probeId: PROBES.Models,
      requestProfile: PROFILES.Codex,
      requestProfileEnhanced: true,
    })
    expect(result).toMatchObject({
      id: PROBES.Models,
      status: "pass",
      requestProfile: PROFILES.Codex,
      requestProfileEnhanced: true,
    })
  })

  beforeEach(() => {
    // Exercise real HTTP through the public service. Receiving-server browser
    // coverage separately verifies Chromium's DNR-backed User-Agent transport.
    vi.stubEnv("BROWSER", "firefox")
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  describe.each([
    { modelId: "gemini-2.5-flash-lite", clock: false },
    { modelId: "gemini-3-flash-preview", clock: true },
    // A gateway alias without the SDK's JSON tool fallback still accepts both.
    { modelId: "gpt-test", clock: true },
  ])("$modelId native structured output", ({ modelId, clock }) => {
    it.each([
      [MODES.Streaming, false],
      [MODES.Streaming, true],
      [MODES.NonStreaming, false],
      [MODES.NonStreaming, true],
    ] as const)(
      "accepts JSON text in %s with enhanced simulation %s",
      async (mode, requestProfileEnhanced) => {
        const streaming = mode === MODES.Streaming
        const method = streaming ? "streamGenerateContent" : "generateContent"
        const bodies: unknown[] = []
        server.use(
          http.post(
            `${baseUrl}/v1beta/models/${modelId}:${method}`,
            async ({ request }) => {
              bodies.push(await request.json())
              return geminiReply({ text: '{"ok":true}' }, streaming)
            },
          ),
        )
        const result = await runApiVerificationProbe({
          baseUrl,
          apiKey: "synthetic-key",
          apiType: API_TYPES.GOOGLE,
          requestProfile: PROFILES.Gemini,
          requestProfileEnhanced,
          modelId,
          probeId: PROBES.StructuredOutput,
          mode,
        })
        expect(bodies).toMatchObject([
          {
            generationConfig: {
              responseMimeType: "application/json",
              responseJsonSchema: { required: ["ok"] },
            },
            ...(clock ? geminiClock : {}),
          },
        ])
        if (!clock) {
          expect(bodies[0]).not.toHaveProperty("tools")
          expect(bodies[0]).not.toHaveProperty("toolConfig")
        }
        expect(result).toMatchObject({
          id: PROBES.StructuredOutput,
          status: "pass",
          output: { output: { ok: true } },
        })
      },
    )
  })

  it("leaves the SDK's required JSON tool as the only choice on legacy Claude models", async () => {
    const bodies: unknown[] = []
    server.use(
      http.post(baseUrl + "/v1/messages", async ({ request }) => {
        bodies.push(await request.json())
        return claudeReply({
          type: "tool_use",
          id: "tool-1",
          name: "json",
          input: { ok: true },
        })
      }),
    )
    const result = await runApiVerificationProbe({
      baseUrl,
      apiKey: "synthetic-key",
      apiType: API_TYPES.ANTHROPIC,
      requestProfile: PROFILES.Claude,
      modelId: "claude-3-5-sonnet-20241022",
      probeId: PROBES.StructuredOutput,
      mode: MODES.NonStreaming,
    })
    expect(bodies).toMatchObject([
      {
        tools: [{ name: "json", input_schema: { required: ["ok"] } }],
        tool_choice: { type: "any", disable_parallel_tool_use: true },
      },
    ])
    expect(result).toMatchObject({
      status: "pass",
      output: { output: { ok: true } },
    })
  })

  it.each([
    {
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      probeId: PROBES.TextGeneration,
      requestProfile: PROFILES.Codex,
      path: "/v1/chat/completions",
    },
    {
      apiType: API_TYPES.ANTHROPIC,
      probeId: PROBES.TextGeneration,
      requestProfile: PROFILES.Gemini,
      path: "/v1/messages",
    },
  ] as const)(
    "attempts the user's $requestProfile / $apiType combination without replacing the configuration",
    async (selection) => {
      let requests = 0
      server.use(
        http.all(baseUrl + "/*", async ({ request }) => {
          requests++
          expect(await request.json()).not.toHaveProperty("tools")
          expect(new URL(request.url).pathname).toBe(selection.path)
          expect(request.headers.get("x-user-config")).toBe("preserved")
          return HttpResponse.json(
            { error: { message: "Fixture protocol rejected" } },
            { status: 400 },
          )
        }),
      )
      const result = await runApiVerificationProbe({
        ...selection,
        baseUrl,
        apiKey: "sk-test",
        modelId: "test",
        mode: MODES.NonStreaming,
        requestProfileEnhanced: true,
        requestHeaders: { "x-user-config": "preserved" },
      })
      expect(result).toMatchObject({
        status: "fail",
        requestProfile: selection.requestProfile,
        requestProfileEnhanced: true,
      })
      expect(requests).toBe(1)
    },
  )

  it.each([
    [PROBES.Embedding, "/v1/embeddings"],
    [PROBES.Rerank, "/v1/rerank"],
    [PROBES.ImageGeneration, "/v1/images/generations"],
    [PROBES.VideoGeneration, "/v1/video/generations"],
    [PROBES.Decision, "/v1/decisions"],
  ] as const)(
    "dispatches %s with the selected client configuration and reports an upstream failure",
    async (probeId, path) => {
      const received: Array<{ path: string; originator: string | null }> = []
      server.use(
        http.post(`${baseUrl}/*`, ({ request }) => {
          received.push({
            path: new URL(request.url).pathname,
            originator: request.headers.get("originator"),
          })
          return HttpResponse.json(
            { error: { message: "Fixture capability unavailable" } },
            { status: 400 },
          )
        }),
      )
      const result = await runApiVerificationProbe({
        apiType: API_TYPES.OPENAI,
        probeId,
        requestProfile: PROFILES.Codex,
        requestProfileEnhanced: true,
        mode: MODES.NonStreaming,
        baseUrl,
        apiKey: "synthetic-key",
        modelId: "test-model",
      })
      expect(received).toEqual([{ path, originator: "codex_cli_rs" }])
      expect(result).toMatchObject({
        status: "fail",
        requestProfile: PROFILES.Codex,
        requestProfileEnhanced: true,
      })
    },
  )

  it("allows a simulated embedding request while retaining native protocol checks", async () => {
    let requests = 0
    server.use(
      http.post(`${baseUrl}/v1/embeddings`, ({ request }) => {
        requests++
        expect(request.headers.get("originator")).toBe("codex_cli_rs")
        return HttpResponse.json({ data: [{ embedding: [0.2, 0.4, 0.6] }] })
      }),
    )
    const params = {
      baseUrl,
      apiKey: "synthetic-key",
      probeId: PROBES.Embedding,
      modelId: "embedding-model",
      mode: MODES.NonStreaming,
    }
    const accepted = await runApiVerificationProbe({
      ...params,
      apiType: API_TYPES.OPENAI,
      requestProfile: PROFILES.Codex,
    })
    expect(accepted).toMatchObject({
      status: "pass",
      requestProfile: PROFILES.Codex,
    })
    expect(requests).toBe(1)
    const unsupported = await runApiVerificationProbe({
      ...params,
      apiType: API_TYPES.ANTHROPIC,
      requestProfile: PROFILES.Claude,
    })
    expect(unsupported).toMatchObject({
      status: "unsupported",
      summaryKey: "verifyDialog.summaries.embeddingUnsupportedAnthropic",
    })
    expect(requests).toBe(1)
  })

  describe.each([
    {
      requestProfile: PROFILES.Codex,
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
      path: "/v1/responses",
      clock: optionalClock,
      required: { tool_choice: "required" },
      prompt: (text: string) => ({
        input: [{ role: "user", content: [{ text }] }],
      }),
      schema: {
        text: { format: { type: "json_schema", schema: { required: ["ok"] } } },
      },
      reply: (text: string) => HttpResponse.json(textResponse(text)),
      call: () =>
        HttpResponse.json({
          ...textResponse(""),
          output: [
            {
              type: "function_call",
              id: "fc-test",
              call_id: "call-test",
              name: "verify_tool",
              arguments: "{}",
              status: "completed",
            },
          ],
        }),
    },
    {
      requestProfile: PROFILES.Claude,
      apiType: API_TYPES.ANTHROPIC,
      modelId: "claude-sonnet-4-5",
      path: "/v1/messages",
      clock: claudeClock,
      required: { tool_choice: { type: "any" } },
      prompt: (text: string) => ({
        messages: [{ role: "user", content: [{ text }] }],
      }),
      schema: {
        output_config: {
          format: { type: "json_schema", schema: { required: ["ok"] } },
        },
      },
      reply: (text: string) => claudeReply({ type: "text", text }),
      call: () =>
        claudeReply({
          type: "tool_use",
          id: "tool-1",
          name: "verify_tool",
          input: {},
        }),
    },
    {
      requestProfile: PROFILES.Gemini,
      apiType: API_TYPES.GOOGLE,
      modelId: "gemini-test",
      path: "/v1beta/models/gemini-test:generateContent",
      clock: geminiClock,
      required: { toolConfig: { functionCallingConfig: { mode: "ANY" } } },
      prompt: (text: string) => ({
        contents: [{ role: "user", parts: [{ text }] }],
      }),
      schema: {
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: { required: ["ok"] },
        },
      },
      reply: (text: string) => geminiReply({ text }),
      call: () =>
        geminiReply({ functionCall: { name: "verify_tool", args: {} } }),
    },
  ] as const)("$requestProfile single-turn checks", (client) => {
    it.each([
      [PROBES.TextGeneration, "OK", "pass"],
      [PROBES.TextGeneration, "Unexpected", "fail"],
      [PROBES.StructuredOutput, '{"ok":true}', "pass"],
      [PROBES.StructuredOutput, '{"ok":false}', "fail"],
      [PROBES.ToolCalling, "OK", "fail"],
      [PROBES.TextGeneration, null, "fail"],
      [PROBES.StructuredOutput, null, "fail"],
      [PROBES.ToolCalling, null, "pass"],
    ] as const)(
      "%s with text %s (null means only a clock call) should %s",
      async (probeId, text, status) => {
        const bodies: unknown[] = []
        server.use(
          http.post(baseUrl + client.path, async ({ request }) => {
            bodies.push(await request.json())
            return text === null ? client.call() : client.reply(text)
          }),
        )
        const result = await runApiVerificationProbe({
          baseUrl,
          apiKey: "synthetic-key",
          apiType: client.apiType,
          requestProfile: client.requestProfile,
          probeId,
          modelId: client.modelId,
          mode: MODES.NonStreaming,
          probePromptOverrides: { [probeId]: "Custom prompt" },
        })
        expect(bodies).toMatchObject([
          {
            ...client.clock,
            ...(probeId === PROBES.ToolCalling ? client.required : {}),
            ...(probeId === PROBES.StructuredOutput ? client.schema : {}),
            ...client.prompt("Custom prompt"),
          },
        ])
        expect(result, result.summary).toMatchObject({ id: probeId, status })
        if (text === null)
          expect(result.generation?.parts).toContainEqual(
            expect.objectContaining({
              type: "tool",
              name: "verify_tool",
              output: expect.stringContaining('"now"'),
            }),
          )
      },
    )
  })

  it("lets ordinary text tests opt into a Codex request while leaving the default ordinary", async () => {
    const requests: Array<{ headers: Headers; body: Record<string, unknown> }> =
      []
    server.use(
      http.post(`${baseUrl}/v1/responses`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        requests.push({ headers: request.headers, body })
        if (request.headers.get("originator") !== "codex_cli_rs") {
          return HttpResponse.json(
            { error: { message: "Codex CLI required" } },
            { status: 403 },
          )
        }
        return HttpResponse.json(textResponse("OK"))
      }),
    )
    const params = {
      baseUrl,
      apiKey: "sk-profile-test",
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
      probeId: PROBES.TextGeneration,
      mode: MODES.NonStreaming,
    } as const
    expect(
      await runApiVerificationProbe({
        ...params,
        requestProfileEnhanced: true,
      }),
    ).toMatchObject({
      status: "fail",
    })
    const result = await runApiVerificationProbe({
      ...params,
      requestProfile: PROFILES.Codex,
    })
    expect(result, result.summary).toMatchObject({
      status: "pass",
      output: { text: "OK" },
      requestProfile: PROFILES.Codex,
    })
    expect(requests).toHaveLength(2)
    const ordinary = requests[0]!
    expect(ordinary.headers.get("originator")).toBeNull()
    expect(ordinary.body).not.toHaveProperty("client_metadata")
    expect(ordinary.body).not.toHaveProperty("tools")
    const simulated = requests[1]!
    expect(simulated.body).toMatchObject(optionalClock)
    expect(simulated.headers.get("user-agent")).toMatch(
      /^codex_cli_rs\/0\.164\.0 /,
    )
    expect(simulated.headers.get("authorization")).toBe(
      "Bearer sk-profile-test",
    )
    expect(simulated.headers.get("session-id")).toMatch(/^[a-f0-9-]{36}$/)
    expect(simulated.headers.get("x-codex-window-id")).toBe(
      `${simulated.headers.get("session-id")}:0`,
    )
    expect(simulated.body).toMatchObject({
      store: false,
      include: ["reasoning.encrypted_content"],
      client_metadata: {
        session_id: simulated.headers.get("session-id"),
        thread_id: simulated.headers.get("thread-id"),
        "x-codex-window-id": simulated.headers.get("x-codex-window-id"),
      },
    })
    expect(JSON.stringify(result)).not.toContain("sk-profile-test")
  })

  it("sends Claude Code headers, identity and local API-key metadata without changing the text test", async () => {
    let capture:
      { url: string; headers: Headers; body: Record<string, any> } | undefined
    server.use(
      http.post(`${baseUrl}/v1/messages`, async ({ request }) => {
        capture = {
          url: request.url,
          headers: request.headers,
          body: (await request.json()) as Record<string, any>,
        }
        const hasIdentity = capture.body.system?.some(
          (block: { text?: string }) =>
            block.text?.includes("You are Claude Code"),
        )
        if (request.headers.get("x-app") !== "cli" || !hasIdentity) {
          return HttpResponse.json(
            {
              type: "error",
              error: {
                type: "permission_error",
                message: "Claude Code required",
              },
            },
            { status: 403 },
          )
        }
        return claudeReply({ type: "text", text: "OK" })
      }),
    )
    const result = await runApiVerificationProbe({
      baseUrl,
      apiKey: "sk-claude-test",
      apiType: API_TYPES.ANTHROPIC,
      modelId: "claude-test",
      probeId: PROBES.TextGeneration,
      mode: MODES.NonStreaming,
      requestProfile: PROFILES.Claude,
      requestHeaders: { "X-Custom": "retained" },
    })
    expect(result, result.summary).toMatchObject({
      status: "pass",
      requestProfile: PROFILES.Claude,
      output: { text: "OK" },
    })
    expect(capture!.headers.get("user-agent")).toBe(
      "claude-cli/2.1.306 (external, cli)",
    )
    expect(capture!.headers.get("x-custom")).toBe("retained")
    expect(capture!.headers.get("x-api-key")).toBe("sk-claude-test")
    expect(capture!.headers.get("anthropic-beta")).toContain(
      "claude-code-20250219",
    )
    expect(capture!.headers.get("anthropic-version")).toBe("2023-06-01")
    expect(new URL(capture!.url).searchParams.get("beta")).toBe("true")
    const user = JSON.parse(capture!.body.metadata.user_id)
    expect(user).toMatchObject({
      device_id: expect.stringMatching(/^[a-f0-9]{64}$/),
      account_uuid: "",
      session_id: expect.stringMatching(/^[a-f0-9-]{36}$/),
    })
    expect(user.session_id).toBe(
      capture!.headers.get("x-claude-code-session-id"),
    )
    expect(capture!.body).toMatchObject(claudeClock)
    expect(capture!.body.messages).toEqual([
      {
        role: "user",
        content: [{ type: "text", text: "Reply with exactly: OK" }],
      },
    ])
    expect(JSON.stringify(result)).not.toContain("sk-claude-test")
  })

  it("uses the native API-key Gemini CLI path and a model-specific client identity", async () => {
    let headers: Headers | undefined
    let body: unknown
    server.use(
      http.post(
        `${baseUrl}/v1beta/models/gemini-test:generateContent`,
        async ({ request }) => {
          headers = request.headers
          body = await request.json()
          return HttpResponse.json({
            candidates: [
              {
                content: { role: "model", parts: [{ text: "OK" }] },
                finishReason: "STOP",
              },
            ],
            usageMetadata: {
              promptTokenCount: 1,
              candidatesTokenCount: 1,
              totalTokenCount: 2,
            },
          })
        },
      ),
    )
    const result = await runApiVerificationProbe({
      baseUrl,
      apiKey: "gemini-secret",
      apiType: API_TYPES.GOOGLE,
      modelId: "gemini-test",
      probeId: PROBES.TextGeneration,
      mode: MODES.NonStreaming,
      requestProfile: PROFILES.Gemini,
    })
    expect(result, result.summary).toMatchObject({
      status: "pass",
      requestProfile: PROFILES.Gemini,
    })
    expect(headers!.get("user-agent")).toBe(
      "GeminiCLI/0.65.0/gemini-test (win32; x64; cli)",
    )
    expect(headers!.get("x-goog-api-key")).toBe("gemini-secret")
    expect(headers!.get("originator")).toBeNull()
    expect(body).toMatchObject({
      ...geminiClock,
      contents: [{ role: "user", parts: [{ text: "Reply with exactly: OK" }] }],
    })
  })

  it.each(
    [
      {
        toolId: PROFILES.Codex,
        path: "/v1/responses",
        ua: "codex_cli_rs/0.164.0",
      },
      {
        toolId: PROFILES.Claude,
        path: "/v1/messages",
        ua: "claude-cli/2.1.306",
      },
      {
        toolId: PROFILES.Gemini,
        path: "/v1beta/models/test-model:generateContent",
        ua: "GeminiCLI/0.65.0/test-model",
      },
    ].flatMap((profile) =>
      [false, true].map((requestProfileEnhanced) => ({
        ...profile,
        requestProfileEnhanced,
      })),
    ),
  )(
    "enables the $toolId request profile for API tool calling",
    async ({ toolId, path, ua, requestProfileEnhanced }) => {
      let capture: { headers: Headers; body: Record<string, any> } | undefined
      server.use(
        http.post(baseUrl + path, async ({ request }) => {
          capture = {
            headers: request.headers,
            body: (await request.json()) as Record<string, any>,
          }
          return HttpResponse.json(
            {
              type: "error",
              error: {
                message: "Captured",
                type: "invalid_request_error",
                code: 400,
                status: "INVALID_ARGUMENT",
              },
            },
            { status: 400 },
          )
        }),
      )
      const result = await runApiVerificationProbe({
        probeId: PROBES.ToolCalling,
        requestProfile: toolId,
        apiType:
          toolId === PROFILES.Claude
            ? API_TYPES.ANTHROPIC
            : toolId === PROFILES.Codex
              ? API_TYPES.OPENAI
              : API_TYPES.GOOGLE,
        requestProfileEnhanced,
        baseUrl,
        apiKey: "sk-cli-test",
        modelId: "test-model",
        mode: MODES.NonStreaming,
      })
      expect(capture?.headers.get("user-agent")).toContain(ua)
      expect(result).toMatchObject({
        id: PROBES.ToolCalling,
        requestProfile: toolId,
        status: "fail",
      })
      if (requestProfileEnhanced)
        expect(result).toMatchObject({ requestProfileEnhanced: true })
      else expect(result).not.toHaveProperty("requestProfileEnhanced")
      const tools =
        toolId === PROFILES.Gemini
          ? capture!.body.tools[0].functionDeclarations
          : capture!.body.tools
      expect(tools).toHaveLength(1)
      expect(tools[0].name).toBe("verify_tool")
      if (toolId === PROFILES.Codex)
        expect(capture!.body).toMatchObject({
          store: false,
          client_metadata: { session_id: expect.any(String) },
        })
      if (toolId === PROFILES.Claude)
        expect(capture!.body.system).toContainEqual(
          expect.objectContaining({
            type: "text",
            text: "You are Claude Code, Anthropic's official CLI for Claude.",
          }),
        )
    },
  )

  it("enhances Codex with consistent turn metadata and preserves the user probe", async () => {
    let capture: { headers: Headers; body: Record<string, any> } | undefined
    server.use(
      http.post(`${baseUrl}/v1/responses`, async ({ request }) => {
        capture = {
          headers: request.headers,
          body: (await request.json()) as Record<string, any>,
        }
        return HttpResponse.json(textResponse("OK"))
      }),
    )
    const result = await runApiVerificationProbe({
      baseUrl,
      apiKey: "sk-test",
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
      probeId: PROBES.TextGeneration,
      mode: MODES.NonStreaming,
      requestProfile: PROFILES.Codex,
      requestProfileEnhanced: true,
    })
    expect(result).toMatchObject({
      status: "pass",
      requestProfileEnhanced: true,
    })
    const { headers, body } = capture!
    expect(body.input[0]).toMatchObject({
      role: "developer",
      content: [
        { type: "input_text", text: expect.stringContaining("Codex CLI") },
      ],
    })
    expect(body.input[1]).toMatchObject({
      role: "user",
      content: [{ type: "input_text", text: "Reply with exactly: OK" }],
    })
    const turn = JSON.parse(headers.get("x-codex-turn-metadata")!)
    expect(turn).toMatchObject({
      session_id: headers.get("session-id"),
      thread_id: headers.get("thread-id"),
      window_id: headers.get("x-codex-window-id"),
      installation_id: expect.stringMatching(/^[a-f0-9-]{36}$/),
      turn_id: expect.stringMatching(/^[a-f0-9-]{36}$/),
    })
    expect(turn.root_turn_id).toBe(turn.turn_id)
    expect(body.client_metadata).toMatchObject({
      "x-codex-installation-id": turn.installation_id,
      "x-codex-turn-metadata": headers.get("x-codex-turn-metadata"),
    })
    expect(body.prompt_cache_key).toBe(headers.get("session-id"))
    expect(headers.get("x-client-request-id")).toBe(headers.get("thread-id"))
    expect(body).toMatchObject(optionalClock)
  })

  it("enhances Gemini system instructions without changing native contents", async () => {
    let body: Record<string, any> | undefined
    server.use(
      http.post(
        `${baseUrl}/v1beta/models/gemini-test:generateContent`,
        async ({ request }) => {
          body = (await request.json()) as Record<string, any>
          return HttpResponse.json({
            candidates: [
              {
                content: { role: "model", parts: [{ text: "OK" }] },
                finishReason: "STOP",
              },
            ],
          })
        },
      ),
    )
    const result = await runApiVerificationProbe({
      baseUrl,
      apiKey: "sk-test",
      apiType: API_TYPES.GOOGLE,
      modelId: "gemini-test",
      probeId: PROBES.TextGeneration,
      mode: MODES.NonStreaming,
      requestProfile: PROFILES.Gemini,
      requestProfileEnhanced: true,
    })
    expect(result).toMatchObject({
      status: "pass",
      requestProfileEnhanced: true,
    })
    expect(body!.systemInstruction.parts[0].text).toContain("Gemini CLI")
    expect(body!.contents).toEqual([
      { role: "user", parts: [{ text: "Reply with exactly: OK" }] },
    ])
    expect(body).toMatchObject(geminiClock)
  })

  it("keeps Gemini enhancements when running the separate grounding provider", async () => {
    let body: Record<string, any> | undefined
    server.use(
      http.post(
        `${baseUrl}/v1beta/models/gemini-test:generateContent`,
        async ({ request }) => {
          body = (await request.json()) as Record<string, any>
          return HttpResponse.json(
            {
              error: {
                message: "Captured",
                code: 400,
                status: "INVALID_ARGUMENT",
              },
            },
            { status: 400 },
          )
        },
      ),
    )
    await runApiVerificationProbe({
      baseUrl,
      apiKey: "sk-test",
      apiType: API_TYPES.GOOGLE,
      modelId: "gemini-test",
      probeId: PROBES.WebSearch,
      mode: MODES.NonStreaming,
      requestProfile: PROFILES.Gemini,
      requestProfileEnhanced: true,
    })
    expect(body!.systemInstruction?.parts[0].text).toContain("Gemini CLI")
    expect(body!.tools).toEqual([{ googleSearch: {} }])
  })

  it("optionally adds Claude prompt, cache and SDK fingerprints while preserving the text probe", async () => {
    const captures: Array<{ headers: Headers; body: Record<string, any> }> = []
    server.use(
      http.post(`${baseUrl}/v1/messages`, async ({ request }) => {
        const body = (await request.json()) as Record<string, any>
        captures.push({ headers: request.headers, body })
        if (!body.system?.[0]?.text.startsWith("x-anthropic-billing-header:"))
          return HttpResponse.json(
            { error: { message: "Enhanced client features required" } },
            { status: 403 },
          )
        return claudeReply({ type: "text", text: "OK" })
      }),
    )
    const params = {
      baseUrl,
      apiKey: "enhanced-secret",
      apiType: API_TYPES.ANTHROPIC,
      probeId: PROBES.TextGeneration,
      modelId: "claude-test",
      mode: MODES.NonStreaming,
      requestProfile: PROFILES.Claude,
    } as const
    const basic = await runApiVerificationProbe(params)
    const enhanced = await runApiVerificationProbe({
      ...params,
      requestProfileEnhanced: true,
    })
    expect(basic).toMatchObject({ status: "fail" })
    expect(basic).not.toHaveProperty("requestProfileEnhanced")
    expect(enhanced, enhanced.summary).toMatchObject({
      status: "pass",
      requestProfileEnhanced: true,
    })
    const capture = captures[1]!
    expect(capture.headers.get("x-stainless-lang")).toBe("js")
    expect(capture.headers.get("x-stainless-package-version")).toBe("0.128.0")
    expect(capture.headers.get("anthropic-beta")).toContain(
      "prompt-caching-scope-2026-01-05",
    )
    expect(capture.body.system[0].text).toMatch(
      /^x-anthropic-billing-header: cc_version=2\.1\.306\.6d4; cc_entrypoint=cli;$/,
    )
    expect(capture.body.system[0].text).not.toContain("cch=")
    expect(capture.body.system[1]).toMatchObject({
      text: "You are Claude Code, Anthropic's official CLI for Claude.",
      cache_control: { type: "ephemeral" },
    })
    expect(capture.body.system[2].text).toContain("CWD:")
    expect(capture.body.system[2].text).toContain("Date:")
    expect(capture.body.messages[0]).toMatchObject({
      role: "user",
      content: [
        {
          type: "text",
          text: "Reply with exactly: OK",
          cache_control: { type: "ephemeral" },
        },
      ],
    })
    expect(capture.body).toMatchObject(claudeClock)
    expect(JSON.stringify(enhanced)).not.toContain("enhanced-secret")
  })

  it("preserves SDK feature betas while adding the Claude Code identity", async () => {
    let betas: string | null = null
    server.use(
      http.post(`${baseUrl}/v1/messages`, ({ request }) => {
        betas = request.headers.get("anthropic-beta")
        return HttpResponse.json(
          { error: { message: "Captured" } },
          { status: 400 },
        )
      }),
    )
    await runApiVerificationProbe({
      baseUrl,
      apiKey: "sk-test",
      apiType: API_TYPES.ANTHROPIC,
      probeId: PROBES.ToolCalling,
      modelId: "claude-test",
      mode: MODES.NonStreaming,
      requestProfile: PROFILES.Claude,
    })
    expect(betas).toContain("claude-code-20250219")
    expect(betas).toContain("structured-outputs-2025-11-13")
  })

  it.each([PROBES.StructuredOutput, PROBES.WebSearch] as const)(
    "keeps the Codex profile for ordinary %s probes",
    async (probeId) => {
      let body: Record<string, unknown> | undefined
      server.use(
        http.post(`${baseUrl}/v1/responses`, async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>
          return HttpResponse.json(
            { error: { message: "Captured" } },
            { status: 400 },
          )
        }),
      )
      await runApiVerificationProbe({
        baseUrl,
        apiKey: "sk-test",
        apiType: API_TYPES.OPENAI,
        probeId,
        modelId: "gpt-test",
        mode: MODES.NonStreaming,
        requestProfile: PROFILES.Codex,
      })
      if (probeId === PROBES.StructuredOutput) {
        expect(body).toMatchObject({
          ...optionalClock,
          text: { format: { type: "json_schema" } },
        })
      } else {
        expect(body).toMatchObject({
          tools: [{ type: "web_search" }],
          tool_choice: { type: "web_search" },
        })
      }
      expect(body).toMatchObject({
        store: false,
        client_metadata: { session_id: expect.any(String) },
      })
    },
  )
})
