import { http, HttpResponse } from "msw"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { MODEL_METADATA_URL } from "~/services/models/modelMetadata/constants"
import {
  API_TYPES,
  API_VERIFICATION_MODES as MODES,
  API_VERIFICATION_REQUEST_PROFILES as PROFILES,
} from "~/services/verification/aiApiVerification/types"
import { runContextCapacity } from "~/services/verification/modelQuality/contextCapacityRun"
import { runContextGeneration } from "~/services/verification/modelQuality/contextGeneration"
import { runNeedleTest } from "~/services/verification/modelQuality/needleRun"
import { runPelicanTest } from "~/services/verification/modelQuality/pelican"
import { prepareQualityRequest } from "~/services/verification/modelQuality/qualityRequest"
import { runQuestionAnswerTest } from "~/services/verification/modelQuality/questionAnswer"
import { server } from "~~/tests/msw/server"
import { preloadContextTokens } from "~~/tests/test-utils/contextTokens"

beforeAll(preloadContextTokens)
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it.each([MODES.Streaming, MODES.NonStreaming] as const)(
  "redacts generated identifiers from %s drawing and context failures",
  async (mode) => {
    vi.stubEnv("BROWSER", "firefox")
    const onProgress = vi.fn()
    const request = {
      baseUrl: "https://progress.invalid",
      apiKey: "synthetic-key",
      apiType: API_TYPES.OPENAI,
      modelId: "test",
      requestProfile: PROFILES.Codex,
      requestProfileEnhanced: true,
      requestHeaders: { "X-Route": "tenant-secret" },
      mode,
      maxInputTokens: 1024,
      abortSignal: new AbortController().signal,
      onProgress,
    }
    const sessions = new Set<string | null>()
    server.use(
      http.get(MODEL_METADATA_URL, () => HttpResponse.json({ models: [] })),
      http.post(request.baseUrl + "/v1/responses", ({ request }) => {
        const session = request.headers.get("session-id")
        sessions.add(session)
        const message = `Rejected ${session} ${request.headers.get("x-route")}`
        return HttpResponse.json({ error: { message } }, { status: 400 })
      }),
    )
    const message = "Rejected [REDACTED] [REDACTED]"
    await expect(runPelicanTest(request)).rejects.toThrow(
      "HTTP 400: " + message,
    )
    const capacity = await runContextCapacity(request)
    expect(capacity.attempts).toMatchObject([
      { outcome: "inconclusive", message },
    ])
    const needle = await runNeedleTest({
      ...request,
      seed: 123,
      quick: true,
      selection: { depth: 10 },
    })
    expect(needle.cells).toMatchObject([{ outcome: "error", message }])
    expect(sessions.size).toBe(3)
    const progress = JSON.stringify(onProgress.mock.calls)
    expect(progress).toContain(message)
    expect(progress).not.toContain("tenant-secret")
    for (const session of sessions) {
      expect(session).toBeTruthy()
      expect(progress).not.toContain(session)
    }
  },
)

describe.each(["question", "drawing"] as const)(
  "%s client_metadata echo",
  (kind) => {
    describe.each([MODES.Streaming, MODES.NonStreaming] as const)(
      "%s",
      (mode) => {
        it.each([false, true])(
          "redacts nested and standalone Codex IDs (override=%s)",
          async (override) => {
            vi.stubEnv("BROWSER", "firefox")
            const onProgress = vi.fn()
            const turnHeader = "x-codex-turn-metadata"
            const custom = {
              installation_id: "private-installation",
              session_id: "private-session",
              thread_id: "private-thread",
              window_id: "private-window",
              turn_id: "private-turn",
              root_turn_id: "private-root",
            }
            const params = {
              apiKey: "synthetic-key",
              baseUrl: "https://progress.invalid",
              apiType: API_TYPES.OPENAI,
              modelId: "test",
              requestProfile: PROFILES.Codex,
              requestProfileEnhanced: true,
              requestHeaders: override
                ? { [turnHeader]: JSON.stringify(custom) }
                : undefined,
              mode,
              onProgress,
            }
            let ids: string[] = []
            server.use(
              http.post(
                params.baseUrl + "/v1/responses",
                async ({ request }) => {
                  const { client_metadata } = (await request.json()) as {
                    client_metadata: Record<string, string>
                  }
                  const turn = JSON.parse(client_metadata[turnHeader]!)
                  ids = Object.keys(custom).map((key) => turn[key])
                  const message = `Rejected test (10020) ${ids.join(" ")} ${JSON.stringify(client_metadata)}`
                  return HttpResponse.json(
                    { error: { message } },
                    { status: 400 },
                  )
                },
              ),
            )
            const run =
              kind === "drawing"
                ? runPelicanTest(params)
                : runQuestionAnswerTest({
                    ...params,
                    question: "Test",
                    referenceAnswer: "",
                  })
            const error = await run.catch((error: unknown) => error)
            expect(error).toBeInstanceOf(Error)
            const message = (error as Error).message
            if (kind === "drawing") expect(message).toMatch(/^HTTP 400: /)
            expect(ids).toHaveLength(6)
            if (override) expect(ids).toEqual(Object.values(custom))
            const progress = JSON.stringify(onProgress.mock.calls)
            for (const output of [message, progress]) {
              expect
                .soft(output)
                .toContain("Rejected test (10020)" + " [REDACTED]".repeat(6))
              expect.soft(output).toContain(turnHeader)
              for (const id of new Set(ids)) {
                expect(id).toBeTruthy()
                expect.soft(output).not.toContain(id)
              }
            }
          },
        )
      },
    )
  },
)

