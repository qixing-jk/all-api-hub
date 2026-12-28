import { getGoogleLanguageModelEntry } from "@ai-sdk/google/internal"
import { Output } from "ai"
import { z } from "zod"

import { nowMs, okLatency } from "../probeTiming"
import { createModel } from "../providers"
import {
  API_TYPES,
  API_VERIFICATION_MODES,
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
} from "../types"
import type { ApiVerificationProbeResult } from "../types"
import { getProbeFailureDetails, getProbeSecrets, isAbortError } from "../utils"
import { optionalCliTools } from "../verificationTool"
import { runProbeGeneration } from "./probeGeneration"
import { resolveProbePrompt } from "./probePrompts"
import {
  getGenerationConnection,
  type GenerationProbeParams,
} from "./probeTransport"

/** Keep native JSON when registering a function would force the SDK's json tool. */
function structuredOutputTools(params: GenerationProbeParams) {
  const options = optionalCliTools(params)
  if (!options.tools || params.apiType !== API_TYPES.GOOGLE) return options

  const entry = getGoogleLanguageModelEntry(params.modelId)
  if (
    entry.requestConfig.language.jsonResponseTool &&
    !entry.capabilities.language.structuredOutput.withFunctionTools
  ) {
    return {}
  }
  return options
}

/**
 * Structured output probe.
 */
export async function runStructuredOutputProbe(
  params: GenerationProbeParams,
): Promise<ApiVerificationProbeResult> {
  const startedAt = nowMs()
  const mode = params.mode ?? API_VERIFICATION_MODES.Streaming

  const prompt = resolveProbePrompt(
    API_VERIFICATION_PROBE_IDS.StructuredOutput,
    params.probePromptOverrides,
  )!
  const input = {
    apiType: params.apiType,
    baseUrl: params.baseUrl,
    modelId: params.modelId,
    prompt,
    schema: { ok: true },
  }

  try {
    const model = createModel(getGenerationConnection(params))

    const { output } = await runProbeGeneration(
      {
        model,
        ...structuredOutputTools(params),
        prompt,
        output: Output.object({
          schema: z.object({
            ok: z.literal(true),
          }),
        }),
        onProgress: params.onProgress,
        abortSignal: params.abortSignal,
      },
      mode,
      getProbeSecrets(params),
    )

    const valid = output?.ok === true
    return {
      id: API_VERIFICATION_PROBE_IDS.StructuredOutput,
      mode,
      status: valid
        ? API_VERIFICATION_PROBE_STATUSES.Pass
        : API_VERIFICATION_PROBE_STATUSES.Fail,
      latencyMs: okLatency(startedAt),
      summary: valid ? "Structured output succeeded" : "Invalid output",
      summaryKey: valid
        ? "verifyDialog.summaries.structuredOutputSucceeded"
        : "verifyDialog.summaries.structuredOutputInvalid",
      input,
      output: {
        output: output ?? null,
      },
    }
  } catch (error) {
    if (isAbortError(error, params.abortSignal)) {
      throw error
    }

    const { output, ...failure } = getProbeFailureDetails(
      error,
      getProbeSecrets(params),
    )
    return {
      id: API_VERIFICATION_PROBE_IDS.StructuredOutput,
      mode,
      status: API_VERIFICATION_PROBE_STATUSES.Fail,
      latencyMs: okLatency(startedAt),
      ...failure,
      input,
      output,
    }
  }
}
