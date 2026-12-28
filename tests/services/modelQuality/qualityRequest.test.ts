import { http, HttpResponse } from "msw"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { MODEL_METADATA_URL } from "~/services/models/modelMetadata/constants"
import { AGENT_TEST_TOOL_NAMES } from "~/services/verification/agentTest/constants"
import {
  API_TYPES,
  API_VERIFICATION_MODES as MODES,
  API_VERIFICATION_REQUEST_PROFILES as PROFILES,
} from "~/services/verification/aiApiVerification/types"
import { runContextCapacity } from "~/services/verification/modelQuality/contextCapacityRun"
import { runNeedleTest } from "~/services/verification/modelQuality/needleRun"
import { runPelicanTest } from "~/services/verification/modelQuality/pelican"
import { runQuestionAnswerTest } from "~/services/verification/modelQuality/questionAnswer"
import { server } from "~~/tests/msw/server"
import { preloadContextTokens } from "~~/tests/test-utils/contextTokens"
import {
  eventStream,
  textResponse,
  textResponseEvents,
} from "~~/tests/test-utils/responsesApi"
import { isolateWebLocks } from "~~/tests/test-utils/webLocks"

beforeAll(preloadContextTokens)
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const svg = "<svg><circle/></svg>"
const baseUrl = "https://progress.invalid"
const alias = "test-中文🚀"

/** Answer only the task that actually arrived, including the generated archive challenge. */
function answer(prompt: string) {
  const key = prompt.match(
    /Return only the archive code for record "(archive-\w+)"/,
  )?.[1]
  const code = prompt
    .split('Record "' + key + '" has archive code "')[1]
    ?.split('"')[0]
  return code ?? (prompt === "Draw" ? svg : "OK")
}

function mockGateway() {
  const sent: Request[] = []
  server.use(
    http.get(MODEL_METADATA_URL, () => HttpResponse.json({ models: [] })),
    http.post(baseUrl + "/v1/responses", async ({ request }) => {
      sent.push(request.clone())
      const body = (await request.json()) as {
        tools?: { name: string }[]
        tool_choice?: string
        input: { content: { text: string }[] }[]
        stream?: boolean
      }
      if (
        request.headers.get("originator") !== "codex_cli_rs" ||
        body.tools?.[0]?.name !== "verify_tool" ||
        body.tool_choice !== "auto"
      )
        return HttpResponse.json(
          { error: { message: "CLI client required" } },
          { status: 403 },
        )

      const text = answer(body.input.at(-1)!.content[0]!.text)
      return body.stream
        ? eventStream(textResponseEvents(text))
        : HttpResponse.json(textResponse(text))
    }),
    http.post(baseUrl + "/v1/messages", async ({ request }) => {
      sent.push(request.clone())
      const body = (await request.json()) as {
        messages: { content: { text: string }[] }[]
        stream?: boolean
      }
      const text = answer(body.messages.at(-1)!.content[0]!.text)
      const message = {
        id: "msg-test",
        type: "message",
        role: "assistant",
        model: "claude-test",
        usage: { input_tokens: 1024, output_tokens: 0 },
        content: [],
        stop_reason: null,
        stop_sequence: null,
      }
      return body.stream
        ? eventStream([
            { type: "message_start", message },
            {
              type: "content_block_start",
              index: 0,
              content_block: { type: "text", text: "" },
            },
            {
              type: "content_block_delta",
              index: 0,
              delta: { type: "text_delta", text },
            },
            { type: "content_block_stop", index: 0 },
            {
              type: "message_delta",
              delta: { stop_reason: "end_turn", stop_sequence: null },
              usage: { output_tokens: 1 },
            },
            { type: "message_stop" },
          ])
        : HttpResponse.json({
            ...message,
            content: [{ type: "text", text }],
            stop_reason: "end_turn",
            usage: { input_tokens: 1024, output_tokens: 1 },
          })
    }),
    http.post(baseUrl + "/v1beta/models/*", async ({ request }) => {
      sent.push(request.clone())
      const body = (await request.json()) as {
        contents: { parts: { text: string }[] }[]
      }
      const text = answer(body.contents.at(-1)!.parts[0]!.text)
      const result = {
        candidates: [
          {
            index: 0,
            content: { role: "model", parts: [{ text }] },
            finishReason: "STOP",
          },
        ],
        usageMetadata: {
          promptTokenCount: 1024,
          candidatesTokenCount: 1,
          totalTokenCount: 1025,
        },
      }
      return request.url.includes(":streamGenerateContent")
        ? eventStream([result])
        : HttpResponse.json(result)
    }),
  )
  return sent
}

