import { createAnthropicSdkAuth } from "~/services/aiApi/anthropic/auth"
import { createGoogleSdkAuth } from "~/services/aiApi/google/auth"
import { toVersionedProtocolMount } from "~/services/aiApi/protocolAddress"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import { createHeaderOverrideFetch } from "~/services/apiTransport/headerOverrides"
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
  getRawCliTools,
} from "../aiApiVerification/requestProfiles"
import { API_TYPES } from "../aiApiVerification/types"
import { toSanitizedErrorSummary } from "../aiApiVerification/utils"
import { compareFingerprints, getReferences } from "./fingerprintBanks"
import {
  IDENTITY_COMPLETION_CODES as CODE,
  IDENTITY_COMPLETION_ERRORS,
  IDENTITY_SERVER_ERROR,
  IDENTITY_MODES as MODE,
} from "./identityConstants"
import {
  createIdentityDiagnostics,
  identitySecrets,
} from "./identityDiagnostics"
import type {
  IdentityExchange,
  IdentityReport,
  IdentityRunner,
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
  const transport =
    apiType === API_TYPES.ANTHROPIC
      ? createAnthropicSdkAuth(
          baseUrl,
          apiKey,
          requestHeaders,
          retryUnauthorized,
        ).fetch
      : apiType === API_TYPES.GOOGLE
        ? createGoogleSdkAuth(
            baseUrl,
            apiKey,
            requestHeaders,
            retryUnauthorized,
          ).fetch
        : createHeaderOverrideFetch(requestHeaders)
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
  code: unknown,
  details: Record<string, unknown>,
  streamed: boolean,
) {
  const finishReason =
    typeof details.finishReason === "string" && details.finishReason
      ? details.finishReason
      : undefined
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
        ? completionFailure(error.code, details, diagnostics.isEventStream())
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

/** Count and compare raw IDs locally before redacting them for display. */
function summarizeResponseIds(
  target: IdentityTarget,
  samples: Sample[],
): IdentityReport["ids"] {
  const counts = new Map<string | undefined, number>()
  for (const { model, received } of samples) {
    if (!received) continue
    const id = model?.trim() || undefined
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  const comparable = (id: string) =>
    target.apiType === API_TYPES.GOOGLE ? googleModelName(id) : id
  return Array.from(counts, ([id, count]) => {
    const match = !!id && comparable(id) === comparable(target.modelId)
    const model = safeModel(target, id)
    return id && !model
      ? { hidden: true, count, match }
      : { model, count, match }
  })
}

export const runIdentityProbe: IdentityRunner = async (target, progress) => {
  target.abortSignal?.throwIfAborted()
  const refs = await getReferences(target.modelId, target.abortSignal)
  const explore = target.mode === MODE.Explore
  if (
    target.mode === MODE.Coverage ||
    !refs.available ||
    (!explore && !refs.covered)
  )
    return { ...(await compareFingerprints(refs, [])), valid: 0, ids: [] }
  let completed = 0
  const samples = await Promise.all(
    generateChallenges().map(async (challenge, index) => {
      const sample = await sampleChallenge(target, challenge, index)
      target.abortSignal?.throwIfAborted()
      progress?.(++completed)
      return sample
    }),
  )
  const ids = summarizeResponseIds(target, samples)
  const valid = samples.filter((s) => s.valid).length
  const errorCategory = samples.find((s) => s.errorCategory)?.errorCategory
  // A partial or unusable batch keeps every dispatched request, including an
  // all-HTTP-200 batch whose replies were refused, so the panel can show and
  // retry response quality. A fully usable batch keeps no raw reply text.
  const requests =
    valid < samples.length
      ? samples.flatMap(({ exchange, valid }) =>
          exchange ? [{ ...exchange, valid }] : [],
        )
      : []
  const outputs = samples.map(({ valid, text, expected_count }) => ({
    text: valid ? text : "",
    expected_count,
  }))
  const comparison = await compareFingerprints(refs, outputs, explore)
  target.abortSignal?.throwIfAborted()
  return {
    ...comparison,
    valid,
    errorCategory,
    ids,
    ...(requests.length ? { requests } : {}),
  }
}
