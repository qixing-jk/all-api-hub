import { describe, expect, it, vi } from "vitest"

import {
  decodeDetector,
  parseNumbers,
  readCompletion,
} from "~~/vendor/model-fingerprints"

function stream(...chunks: string[]) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks)
          controller.enqueue(new TextEncoder().encode(chunk))
        controller.close()
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  )
}

function chat(text: string, finish?: string) {
  return (
    "data: " +
    JSON.stringify({
      choices: [{ delta: { content: text }, finish_reason: finish }],
    }) +
    "\n\n"
  )
}

const done = "data: [DONE]\n\n"
const read = (response: Response) =>
  readCompletion(response, "openai", undefined, undefined, 3)

describe("fingerprint completion eligibility", () => {
  it("keeps signs and split digits intact and selects the longest run", async () => {
    expect(parseNumbers("9 text -1 0 +2 355 -355 356")).toEqual([2, 355])
    const result = await read(
      stream(
        chat("9 text -"),
        chat("123, 1, 2"),
        chat("2, 355, 4"),
        chat("", "stop"),
        done,
      ),
    )
    expect(result.text).toBe("1, 22, 355")
  })

  it.each(["\r", "\n", "\r\n"])(
    "reads SSE lines even when split across chunks (%j)",
    async (eol) => {
      const data = (
        "event: message\n" +
        chat("1 2 3", "stop") +
        done
      ).replaceAll("\n", eol)
      expect((await read(stream(...data))).text).toBe("1 2 3")
    },
  )

  it.each(["content_filter", "length", undefined])(
    "does not score capped responses ending with %s",
    async (finish) => {
      const response = stream(
        chat("1,2,3,4"),
        ...(finish ? [chat("", finish), done] : []),
      )
      await expect(read(response)).rejects.toMatchObject({
        code: finish === "content_filter" ? "refused" : "incomplete",
      })
    },
  )

  it.each([false, true])(
    "rejects completed Responses content mixed with refusal (stream=%s)",
    async (sse) => {
      const response = {
        status: "completed",
        output: [
          {
            type: "message",
            content: [
              { type: "output_text", text: "1,2,3" },
              { type: "refusal", refusal: "no" },
            ],
          },
        ],
      }
      const result = sse
        ? stream(
            "data: " +
              JSON.stringify({ type: "response.completed", response }) +
              "\n\n",
          )
        : Response.json(response)
      await expect(
        readCompletion(result, "responses", undefined, undefined, 3),
      ).rejects.toMatchObject({ code: "refused" })
    },
  )
})

it.each([
  [-1, 1, 4],
  [0, 2, 4],
  [0, 1, 3],
  [0.5, 1, 8],
  [0, -1, 4],
])("rejects malformed detector slices (%s, %s, %s)", (offset, n, size) => {
  const header = new TextEncoder().encode(
    JSON.stringify({ ranker: { $f32: offset, n } }),
  )
  const bytes = new Uint8Array(Math.ceil((header.length + 4) / 4) * 4 + size)
  new DataView(bytes.buffer).setUint32(0, header.length, true)
  bytes.set(header, 4)
  expect(() => decodeDetector(bytes)).toThrow()
})

it("accepts a normal terminal event after a pause past the usage grace period", async ({
  onTestFinished,
}) => {
  vi.useFakeTimers()
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(chat("1,2,3,4")))
        setTimeout(() => {
          if (controller.desiredSize) {
            controller.enqueue(
              new TextEncoder().encode(chat("", "stop") + done),
            )
            controller.close()
          }
        }, 2000)
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  )
  const check = expect(read(response)).resolves.toMatchObject({
    text: "1, 2, 3",
  })
  await vi.advanceTimersByTimeAsync(2000)
  await check
})

it("propagates generation timeout after the stream reaches its number cap", async () => {
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(chat("1,2,3,4")))
      },
      pull(controller) {
        controller.error(new DOMException("timeout", "TimeoutError"))
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  )
  await expect(read(response)).rejects.toMatchObject({ name: "TimeoutError" })
})

it("chooses the same longest sequence for capped streaming and JSON replies", async () => {
  const sse = stream(chat("1 2 3 x "), chat("4 5 6 "), chat("7", "stop"), done)
  const json = Response.json({
    choices: [
      { message: { content: "1 2 3 x 4 5 6 7" }, finish_reason: "stop" },
    ],
  })
  for (const response of [json, sse])
    expect((await read(response)).text).toBe("4, 5, 6")
})

it("excludes decimal tokens even across deltas without rejecting comma-separated integers", async () => {
  expect(parseNumbers("1.5, 2.66, -3.1, 1, 5, 7.")).toEqual([1, 5, 7])
  const sse = stream(chat("1"), chat("."), chat("5, 1, 5, 7, 8", "stop"), done)
  expect((await read(sse)).text).toBe("1, 5, 7")
})

it.each([NaN, Infinity, -Infinity, 1.5])(
  "checks referenced tensor values (%s)",
  (value) => {
    const header = new TextEncoder().encode(
      JSON.stringify({ ranker: { $f32: 0, n: 1 } }),
    )
    const bytes = new Uint8Array(Math.ceil((header.length + 4) / 4) * 4 + 4)
    const view = new DataView(bytes.buffer)
    view.setUint32(0, header.length, true)
    bytes.set(header, 4)
    view.setFloat32(bytes.length - 4, value, true)
    if (Number.isFinite(value))
      expect(decodeDetector(bytes).ranker).toEqual([value])
    else expect(() => decodeDetector(bytes)).toThrow()
  },
)
