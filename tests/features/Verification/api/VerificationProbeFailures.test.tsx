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
  hasLiveProgress = true,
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
        probeId={result.id}
        result={result}
        summary={summary}
        progress={hasLiveProgress ? result.generation : undefined}
        runButtonProps={{ children: "Retry" }}
      />
    </I18nextProvider>,
  )
}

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
        await show(result, mode === MODE.Streaming)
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
