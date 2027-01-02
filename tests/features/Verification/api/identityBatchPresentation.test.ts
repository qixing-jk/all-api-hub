import { expect, it } from "vitest"

import {
  classifyIdentityRequest,
  getIdentityBatch,
  IDENTITY_BATCH_STATES,
  IDENTITY_ROW_QUALITIES as QUALITY,
} from "~/features/Verification/api/identityBatchPresentation"
import {
  FINGERPRINT_STATUSES as FINGERPRINT,
  IDENTITY_REASONS,
  IDENTITY_VERDICTS,
} from "~/services/verification/modelQuality/identityConstants"
import type { IdentityExchange } from "~/services/verification/modelQuality/modelAuthenticity"

const base: IdentityExchange = {
  sample: 1,
  latencyMs: 100,
  failed: false,
  valid: false,
  message: "",
  input: { method: "POST", url: "https://example.test", body: {} },
  output: { status: 200 },
}

const refused: IdentityExchange["output"] = {
  status: 200,
  error: "refused",
  body: { finishReason: "stop", textLength: 0 },
}

const response = (
  overrides: Partial<IdentityExchange>,
  output: IdentityExchange["output"],
): IdentityExchange => ({ ...base, ...overrides, output })

it("classifies unusable HTTP 200 replies with completion metadata as noncompliant", () => {
  expect(classifyIdentityRequest(response({ failed: true }, refused))).toBe(
    QUALITY.Noncompliant,
  )
  expect(
    classifyIdentityRequest(
      response(
        { failed: true },
        {
          status: 200,
          error: "incomplete",
          body: { finishReason: "length", textLength: 12 },
        },
      ),
    ),
  ).toBe(QUALITY.Noncompliant)
  // A plain, well-formed reply that misses the sampling rule is still a reply.
  expect(
    classifyIdentityRequest(
      response({ failed: false }, { status: 200, body: { text: "hello" } }),
    ),
  ).toBe(QUALITY.Noncompliant)
})

it("classifies HTTP 200 stream or parse failures as transfer failures", () => {
  expect(
    classifyIdentityRequest(
      response({ failed: true }, { status: 200, error: "stream ended early" }),
    ),
  ).toBe(QUALITY.Transport)
  expect(
    classifyIdentityRequest(
      response(
        { failed: true },
        { status: 200, error: "incomplete", body: {} },
      ),
    ),
  ).toBe(QUALITY.Transport)
  expect(
    classifyIdentityRequest(
      response({ failed: true }, { status: 200, error: "refused" }),
    ),
  ).toBe(QUALITY.Transport)
})

it("keeps HTTP errors, missing responses and valid replies separate", () => {
  expect(
    classifyIdentityRequest(
      response({ failed: true }, { status: 429, error: "Slow down" }),
    ),
  ).toBe(QUALITY.Transport)
  expect(
    classifyIdentityRequest(
      response({ failed: true }, { error: "Failed to fetch" }),
    ),
  ).toBe(QUALITY.Transport)
  expect(
    classifyIdentityRequest(
      response({ valid: true }, { status: 200, body: { text: "101, 1, 1" } }),
    ),
  ).toBe(QUALITY.Valid)
})

it("summarizes a partial batch with its transport and noncompliant slots", () => {
  const batch = getIdentityBatch({
    verdict: IDENTITY_VERDICTS.Unknown,
    reason: IDENTITY_REASONS.Partial,
    valid: 1,
    ids: [],
    dubias: { status: FINGERPRINT.Partial },
    modelTrace: { status: FINGERPRINT.Partial },
    requests: [
      response({ sample: 1, valid: true }, { status: 200 }),
      response({ sample: 2, failed: true }, refused),
      response(
        { sample: 3, failed: true },
        { status: 200, error: "stream ended early" },
      ),
    ],
  })
  expect(batch).toMatchObject({
    state: IDENTITY_BATCH_STATES.Partial,
    valid: 1,
    total: 3,
    qualities: [QUALITY.Valid, QUALITY.Noncompliant, QUALITY.Transport],
    hasNoncompliant: true,
    hasTransport: true,
  })
})

it("reports a 0/3 batch of HTTP 200 parse failures as retry instead of noncompliant", () => {
  const batch = getIdentityBatch({
    verdict: IDENTITY_VERDICTS.Unknown,
    valid: 0,
    ids: [],
    dubias: { status: FINGERPRINT.Partial },
    modelTrace: { status: FINGERPRINT.Partial },
    requests: [1, 2, 3].map((sample) =>
      response(
        { sample, failed: true },
        { status: 200, error: "stream ended early" },
      ),
    ),
  })
  expect(batch).toMatchObject({
    state: IDENTITY_BATCH_STATES.Retry,
    hasNoncompliant: false,
    hasTransport: true,
  })
})
