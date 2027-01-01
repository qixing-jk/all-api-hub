import type { VerificationGenerationMetrics } from "~/services/verification/aiApiVerification/generationMetrics"
import type {
  VerificationGenerationProgress,
  VerificationProgressCallback,
} from "~/services/verification/aiApiVerification/generationProgress"
import { API_VERIFICATION_REQUEST_PROFILES } from "~/services/verification/aiApiVerification/types"
import { getProbePromptOverrides } from "~/services/verification/probePromptStore"

import { apiVerificationProbeRegistry } from "./probeRegistry"
import { prepareVerificationProfileHeaders } from "./requestProfiles"
import {
  API_VERIFICATION_MODES,
  API_VERIFICATION_PROBE_STATUSES,
} from "./types"
import type {
  ApiVerificationApiType,
  ApiVerificationMode,
  ApiVerificationProbeId,
  ApiVerificationProbePromptOverrides,
  ApiVerificationProbeResult,
  ApiVerificationRequestProfile,
} from "./types"

/**
 * Inputs for running a single verification probe.
 */
type RunApiVerificationProbeParams = {
  probeId: ApiVerificationProbeId
  baseUrl: string
  apiKey: string
  requestHeaders?: Record<string, string>
  requestProfile?: ApiVerificationRequestProfile
  requestProfileEnhanced?: boolean
  apiType: ApiVerificationApiType
  mode?: ApiVerificationMode
  modelId?: string
  fallbackModelId?: string
  /**
   * Per-probe prompt overrides. Omitted entries fall back to the saved
   * preferences, then to the built-in prompt.
   */
  probePromptOverrides?: ApiVerificationProbePromptOverrides
  onProgress?: VerificationProgressCallback
  abortSignal?: AbortSignal
}

/**
 * Run a single API verification probe.
 *
 * This is used by the UI to execute and retry probes independently.
 */
export async function runApiVerificationProbe(
  params: RunApiVerificationProbeParams,
): Promise<ApiVerificationProbeResult> {
  const registryEntry = apiVerificationProbeRegistry[params.probeId]
  const resolvedModelId =
    params.modelId?.trim() || params.fallbackModelId?.trim() || undefined

  const profile = params.requestProfile
  const enhanced =
    profile &&
    profile !== API_VERIFICATION_REQUEST_PROFILES.Default &&
    params.requestProfileEnhanced
      ? { requestProfileEnhanced: true as const }
      : {}

  // Resolve prompts once per call: the saved preference is the shared source,
  // and an explicit parameter still wins for tests and one-off callers.
  const probePromptOverrides: ApiVerificationProbePromptOverrides =
    params.probePromptOverrides ?? (await getProbePromptOverrides())

  let generation: VerificationGenerationProgress | undefined
  let metrics: VerificationGenerationMetrics[] | undefined
  const runnerParams = {
    baseUrl: params.baseUrl,
    apiKey: params.apiKey,
    ...prepareVerificationProfileHeaders(
      profile,
      params.requestHeaders,
      resolvedModelId,
      params.requestProfileEnhanced,
    ),
    requestProfile: profile,
    requestProfileEnhanced: params.requestProfileEnhanced,
    apiType: params.apiType,
    modelId: resolvedModelId,
    mode: params.mode,
    probePromptOverrides,
    onProgress: (progress: Parameters<VerificationProgressCallback>[0]) => {
      metrics = progress.metrics ?? metrics
      generation = progress
      params.onProgress?.(progress)
    },
    abortSignal: params.abortSignal,
  }

  let result: ApiVerificationProbeResult
  if (!registryEntry.requiresModelId) {
    result = await registryEntry.run(runnerParams)
  } else if (resolvedModelId) {
    result = await registryEntry.run({
      ...runnerParams,
      modelId: resolvedModelId,
    })
  } else {
    return {
      id: params.probeId,
      ...(profile ? { requestProfile: profile } : {}),
      mode: params.mode ?? API_VERIFICATION_MODES.Streaming,
      status: API_VERIFICATION_PROBE_STATUSES.Fail,
      latencyMs: 0,
      summary: "No model id provided",
      summaryKey: "verifyDialog.summaries.noModelIdProvided",
      input: {
        apiType: params.apiType,
        baseUrl: params.baseUrl,
      },
    }
  }

  if (metrics) result.metrics = metrics
  if (generation) result.generation = generation
  return profile ? { ...result, requestProfile: profile, ...enhanced } : result
}
