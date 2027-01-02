import { createAnthropicSdkAuth } from "~/services/aiApi/anthropic/auth"
import { createGoogleSdkAuth } from "~/services/aiApi/google/auth"
import { toVersionedProtocolMount } from "~/services/aiApi/protocolAddress"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import { resolveProductAnalyticsErrorCategoryFromError } from "~/services/productAnalytics/actions"
import { isRecord } from "~/utils/core/object"
import {
  completionBody,
  completionHeaders,
  generateChallenges,
  parseNumbers,
  readCompletion,
} from "~~/vendor/model-fingerprints"

import {
  createVerificationProfileFetch,
  createVerificationProfileHeaders,
  createVerificationScopedHeaderFetch,
  getRawCliTools,
  omitOpenCodeConversationHeaders,
} from "../aiApiVerification/requestProfiles"
import { API_TYPES } from "../aiApiVerification/types"
import { toSanitizedErrorSummary } from "../aiApiVerification/utils"
import { compareFingerprints, getReferences } from "./fingerprintBanks"
import {
  IDENTITY_COMPLETION_CODES as CODE,
  IDENTITY_COMPLETION_ERRORS,
  IDENTITY_SAMPLE_COUNT,
  IDENTITY_SERVER_ERROR,
  IDENTITY_MODES as MODE,
} from "./identityConstants"
import {
  createIdentityDiagnostics,
  identitySecrets,
} from "./identityDiagnostics"
import type {
  IdentityChallenge,
  IdentityErrorCategory,
  IdentityExchange,
  IdentityReport,
  IdentityResponseIdentity,
  IdentityRetry,
  IdentityRunner,
  IdentitySlot,
  IdentityTarget,
} from "./modelAuthenticity"

const GENERATION_TIMEOUT_MS = 120_000
const MAX_MODEL_ID_LENGTH = 200
// Match the minimum for an individual sequence in Dubias analyzeSharedOutputs.
const MIN_NUMBERS = 80
const MIN_NUMBER_FRACTION = 0.55
const FINISH_REASON = {
  ContentFilter: "content_filter",
  Length: "length",
  MaxTokens: "max_tokens",
  MaxTokensUpper: "MAX_TOKENS",
  Incomplete: "incomplete",
  Failed: "failed",
} as const
const TRUNCATED_FINISH = new Set<string>([
  FINISH_REASON.Length,
  FINISH_REASON.MaxTokens,
  FINISH_REASON.MaxTokensUpper,
  FINISH_REASON.Incomplete,
  "max_output_tokens",
])
// Only the Responses stream reports a separate stream-level incomplete code.
const RESPONSES_INCOMPLETE = "responses_incomplete"
// The Responses stream throws its own `responses_incomplete` error for both
// `response.failed` and `response.incomplete`; only the latter is a content
// outcome. A failed response stays a regular transport/server error.

const formats = {
  [API_TYPES.OPENAI_COMPATIBLE]: "openai",
  [API_TYPES.OPENAI]: "responses",
  [API_TYPES.GOOGLE]: "gemini",
  [API_TYPES.ANTHROPIC]: "anthropic",
} as const