it("keeps the Safari permission hint until a CLI User-Agent rule can be installed", async () => {
  vi.stubEnv("BROWSER", "safari")
  isolateWebLocks()
  const contains = vi.fn().mockResolvedValue(false)
  const updateSessionRules = vi.fn()
  vi.stubGlobal("chrome", {
    runtime: { id: "extension-id" },
    permissions: { contains },
    declarativeNetRequest: { updateSessionRules },
  })
  const sent = mockGateway()
  const params = {
    apiKey: "synthetic-key",
    baseUrl,
    apiType: API_TYPES.OPENAI,
    requestProfile: PROFILES.Codex,
    requestProfileEnhanced: true,
    modelId: alias,
    mode: MODES.NonStreaming,
    abortSignal: new AbortController().signal,
    maxInputTokens: 1024,
    prompt: "Draw",
  }
  const message = "apiCredentialProfiles:dialog.errors.userAgentPermission"
  await expect(runPelicanTest(params)).rejects.toThrow(message)
  await expect(
    runQuestionAnswerTest({ ...params, question: "Test", referenceAnswer: "" }),
  ).rejects.toThrow(message)
  expect((await runContextCapacity(params)).attempts).toMatchObject([
    { outcome: "inconclusive", message },
  ])
  expect(
    (
      await runNeedleTest({
        ...params,
        seed: 123,
        quick: true,
        selection: { depth: 10 },
      })
    ).cells,
  ).toMatchObject([{ outcome: "error", message }])
  expect(contains).toHaveBeenCalledWith({
    permissions: ["declarativeNetRequestWithHostAccess"],
  })
  expect(updateSessionRules).not.toHaveBeenCalled()
  expect(sent).toHaveLength(0)
  contains.mockResolvedValue(true)
  await expect(runPelicanTest(params)).resolves.toMatchObject({
    svg,
    responseComplete: true,
  })
  expect(sent).toHaveLength(1)
  expect(updateSessionRules).toHaveBeenCalledTimes(2)
  expect(
    updateSessionRules.mock.calls[0]![0].addRules[0].action.requestHeaders,
  ).toMatchObject([
    { header: "user-agent", value: expect.stringContaining("codex_cli_rs/") },
  ])
  expect(updateSessionRules.mock.calls[1]![0]).toEqual({
    removeRuleIds: expect.any(Array),
  })
})

it("keeps only the drawing agent tools when simulating Gemini CLI", async () => {
  vi.stubEnv("BROWSER", "firefox")
  const sent = mockGateway()
  const result = await runPelicanTest({
    apiKey: "synthetic-key",
    baseUrl,
    apiType: API_TYPES.GOOGLE,
    requestProfile: PROFILES.Gemini,
    modelId: alias,
    executionMode: "agent",
    prompt: "Draw",
  })
  expect(result.agent?.files).toEqual([])
  expect(result.svg).toBeNull()
  expect(sent).toHaveLength(1)
  const body = await sent[0]!.json()
  const names = body.tools[0].functionDeclarations.map(
    (tool: { name: string }) => tool.name,
  )
  expect(names.sort()).toEqual(Object.values(AGENT_TEST_TOOL_NAMES).sort())
})

const clients = [
  { requestProfile: PROFILES.Codex, apiType: API_TYPES.OPENAI },
  { requestProfile: PROFILES.Claude, apiType: API_TYPES.ANTHROPIC },
  { requestProfile: PROFILES.Gemini, apiType: API_TYPES.GOOGLE },
] as const