describe.each(["context", "drawing", "question"] as const)(
  "%s failure progress",
  (kind) => {
    describe.each([MODES.Streaming, MODES.NonStreaming] as const)(
      "%s",
      (mode) => {
        it.each<{
          label: string
          headers: Record<string, string>
          message: string
          expected: string
        }>([
          {
            label: "all custom headers",
            headers: {
              "X-Route": "A",
              "X-Group": "1",
              "X-Private": "Bearer demo1private",
            },
            message: "Agent synthetic-key Bearer demo1private",
            expected: "[REDACTED]gent [REDACTED] [REDACTED]",
          },
          {
            label: "upstream Bearer token overlapping a digit",
            headers: { "X-Group": "1" },
            message: "Invalid upstream credential Bearer demo1private",
            expected: "Invalid upstream credential Bearer [REDACTED]",
          },
          {
            label: "upstream sk- key overlapping a digit",
            headers: { "X-Group": "1" },
            message: "Invalid upstream credential sk-demo1private",
            expected: "Invalid upstream credential [REDACTED]",
          },
          {
            label: "upstream Bearer prefix overlapping a letter",
            headers: { "X-Route": "B" },
            message: "Invalid upstream credential Bearer demo1private",
            expected: "Invalid upstream credential [REDACTED]earer [REDACTED]",
          },
        ])("redacts $label", async ({ headers, message, expected }) => {
          const onProgress = vi.fn()
          const request = {
            baseUrl: "https://progress.invalid",
            apiKey: "synthetic-key",
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            modelId: "test",
            requestHeaders: headers,
            mode,
            onProgress,
          }
          const sent: Record<string, string | null> = {}
          server.use(
            http.post(
              `${request.baseUrl}/v1/chat/completions`,
              ({ request }) => {
                for (const name of ["X-Route", "X-Group", "X-Private"]) {
                  if (request.headers.has(name))
                    sent[name] = request.headers.get(name)
                }
                return HttpResponse.json(
                  { error: { message } },
                  { status: 400 },
                )
              },
            ),
          )
          const run =
            kind === "drawing"
              ? runPelicanTest(request)
              : kind === "question"
                ? runQuestionAnswerTest({
                    ...request,
                    question: "Test",
                    referenceAnswer: "",
                  })
                : runContextGeneration(
                    prepareQualityRequest(request),
                    {
                      onProgress,
                      prompt: "Test",
                      maxOutputTokens: 10,
                      abortSignal: new AbortController().signal,
                    },
                    request.mode,
                  )
          await expect(run).rejects.toThrow()
          expect(sent).toEqual(headers)
          expect(onProgress.mock.calls.at(-1)?.[0].parts).toMatchObject([
            { type: "error", text: expected },
          ])
          expect(JSON.stringify(onProgress.mock.calls)).not.toMatch(
            /synthetic-key|demo|private/,
          )
        })
      },
    )
  },
)

it.each(["capacity", "needle"] as const)(
  "publishes %s output before the response closes",
  async (kind) => {
    let stream!: ReadableStreamDefaultController<Uint8Array>
    const encode = (text: string) => new TextEncoder().encode(text)
    const event = (
      delta: Record<string, string>,
      finish: string | null = null,
    ) =>
      `data: ${JSON.stringify({ id: "progress", object: "chat.completion.chunk", created: 1, model: "test", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown) => {
        if (String(url) === MODEL_METADATA_URL)
          return Response.json({ models: [] })
        return new Response(
          new ReadableStream({
            start(controller) {
              stream = controller
              controller.enqueue(
                encode(event({ role: "assistant", content: "Partial answer" })),
              )
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        )
      }),
    )
    const onProgress = vi.fn()
    const request = {
      baseUrl: "https://progress.invalid",
      apiKey: "secret",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      modelId: "test",
      maxInputTokens: 1024,
      mode: MODES.Streaming,
      abortSignal: new AbortController().signal,
      onProgress,
    }
    const run =
      kind === "capacity"
        ? runContextCapacity(request)
        : runNeedleTest({
            ...request,
            seed: 123,
            quick: true,
            selection: { depth: 10 },
          })
    try {
      await vi.waitFor(() =>
        expect(JSON.stringify(onProgress.mock.calls)).toContain(
          "Partial answer",
        ),
      )
    } finally {
      stream.enqueue(encode(event({}, "stop") + "data: [DONE]\n\n"))
      stream.close()
      await run
    }
  },
)
