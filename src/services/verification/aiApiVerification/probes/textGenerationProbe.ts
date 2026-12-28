import { nowMs, okLatency } from "../probeTiming"
import { createModel } from "../providers"
import {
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

/**
 * Baseline text generation probe for the selected API type.
 */
export async function runTextGenerationProbe(
  params: GenerationProbeParams,
): Promise<ApiVerificationProbeResult> {
  const startedAt = nowMs()
  const mode = params.mode ?? API_VERIFICATION_MODES.Streaming

  const prompt = resolveProbePrompt(
    API_VERIFICATION_PROBE_IDS.TextGeneration,
    params.probePromptOverrides,
  )!
  const input = {
    apiType: params.apiType,
    baseUrl: params.baseUrl,
    modelId: params.modelId,
    prompt,
  }

  try {
    const model = createModel(getGenerationConnection(params))

    const result = await runProbeGeneration(
      {
        model,
        ...optionalCliTools(params),
        prompt,
        onProgress: params.onProgress,
        abortSignal: params.abortSignal,
      },
      mode,
      getProbeSecrets(params),
    )

    const text = (result.text ?? "").trim().toLowerCase()
    const ok = text.includes("ok")

    return {
      id: API_VERIFICATION_PROBE_IDS.TextGeneration,
      mode,
      status: ok
        ? API_VERIFICATION_PROBE_STATUSES.Pass
        : API_VERIFICATION_PROBE_STATUSES.Fail,
      latencyMs: okLatency(startedAt),
      summary: ok ? "Text generation succeeded" : "Unexpected response text",
      summaryKey: ok
        ? "verifyDialog.summaries.textGenerationSucceeded"
        : "verifyDialog.summaries.textGenerationUnexpectedResponse",
      input,
      output: {
        text: result.text ?? null,
      },
      details: ok
        ? undefined
        : { responsePreview: (result.text ?? "").slice(0, 80) },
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
      id: API_VERIFICATION_PROBE_IDS.TextGeneration,
      mode,
      status: API_VERIFICATION_PROBE_STATUSES.Fail,
      latencyMs: okLatency(startedAt),
      ...failure,
      input,
      output,
    }
  }
}
