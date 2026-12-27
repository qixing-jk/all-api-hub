import { describe, expect, it, vi } from "vitest"

import {
  applyCustomApiKeyCleanupPatterns,
  classifyApiKeyCandidate,
} from "~/services/verification/webAiApiCheck/credentialExtraction/apiKeyRules"
import {
  normalizeApiCheckBaseUrl,
  normalizeGoogleFamilyBaseUrl,
  normalizeOpenAiFamilyBaseUrl,
  normalizeProbeBaseUrl,
} from "~/services/verification/webAiApiCheck/credentialExtraction/baseUrlCandidates"
import { extractApiCheckCredentialsFromText } from "~/services/verification/webAiApiCheck/extractCredentials"
import { encodeUnpaddedBase64 } from "~~/tests/test-utils/encoding"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const OPENAI_KEY_PREFIX = ["s", "k", "-"].join("")

it.each([
  {
    normalize: (baseUrl: string) =>
      normalizeProbeBaseUrl({ apiType: "openai-compatible", baseUrl }),
    endpoint: "https://proxy.example/v1/proxy/v1/chat/completions",
    root: "https://proxy.example/v1/proxy",
  },
  {
    normalize: (baseUrl: string) =>
      normalizeProbeBaseUrl({ apiType: "google", baseUrl }),
    endpoint:
      "https://proxy.example/v1beta/proxy/v1beta/models/gemini:generateContent",
    root: "https://proxy.example/v1beta/proxy",
  },
])(
  "preserves routing prefixes when a protocol address is normalized repeatedly: $endpoint",
  ({ normalize, endpoint, root }) => {
    expect(normalize(endpoint)).toBe(root)
    expect(normalize(root)).toBe(root)
    expect(normalize(normalize(endpoint)!)).toBe(root)
  },
)
const ANTHROPIC_KEY_PREFIX = ["s", "k", "-", "ant", "-"].join("")
const OPENROUTER_KEY_PREFIX = ["s", "k", "-", "or", "-"].join("")
const GOOGLE_KEY_PREFIX = ["A", "I", "z", "a"].join("")
const TP_KEY_PREFIX = ["t", "p", "-"].join("")

function buildKnownKey(body: string, prefix = OPENAI_KEY_PREFIX): string {
  return `${prefix}${body}`
}

