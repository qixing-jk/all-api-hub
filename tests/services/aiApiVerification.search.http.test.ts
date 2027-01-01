import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"

import { runApiVerificationProbe } from "~/services/verification/aiApiVerification/apiVerificationService"
import {
  API_TYPES,
  API_VERIFICATION_MODES as MODES,
  API_VERIFICATION_PROBE_IDS as PROBES,
  API_VERIFICATION_PROBE_STATUSES as STATUS,
} from "~/services/verification/aiApiVerification/types"
import { server } from "~~/tests/msw/server"

describe.each(Object.values(MODES))("Search in %s mode", (mode) => {
  it.each([API_TYPES.OPENAI, API_TYPES.GOOGLE] as const)(
    "keeps the original search target for retry after a %s rejection",
    async (apiType) => {
      const baseUrl = "https://search.example.com"
      const prompt = "Find the release announcement"
      const modelId =
        apiType === API_TYPES.GOOGLE ? "gemini-2.5-flash" : "gpt-test"
      const message = "Tools are required"
      const requests: unknown[] = []
      server.use(
        http.post(baseUrl + "/*", async ({ request }) => {
          requests.push(await request.json())
          return HttpResponse.json(
            { error: { code: 400, status: "INVALID_ARGUMENT", message } },
            { status: 400 },
          )
        }),
      )
      const result = await runApiVerificationProbe({
        baseUrl,
        apiKey: "test-key",
        apiType,
        modelId,
        probeId: PROBES.WebSearch,
        probePromptOverrides: { [PROBES.WebSearch]: prompt },
        mode,
      })
      expect(requests).toHaveLength(1)
      expect(JSON.stringify(requests[0])).toContain(prompt)
      expect(result).toMatchObject({
        id: PROBES.WebSearch,
        status: STATUS.Fail,
        mode,
        summary: expect.stringContaining(message),
        input: { apiType, baseUrl, modelId, prompt },
        output: { inferredHttpStatus: 400 },
      })
    },
  )
})

describe.each(Object.values(MODES))("Google %s grounding", (mode) => {
  it.each([true, false])(
    "requires search evidence (grounded=%s)",
    async (grounded) => {
      const bodies: unknown[] = []
      server.use(
        http.post("https://search.example.com/*", async ({ request }) => {
          bodies.push(await request.json())
          const body = {
            candidates: [
              {
                index: 0,
                content: { role: "model", parts: [{ text: "AI news" }] },
                finishReason: "STOP",
                ...(grounded
                  ? {
                      groundingMetadata: {
                        webSearchQueries: ["AI news"],
                        groundingChunks: [
                          {
                            web: {
                              uri: "https://news.example.com/ai",
                              title: "AI news",
                            },
                          },
                        ],
                      },
                    }
                  : {}),
              },
            ],
            usageMetadata: {
              promptTokenCount: 1,
              candidatesTokenCount: 1,
              totalTokenCount: 2,
            },
          }
          return mode === MODES.Streaming
            ? new HttpResponse(`data: ${JSON.stringify(body)}\n\n`, {
                headers: { "Content-Type": "text/event-stream" },
              })
            : HttpResponse.json(body)
        }),
      )
      const result = await runApiVerificationProbe({
        baseUrl: "https://search.example.com",
        apiKey: "test-key",
        apiType: API_TYPES.GOOGLE,
        modelId: "gemini-2.5-flash",
        probeId: PROBES.WebSearch,
        mode,
      })
      expect(result, result.summary).toMatchObject({
        status: grounded ? STATUS.Pass : STATUS.Fail,
        output: { sourcesCount: grounded ? 1 : 0 },
      })
      expect(bodies).toHaveLength(1)
      expect(bodies[0]).toMatchObject({ tools: [{ googleSearch: {} }] })
    },
  )
})
