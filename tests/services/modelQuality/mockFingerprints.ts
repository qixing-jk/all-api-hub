/** Enough numbers for any challenge. The first number selects the synthetic ranking. */
function replies(marker: number) {
  return [1, 2, 3].map((i) => [marker, ...Array<number>(284).fill(i)].join(","))
}

export const marker = {
  match: 101,
  close: 102,
  conflict: 103,
  group: 104,
  invalid: 105,
  broken: 106,
}

export const digits = {
  match: replies(marker.match),
  close: replies(marker.close),
  conflict: replies(marker.conflict),
  group: replies(marker.group),
  invalid: replies(marker.invalid),
  broken: replies(marker.broken),
}

/** Minimal schema-compatible records exercise the real codec and coverage checks. */
export function mockBank(url: string, extraModel?: string): ArrayBuffer {
  const date = "2026-12-01T00:00:00Z"
  if (url.endsWith(".bin")) {
    const ids = [
      "gpt-4o",
      "gpt-5.4",
      "gpt-5.5",
      "gpt-6-astra",
      "gpt-6.3-astra",
      "claude-opus-4.7",
      "gemini-2.5-pro",
      "deepseek-v4-pro",
      "grok-4.5",
      "glm-5.3",
      "qwen3.8-flash",
      "kimi-k3",
      "hy4-preview",
      "mimo-v2.5",
      "muse-spark-1.2",
      "seed-2.0-mini",
      "minimax-m4",
      "step-5",
      "ergo-1.0",
    ]
    const header = new TextEncoder().encode(
      JSON.stringify({
        schema: "shared-detector-v2",
        model_ids: ids,
        response_counts: ids.map(() => 3),
        bank_built_at: date,
        ranker: "mock-dubias",
      }),
    )
    const data = new ArrayBuffer(4 + Math.ceil(header.length / 4) * 4)
    new DataView(data).setUint32(0, header.length, true)
    new Uint8Array(data, 4).set(header)
    return data
  }
  const ids = [
    "gpt-5.4",
    "gpt-5.5",
    "gpt-6-astra",
    "gpt-6.1-sol",
    "claude-opus-4-7",
  ]
  if (extraModel) ids.push(extraModel)
  return new TextEncoder().encode(
    JSON.stringify({
      schema: "absolute-dominance-v6-bank",
      built_at: date,
      models: ids.map((id) => ({ id, response_count: 3 })),
      v6_portable: { M: ids.length, present_sources: ids, mock: true },
    }),
  ).buffer
}
