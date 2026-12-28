import { getVerificationRequestProfileApiType } from "~/services/verification/aiApiVerification/requestProfiles"
import {
  API_TYPES,
  API_VERIFICATION_PROBE_STATUSES,
  API_VERIFICATION_REQUEST_PROFILES as CLIENT,
  API_VERIFICATION_PROBE_IDS as PROBE,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification/types"

import { getProbeHttpStatus } from "./probeResultPresentation"

const clients = [
  { client: CLIENT.Codex, name: "Codex(?: CLI)?" },
  { client: CLIENT.Claude, name: "Claude Code" },
  { client: CLIENT.Gemini, name: "Gemini CLI" },
] as const
const listedClient = String.raw`(?:${clients.map(({ name }) => name).join("|")})(?![\w-])(?: clients?)?`
const separator = String.raw`(?:,\s*(?:or\s+)?|\s+or\s+|\s*[、或])`
const precedingClients = String.raw`(?:${listedClient}${separator}\s*){0,2}`
const followingClients = String.raw`(?:${separator}\s*${listedClient}){0,2}`

// Compile the fixed client patterns once. Neither expression uses a stateful flag.
const clientRules = clients.map(({ client, name }) => {
  // Only extend the requirement across adjacent alternatives, never another sentence.
  const requirement = String.raw`(?:\b(?:only (?:supports?|allows?|accepts?)|requires?|must use|please use)\s+(?:the )?|(?:仅|只)(?:支持|允许)|请使用)\s*${precedingClients}${name}(?![\w-])`
  const exclusive = String.raw`\bonly ${precedingClients}${name}(?: clients?)?${followingClients} (?:is |are )?(?:supported|allowed|accepted)\b`
  const required = String.raw`\b${name}(?: clients?)? (?:only\b|(?:is |are )?required\b)`
  return {
    client,
    required: new RegExp([requirement, exclusive, required].join("|"), "i"),
    // A comma can introduce a rejection instead of another allowed client.
    rejected: new RegExp(
      String.raw`\b${name}(?: clients?)?\s+(?:(?:is|are)\s+)?(?:not (?:supported|allowed|accepted)|unsupported|unavailable)\b`,
      "i",
    ),
  }
})

// “No” can govern an entire list. Keep the match local to adjacent known items.
const requirementItem = String.raw`(?:${listedClient}|cli clients?|tools?|tool calls?|tool calling)`
// A bare comma can begin an independent requirement, as in “No X, Y is required instead.”
const separateRequirement = String.raw`,\s*${requirementItem}\s+(?:is\s+required|(?:are\s+)?required\s+instead)\b`
const negatedSeparator = String.raw`(?!${separateRequirement})(?:${separator}|,?\s+(?:and|nor)\s+)\s*`
const negatedItems = String.raw`${requirementItem}(?:${negatedSeparator}${requirementItem}){0,2}`
const negatedRequirement = new RegExp(
  [
    String.raw`\bnot\s+only\b`,
    String.raw`\b(?:not|never|doesn't|don't)\s+require\b|不需要|不必须`,
    String.raw`\bno\s+${negatedItems}\s+(?:(?:are|is)\s+)?required\b`,
  ].join("|"),
  "gi",
)

// Only match errors from a rejected request. Authentication and rate limits
// have their own recovery paths, even if the response also names a client.
const compatibilityStatuses = new Set([400, 422, 503])

/** Match explicit client or tool requirements, never a model name or a rejected parameter. */
function requiredClients(
  summary: string,
  selected: ApiVerificationProbeResult["requestProfile"],
) {
  if (
    /unauthorized|forbidden|invalid (?:api[ -]?key|token)|insufficient|quota (?:exceeded|exhausted)|balance (?:too low|depleted)|rate limit|timed? out|network error|余额不足|额度不足|鉴权失败/i.test(
      summary,
    )
  )
    return []

  // Remove negated requirements locally so a second, affirmative clause still counts.
  const message = summary.replace(negatedRequirement, " ")

  const named = clientRules.filter(({ required }) => required.test(message))
  if (named.length) return named
  // "To be" often describes a schema or a prohibition. Explicit inclusion
  // instead asks for tools on the request, without naming a particular client.
  const requiresToolInclusion =
    /\b(?:requires? (?:tools?|tool calls?)|(?:tools?|tool calls?) (?:are |is )?required) to be included(?= in (?:(?:each|every|all|the|a|your) )?requests?\b|[.,;:!?]|$)/i.test(
      message,
    )
  const generic =
    requiresToolInclusion ||
    /\b(?:use a coding agent with tool calls|requests? without tools (?:are|is) not supported|(?:cli clients?|tools?|tool calls?|tool calling) (?:are |is )?required|requires? (?:a )?(?:cli client|tools?(?!\s+call)|tool calls?|tool calling))\b(?!\s+to\s+be\b)|(?:必须|需要|仅支持|只支持)(?:使用|提供|携带|包含|带有)?\s*(?:CLI\s*客户端|工具调用|tools\b)/i.test(
      message,
    )
  if (!generic) return []
  return selected && selected !== CLIENT.Default
    ? clientRules.filter(({ client }) => client === selected)
    : clientRules
}

/** A retry belongs to one live generation failure, independent of subsequent composer edits. */
export function getCliRetries(original: ApiVerificationProbeResult) {
  const { input, mode, id } = original
  if (
    original.status !== API_VERIFICATION_PROBE_STATUSES.Fail ||
    !mode ||
    !input ||
    typeof input !== "object" ||
    !("apiType" in input) ||
    !("modelId" in input) ||
    typeof input.modelId !== "string" ||
    !("prompt" in input) ||
    typeof input.prompt !== "string" ||
    (id !== PROBE.TextGeneration &&
      id !== PROBE.StructuredOutput &&
      id !== PROBE.ToolCalling &&
      id !== PROBE.WebSearch) ||
    !compatibilityStatuses.has(getProbeHttpStatus(original) ?? 0)
  )
    return []
  const { modelId, prompt } = input
  const selected = original.requestProfile
  const candidates = requiredClients(original.summary, selected)
  return candidates.flatMap(({ client: requestProfile, rejected }) => {
    if (rejected.test(original.summary)) return []
    const apiType = getVerificationRequestProfileApiType(requestProfile)
    if (!apiType || (id === PROBE.WebSearch && apiType === API_TYPES.ANTHROPIC))
      return []
    if (
      selected === requestProfile &&
      original.requestProfileEnhanced &&
      apiType === input.apiType
    )
      return []
    return [
      {
        original,
        request: {
          apiType,
          requestProfile,
          requestProfileEnhanced: true as const,
          mode,
          modelId,
          probePromptOverrides: { [id]: prompt },
        },
      },
    ]
  })
}

export type CliRetry = ReturnType<typeof getCliRetries>[number]
