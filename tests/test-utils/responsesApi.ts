import { HttpResponse } from "msw"

import { atIndex } from "~~/tests/test-utils/indexedAccess"

export function textResponse(text: string) {
  return {
    id: "resp-test",
    object: "response",
    created_at: 0,
    model: "gpt-test",
    status: "completed",
    output: [
      {
        id: "msg-test",
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text, annotations: [] }],
      },
    ],
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
  }
}

export function textResponseEvents(text: string) {
  const response = textResponse(text)
  const message = atIndex(response.output, 0)
  return [
    {
      type: "response.created",
      response: { ...response, status: "in_progress", output: [], usage: null },
    },
    {
      type: "response.output_item.added",
      output_index: 0,
      item: { ...message, status: "in_progress", content: [] },
    },
    {
      type: "response.output_text.delta",
      item_id: message.id,
      output_index: 0,
      content_index: 0,
      delta: text,
    },
    {
      type: "response.output_item.done",
      output_index: 0,
      item: message,
    },
    { type: "response.completed", response },
  ]
}

export function eventStream(events: unknown[]) {
  return new HttpResponse(
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  )
}
