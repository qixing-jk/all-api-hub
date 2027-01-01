import { render, screen } from "@testing-library/react"
import { http, HttpResponse } from "msw"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import { VerificationProbeRow } from "~/features/Verification/api/VerificationProbeRow"
import en from "~/locales/en/aiApiVerification.json"
import { runApiVerificationProbe } from "~/services/verification/aiApiVerification/apiVerificationService"
import { translateApiVerificationSummary } from "~/services/verification/aiApiVerification/i18n"
import {
  API_TYPES,
  API_VERIFICATION_MODES as MODE,
  API_VERIFICATION_PROBE_IDS as PROBE,
  REQUEST_TIMEOUT_SUMMARY_KEY,
  API_VERIFICATION_PROBE_STATUSES as STATUS,
  type ApiVerificationApiType,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification/types"
import { server } from "~~/tests/msw/server"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"

const target = {
  baseUrl: "https://probe-results.example.invalid",
  modelId: "bge-reranker-v2-m3",
  apiKey: "sk-synthetic",
  probePromptOverrides: {},
}

async function show(
  result: ApiVerificationProbeResult,
  {
    hasLiveProgress = true,
    historical = false,
    matchesTarget = true,
    isRunning = false,
    apiType = API_TYPES.OPENAI_COMPATIBLE as ApiVerificationApiType,
  } = {},
) {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  const summary = result.summaryKey
    ? translateApiVerificationSummary(
        i18n.t,
        result.summaryKey,
        result.summaryParams,
        result.summary,
      )
    : result.summary
  render(
    <I18nextProvider i18n={i18n}>
      <VerificationProbeRow
        isRunning={isRunning}
        historical={historical}
        protocol={{
          apiType,
          disabled: false,
          matchesTarget: () => matchesTarget,
          switchToResponses: () => {},
        }}
        probeId={result.id}
        result={result}
        summary={summary}
        progress={hasLiveProgress ? result.generation : undefined}
        runButtonProps={{ children: "Retry" }}
      />
    </I18nextProvider>,
  )
}

it.each([
  [
    PROBE.TextGeneration,
    MODE.NonStreaming,
    "This site only exposes the OpenAI Responses protocol (/v1/responses).",
  ],
  [
    PROBE.TextGeneration,
    MODE.Streaming,
    "Only the OpenAI Responses API is supported.",
  ],
  [
    PROBE.ToolCalling,
    MODE.NonStreaming,
    "This endpoint only supports /v1/responses.",
  ],
  [
    PROBE.StructuredOutput,
    MODE.Streaming,
    "本模型仅支持 Responses API，请切换接口。",
  ],
] as const)(
  "offers Responses for %s in %s mode and keeps one sanitized error",
  async (probeId, mode, reason) => {
    server.use(
      http.post(target.baseUrl + "/v1/chat/completions", () =>
        HttpResponse.json(
          {
            error: {
              message: reason + " " + target.apiKey,
              type: "invalid_request_error",
            },
          },
          { status: 400 },
        ),
      ),
    )
    const result = await runApiVerificationProbe({
      ...target,
      modelId: "gpt-5",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      probeId,
      mode,
    })
    await show(result)
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent(reason)
    expect(alert).not.toHaveTextContent(target.apiKey)
    expect(alert).toHaveTextContent(en.verifyDialog.responsesOnly.switch)
    expect(
      screen.queryByText(en.verifyDialog.generation.partial),
    ).not.toBeInTheDocument()
  },
)

describe.each([MODE.Streaming, MODE.NonStreaming] as const)(
  "disabled Chat recovery in %s mode",
  (mode) => {
    it.each([
      ["本站已停用 Chat，请改用 Responses", undefined],
      ["Chat 已禁用，請切換至 Responses API。", undefined],
      [
        "Chat completions are disabled for this endpoint. Please use the Responses API instead.",
        undefined,
      ],
      [
        "Chat Completions is no longer supported. Switch to /v1/responses.",
        undefined,
      ],
      ["This endpoint is unavailable.", "chat_completions_disabled"],
    ])("offers a manual Responses switch for %s (%s)", async (reason, code) => {
      server.use(
        http.post(target.baseUrl + "/v1/chat/completions", () =>
          HttpResponse.json(
            {
              error: {
                code,
                message: reason + " " + target.apiKey,
                type: "invalid_request_error",
              },
            },
            { status: 400 },
          ),
        ),
      )
      const result = await runApiVerificationProbe({
        ...target,
        modelId: "gpt-5",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        probeId: PROBE.TextGeneration,
        mode,
      })
      await show(result)
      expect(result.summary).toContain(reason)
      expect(result.summary).not.toContain("chat_completions_disabled")
      expect(result.summary).not.toContain(target.apiKey)
      expect(screen.getByRole("alert")).toHaveTextContent(
        en.verifyDialog.responsesOnly.switch,
      )
    })
  },
)

describe.each(["message", "code"])(
  "disabled Chat %s recovery guards",
  (source) => {
    it.each([
      "history",
      "different target",
      "running",
      "current protocol",
      "recorded protocol",
      "passed",
      "non-generation",
    ])("does not offer a switch for %s", async (scenario) => {
      await show(
        {
          id: PROBE.TextGeneration,
          mode: scenario === "non-generation" ? undefined : MODE.Streaming,
          status: scenario === "passed" ? STATUS.Pass : STATUS.Fail,
          latencyMs: 1,
          summary:
            source === "message"
              ? "本站已停用 Chat，请改用 Responses"
              : "This endpoint is unavailable.",
          input: {
            apiType:
              scenario === "recorded protocol"
                ? API_TYPES.OPENAI
                : API_TYPES.OPENAI_COMPATIBLE,
          },
          output: {
            inferredHttpStatus: 400,
            ...(source === "code"
              ? { upstreamCode: "chat_completions_disabled" }
              : {}),
          },
        },
        {
          historical: scenario === "history",
          matchesTarget: scenario !== "different target",
          isRunning: scenario === "running",
          apiType:
            scenario === "current protocol"
              ? API_TYPES.OPENAI
              : API_TYPES.OPENAI_COMPATIBLE,
        },
      )
      expect(
        screen.queryByRole("button", {
          name: en.verifyDialog.responsesOnly.switch,
        }),
      ).not.toBeInTheDocument()
    })
  },
)

it.each([
  ["chat_completions_disabled", 403],
  ["chat_completions_disabled_extra", 400],
  [target.apiKey, 400],
])(
  "does not infer Responses from code %s with HTTP %s",
  async (code, status) => {
    server.use(
      http.post(target.baseUrl + "/v1/chat/completions", () =>
        HttpResponse.json(
          {
            error: {
              code,
              message: "Unsupported parameter: temperature",
              type: "invalid_request_error",
            },
          },
          { status },
        ),
      ),
    )
    const result = await runApiVerificationProbe({
      ...target,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      probeId: PROBE.TextGeneration,
      mode: MODE.NonStreaming,
    })
    await show(result)
    expect(JSON.stringify(result)).not.toContain(target.apiKey)
    expect(
      screen.queryByRole("button", {
        name: en.verifyDialog.responsesOnly.switch,
      }),
    ).not.toBeInTheDocument()
  },
)

const exclusive = "仅开放 OpenAI Responses 协议（/v1/responses）"
it.each([
  ["invalid parameter", "Unsupported parameter: temperature", 400],
  ["weak mention", "Invalid JSON schema. /v1/responses uses text.format", 400],
  ["parameter limitation", "Only /v1/responses supports this parameter", 400],
  ["mode restriction", "Stream must be set to true", 400],
  ["Chat disabled without a destination", "Chat completions are disabled", 400],
  [
    "Responses guidance without a disabled Chat endpoint",
    "Please use the Responses API for this parameter",
    400,
  ],
  [
    "disabled parameter",
    "The temperature parameter is disabled for Chat. Please use the Responses API",
    400,
  ],
  [
    "Chat explicitly enabled",
    "Chat completions are not disabled. Please use the Responses API for this parameter",
    400,
  ],
  [
    "Chat explicitly enabled in Chinese",
    "本站未停用 Chat，请改用 Responses 格式的参数",
    400,
  ],
  [
    "Responses use explicitly denied",
    "Chat completions are disabled. You cannot use the Responses API with this key.",
    400,
  ],
  [
    "Responses use explicitly forbidden",
    "Chat completions are disabled. Do not use the Responses API with this key.",
    400,
  ],
  ["only a code in prose", "Invalid parameter chat_completions_disabled", 400],
  ["other HTTP status", exclusive, 403],
  ["missing status", exclusive, undefined],
  ["already using Responses", exclusive, 400, API_TYPES.OPENAI],
  ["another protocol", exclusive, 400, API_TYPES.ANTHROPIC],
  ["history", exclusive, 400, API_TYPES.OPENAI_COMPATIBLE, true],
] as const)(
  "leaves %s unchanged",
  async (
    _,
    summary,
    status,
    apiType = API_TYPES.OPENAI_COMPATIBLE,
    historical: boolean = false,
  ) => {
    await show(
      {
        id: PROBE.TextGeneration,
        mode: MODE.Streaming,
        status: STATUS.Fail,
        latencyMs: 12,
        summary,
        input: { apiType },
        output: { inferredHttpStatus: status },
      },
      { historical },
    )
    expect(screen.getByRole("alert")).toHaveTextContent(summary)
    expect(screen.getByRole("alert")).not.toHaveTextContent(
      en.verifyDialog.responsesOnly.switch,
    )
  },
)

it("keeps a retained failure readable without offering recovery for a different target", async () => {
  await show(
    {
      id: PROBE.TextGeneration,
      mode: MODE.Streaming,
      status: STATUS.Fail,
      latencyMs: 12,
      summary: exclusive,
      input: { apiType: API_TYPES.OPENAI_COMPATIBLE },
      output: { httpStatus: 400 },
    },
    { matchesTarget: false },
  )
  const alert = screen.getByRole("alert")
  expect(alert).toHaveTextContent(exclusive)
  expect(alert).toHaveTextContent("HTTP 400")
  expect(alert).not.toHaveTextContent(en.verifyDialog.responsesOnly.title)
  expect(alert).not.toHaveTextContent(en.verifyDialog.responsesOnly.switch)
  expect(
    screen.queryByText(en.verifyDialog.generation.partial),
  ).not.toBeInTheDocument()
})

it("recognizes an explicit HTTP 400 prefix without duplicating it", async () => {
  await show({
    id: PROBE.TextGeneration,
    mode: MODE.Streaming,
    status: STATUS.Fail,
    latencyMs: 12,
    summary: "HTTP 400: " + exclusive,
    input: { apiType: API_TYPES.OPENAI_COMPATIBLE },
  })
  const alert = screen.getByRole("alert")
  expect(alert).toHaveTextContent(en.verifyDialog.responsesOnly.switch)
  expect(alert.textContent?.match(/HTTP 400/g)).toHaveLength(1)
})

it("shows the full HTTP error in the body when the direct transport only reports 403 in its message", async () => {
  const reason =
    "This project does not have access to the selected reranking model. Contact the project administrator."
  server.use(
    http.post(target.baseUrl + "/v1/rerank", () =>
      HttpResponse.text(reason, { status: 403, statusText: "Forbidden" }),
    ),
  )
  const result = await runApiVerificationProbe({
    ...target,
    apiType: API_TYPES.OPENAI_COMPATIBLE,
    probeId: PROBE.Rerank,
  })
  expect(result).toMatchObject({
    status: STATUS.Fail,
    summaryKey: "verifyDialog.summaries.forbidden",
    summaryParams: { status: 403 },
  })
  expect(result.output).toBeUndefined()
  await show(result)
  const alert = screen.getByRole("alert")
  expect(alert).toBeVisible()
  expect(alert).toHaveTextContent("HTTP 403")
  expect(alert).toHaveTextContent(reason)
  expect(alert.textContent?.match(/HTTP 403/g)).toHaveLength(1)
})

it("uses the display status for an upstream error without a status prefix", async () => {
  await show({
    id: PROBE.Rerank,
    status: STATUS.Fail,
    latencyMs: 12,
    summary: "This deployment requires a different project.",
    summaryKey: "verifyDialog.summaries.forbidden",
    summaryParams: { status: 403 },
    input: { modelId: target.modelId },
  })
  const alert = screen.getByRole("alert")
  expect(alert).toHaveTextContent("HTTP 403")
  expect(alert).toHaveTextContent(
    "This deployment requires a different project.",
  )
})

it("retains the interruption message for an actual timeout after streaming text", async () => {
  await show({
    id: PROBE.WebSearch,
    status: STATUS.Fail,
    latencyMs: 1000,
    summary: "The provider timed out",
    summaryKey: REQUEST_TIMEOUT_SUMMARY_KEY,
    input: { modelId: target.modelId },
    generation: { text: "Partial answer", reasoning: "", step: 1, tools: [] },
  })
  expect(screen.getByText("Partial answer")).toBeVisible()
  expect(screen.getByText(en.verifyDialog.generation.partial)).toBeVisible()
  expect(screen.getByRole("alert")).toHaveTextContent("The provider timed out")
})

describe.each([MODE.Streaming, MODE.NonStreaming] as const)(
  "Google %s web search",
  (mode) => {
    const answer = "An answer without citations."
    it.each([
      ["STOP", "stop", answer],
      ["MAX_TOKENS", "length", answer],
      ["SAFETY", "content-filter", answer],
      ["SAFETY", "content-filter", ""],
    ])(
      "shows the missing-source verdict and correct completion state for %s (%s) with text %j",
      async (finishReason, expectedReason, text) => {
        const content = text ? { role: "model", parts: [{ text }] } : undefined
        const events = [
          ...(content ? [{ candidates: [{ index: 0, content }] }] : []),
          { candidates: [{ index: 0, finishReason }] },
        ]
        server.use(
          http.post(target.baseUrl + "/v1beta/models/*", () =>
            mode === MODE.NonStreaming
              ? HttpResponse.json({
                  candidates: [{ index: 0, content, finishReason }],
                })
              : new HttpResponse(
                  events
                    .map((event) => "data: " + JSON.stringify(event) + "\n\n")
                    .join(""),
                  {
                    headers: { "Content-Type": "text/event-stream" },
                  },
                ),
          ),
        )
        const result = await runApiVerificationProbe({
          ...target,
          apiType: API_TYPES.GOOGLE,
          mode,
          modelId: "gemini-2.5-flash",
          probeId: PROBE.WebSearch,
        })
        expect(result, result.summary).toMatchObject({
          status: STATUS.Fail,
          summaryKey: "verifyDialog.summaries.webSearchGroundingNoResults",
          output: { sourcesCount: 0 },
          generation: { text },
        })
        expect(result.output).not.toHaveProperty("text")
        // A final message can arrive without a separate progress event.
        await show(result, { hasLiveProgress: mode === MODE.Streaming })
        if (text) expect(screen.getByText(text)).toBeVisible()
        else expect(result.generation?.parts).toEqual([])
        expect(
          screen.getByText(
            en.verifyDialog.summaries.webSearchGroundingNoResults,
          ),
        ).toBeVisible()
        if (!text || finishReason === "STOP") {
          expect(
            screen.queryByText(en.verifyDialog.generation.partial),
          ).not.toBeInTheDocument()
        } else {
          expect(
            screen.getByText(en.verifyDialog.generation.partial),
          ).toBeVisible()
        }
        expect(screen.queryByRole("alert")).not.toBeInTheDocument()
        expect(result.generation?.finishReason).toBe(expectedReason)
      },
    )
  },
)