describe("webAiApiCheck extractCredentials", () => {
  it.each(["api_key", "access_token"])(
    "extracts known credentials from fragment parameter %s",
    (parameter) => {
      const key = buildKnownKey("FragmentFixture123456789")
      const result = extractApiCheckCredentialsFromText(
        `https://gateway.example.org/#${parameter}=${key}&mode=demo`,
      )
      expect(result.apiKey).toBe(key)
      expect(
        result.summary.autoPromptEligible ||
          result.summary.enhancedAutoPromptEligible,
      ).toBe(true)
    },
  )

  it.each(["?", "#"])(
    "preserves literal plus signs in %s credentials",
    (separator) => {
      const key = "ABCDEFGHIJ+KLMNOPQRST"
      const result = extractApiCheckCredentialsFromText(
        `https://gateway.example.org/${separator}api_key=${key}&mode=demo`,
      )
      expect(result.apiKey).toBe(key)
    },
  )

  it("ignores malformed URLs while preserving a separate text credential", () => {
    const key = buildKnownKey("ValidFixture123456789")
    const result = extractApiCheckCredentialsFromText(
      `https://gateway.example.org:99999/?api_key=invalid\napi_key=${key}`,
    )
    expect(result.apiKey).toBe(key)
  })

  it("preserves plus signs in known-prefix URL credentials", () => {
    const key = buildKnownKey("ABCDEFGHIJ+KLMNOPQRST")
    expect(
      extractApiCheckCredentialsFromText(
        `https://gateway.example.org/?api_key=${key}`,
      ).apiKey,
    ).toBe(key)
  })

  it("allows prompting for a decoded known URL credential", () => {
    const key = buildKnownKey("EncodedFixture123456789")
    const result = extractApiCheckCredentialsFromText(
      `https://gateway.example.org/?api_key=${btoa(key)}`,
    )
    expect(result.apiKey).toBe(key)
    expect(result.summary.enhancedAutoPromptEligible).toBe(true)
  })

  it("selects an eligible text credential over a manual URL candidate for automatic prompts", () => {
    const key = "customprovider-Ab12Cd34Ef56Gh78Ij90Kl12Mn34"
    const text = `https://gateway.example.org/?token=be94d810-6a52-42c7-a380-1a8f9c02de73\n${key}`
    const result = extractApiCheckCredentialsFromText(text, {
      automaticPrompt: true,
    })
    expect(result.apiKey).toBe(key)
    expect(result.summary.enhancedAutoPromptEligible).toBe(true)
    expect(result.candidates.apiKeys[0]?.value).toBe(key)
    expect(result.apiKeyCandidates[0]).toBe(key)
    expect(result.apiKeyCandidates).toContain(
      "be94d810-6a52-42c7-a380-1a8f9c02de73",
    )
  })

  it("preserves auto-prompting for an unfamiliar text credential paired with a URL", () => {
    const key = "customprovider-Ab12Cd34Ef56Gh78Ij90Kl12Mn34"
    const result = extractApiCheckCredentialsFromText(
      `https://inference.example.org\n${key}`,
    )
    expect(result.apiKey).toBe(key)
    expect(result.summary.enhancedAutoPromptEligible).toBe(true)
  })

  it.each(["api_key", "key", "token", "access_token"])(
    "auto-prompts for a known-format credential in the %s URL parameter",
    (parameter) => {
      const key = buildKnownKey("QueryFixture123456789")
      const result = extractApiCheckCredentialsFromText(
        `https://gateway.example.org/connect?${parameter}=${encodeURIComponent(key)}&mode=demo`,
      )
      expect(result.apiKey).toBe(key)
      expect(
        result.summary.autoPromptEligible ||
          result.summary.enhancedAutoPromptEligible,
      ).toBe(true)
    },
  )

  it.each([
    "be94d810-6a52-42c7-a380-1a8f9c02de73",
    "be94d8106a5242c7a3801a8f9c02de73",
  ])("preserves explicit UUID credentials and manual candidates: %s", (key) => {
    for (const credential of [
      `api_key=${key}`,
      `Authorization: Bearer ${key}`,
      ...(key.includes("-") ? [`api_key=${btoa(key)}`] : []),
    ]) {
      const result = extractApiCheckCredentialsFromText(
        `endpoint=https://inference.example.org\n${credential}`,
      )
      expect(result.apiKey).toBe(key)
      expect(
        result.summary.autoPromptEligible ||
          result.summary.enhancedAutoPromptEligible,
      ).toBe(true)
    }
    if (key.includes("-")) {
      expect(extractApiCheckCredentialsFromText(key).apiKey).toBe(key)
    }
  })

  it.each([
    "https://files.example.org/?token=ordinary-download-ticket",
    "https://files.example.org/?token=be94d810-6a52-42c7-a380-1a8f9c02de73",
    "https://files.example.org/?token=be94d8106a5242c7a3801a8f9c02de73",
  ])("keeps ambiguous explicit URL credentials manual-only: %s", (text) => {
    const result = extractApiCheckCredentialsFromText(text)
    expect(result.apiKey).not.toBeNull()
    expect(result.summary.autoPromptEligible).toBe(false)
    expect(result.summary.enhancedAutoPromptEligible).toBe(false)
  })

  it.each([
    "https://files.example.org/" + buildKnownKey("SyntheticFixture123456789"),
    "https://store.example.net/catalog?campaign=spring&ref=gAAAAAZ9SyntheticTrackingValue123456789_AbCdEf1234567890-ZyXwVu9876543210&source=sample",
    "https://files.example.org/?ref=" +
      buildKnownKey("SyntheticFixture123456789"),
    "https://archive-7f81c920-a261-43e8-b095-8e2d6f9031ac.example.org/releases",
    "archive-7f81c920-a261-43e8-b095-8e2d6f9031ac.example.org/releases",
    "store.example.net?ref=gAAAAAZ9SyntheticTrackingValue123456789_AbCdEf1234567890-ZyXwVu9876543210",
  ])("does not invent credentials from URL structure: %s", (text) => {
    const result = extractApiCheckCredentialsFromText(text)
    expect(result.apiKeyCandidates).toEqual([])
    expect(result.summary.autoPromptEligible).toBe(false)
    expect(result.summary.enhancedAutoPromptEligible).toBe(false)
  })

  it.each([
    "https://archive-7f81c920-a261-43e8-b095-8e2d6f9031ac.example.org/releases",
    "https://example.com/refresh\nSample record identifier\nbe94d810-6a52-42c7-a380-1a8f9c02de73",
    "https://example.com/refresh\n" +
      btoa("be94d810-6a52-42c7-a380-1a8f9c02de73"),
  ])(
    "does not auto-prompt for unrelated links and random identifiers: %s",
    (text) => {
      const result = extractApiCheckCredentialsFromText(text)
      expect(result.summary.autoPromptEligible).toBe(false)
      expect(result.summary.enhancedAutoPromptEligible).toBe(false)
    },
  )

  it("normalizes loose base urls by trimming wrappers, adding https, and dropping query fragments", () => {
    expect(
      normalizeApiCheckBaseUrl(
        "  ('proxy.example.com/api/v1/models?x=1#hash'), ",
      ),
    ).toBe("https://proxy.example.com/api/v1/models")
  })

  it("strips provider-specific version segments while preserving deployment subpaths", () => {
    expect(
      normalizeOpenAiFamilyBaseUrl(
        "https://proxy.example.com/gateway/api/v1/chat/completions",
      ),
    ).toBe("https://proxy.example.com/gateway/api")

    expect(
      normalizeOpenAiFamilyBaseUrl("https://proxy.example.com/gateway/api"),
    ).toBe("https://proxy.example.com/gateway/api")

    expect(
      normalizeGoogleFamilyBaseUrl(
        "https://proxy.example.com/gateway/api/v1beta/models",
      ),
    ).toBe("https://proxy.example.com/gateway/api")

    expect(normalizeOpenAiFamilyBaseUrl("not a valid url")).toBeNull()
  })

  it("returns an empty extraction result for blank text", () => {
    expect(extractApiCheckCredentialsFromText("   ")).toEqual({
      baseUrlCandidates: [],
      apiKeyCandidates: [],
      candidates: { baseUrls: [], apiKeys: [] },
      summary: {
        hasEnhancedBaseUrl: false,
        hasEnhancedApiKey: false,
        hasCleanup: false,
        usesEnhancedResult: false,
        autoPromptEligible: false,
        enhancedAutoPromptEligible: false,
      },
      baseUrl: null,
      apiKey: null,
    })
  })

  it("returns structured candidate metadata while preserving best-match aliases", () => {
    const apiKey = buildKnownKey("test-structured-candidate-fixture")
    const result = extractApiCheckCredentialsFromText(`
      endpoint=https://proxy.example.com/api/v1/chat/completions
      Authorization: Bearer ${apiKey}
    `)

    expect(result.baseUrl).toBe("https://proxy.example.com/api")
    expect(result.apiKey).toBe(apiKey)
    expect(result.baseUrlCandidates[0]).toBe("https://proxy.example.com/api")
    expect(result.apiKeyCandidates[0]).toBe(apiKey)

    expect(result.candidates.baseUrls[0]).toEqual(
      expect.objectContaining({
        value: "https://proxy.example.com/api",
        kind: "baseUrl",
        confidence: "standard",
      }),
    )
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        value: apiKey,
        kind: "apiKey",
        confidence: "standard",
      }),
    )
    expect(result.summary).toEqual({
      hasEnhancedBaseUrl: false,
      hasEnhancedApiKey: false,
      hasCleanup: false,
      usesEnhancedResult: false,
      autoPromptEligible: true,
      enhancedAutoPromptEligible: false,
    })
  })

  it("extracts standard base_url and KEY assignments without requiring enhanced detection", () => {
    const apiKey = buildKnownKey(
      "teststandardkeyassignmentfixture000000000000000000000000000000",
    )
    const result = extractApiCheckCredentialsFromText(`
      base_url = https://dxb.huifei.net/v1

      KEY = ${apiKey}
    `)

    expect(result.baseUrl).toBe("https://dxb.huifei.net")
    expect(result.apiKey).toBe(apiKey)
    expect(result.summary).toEqual({
      hasEnhancedBaseUrl: false,
      hasEnhancedApiKey: false,
      hasCleanup: false,
      usesEnhancedResult: false,
      autoPromptEligible: true,
      enhancedAutoPromptEligible: false,
    })
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        value: apiKey,
        confidence: "standard",
        reasons: expect.arrayContaining(["labeled", "knownPrefix"]),
      }),
    )
  })

  it("deduplicates structured candidates by value while merging reasons", () => {
    const apiKey = buildKnownKey("test-deduplicate-candidate-fixture")
    const result = extractApiCheckCredentialsFromText(`
      endpoint=https://proxy.example.com/api/v1/models
      https://proxy.example.com/api/v1/models
      token=${apiKey}
      ${apiKey}
    `)

    expect(result.baseUrlCandidates).toEqual([
      "https://proxy.example.com/api",
      "https://proxy.example.com/api/v1/models",
    ])
    expect(result.apiKeyCandidates).toEqual([apiKey])
    expect(atIndex(result.candidates.baseUrls, 0).reasons).toContain(
      "pathNormalized",
    )
    expect(atIndex(result.candidates.apiKeys, 0).reasons).toContain("labeled")
    expect(atIndex(result.candidates.apiKeys, 0).reasons).toContain(
      "knownPrefix",
    )
  })

  it("preserves first extracted key when same-priority candidates have different lengths", () => {
    const result = extractApiCheckCredentialsFromText(`
      api_key=fake-longer-first-candidate-fixture
      token=fake-short-second
    `)

    expect(result.apiKey).toBe("fake-longer-first-candidate-fixture")
    expect(result.apiKeyCandidates).toEqual([
      "fake-longer-first-candidate-fixture",
      "fake-short-second",
    ])
  })

  it("prioritizes key candidates by final key-likeness over extraction source", () => {
    const likelyKey = "test-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1"
    const result = extractApiCheckCredentialsFromText(`
      token=fake-not-the-best-candidate-but-long-enough
      copied ${likelyKey}
    `)

    expect(result.apiKey).toBe(likelyKey)
    expect(result.apiKeyCandidates[0]).toBe(likelyKey)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "enhancedHigh",
        reasons: expect.arrayContaining(["unknownShortPrefix"]),
      }),
    )
  })

  it("rejects blank key candidates and ignores blank cleanup patterns", () => {
    expect(classifyApiKeyCandidate("")).toBeNull()
    expect(applyCustomApiKeyCleanupPatterns("unchanged", ["  "])).toEqual({
      value: "unchanged",
      cleanupApplied: false,
    })
  })

  it("does not promote a shapeless Bearer token over a known-prefix key", () => {
    const bearerToken = "opaqueBearerAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1Ll2Mm3Nn"
    const knownKey = buildKnownKey("preferredAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")

    const result = extractApiCheckCredentialsFromText(`
      Authorization: Bearer ${bearerToken}
      ${knownKey}
    `)

    expect(result.apiKey).toBe(knownKey)
    expect(
      result.candidates.apiKeys.find(
        (candidate) => candidate.value === bearerToken,
      ),
    ).toEqual(
      expect.objectContaining({
        reasons: expect.arrayContaining(["authorizationHeader"]),
      }),
    )
    expect(
      result.candidates.apiKeys
        .find((candidate) => candidate.value === bearerToken)
        ?.reasons.includes("knownPrefix"),
    ).toBe(false)
  })

  it("prioritizes labeled urls, deduplicates generic repeats, and captures multiple provider keys", () => {
    const apiKey = buildKnownKey("test-provider-key-12345")
    const googleKey = buildKnownKey(
      "TESTKEYAa1Bb2Cc3Dd4Ee5Ff6",
      GOOGLE_KEY_PREFIX,
    )
    const text = `
      endpoint=https://proxy.example.com/api/v1/chat/completions
      curl https://proxy.example.com/api/v1/chat/completions
      Authorization: Bearer ${apiKey}
      google_key=${googleKey}
    `

    expect(extractApiCheckCredentialsFromText(text)).toMatchObject({
      baseUrlCandidates: [
        "https://proxy.example.com/api",
        "https://proxy.example.com/api/v1/chat/completions",
      ],
      apiKeyCandidates: [apiKey, googleKey],
      baseUrl: "https://proxy.example.com/api",
      apiKey,
    })
  })

  it("adds a google-normalized candidate when v1beta urls are extracted from labeled config", () => {
    const text = `
      proxy_url=https://proxy.example.com/api/v1beta/models
      https://proxy.example.com/api/v1beta/models
    `

    expect(extractApiCheckCredentialsFromText(text)).toMatchObject({
      baseUrlCandidates: [
        "https://proxy.example.com/api",
        "https://proxy.example.com/api/v1beta/models",
      ],
      apiKeyCandidates: [],
      baseUrl: "https://proxy.example.com/api",
      apiKey: null,
    })
  })

  it("recognizes bare domain base URLs and adds https", () => {
    const apiKey = buildKnownKey("test-bare-domain-fixture-12345")
    const result = extractApiCheckCredentialsFromText(`
      Use api.example.com with key ${apiKey}
    `)

    expect(result.baseUrlCandidates).toContain("https://api.example.com")
    expect(result.candidates.baseUrls[0]).toEqual(
      expect.objectContaining({
        value: "https://api.example.com",
        confidence: "enhancedHigh",
        reasons: expect.arrayContaining(["bareDomain", "schemeAdded"]),
      }),
    )
    expect(result.summary.hasEnhancedBaseUrl).toBe(true)
    expect(result.summary.usesEnhancedResult).toBe(true)
  })

  it("classifies labeled bare domain base URLs as enhanced", () => {
    const apiKey = buildKnownKey("test-labeled-bare-domain-fixture-12345")
    const result = extractApiCheckCredentialsFromText(`
      endpoint=api.example.com
      ${apiKey}
    `)

    expect(result.baseUrlCandidates[0]).toBe("https://api.example.com")
    expect(result.candidates.baseUrls[0]).toEqual(
      expect.objectContaining({
        value: "https://api.example.com",
        confidence: "enhancedHigh",
        reasons: expect.arrayContaining(["bareDomain", "schemeAdded"]),
      }),
    )
    expect(result.summary.hasEnhancedBaseUrl).toBe(true)
    expect(result.summary.usesEnhancedResult).toBe(true)
  })

  it("keeps the strongest confidence when duplicate base URL candidates merge", () => {
    const result = extractApiCheckCredentialsFromText(`
      endpoint=proxy.example.com/api
      https://proxy.example.com/api
    `)

    expect(result.baseUrlCandidates).toEqual(["https://proxy.example.com/api"])
    expect(result.candidates.baseUrls[0]).toEqual(
      expect.objectContaining({
        value: "https://proxy.example.com/api",
        confidence: "standard",
        reasons: expect.arrayContaining([
          "labeled",
          "bareDomain",
          "schemeAdded",
          "genericUrl",
        ]),
      }),
    )
  })

  it("normalizes bare domain endpoint paths through provider-family rules", () => {
    const apiKey = buildKnownKey("test-bare-path-fixture-123456789")
    const result = extractApiCheckCredentialsFromText(`
      proxy.example.com/api/v1/chat/completions
      ${apiKey}
    `)

    expect(result.baseUrlCandidates).toEqual(
      expect.arrayContaining([
        "https://proxy.example.com/api",
        "https://proxy.example.com/api/v1/chat/completions",
      ]),
    )
    expect(result.baseUrl).toBe("https://proxy.example.com/api")
  })

  it("does not treat emails, filenames, versions, or plain words as bare URLs", () => {
    const apiKey = buildKnownKey("test-filter-bare-domain-fixture")
    const result = extractApiCheckCredentialsFromText(`
      Contact ops@example.com
      Open README.md
      Version 3.41.1
      The token is ${apiKey}
    `)

    expect(result.baseUrlCandidates).toEqual([])
  })

  it("does not prompt for study notes containing PDF filenames", () => {
    const result = extractApiCheckCredentialsFromText(
      "参考：W10-CS1234-week10.pdf，Foundation Models\nCS1234-exam-sample.pdf 是样卷",
      { automaticPrompt: true },
    )

    expect(result.baseUrlCandidates).toEqual([])
    expect(result.summary.enhancedAutoPromptEligible).toBe(false)
  })

  it.each([
    "lecture.PDF?download=1",
    "workshop.epub",
    "assignment.docx",
    "slides.pptx",
    "results.xlsx",
    "archive.tar.gz",
    "recording.mp4",
    "gateway.internal/v1",
    "example.unknown",
    "co.uk",
    "api.example.org_backup",
    "api.example.org9/v1",
    "api.example.org-internal",
    "api.example.org.123",
  ])(
    "does not infer a base URL without a registrable public domain in %s",
    (text) => {
      expect(
        extractApiCheckCredentialsFromText(text).baseUrlCandidates,
      ).toEqual([])
    },
  )

  it("does not infer a base URL from a host with an empty subdomain label", () => {
    const result = extractApiCheckCredentialsFromText("api..example.org")
    expect(result.baseUrlCandidates).toEqual([])
  })

  it.each([
    "README.md#setup",
    "handout.ZIP",
    "handout.zip?download=1",
    "recording.mov",
    "recording.mov#chapter",
  ])("does not infer a base URL from the filename %s", (text) => {
    expect(extractApiCheckCredentialsFromText(text).baseUrlCandidates).toEqual(
      [],
    )
  })

  it.each([
    ["api.example.co.uk", "https://api.example.co.uk"],
    ["API.EXAMPLE.COM.", "https://api.example.com"],
    ["example.md/docs", "https://example.md/docs"],
    ["example.zip/download", "https://example.zip/download"],
    ["https://example.mov", "https://example.mov"],
    ["http://gateway.internal:8080", "http://gateway.internal:8080"],
    ["Base URL: gateway.internal", "https://gateway.internal"],
  ])("preserves the address in %s", (text, url) => {
    expect(extractApiCheckCredentialsFromText(text).baseUrlCandidates).toEqual([
      url,
    ])
  })

  it("ignores invalid labeled values and falls back to plain provider token matches", () => {
    const apiKey = buildKnownKey("test-fallback-fixture-12345")
    const googleKey = buildKnownKey("TESTKEYAa1Bb2Cc3Dd4", GOOGLE_KEY_PREFIX)
    const text = `
      baseURL=[]
      Authorization: Bearer []
      secret=[]
      plain ${apiKey}
      extra ${googleKey}
    `

    expect(extractApiCheckCredentialsFromText(text)).toMatchObject({
      baseUrlCandidates: [],
      apiKeyCandidates: [apiKey, googleKey],
      baseUrl: null,
      apiKey,
    })
  })

  it("recognizes known multi-segment key prefixes", () => {
    const anthropicKey = buildKnownKey(
      "api03-testFixtureAa1Bb2Cc3Dd4Ee5Ff6",
      ANTHROPIC_KEY_PREFIX,
    )
    const openRouterKey = buildKnownKey(
      "v1-testFixtureAa1Bb2Cc3Dd4Ee5Ff6",
      OPENROUTER_KEY_PREFIX,
    )
    const anthropic = extractApiCheckCredentialsFromText(anthropicKey)
    const openRouter = extractApiCheckCredentialsFromText(openRouterKey)

    expect(anthropic.apiKey).toBe(anthropicKey)
    expect(anthropic.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "standard",
        reasons: expect.arrayContaining(["knownPrefix", "multiSegment"]),
      }),
    )
    expect(openRouter.apiKey).toBe(openRouterKey)
  })

  it("recognizes unknown short-prefix keys with long random bodies", () => {
    const result = extractApiCheckCredentialsFromText(
      "test-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1",
    )

    expect(result.apiKey).toBe("test-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "enhancedHigh",
        reasons: expect.arrayContaining(["unknownShortPrefix"]),
      }),
    )
  })

  it("marks unknown short-prefix keys with multiple segments", () => {
    const result = extractApiCheckCredentialsFromText(
      "test-Aa1Bb2Cc3Dd4Ee5Ff6-Gg7Hh8Ii9Jj0Kk1",
    )

    expect(result.apiKey).toBe("test-Aa1Bb2Cc3Dd4Ee5Ff6-Gg7Hh8Ii9Jj0Kk1")
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "enhancedHigh",
        reasons: expect.arrayContaining(["unknownShortPrefix", "multiSegment"]),
      }),
    )
  })

  it("recognizes tp-prefixed keys as known provider tokens", () => {
    const fixtureKey = buildKnownKey(
      "fixture000000000000000000000000",
      TP_KEY_PREFIX,
    )
    const result = extractApiCheckCredentialsFromText(fixtureKey)

    expect(result.apiKey).toBe(fixtureKey)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "standard",
        reasons: expect.arrayContaining(["knownPrefix"]),
      }),
    )
  })

  it("downgrades unknown long-prefix keys unless paired with base URL", () => {
    const result = extractApiCheckCredentialsFromText(
      "longprefix-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1",
    )

    expect(result.apiKey).toBe("longprefix-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "enhancedMedium",
        autoPromptEligible: false,
        reasons: expect.arrayContaining(["unknownLongPrefix"]),
      }),
    )
  })

  it("marks cleaned unknown long-prefix keys as manual enhanced candidates", () => {
    const result = extractApiCheckCredentialsFromText(
      "longprefix-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9#Jj0Kk1",
    )

    expect(result.apiKey).toBe("longprefix-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "enhancedMedium",
        cleanupApplied: true,
        autoPromptEligible: false,
        reasons: expect.arrayContaining([
          "unknownLongPrefix",
          "illegalCharsRemoved",
        ]),
      }),
    )
  })

  it("cleans illegal characters inside suspected key windows", () => {
    const cleanedKey = buildKnownKey("testAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    const result = extractApiCheckCredentialsFromText(
      `${OPENAI_KEY_PREFIX}testAa1Bb2Cc3Dd4Ee5Ff6Gg【删除这里]7Hh8Ii9Jj0Kk1`,
    )

    expect(result.apiKey).toBe(cleanedKey)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        cleanupApplied: true,
        reasons: expect.arrayContaining(["illegalCharsRemoved"]),
      }),
    )
    expect(result.summary.hasCleanup).toBe(true)
  })

  it("keeps cleaned known-prefix keys ahead of truncated prefix matches", () => {
    const cleanedKey = buildKnownKey(
      "testAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1Ll2Mm3Nn",
    )
    const result = extractApiCheckCredentialsFromText(`
      https://example.test

      示例测试内容 key：${OPENAI_KEY_PREFIX}testAa1Bb2Cc3Dd4Ee5Ff6Gg删除这里7Hh8Ii9Jj0Kk1Ll2Mm3Nn （示例结束）
    `)

    expect(result.apiKey).toBe(cleanedKey)
    expect(result.apiKeyCandidates[0]).toBe(cleanedKey)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        cleanupApplied: true,
        reasons: expect.arrayContaining(["knownPrefix", "illegalCharsRemoved"]),
      }),
    )
  })

  it("merges duplicate known-prefix candidates with cleanup metadata", () => {
    const cleanedKey = buildKnownKey("testAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    const result = extractApiCheckCredentialsFromText(`
      Authorization: Bearer ${cleanedKey}
      pasted key: ${OPENAI_KEY_PREFIX}testAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9#Jj0Kk1
    `)

    expect(result.apiKeyCandidates[0]).toBe(cleanedKey)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        value: cleanedKey,
        cleanupApplied: true,
        autoPromptEligible: true,
        reasons: expect.arrayContaining([
          "authorizationHeader",
          "knownPrefix",
          "illegalCharsRemoved",
        ]),
      }),
    )
  })

  it("keeps the strongest confidence when duplicate candidate windows merge", () => {
    const fixtureKey = buildKnownKey("Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    const result = extractApiCheckCredentialsFromText(`
      token: ${fixtureKey}
      ${fixtureKey}
    `)

    expect(result.apiKeyCandidates).toEqual([fixtureKey])
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        value: fixtureKey,
        confidence: "standard",
        reasons: expect.arrayContaining(["labeled", "knownPrefix"]),
      }),
    )
  })

  it("does not trim unknown short-prefix keys at embedded known-prefix text", () => {
    const fixtureKey = "demo-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1"
    const result = extractApiCheckCredentialsFromText(fixtureKey)

    expect(result.apiKey).toBe(fixtureKey)
    expect(result.apiKeyCandidates[0]).toBe(fixtureKey)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        reasons: expect.arrayContaining(["unknownShortPrefix"]),
      }),
    )
    expect(atIndex(result.candidates.apiKeys, 0).reasons).not.toContain(
      "knownPrefix",
    )
  })

  it("cleans illegal ASCII punctuation inside suspected key windows", () => {
    const cleanedKey = buildKnownKey("testAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    const result = extractApiCheckCredentialsFromText(
      `${OPENAI_KEY_PREFIX}testAa1Bb2Cc3Dd4Ee5Ff6Gg#7Hh8Ii9Jj0Kk1`,
    )

    expect(result.apiKey).toBe(cleanedKey)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        cleanupApplied: true,
        reasons: expect.arrayContaining(["illegalCharsRemoved"]),
      }),
    )
    expect(result.summary.hasCleanup).toBe(true)
  })

  it.each([
    ["English half-width label", "API Key: {{key}}"],
    ["Chinese full-width label", "API 密钥：{{key}}"],
    ["Chinese full-width equals label", "访问令牌＝{{key}}"],
  ])("cleans separator characters embedded after %s", (_name, template) => {
    const apiKey = buildKnownKey("testAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    const separatedApiKey = `${OPENAI_KEY_PREFIX}testAa1Bb2Cc3Dd4 . Ee5Ff6Gg7Hh8Ii9Jj0Kk1`

    const result = extractApiCheckCredentialsFromText(
      template.replace("{{key}}", separatedApiKey),
    )

    expect(result.apiKey).toBe(apiKey)
    expect(result.summary.hasCleanup).toBe(true)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        value: apiKey,
        cleanupApplied: true,
        reasons: expect.arrayContaining([
          "labeled",
          "knownPrefix",
          "illegalCharsRemoved",
        ]),
      }),
    )
  })

  it("applies custom API key cleanup patterns before classifying candidates", () => {
    const apiKey = buildKnownKey("testAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    const result = extractApiCheckCredentialsFromText(
      `
        endpoint=https://proxy.example.com/v1
        API Key: ${OPENAI_KEY_PREFIX}testAa1Bb2Cc3Dd4[[remove-me]]Ee5Ff6Gg7Hh8Ii9Jj0Kk1
      `,
      {
        apiKeyCleanupPatterns: ["\\[\\[remove-me\\]\\]"],
      },
    )

    expect(result.apiKey).toBe(apiKey)
    expect(result.summary.hasCleanup).toBe(true)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        value: apiKey,
        cleanupApplied: true,
        reasons: expect.arrayContaining([
          "labeled",
          "knownPrefix",
          "customRegexRemoved",
        ]),
      }),
    )
  })

  it("applies custom cleanup before unsupported marker characters are stripped", () => {
    const apiKey = "test-key-FixtureAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1Ll2Mm3Nn"
    const result = extractApiCheckCredentialsFromText(
      "test-key-FixtureAa1Bb2Cc3Dd4Ee5Ff6Gg[deleteme7Hh8Ii9Jj0Kk1Ll2Mm3Nn",
      {
        apiKeyCleanupPatterns: ["\\[deleteme"],
      },
    )

    expect(result.apiKey).toBe(apiKey)
    expect(result.summary.hasCleanup).toBe(true)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        value: apiKey,
        cleanupApplied: true,
        reasons: expect.arrayContaining([
          "customRegexRemoved",
          "unknownShortPrefix",
          "multiSegment",
        ]),
      }),
    )
  })

  it("does not add a multi-segment reason below its length threshold", () => {
    const body = "Aa1Bb2".repeat(4)
    const apiKey = `x-${body}`

    const result = extractApiCheckCredentialsFromText(apiKey)

    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "enhancedHigh",
        reasons: ["unknownShortPrefix"],
      }),
    )
  })

  it("classifies separator-heavy short-prefix values as multi-segment", () => {
    const apiKey = "short----------Aa1Bb2Cc3Dd4Ee5Ff6"

    const result = extractApiCheckCredentialsFromText(apiKey)

    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "enhancedMedium",
        reasons: expect.arrayContaining(["multiSegment"]),
      }),
    )
  })

  it("applies anchored custom cleanup consistently to enhanced windows", () => {
    const apiKey = buildKnownKey(
      "anchoredCleanupAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1",
    )
    const decoratedApiKey = `marker-${apiKey}`

    const result = extractApiCheckCredentialsFromText(
      `copied ${decoratedApiKey}`,
      { apiKeyCleanupPatterns: ["^marker-"] },
    )

    expect(result.apiKey).toBe(apiKey)
    expect(result.apiKeyCandidates).not.toContain(decoratedApiKey)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        cleanupApplied: true,
        reasons: expect.arrayContaining(["customRegexRemoved"]),
      }),
    )
  })

  it("ignores unsafe custom cleanup regexes at runtime", () => {
    const apiKey = buildKnownKey("safePatternFixture" + "a".repeat(12))

    const result = extractApiCheckCredentialsFromText(`API Key: ${apiKey}`, {
      apiKeyCleanupPatterns: ["(a+)+$"],
    })

    expect(result.apiKey).toBe(apiKey)
    expect(result.summary.hasCleanup).toBe(false)
  })

  it("marks cleaned fallback candidates without changing their legacy rank", () => {
    const result = extractApiCheckCredentialsFromText(
      "API Key: prefix[[remove]]plainvalue",
      { apiKeyCleanupPatterns: ["\\[\\[remove\\]\\]"] },
    )

    expect(result.apiKey).toBe("prefixplainvalue")
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "standard",
        cleanupApplied: true,
        reasons: expect.arrayContaining(["labeled", "customRegexRemoved"]),
      }),
    )
  })

  it("decodes labeled unpadded base64-obfuscated API keys", () => {
    const apiKey = buildKnownKey("base64Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1A")
    const encodedApiKey = encodeUnpaddedBase64(apiKey)

    const result = extractApiCheckCredentialsFromText(
      `API Key: ${encodedApiKey}`,
    )

    expect(result.apiKey).toBe(apiKey)
    expect(result.apiKeyCandidates).toEqual([apiKey, encodedApiKey])
    expect(result.summary.hasCleanup).toBe(true)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        value: apiKey,
        cleanupApplied: true,
        reasons: expect.arrayContaining([
          "labeled",
          "base64Decoded",
          "knownPrefix",
        ]),
      }),
    )
    expect(result.candidates.apiKeys[1]).toEqual(
      expect.objectContaining({
        value: encodedApiKey,
        autoPromptEligible: false,
        reasons: expect.arrayContaining(["labeled", "base64EncodedSource"]),
      }),
    )
  })

  it("decodes unlabeled base64 token candidates before ranking", () => {
    const apiKey = buildKnownKey(
      "unlabeledBase64Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1A",
    )
    const encodedApiKey = encodeUnpaddedBase64(apiKey)

    const result = extractApiCheckCredentialsFromText(`
      https://proxy.example.com/api
      ${encodedApiKey}
    `)

    expect(result.apiKey).toBe(apiKey)
    expect(result.apiKeyCandidates).toEqual([apiKey, encodedApiKey])
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        value: apiKey,
        confidence: "standard",
        cleanupApplied: true,
        autoPromptEligible: true,
        reasons: expect.arrayContaining(["base64Decoded", "knownPrefix"]),
      }),
    )
    expect(result.summary.enhancedAutoPromptEligible).toBe(true)
  })

  it.each([
    ["post paragraphs", "\n\nbase64：", "\n"],
    ["two bare lines", "\n", "\r\n"],
  ])("decodes a line-terminated key in %s", (_, separator, ending) => {
    const apiKey = buildKnownKey("0123456789abcdef".repeat(2))
    const encoded = encodeUnpaddedBase64(apiKey + ending)
    const text = `https://proxy.example.com/v1${separator}${encoded}`

    for (const automaticPrompt of [true, false]) {
      const result = extractApiCheckCredentialsFromText(text, {
        automaticPrompt,
      })
      expect(result.apiKey).toBe(apiKey)
      expect(result.apiKeyCandidates).toEqual([apiKey, encoded])
      expect(result.candidates.apiKeys[0]?.reasons).toContain("base64Decoded")
      expect(result.summary.enhancedAutoPromptEligible).toBe(true)
      expect(result.summary.autoPromptEligible).toBe(false)
    }
  })

  it.each(["\n", "\r\n", "\0"])(
    "does not join decoded key fragments across %j",
    (separator) => {
      const encoded = encodeUnpaddedBase64(
        buildKnownKey(`0123456789abcdef${separator}0123456789abcdef`),
      )
      const result = extractApiCheckCredentialsFromText(
        `https://proxy.example.com/v1\n${encoded}`,
      )
      expect(result.apiKeyCandidates).toEqual([encoded])
      expect(result.summary.enhancedAutoPromptEligible).toBe(false)
    },
  )

  it("recursively decodes nested base64 token candidates", () => {
    const apiKey = buildKnownKey(
      "nestedBase64Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1A",
    )
    const encodedApiKey = encodeUnpaddedBase64(apiKey)
    const nestedEncodedApiKey = encodeUnpaddedBase64(encodedApiKey)

    const result = extractApiCheckCredentialsFromText(`
      https://proxy.example.com/api
      ${nestedEncodedApiKey}
    `)

    expect(result.apiKey).toBe(apiKey)
    expect(result.apiKeyCandidates).toEqual([apiKey, nestedEncodedApiKey])
    expect(result.candidates.apiKeys[0]?.reasons).toEqual(
      expect.arrayContaining(["base64Decoded", "knownPrefix"]),
    )
    expect(result.candidates.apiKeys[1]).toEqual(
      expect.objectContaining({
        value: nestedEncodedApiKey,
        reasons: expect.arrayContaining(["base64EncodedSource"]),
      }),
    )
  })

  it("bounds recursive base64 decoding to four layers", () => {
    const apiKey = buildKnownKey(
      "boundedBase64Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1A",
    )
    const encodedLayers = [apiKey]
    for (let depth = 0; depth < 5; depth += 1) {
      encodedLayers.push(
        encodeUnpaddedBase64(atIndex(encodedLayers, encodedLayers.length - 1)),
      )
    }
    const deepestEncodedApiKey = atIndex(encodedLayers, 5)

    const result = extractApiCheckCredentialsFromText(deepestEncodedApiKey)

    expect(result.apiKey).toBe(encodedLayers[1])
    expect(result.apiKey).not.toBe(apiKey)
    expect(result.apiKeyCandidates).toEqual([
      encodedLayers[1],
      deepestEncodedApiKey,
    ])
  })

  it.each([
    ["English token label", "token={{key}}"],
    ["full-width separator", "API Key：**{{key}}**"],
    ["full-width equals", "token＝{{key}}"],
    ["Chinese API key label", "API 密钥：{{key}}"],
    ["Chinese access-token label", "访问令牌={{key}}"],
  ])("decodes base64 values from %s", (_name, template) => {
    const apiKey = buildKnownKey(
      "localizedLabelAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1A",
    )
    const encodedApiKey = encodeUnpaddedBase64(apiKey)
    const sourceText = template.replace("{{key}}", encodedApiKey)

    const result = extractApiCheckCredentialsFromText(sourceText)

    expect(result.apiKey).toBe(apiKey)
    expect(result.apiKeyCandidates).toEqual([apiKey, encodedApiKey])
    expect(result.candidates.apiKeys[0]?.reasons).toEqual(
      expect.arrayContaining(["labeled", "base64Decoded", "knownPrefix"]),
    )
  })

  it("keeps labeled invalid base64 text as a plain candidate", () => {
    const result = extractApiCheckCredentialsFromText(
      "API Key: AAAAAAAAAAAAAAAAAAAAAAAAAAA+",
    )

    expect(result.apiKeyCandidates).toEqual(["AAAAAAAAAAAAAAAAAAAAAAAAAAA+"])
    expect(result.summary.hasCleanup).toBe(false)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        reasons: ["labeled"],
      }),
    )
    expect(result.candidates.apiKeys[0]).not.toHaveProperty("cleanupApplied")
  })

  it("keeps malformed padded base64 text as a plain candidate", () => {
    const malformedBase64 = `${"A".repeat(24)}==`

    const result = extractApiCheckCredentialsFromText(
      `API Key: ${malformedBase64}`,
    )

    expect(result.apiKey).toBe(malformedBase64)
    expect(result.candidates.apiKeys[0]?.reasons).not.toContain("base64Decoded")
  })

  it("keeps base64 text as a plain candidate when browser decoding fails", () => {
    const encodedApiKey = encodeUnpaddedBase64(
      buildKnownKey("decodeFailureAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1"),
    )
    const atobSpy = vi.spyOn(globalThis, "atob").mockImplementation(() => {
      throw new DOMException("Invalid character", "InvalidCharacterError")
    })

    try {
      const result = extractApiCheckCredentialsFromText(
        `API Key: ${encodedApiKey}`,
      )

      expect(result.apiKey).toBe(encodedApiKey)
      expect(result.candidates.apiKeys[0]?.reasons).not.toContain(
        "base64Decoded",
      )
    } finally {
      atobSpy.mockRestore()
    }
  })

  it("classifies non-hyphen known prefixes case-insensitively", () => {
    const apiKey = buildKnownKey("MixedCaseAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8", "aIzA")

    const result = extractApiCheckCredentialsFromText(`token=${apiKey}`)

    expect(classifyApiKeyCandidate(apiKey)).toEqual(
      expect.objectContaining({
        confidence: "standard",
        reasons: expect.arrayContaining(["knownPrefix"]),
      }),
    )
    expect(result.apiKey).toBe(apiKey)
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "standard",
        reasons: expect.arrayContaining(["labeled", "knownPrefix"]),
      }),
    )
  })

  it("does not join unrelated token fields while cleaning", () => {
    const result = extractApiCheckCredentialsFromText(`
      token: abc-def
      next: ghi-jkl
    `)

    expect(result.apiKeyCandidates).toEqual([])
  })

  it("keeps pure unseparated long strings manual-only", () => {
    const result = extractApiCheckCredentialsFromText(
      "TESTKEYAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1",
    )

    expect(result.apiKey).toBe("TESTKEYAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "enhancedMedium",
        autoPromptEligible: false,
        reasons: expect.arrayContaining(["unseparatedLongToken"]),
      }),
    )
  })

  it("prefers separated enhanced keys over unseparated long strings", () => {
    const result = extractApiCheckCredentialsFromText(`
      TESTKEYAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1
      longprefix-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1
    `)

    expect(result.apiKey).toBe("longprefix-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    expect(result.apiKeyCandidates).toEqual([
      "longprefix-Aa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1",
      "TESTKEYAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1",
    ])
  })

  it("marks cleaned unseparated long strings as manual enhanced candidates", () => {
    const result = extractApiCheckCredentialsFromText(
      "TESTKEYAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9#Jj0Kk1",
    )

    expect(result.apiKey).toBe("TESTKEYAa1Bb2Cc3Dd4Ee5Ff6Gg7Hh8Ii9Jj0Kk1")
    expect(result.candidates.apiKeys[0]).toEqual(
      expect.objectContaining({
        confidence: "enhancedMedium",
        cleanupApplied: true,
        autoPromptEligible: false,
        reasons: expect.arrayContaining([
          "unseparatedLongToken",
          "illegalCharsRemoved",
        ]),
      }),
    )
  })

  it("normalizes bare Google-family domains with version paths", () => {
    const result = extractApiCheckCredentialsFromText(
      "generativelanguage.googleapis.com/v1beta/models",
    )

    expect(result.baseUrl).toBe("https://generativelanguage.googleapis.com")
    expect(result.candidates.baseUrls[0]).toEqual(
      expect.objectContaining({
        confidence: "enhancedHigh",
        reasons: expect.arrayContaining([
          "bareDomain",
          "schemeAdded",
          "pathNormalized",
        ]),
      }),
    )
  })
})