describe.each(clients)("$requestProfile CLI", ({ requestProfile, apiType }) => {
  describe.each([false, true])("enhanced=%s", (requestProfileEnhanced) => {
    describe.each([MODES.Streaming, MODES.NonStreaming] as const)(
      "%s",
      (mode) => {
        it.each([
          ["drawing", "test"],
          ["drawing", alias],
          ["capacity", alias],
          ["needle", alias],
          ["question", alias],
        ] as const)(
          "completes the original %s task with model %s",
          async (kind, modelId) => {
            vi.stubEnv("BROWSER", "firefox")
            const request = {
              apiKey: "synthetic-key",
              baseUrl,
              apiType,
              requestProfile,
              requestProfileEnhanced,
              modelId,
              mode,
              abortSignal: new AbortController().signal,
              maxInputTokens: 1024,
            }
            const sent = mockGateway()
            try {
              if (kind === "capacity") {
                const result = await runContextCapacity(request)
                expect(result.attempts).toMatchObject([{ outcome: "accepted" }])
              } else if (kind === "needle") {
                const result = await runNeedleTest({
                  ...request,
                  seed: 123,
                  quick: true,
                  selection: { depth: 10 },
                })
                expect(result.cells).toMatchObject([{ outcome: "hit" }])
              } else if (kind === "drawing") {
                await expect(
                  runPelicanTest({ ...request, prompt: "Draw" }),
                ).resolves.toMatchObject({ svg, responseComplete: true })
              } else {
                await expect(
                  runQuestionAnswerTest({
                    ...request,
                    question: "Test",
                    referenceAnswer: "",
                  }),
                ).resolves.toMatchObject({ text: "OK", outcome: "manual" })
              }
            } finally {
              expect.soft(sent).toHaveLength(1)
            }
            const { headers, url } = sent[0]!
            const body = await sent[0]!.json()
            const streaming = mode === MODES.Streaming
            const prompts = {
              question: "Test",
              drawing: "Draw",
              capacity: expect.stringContaining("Reply with OK"),
              needle: expect.stringContaining("Return only the archive code"),
            }

            if (requestProfile === PROFILES.Gemini) {
              expect(body).toMatchObject({
                tools: [{ functionDeclarations: [{ name: "verify_tool" }] }],
                toolConfig: { functionCallingConfig: { mode: "AUTO" } },
              })
              const action = streaming
                ? "streamGenerateContent"
                : "generateContent"
              expect(decodeURIComponent(new URL(url).pathname)).toBe(
                `/v1beta/models/${modelId}:${action}`,
              )
              expect(headers.get("user-agent")).toBe(
                modelId === "test"
                  ? "GeminiCLI/0.65.0/test (win32; x64; cli)"
                  : "GeminiCLI/0.65.0/test-%E4%B8%AD%E6%96%87%F0%9F%9A%80 (win32; x64; cli)",
              )
              expect(body.contents.at(-1)).toMatchObject({
                role: "user",
                parts: [{ text: prompts[kind] }],
              })
              expect(Boolean(body.systemInstruction)).toBe(
                requestProfileEnhanced,
              )
              return
            }
            expect(body.model).toBe(modelId)
            expect(Boolean(body.stream)).toBe(streaming)
            if (requestProfile === PROFILES.Claude) {
              expect(new URL(url).pathname).toBe("/v1/messages")
              expect(body).toMatchObject({
                tools: [{ name: "verify_tool" }],
                tool_choice: { type: "auto" },
                messages: [
                  { role: "user", content: [{ text: prompts[kind] }] },
                ],
              })
              return
            }
            const session = headers.get("session-id")
            expect(session).toBeTruthy()
            expect(headers.get("thread-id")).toBe(session)
            expect(headers.get("x-client-request-id")).toBeTruthy()
            expect(body.client_metadata).toMatchObject({
              session_id: session,
              thread_id: session,
              "x-codex-window-id": session + ":0",
            })
            expect(body.input.at(-1)).toMatchObject({
              role: "user",
              content: [{ text: prompts[kind] }],
            })
            if (requestProfileEnhanced) {
              expect(body.prompt_cache_key).toBe(session)
              const turn = headers.get("x-codex-turn-metadata")!
              expect(turn).toMatch(/^[ -~]+$/)
              expect(JSON.parse(turn)).toMatchObject({
                session_id: session,
                model: modelId,
              })
              expect(body.client_metadata["x-codex-turn-metadata"]).toBe(turn)
            } else {
              expect(body.prompt_cache_key).toBeUndefined()
              expect(headers.has("x-codex-turn-metadata")).toBe(false)
            }
          },
        )
      },
    )
  })
})
