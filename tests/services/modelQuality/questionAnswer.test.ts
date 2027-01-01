import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import { runQuestionAnswerTest } from "~/services/verification/modelQuality/questionAnswer"
import { server } from "~~/tests/msw/server"

const baseUrl = "https://questions.example.invalid"
const params = {
  baseUrl,
  apiKey: "synthetic-key",
  apiType: "openai-compatible" as const,
  modelId: "test-model",
  mode: "non-streaming" as const,
  question: "What is six times seven?",
  referenceAnswer: "42",
}

function answer(text: string, finishReason = "stop") {
  return HttpResponse.json({
    id: "test-answer",
    object: "chat.completion",
    created: 0,
    model: "test-model",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: text },
        finish_reason: finishReason,
      },
    ],
    usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
  })
}

describe("question and answer testing", () => {
  it("returns reported token usage and SDK performance for a completed answer", async () => {
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () =>
        answer("FINAL_ANSWER: 42"),
      ),
    )
    const result = await runQuestionAnswerTest(params)
    expect(result.metrics).toHaveLength(2)
    expect(result.metrics?.[0]).toEqual(
      expect.objectContaining({
        inputTokens: 12,
        outputTokens: 8,
        responseTimeMs: expect.any(Number),
      }),
    )
    expect(result.metrics?.[0]?.timeToFirstOutputMs).toBeUndefined()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })
  it("keeps the generated Codex session out of the visible question failure", async () => {
    vi.stubEnv("BROWSER", "firefox")
    const onProgress = vi.fn()
    let session: string | null = null
    server.use(
      http.post(baseUrl + "/v1/responses", ({ request }) => {
        session = request.headers.get("session-id")
        return HttpResponse.json(
          { error: { message: "Rejected session " + session } },
          { status: 400 },
        )
      }),
    )
    await expect(
      runQuestionAnswerTest({
        ...params,
        apiType: "openai",
        requestProfile: "codex",
        onProgress,
      }),
    ).rejects.toThrow("Rejected session [REDACTED]")
    expect(session).toBeTruthy()
    expect(onProgress.mock.calls.at(-1)?.[0].parts).toMatchObject([
      { type: "error", text: "Rejected session [REDACTED]" },
    ])
    expect(JSON.stringify(onProgress.mock.calls)).not.toContain(session)
  })
  it("uses the selected client identity and custom headers for question requests", async () => {
    vi.stubEnv("BROWSER", "firefox")
    let headers!: Headers
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, ({ request }) => {
        headers = request.headers
        return answer("FINAL_ANSWER: 42")
      }),
    )
    await runQuestionAnswerTest({
      ...params,
      requestProfile: "claude",
      requestProfileEnhanced: true,
      requestHeaders: { "X-Tenant": "custom-tenant" },
    })
    expect(headers.get("x-app")).toBe("cli")
    expect(headers.get("x-tenant")).toBe("custom-tenant")
  })
  it.each([
    ["I considered 42.\nFINAL_ANSWER: 41", "stop", "42", "mismatched"],
    [
      "42 appears in the question, but I cannot solve it.",
      "stop",
      "42",
      "ungraded",
    ],
    ["42", "stop", "42", "matched"],
    ["  ４２  ", "stop", "42", "matched"],
    ["FINAL_ANSWER:  ４２  ", "stop", "42", "matched"],
    ["FINAL_ANSWER: **42 items**", "stop", "42", "matched"],
    ["FINAL_ANSWER: not 42", "stop", "42", "mismatched"],
    ["FINAL_ANSWER: 不是 42", "stop", "42", "mismatched"],
    ["FINAL_ANSWER: 答案不正确，答案是42", "stop", "42", "matched"],
    ["FINAL_ANSWER: 答案不是42", "stop", "42", "mismatched"],
    ["FINAL_ANSWER: 42不正确", "stop", "42", "mismatched"],
    [
      "FINAL_ANSWER: The answer is incorrect, it is 42",
      "stop",
      "42",
      "matched",
    ],
    ["FINAL_ANSWER: 42 is incorrect", "stop", "42", "mismatched"],
    ["FINAL_ANSWER: 42 is not incorrect", "stop", "42", "matched"],
    ["FINAL_ANSWER: 3.14 is incorrect", "stop", "3.14", "mismatched"],
    ["FINAL_ANSWER: 3.14 is correct", "stop", "3.14", "matched"],
    ["FINAL_ANSWER: 42, which is wrong", "stop", "42", "mismatched"],
    ["FINAL_ANSWER: 42, which is correct", "stop", "42", "matched"],
    ["FINAL_ANSWER: 42 is not the answer", "stop", "42", "mismatched"],
    ["FINAL_ANSWER: 42并非不正确", "stop", "42", "matched"],
    ["FINAL_ANSWER: 42不是不对", "stop", "42", "matched"],
    ["FINAL_ANSWER: -42", "stop", "42", "mismatched"],
    ["FINAL_ANSWER: 42 seconds", "stop", "42 meters", "mismatched"],
    ["FINAL_ANSWER: 42 meters in total", "stop", "42 meters", "matched"],
    [
      "FINAL_ANSWER: Bob scored 42 points",
      "stop",
      "Alice scored 42 points",
      "mismatched",
    ],
    ["FINAL_ANSWER: 42 gallons", "stop", "42 meters", "mismatched"],
    ["FINAL_ANSWER: 42 seconds", "stop", "42 items", "mismatched"],
    ["FINAL_ANSWER: 42 m", "stop", "42 meters", "matched"],
    ["FINAL_ANSWER: The answer is 42 meters", "stop", "42", "matched"],
    ["The answer is 42.", "stop", "42", "matched"],
    ["The answer to life is 42.", "stop", "42", "ungraded"],
    ["Resposta: 42", "stop", "42", "matched"],
    ["A resposta é 42.", "stop", "42", "ungraded"],
    ["Câu trả lời: 42", "stop", "42", "matched"],
    ["Câu trả lời cho câu hỏi là 42.", "stop", "42", "ungraded"],
    ["An explanation without a final answer.", "stop", "42", "ungraded"],
    ["最终答案是：42。", "stop", "42", "matched"],
    ["最終答案是：42。", "stop", "42", "matched"],
    ["答案可能是42，因为题目给出的信息有限。", "stop", "42", "ungraded"],
    ["FINAL_ANSWER: 43 items", "stop", "42", "mismatched"],
    ["FINAL_ANSWER: yes", "stop", "Yes", "mismatched"],
    ["FINAL_ANSWER: 4 2", "stop", "42", "mismatched"],
    ["FINAL_ANSWER: 42.", "stop", "42", "matched"],
    ["FINAL_ANSWER: 42\nMore explanation.", "stop", "42", "ungraded"],
    ["An open-ended answer.", "stop", "", "manual"],
    ["", "stop", "42", "empty"],
    ["FINAL_ANSWER: 42", "length", "42", "incomplete"],
    ["FINAL_ANSWER: 42", "content_filter", "42", "incomplete"],
  ] as const)(
    "keeps the outcome of %j (%s, %s) distinct",
    async (text, finish, referenceAnswer, outcome) => {
      server.use(
        http.post(`${baseUrl}/v1/chat/completions`, () => answer(text, finish)),
      )
      expect(
        await runQuestionAnswerTest({ ...params, referenceAnswer }),
      ).toMatchObject({ outcome })
    },
  )

  it("keeps questions with no reference available for manual review", async () => {
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, async ({ request }) => {
        expect(await request.json()).toMatchObject({
          messages: [{ role: "user", content: params.question }],
        })
        return answer("42")
      }),
    )
    expect(
      await runQuestionAnswerTest({ ...params, referenceAnswer: "" }),
    ).toMatchObject({ outcome: "manual" })
  })

  it("does not retry provider errors or treat them as wrong answers", async () => {
    let requests = 0
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requests += 1
        return HttpResponse.json(
          { error: { message: "Unavailable" } },
          { status: 503 },
        )
      }),
    )
    await expect(runQuestionAnswerTest(params)).rejects.toThrow()
    expect(requests).toBe(1)
  })

  it("does not send blank questions or already cancelled requests", async () => {
    await expect(
      runQuestionAnswerTest({ ...params, question: " " }),
    ).rejects.toThrow("Question is required")
    await expect(
      runQuestionAnswerTest({ ...params, abortSignal: AbortSignal.abort() }),
    ).rejects.toThrow()
  })
  it("sends the reference and candidate to a separate model grading request", async () => {
    const sent: unknown[] = []
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, async ({ request }) => {
        sent.push(await request.json())
        return sent.length === 1
          ? answer("Six groups of seven.\nFINAL_ANSWER: 42")
          : answer('{"correct":true}')
      }),
    )
    const result = await runQuestionAnswerTest(params)
    expect(result).toMatchObject({
      outcome: "matched",
      answer: "42",
      referenceAnswer: "42",
      question: params.question,
      gradingSource: "model",
    })
    expect(sent[0]).toMatchObject({
      messages: expect.arrayContaining([
        { role: "user", content: params.question },
      ]),
    })
    expect(sent[1]).toMatchObject({
      messages: expect.arrayContaining([
        {
          role: "user",
          content: expect.stringContaining("REFERENCE_ANSWER:\n\n42"),
        },
      ]),
    })
    expect(JSON.stringify(sent[1])).toContain("CANDIDATE_ANSWER")
    expect(JSON.stringify(sent[1])).not.toContain("Six groups of seven.")
    expect(JSON.stringify(sent[1])).not.toContain("MODEL_RESPONSE")
  })

  it("uses an explicit model judgement instead of the local text comparison", async () => {
    let requestCount = 0
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requestCount += 1
        return requestCount === 1
          ? answer("FINAL_ANSWER: forty-two")
          : answer('{"correct":true}')
      }),
    )
    await expect(runQuestionAnswerTest(params)).resolves.toMatchObject({
      outcome: "matched",
      answer: "forty-two",
      gradingSource: "model",
    })
  })

  it("respects an explicit negative model judgement", async () => {
    let requestCount = 0
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requestCount += 1
        return requestCount === 1
          ? answer("FINAL_ANSWER: 42")
          : answer('{"correct":false}')
      }),
    )
    await expect(runQuestionAnswerTest(params)).resolves.toMatchObject({
      outcome: "mismatched",
      gradingSource: "model",
    })
  })

  it("accepts a strict positive text model judgement", async () => {
    let requestCount = 0
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requestCount += 1
        return requestCount === 1
          ? answer("FINAL_ANSWER: forty-two")
          : answer("correct")
      }),
    )
    await expect(runQuestionAnswerTest(params)).resolves.toMatchObject({
      outcome: "matched",
      gradingSource: "model",
    })
  })

  it("accepts a strict negative text model judgement", async () => {
    let requestCount = 0
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requestCount += 1
        return requestCount === 1
          ? answer("FINAL_ANSWER: 42")
          : answer("incorrect")
      }),
    )
    await expect(runQuestionAnswerTest(params)).resolves.toMatchObject({
      outcome: "mismatched",
      gradingSource: "model",
    })
  })

  it("propagates cancellation while the model grading request is active", async () => {
    const controller = new AbortController()
    let signalGraderStarted!: () => void
    const graderStarted = new Promise<void>((resolve) => {
      signalGraderStarted = resolve
    })
    let requestCount = 0
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, ({ request }) => {
        requestCount += 1
        if (requestCount === 1) return answer("FINAL_ANSWER: 42")
        signalGraderStarted()
        return new Promise((_, reject) => {
          request.signal.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          )
        })
      }),
    )

    const run = runQuestionAnswerTest({
      ...params,
      abortSignal: controller.signal,
    })
    await graderStarted
    controller.abort()
    await expect(run).rejects.toThrow()
  })

  it("forwards cancellation queued as generation completes before grading", async () => {
    const controller = new AbortController()
    let requests = 0
    let cancelledAtCompletion = false
    let signalAbortedAtCompletion = false
    Object.defineProperty(controller.signal, "aborted", {
      get: () => signalAbortedAtCompletion,
    })
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requests += 1
        return answer("FINAL_ANSWER: 42")
      }),
    )

    await expect(
      runQuestionAnswerTest({
        ...params,
        abortSignal: controller.signal,
        onProgress: (progress) => {
          if (progress.text?.includes("FINAL_ANSWER: 42")) {
            signalAbortedAtCompletion = true
            cancelledAtCompletion = true
          }
        },
      }),
    ).rejects.toThrow()
    expect(cancelledAtCompletion).toBe(true)
    expect(requests).toBe(1)
  })

  it("falls back to local grading when the model judgement is ambiguous", async () => {
    let requestCount = 0
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requestCount += 1
        return requestCount === 1
          ? answer("FINAL_ANSWER: 42")
          : answer("I think it is correct")
      }),
    )
    await expect(runQuestionAnswerTest(params)).resolves.toMatchObject({
      outcome: "matched",
      gradingSource: "heuristic",
    })
  })

  it("falls back to local grading when the grading request fails", async () => {
    let requestCount = 0
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requestCount += 1
        return requestCount === 1
          ? answer("FINAL_ANSWER: 42")
          : HttpResponse.json(
              { error: { message: "Grader unavailable" } },
              { status: 503 },
            )
      }),
    )
    await expect(runQuestionAnswerTest(params)).resolves.toMatchObject({
      outcome: "matched",
      gradingSource: "heuristic",
    })
  })

  it("treats equivalent Celsius wording as the same answer in local fallback", async () => {
    let requestCount = 0
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requestCount += 1
        return requestCount === 1
          ? answer("FINAL_ANSWER: The temperature is 42 degrees Celsius")
          : HttpResponse.json(
              { error: { message: "Grader unavailable" } },
              { status: 503 },
            )
      }),
    )
    await expect(
      runQuestionAnswerTest({
        ...params,
        referenceAnswer: "The temperature is 42 °C",
      }),
    ).resolves.toMatchObject({
      outcome: "matched",
      gradingSource: "heuristic",
    })
  })

  it("falls back to local grading when the grading request times out", async () => {
    vi.useFakeTimers()
    let requestCount = 0
    let signalGraderStarted!: () => void
    const graderStarted = new Promise<void>((resolve) => {
      signalGraderStarted = resolve
    })
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requestCount += 1
        if (requestCount === 1) return answer("FINAL_ANSWER: 42")
        signalGraderStarted()
        return new Promise(() => {})
      }),
    )
    const result = runQuestionAnswerTest(params)
    await graderStarted
    await vi.advanceTimersByTimeAsync(30_000)
    await expect(result).resolves.toMatchObject({
      outcome: "matched",
      gradingSource: "heuristic",
    })
    expect(requestCount).toBe(2)
  })

  it("ignores explicit judgement from an incomplete grading response", async () => {
    let requestCount = 0
    server.use(
      http.post(`${baseUrl}/v1/chat/completions`, () => {
        requestCount += 1
        return requestCount === 1
          ? answer("FINAL_ANSWER: 42")
          : answer('{"correct":false}', "length")
      }),
    )
    await expect(runQuestionAnswerTest(params)).resolves.toMatchObject({
      outcome: "matched",
      answer: "42",
    })
  })
})
