import { describe, expect, it } from "vitest"

import { getResponsesEndpointPreselection } from "~/services/verification/aiApiVerification/responsesPreselection"
import { API_TYPES } from "~/services/verification/aiApiVerification/types"
import { extractApiCheckCredentialsFromText } from "~/services/verification/webAiApiCheck/extractCredentials"

/** Read a single literal address the way typed or prefilled input does. */
function fromInput(address: string) {
  return getResponsesEndpointPreselection({
    baseUrl: address,
    literalUrls: [address],
  })
}

describe("Responses endpoint preselection", () => {
  it.each([
    "https://relay.example.invalid/v1/responses",
    "https://relay.example.invalid/responses",
    "https://relay.example.invalid/v1/responses/",
    "https://relay.example.invalid/openai/v1/responses",
    "https://relay.example.invalid/api/v3/responses",
  ])("preselects Responses for the complete endpoint %s", (baseUrl) => {
    expect(fromInput(baseUrl)).toBe(API_TYPES.OPENAI)
  })

  it.each([
    ["a bare gateway", "https://relay.example.invalid"],
    ["a version mount", "https://relay.example.invalid/v1"],
    ["a provider prefix", "https://relay.example.invalid/api/v3"],
    ["a model list", "https://relay.example.invalid/v1/models"],
    ["Chat Completions", "https://relay.example.invalid/v1/chat/completions"],
    ["the official host", "https://api.openai.com/v1"],
    ["an invalid address", "not a url"],
    ["nothing", ""],
  ])("keeps the compatible default for %s", (_label, baseUrl) => {
    expect(fromInput(baseUrl)).toBeUndefined()
  })

  it("reads the literal endpoint behind a shortened candidate", () => {
    // Extraction ranks the shortened base URL first, so only the literal
    // address still carries the operation path. Include both shapes here.
    expect(
      getResponsesEndpointPreselection({
        baseUrl: "https://gateway.example.invalid",
        literalUrls: [
          "https://gateway.example.invalid",
          "https://gateway.example.invalid/v1/responses",
        ],
      }),
    ).toBe(API_TYPES.OPENAI)
    // A model list is neutral. Only the literal generation route decides.
    const both = extractApiCheckCredentialsFromText(
      [
        "base_url=https://gateway.example.invalid/v1/models",
        "base_url=https://gateway.example.invalid/v1/responses",
        "api_key=sk-both-fixture",
      ].join("\n"),
    )
    expect(
      getResponsesEndpointPreselection({
        baseUrl: both.candidates.baseUrls[0]!.value,
        literalUrls: both.candidates.baseUrls
          .filter((item) => item.baseUrlSource)
          .map((item) => item.value),
      }),
    ).toBe(API_TYPES.OPENAI)
  })

  it("skips blank literal addresses before matching an endpoint", () => {
    expect(
      getResponsesEndpointPreselection({
        baseUrl: "https://relay.example.invalid",
        literalUrls: ["", "   ", "https://relay.example.invalid/v1/responses"],
      }),
    ).toBe(API_TYPES.OPENAI)
  })

  it.each([
    [
      "Chat Completions below a /responses prefix",
      "https://gateway.example.test/responses/v1/chat/completions",
    ],
    [
      "a model list below a /responses prefix",
      "https://gateway.example.test/responses/v1/models",
    ],
    [
      "a version mount below a /responses prefix",
      "https://gateway.example.test/responses/v1",
    ],
  ])(
    "does not treat a shortened %s candidate as Responses evidence",
    (_label, address) => {
      const extracted = extractApiCheckCredentialsFromText(
        `base_url=${address}\napi_key=sk-prefix-fixture`,
      )
      const derived = extracted.candidates.baseUrls[0]!.value
      const literal = extracted.candidates.baseUrls
        .filter((item) => item.baseUrlSource)
        .map((item) => item.value)

      // The extractor shortened the prefix into its own candidate; that
      // shortened target must not turn itself into evidence.
      expect(derived).toBe("https://gateway.example.test/responses")
      expect(
        getResponsesEndpointPreselection({
          baseUrl: derived,
          literalUrls: literal,
        }),
      ).toBeUndefined()
    },
  )

  it("does not treat a literal /responses path used as a prefix as a complete endpoint", () => {
    // Literal addresses survive extraction as-is; a route that continues
    // after /responses is a different path, not a generation endpoint.
    const extracted = extractApiCheckCredentialsFromText(
      [
        "base_url=https://gateway.example.test/responses/v1/chat/completions",
        "base_url=https://gateway.example.test/responses/v1/models",
        "api_key=sk-prefix-fixture",
      ].join("\n"),
    )
    const literal = extracted.candidates.baseUrls
      .filter((item) => item.baseUrlSource)
      .map((item) => item.value)
    expect(literal).toEqual([
      "https://gateway.example.test/responses/v1/chat/completions",
      "https://gateway.example.test/responses/v1/models",
    ])
    expect(
      getResponsesEndpointPreselection({
        baseUrl: "https://gateway.example.test/responses",
        literalUrls: literal,
      }),
    ).toBeUndefined()
  })

  it("ignores an endpoint that belongs to a different gateway", () => {
    expect(
      getResponsesEndpointPreselection({
        baseUrl: "https://first.example.invalid",
        literalUrls: [
          "https://first.example.invalid",
          "https://second.example.invalid/v1/responses",
        ],
      }),
    ).toBeUndefined()
  })

  it.each([
    [
      "https://gateway.example.invalid/v1/responses",
      "https://gateway.example.invalid/v1/chat/completions",
    ],
    [
      "https://gateway.example.invalid/v1/chat/completions",
      "https://gateway.example.invalid/v1/responses",
    ],
  ])(
    "keeps the compatible default when one address names both routes",
    (...literalUrls) => {
      expect(
        getResponsesEndpointPreselection({
          baseUrl: "https://gateway.example.invalid",
          literalUrls,
        }),
      ).toBeUndefined()
    },
  )

  it("keeps the compatible default when the target itself is Chat Completions", () => {
    expect(
      getResponsesEndpointPreselection({
        baseUrl: "https://gateway.example.invalid/v1/chat/completions",
        literalUrls: ["https://gateway.example.invalid/v1/responses"],
      }),
    ).toBeUndefined()
  })
})
