import { nowMs, okLatency } from "../probeTiming"
import { createGoogleProvider, createOpenAIProvider } from "../providers"
import {
  API_TYPES,
  API_VERIFICATION_MODES,
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
} from "../types"
import type { ApiVerificationProbeResult } from "../types"
import { getProbeFailureDetails, getProbeSecrets, isAbortError } from "../utils"
import { VERIFICATION_TOOL_CHOICES } from "../verificationToolSchema"
import { runProbeGeneration } from "./probeGeneration"
import { resolveProbePrompt } from "./probePrompts"
import {
  getGenerationConnection,
  type GenerationProbeParams,
} from "./probeTransport"

const SOURCE_PREVIEW_LIMIT = 3
const SEARCH_TOOLS = {
  OpenAI: {
    name: "web_search",
    success: "Web search succeeded",
    empty: "No web search results",
    successKey: "verifyDialog.summaries.webSearchSucceeded",
    emptyKey: "verifyDialog.summaries.webSearchNoResults",
  },
  Google: {
    name: "google_search",
    success: "Web search/grounding succeeded",
    empty: "No web search/grounding results",
    successKey: "verifyDialog.summaries.webSearchGroundingSucceeded",
    emptyKey: "verifyDialog.summaries.webSearchGroundingNoResults",
  },
} as const

/**
 * Web search / grounding probe.
 */
export async function runWebSearchProbe(
  params: GenerationProbeParams,
): Promise<ApiVerificationProbeResult> {
  const startedAt = nowMs()
  const mode = params.mode ?? API_VERIFICATION_MODES.Streaming

  const { apiType, baseUrl, modelId } = params
  const id = API_VERIFICATION_PROBE_IDS.WebSearch
  const input = { apiType, baseUrl, modelId }
  if (apiType !== API_TYPES.OPENAI && apiType !== API_TYPES.GOOGLE) {
    const anthropic = apiType === API_TYPES.ANTHROPIC
    return {
      id,
      status: API_VERIFICATION_PROBE_STATUSES.Unsupported,
      latencyMs: okLatency(startedAt),
      summary: anthropic
        ? "Web search probe is not supported for Anthropic endpoints"
        : "Web search probe is not supported for this API type",
      summaryKey: anthropic
        ? "verifyDialog.summaries.webSearchUnsupportedAnthropic"
        : "verifyDialog.summaries.webSearchUnsupportedForApiType",
      input,
    }
  }

  const prompt = resolveProbePrompt(id, params.probePromptOverrides)!
  const google = apiType === API_TYPES.GOOGLE
  const search = google ? SEARCH_TOOLS.Google : SEARCH_TOOLS.OpenAI
  try {
    const connection = getGenerationConnection(params)
    const options = {
      prompt,
      onProgress: params.onProgress,
      abortSignal: params.abortSignal,
    }
    const secrets = getProbeSecrets(params)
    let result
    if (google) {
      const provider = createGoogleProvider(connection)
      result = await runProbeGeneration(
        {
          ...options,
          model: provider(modelId),
          tools: { [search.name]: provider.tools.googleSearch({}) },
          // Grounding may return only sources. Do not force a function call.
          toolChoice: VERIFICATION_TOOL_CHOICES.Auto,
        },
        mode,
        secrets,
      )
    } else {
      const provider = createOpenAIProvider(connection)
      result = await runProbeGeneration(
        {
          ...options,
          model: provider(modelId),
          tools: {
            [search.name]: provider.tools.webSearch({
              externalWebAccess: true,
              searchContextSize: "low",
            }),
          },
          toolChoice: { type: "tool", toolName: search.name },
        },
        mode,
        secrets,
      )
    }

    const sources = result.sources ?? []
    const toolResults = result.toolResults ?? []
    const searched =
      toolResults.some((call) => call.toolName === search.name) ||
      sources.length > 0
    return {
      id,
      mode,
      status: searched
        ? API_VERIFICATION_PROBE_STATUSES.Pass
        : API_VERIFICATION_PROBE_STATUSES.Fail,
      latencyMs: okLatency(startedAt),
      summary: searched ? search.success : search.empty,
      summaryKey: searched ? search.successKey : search.emptyKey,
      input: { ...input, prompt, toolName: search.name },
      output: {
        sourcesCount: sources.length,
        toolResultsCount: toolResults.length,
        sourcesPreview: sources.slice(0, SOURCE_PREVIEW_LIMIT),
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
      id,
      status: API_VERIFICATION_PROBE_STATUSES.Fail,
      mode,
      latencyMs: okLatency(startedAt),
      ...failure,
      input: { ...input, prompt },
      output,
    }
  }
}