/** Google accepts the same model with or without the resource prefix. */
function googleModelName(id: string) {
  return id.replace(/^models\//, "")
}

/** Only expose a safe wire ID. Never use the SDK's fallback to the requested model. */
function safeModel(target: IdentityTarget, id?: string) {
  if (!id || id.length > MAX_MODEL_ID_LENGTH || !/^[-\w.:/@+]+$/u.test(id))
    return
  const secrets = identitySecrets(target)
  return toSanitizedErrorSummary(id, secrets) === id ? id : undefined
}

/** Use the selected connection and profile for Dubias' default streaming challenge. */
async function collect(
  target: IdentityTarget,
  { prompt, expected_count }: ReturnType<typeof generateChallenges>[number],
  diagnostics: ReturnType<typeof createIdentityDiagnostics>,
  signal: AbortSignal | undefined,
) {
  const { baseUrl, apiType, apiKey, modelId } = target
  const mount = toVersionedProtocolMount(apiType, baseUrl)
  if (!mount) throw new Error("Invalid protocol API base URL")
  const requestHeaders = createVerificationProfileHeaders(
    target.requestProfile,
    target.requestHeaders,
    modelId,
    target.requestProfileEnhanced,
  )
  // Exploration authorizes one POST per challenge, including rejected attempts.
  const retryUnauthorized = target.mode !== MODE.Explore
  const nonConversationHeaders = omitOpenCodeConversationHeaders(
    target.requestProfile,
    requestHeaders,
  )
  const transport =
    apiType === API_TYPES.ANTHROPIC
      ? createAnthropicSdkAuth(
          baseUrl,
          apiKey,
          nonConversationHeaders,
          retryUnauthorized,
        ).fetch
      : apiType === API_TYPES.GOOGLE
        ? createGoogleSdkAuth(
            baseUrl,
            apiKey,
            nonConversationHeaders,
            retryUnauthorized,
          ).fetch
        : createVerificationScopedHeaderFetch(
            target.requestProfile,
            requestHeaders,
          )
  const send = createVerificationProfileFetch(diagnostics.observe(transport), {
    ...target,
    requestHeaders,
  })
  const format = formats[apiType]
  const config = { format, model: modelId, effort: "" }
  const paths = {
    [API_TYPES.OPENAI_COMPATIBLE]: "/chat/completions",
    [API_TYPES.OPENAI]: "/responses",
    [API_TYPES.ANTHROPIC]: "/messages",
    [API_TYPES.GOOGLE]:
      "/models/" +
      encodeURIComponent(googleModelName(modelId)) +
      ":streamGenerateContent?alt=sse",
  }
  const body = completionBody(config, prompt)
  if (body.tools == null && body.tool_choice == null && body.toolConfig == null)
    Object.assign(body, getRawCliTools(target))
  if (apiType === API_TYPES.OPENAI) delete body.max_output_tokens
  if (apiType === API_TYPES.OPENAI_COMPATIBLE) {
    delete body.max_tokens
    body.stream_options = { include_usage: true }
  }
  const response = await send(mount + paths[apiType], {
    method: "POST",
    headers: completionHeaders(config, apiKey, true),
    body: JSON.stringify(body),
    signal,
    redirect: "error",
  })
  if (!response.ok)
    throw Object.assign(new Error("Generation failed"), {
      status: response.status,
    })
  const result = await readCompletion(
    response,
    format,
    undefined,
    undefined,
    expected_count,
  )
  return {
    text: result.text,
    expected_count,
    model: result.responseModel,
  }
}

/**
 * Keep only an explicit completion outcome as content evidence: a refusal, an
 * explicit truncation reason, a `response.incomplete` event on the Responses
 * stream, or a complete JSON response body. A stream that ends without any end
 * marker (EOF after deltas or heartbeats) stays a transport failure so the
 * panel does not describe it as a refused or unusable reply. `response.failed`
 * is a regular error, not a content outcome.
 */
function completionFailure(
  apiType: IdentityTarget["apiType"],
  code: unknown,
  details: Record<string, unknown>,
  streamed: boolean,
) {
  const finishReason =
    typeof details.finishReason === "string" && details.finishReason
      ? details.finishReason
      : undefined
  // Both Responses JSON and SSE expose the failed status as the finish reason.
  if (apiType === API_TYPES.OPENAI && finishReason === FINISH_REASON.Failed)
    return
  const refused =
    code === CODE.Refused || finishReason === FINISH_REASON.ContentFilter
  // `responses_incomplete` is shared by `response.failed` and
  // `response.incomplete`; only an explicit `incomplete` status is content.
  const responsesIncomplete =
    code === RESPONSES_INCOMPLETE && finishReason === FINISH_REASON.Incomplete
  const incomplete = code === CODE.Incomplete || responsesIncomplete
  const truncatedFinish =
    finishReason !== undefined && TRUNCATED_FINISH.has(finishReason)
  // The response had an explicit end marker, an explicit truncation reason, a
  // Responses `response.incomplete` event, or was fully read as a JSON body.
  const completed =
    details.terminal === true ||
    truncatedFinish ||
    responsesIncomplete ||
    !streamed
  if (!refused && !(incomplete && completed)) return
  const textLength = typeof details.text === "string" ? details.text.length : 0
  const truncated = truncatedFinish || textLength > 0
  return {
    completion: {
      code: refused ? CODE.Refused : CODE.Incomplete,
      finishReason,
      textLength,
    },
    category: refused
      ? IDENTITY_COMPLETION_ERRORS.Refused
      : truncated
        ? IDENTITY_COMPLETION_ERRORS.Truncated
        : IDENTITY_COMPLETION_ERRORS.Empty,
  }
}

type Sample = {
  text: string
  expected_count: number
  valid: boolean
  received: boolean
  model?: string
  errorCategory?: IdentityReport["errorCategory"]
  /** Diagnostics are gathered before the sampling rule decides `valid`. */
  exchange?: Omit<IdentityExchange, "valid">
}

/** Only a failed request has no response evidence. Incomplete replies may still carry a model. */
async function sampleChallenge(
  target: IdentityTarget,
  challenge: Parameters<typeof collect>[1],
  index: number,
): Promise<Sample> {
  const diagnostics = createIdentityDiagnostics(target, index + 1)
  const generationAbort = composeAbortSignals([
    target.abortSignal,
    AbortSignal.timeout(GENERATION_TIMEOUT_MS),
  ])
  try {
    const sample = await collect(
      target,
      challenge,
      diagnostics,
      generationAbort.signal,
    )
    const valid =
      parseNumbers(sample.text).length >=
      Math.max(
        MIN_NUMBERS,
        Math.ceil(challenge.expected_count * MIN_NUMBER_FRACTION),
      )
    return {
      ...sample,
      valid,
      received: true,
      exchange: await diagnostics.exchange({ text: sample.text }),
    }
  } catch (error) {
    target.abortSignal?.throwIfAborted()
    const details =
      isRecord(error) && isRecord(error.completionDetails)
        ? error.completionDetails
        : undefined
    const failure =
      details && isRecord(error)
        ? completionFailure(
            target.apiType,
            error.code,
            details,
            diagnostics.isEventStream(),
          )
        : undefined
    const model =
      typeof details?.responseModel === "string"
        ? details.responseModel
        : undefined
    return {
      text: "",
      expected_count: challenge.expected_count,
      valid: false,
      received: !!details,
      model,
      exchange: await diagnostics.exchange({
        error,
        completion: failure?.completion,
      }),
      errorCategory:
        failure?.category ??
        (isRecord(error) &&
        typeof error.status === "number" &&
        error.status >= 500
          ? IDENTITY_SERVER_ERROR
          : resolveProductAnalyticsErrorCategoryFromError(error)),
    }
  } finally {
    generationAbort.dispose()
  }
}

type ResponseObservation =
  | { kind: "missing" }
  | { kind: "visible"; model: string; match: boolean }
  | {
      kind: "hidden"
      match: boolean
      equalityKey: string
    }

type SampleObservation =
  ResponseObservation | { kind: "hidden"; match: boolean; rawId: string }

/** Compare a wire ID with the selected model at each protocol's resolution. */
function comparableModel(target: IdentityTarget, id: string) {
  return target.apiType === API_TYPES.GOOGLE ? googleModelName(id) : id
}

/** Classify one received reply's wire ID before redacting it for display. */
function observeResponse(
  target: IdentityTarget,
  model?: string,
): SampleObservation {
  const id = model?.trim() || undefined
  if (!id) return { kind: "missing" }
  const match =
    comparableModel(target, id) === comparableModel(target, target.modelId)
  const safe = safeModel(target, id)
  return safe
    ? { kind: "visible", model: safe, match }
    : { kind: "hidden", match, rawId: id }
}

/** Rebuild the retained observation of a slot kept from an earlier report. */
function retainedObservation(
  target: IdentityTarget,
  slot: IdentitySlot,
): ResponseObservation | undefined {
  if (!slot.received) return
  const identity = slot.identity
  if (identity?.model !== undefined)
    return {
      kind: "visible",
      model: identity.model,
      match:
        comparableModel(target, identity.model) ===
        comparableModel(target, target.modelId),
    }
  if (identity?.hidden)
    return {
      kind: "hidden",
      match: identity.match,
      equalityKey:
        identity.equalityKey ??
        (identity.group === undefined
          ? `retained-slot:${slot.sample}`
          : `retained-group:${identity.group}`),
    }
  return { kind: "missing" }
}

/** Store one slot's redacted wire-ID evidence for a later completion. */
function describeIdentity(
  observation: ResponseObservation,
): IdentityResponseIdentity {
  if (observation.kind === "visible")
    return { model: observation.model, match: observation.match }
  if (observation.kind === "hidden")
    return {
      hidden: true,
      match: observation.match,
      equalityKey: observation.equalityKey,
    }
  return { match: false }
}

/** Derive the same opaque key for equal IDs within this batch and its retries. */
async function redactHiddenIds(
  observations: Array<SampleObservation | undefined>,
  apiKey: string,
): Promise<Array<ResponseObservation | undefined>> {
  let retainedScope: string | undefined
  for (const observation of observations) {
    if (observation?.kind !== "hidden" || !("equalityKey" in observation))
      continue
    const key = observation.equalityKey
    // Older snapshots contain only ordinals. They cannot seed a new key.
    if (typeof key !== "string" || !key.includes(".")) continue
    retainedScope = key.split(".", 1)[0]
    break
  }
  let signer:
    { scope: string; encoder: TextEncoder; key: Promise<CryptoKey> } | undefined
  return Promise.all(
    observations.map(async (observation) => {
      if (observation?.kind !== "hidden" || !("rawId" in observation))
        return observation
      // The connection already resolves its credential on each retry. Keep it
      // out of the report and use a random scope to avoid linking separate runs.
      if (!signer) {
        const encoder = new TextEncoder()
        signer = {
          scope: retainedScope ?? crypto.randomUUID(),
          encoder,
          key: crypto.subtle.importKey(
            "raw",
            encoder.encode(`identity-hidden-id:${apiKey}`),
            { name: "HMAC", hash: "SHA-256" },
            false,
            ["sign"],
          ),
        }
      }
      const { scope, encoder, key } = signer
      const signature = await crypto.subtle.sign(
        "HMAC",
        await key,
        encoder.encode(JSON.stringify([scope, observation.rawId])),
      )
      const equalityKey = `${scope}.${btoa(String.fromCharCode(...new Uint8Array(signature)))}`
      return { kind: "hidden", match: observation.match, equalityKey }
    }),
  )
}

/** Count and compare received IDs locally before redacting them for display. */
function summarizeResponseIds(
  observations: Array<ResponseObservation | undefined>,
): IdentityReport["ids"] {
  const counts = new Map<
    string,
    { identity: IdentityResponseIdentity; count: number }
  >()
  for (const observation of observations) {
    if (!observation) continue
    const key =
      observation.kind === "visible"
        ? `model:${observation.model}`
        : observation.kind === "hidden"
          ? `hidden:${observation.equalityKey}`
          : "missing"
    const entry = counts.get(key)
    if (entry) entry.count += 1
    else
      counts.set(key, {
        identity: describeIdentity(observation),
        count: 1,
      })
  }
  return Array.from(counts.values(), ({ identity, count }) =>
    identity.hidden
      ? { hidden: true, count, match: identity.match }
      : identity.model !== undefined
        ? { model: identity.model, count, match: identity.match }
        : { count, match: false },
  )
}

type RetryPlan = {
  slots: IdentitySlot[]
  resend: Set<number>
  exchanges: Map<number, IdentityExchange>
  referenceBanks?: ("dubias" | "modelTrace")[]
}

/** Accept only a complete, self-consistent batch snapshot before merging it. */
function readRetry(retry: IdentityRetry | undefined): RetryPlan | undefined {
  if (!retry || !Array.isArray(retry.slots)) return
  if (retry.slots.length !== IDENTITY_SAMPLE_COUNT) return
  const referenceBanks = retry.referenceBanks
  if (
    referenceBanks !== undefined &&
    (!Array.isArray(referenceBanks) ||
      referenceBanks.some(
        (bank) => bank !== "dubias" && bank !== "modelTrace",
      ) ||
      new Set(referenceBanks).size !== referenceBanks.length)
  )
    return
  const slots = [...retry.slots].sort(
    (left, right) => left.sample - right.sample,
  )
  const validSlots = slots.every(
    (slot, index) =>
      slot &&
      slot.sample === index + 1 &&
      typeof slot.valid === "boolean" &&
      typeof slot.received === "boolean" &&
      typeof slot.text === "string" &&
      typeof slot.challenge?.prompt === "string" &&
      slot.challenge.prompt.length > 0 &&
      Number.isInteger(slot.challenge.expected_count) &&
      slot.challenge.expected_count > 0,
  )
  if (!validSlots) return
  const unusable = new Set(
    slots.filter((slot) => !slot.valid).map((slot) => slot.sample),
  )
  const resend = new Set(
    (Array.isArray(retry.samples) ? retry.samples : []).filter((sample) =>
      unusable.has(sample),
    ),
  )
  const exchanges = new Map<number, IdentityExchange>()
  for (const request of Array.isArray(retry.requests) ? retry.requests : []) {
    if (
      request &&
      Number.isInteger(request.sample) &&
      request.sample >= 1 &&
      request.sample <= slots.length &&
      !exchanges.has(request.sample)
    )
      exchanges.set(request.sample, request)
  }
  return {
    slots,
    resend,
    exchanges,
    ...(referenceBanks ? { referenceBanks } : {}),
  }
}

type SlotOutcome = {
  sample: number
  challenge: IdentityChallenge
  valid: boolean
  received: boolean
  text: string
  errorCategory?: IdentityErrorCategory
  observation?: SampleObservation
  exchange?: Omit<IdentityExchange, "valid">
}

export const runIdentityProbe: IdentityRunner = async (target, progress) => {
  target.abortSignal?.throwIfAborted()
  const refs = await getReferences(target.modelId, target.abortSignal)
  const explore = target.mode === MODE.Explore
  const retry =
    target.mode === MODE.Coverage ? undefined : readRetry(target.retry)
  // Never expand a malformed completion request into a fresh paid batch.
  if (target.retry !== undefined && target.mode !== MODE.Coverage && !retry)
    throw new Error("Invalid identity retry state")
  const finalize = async (outcomes: SlotOutcome[]) => {
    const valid = outcomes.filter((outcome) => outcome.valid).length
    const errorCategory = outcomes.find(
      (outcome) => outcome.errorCategory,
    )?.errorCategory
    // A partial or unusable batch keeps every dispatched request, including an
    // all-HTTP-200 batch whose replies were refused, so the panel can show and
    // retry response quality. A fully usable batch keeps no raw reply text.
    const requests =
      valid < outcomes.length
        ? outcomes.flatMap(({ exchange, valid }) =>
            exchange ? [{ ...exchange, valid }] : [],
          )
        : []
    const outputs = outcomes.map(({ valid, text, challenge }) => ({
      text: valid ? text : "",
      expected_count: challenge.expected_count,
    }))
    const comparison = await compareFingerprints(refs, outputs, explore)
    const observations = await redactHiddenIds(
      outcomes.map((outcome) => outcome.observation),
      target.apiKey,
    )
    target.abortSignal?.throwIfAborted()
    return {
      ...comparison,
      valid,
      ...(errorCategory ? { errorCategory } : {}),
      ids: summarizeResponseIds(observations),
      ...(requests.length
        ? {
            requests,
            slots: outcomes.map((outcome, index) => ({
              sample: outcome.sample,
              challenge: outcome.challenge,
              valid: outcome.valid,
              received: outcome.received,
              text: outcome.valid ? outcome.text : "",
              ...(observations[index]
                ? { identity: describeIdentity(observations[index]) }
                : {}),
              ...(outcome.errorCategory
                ? { errorCategory: outcome.errorCategory }
                : {}),
            })),
          }
        : {}),
    }
  }
  if (
    target.mode === MODE.Coverage ||
    !refs.available ||
    (!explore && !refs.covered) ||
    retry?.referenceBanks?.some((bank) => !refs[bank])
  ) {
    // The retry owner keeps the previous report, including its scored rankings.
    if (retry)
      throw new Error(
        retry.referenceBanks?.some((bank) => !refs[bank])
          ? "Fingerprint references changed for identity retry"
          : "Fingerprint references unavailable for identity retry",
      )
    return finalize([])
  }
  const plan = retry
    ? retry.slots.map((slot) => ({
        sample: slot.sample,
        challenge: slot.challenge,
        resend: retry.resend.has(slot.sample),
        keep: slot,
        exchange: retry.exchanges.get(slot.sample),
      }))
    : generateChallenges().map((challenge, index) => ({
        sample: index + 1,
        challenge,
        resend: true,
        keep: undefined as IdentitySlot | undefined,
        exchange: undefined as IdentityExchange | undefined,
      }))
  let completed = 0
  const outcomes = await Promise.all(
    plan.map(
      async ({
        sample,
        challenge,
        resend,
        keep,
        exchange,
      }): Promise<SlotOutcome> => {
        if (!resend && keep) {
          return {
            sample,
            challenge,
            valid: keep.valid,
            received: keep.received,
            text: keep.valid ? keep.text : "",
            ...(keep.errorCategory
              ? { errorCategory: keep.errorCategory }
              : {}),
            observation: retainedObservation(target, keep),
            exchange,
          }
        }
        const sampled = await sampleChallenge(target, challenge, sample - 1)
        target.abortSignal?.throwIfAborted()
        progress?.(++completed)
        return {
          sample,
          challenge,
          valid: sampled.valid,
          received: sampled.received,
          text: sampled.text,
          ...(sampled.errorCategory
            ? { errorCategory: sampled.errorCategory }
            : {}),
          observation: sampled.received
            ? observeResponse(target, sampled.model)
            : undefined,
          exchange: sampled.exchange,
        }
      },
    ),
  )
  return finalize(outcomes)
}
