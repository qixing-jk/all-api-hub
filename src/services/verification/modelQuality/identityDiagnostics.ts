import { formatOptionalSkPrefixTokenComparableKey } from "~/services/accountTokens/apiTokenKey"
import { extractHeuristicResponseErrorMessage } from "~/services/apiTransport/responseError"
import { getErrorMessage } from "~/utils/core/error"

import { nowMs, okLatency } from "../aiApiVerification/probeTiming"
import { toSanitizedErrorSummary } from "../aiApiVerification/utils"
import type { IDENTITY_COMPLETION_CODES as CODE } from "./identityConstants"
import type { IdentityExchange, IdentityTarget } from "./modelAuthenticity"

const SUMMARY_LIMIT = 400

/** Only for model ID metadata and local transport exceptions outside the raw exchange. */
export function identitySecrets(target: IdentityTarget) {
  const secrets = new Set<string>()
  for (const value of [
    target.apiKey,
    ...Object.values(target.requestHeaders ?? {}),
  ]) {
    const header = value.trim()
    const token = header.replace(/^(?:bearer|basic|token|api-?key)\s+/i, "")
    secrets.add(header)
    secrets.add(token)
    secrets.add(formatOptionalSkPrefixTokenComparableKey(token))
  }
  // A shorter default key must not leave the suffix of a longer override exposed.
  return [...secrets].filter(Boolean).sort((a, b) => b.length - a.length)
}

/** Live diagnostics preserve the payload, including any values echoed by the provider. */
function readBody(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** Observe the request after profile transforms, without storing its headers. */
export function createIdentityDiagnostics(
  target: IdentityTarget,
  sample: number,
) {
  const startedAt = nowMs()
  let request: { url: string; body: string | Promise<string> } | undefined
  let response: Response | undefined

  const observe =
    (transport: typeof fetch): typeof fetch =>
    async (input, init) => {
      request =
        input instanceof Request
          ? {
              url: input.url,
              body: input
                .clone()
                .text()
                .catch(() => ""),
            }
          : {
              url: String(input),
              body: typeof init?.body === "string" ? init.body : "",
            }
      response = await transport(input, init)
      return response
    }

  const exchange = async (
    result:
      | {
          error: unknown
          completion?: {
            code: (typeof CODE)[keyof typeof CODE]
            finishReason?: string
            textLength: number
          }
        }
      | { text: string },
  ): Promise<Omit<IdentityExchange, "valid"> | undefined> => {
    if (!request) return
    const input = {
      method: "POST" as const,
      url: request.url,
      body: readBody(await request.body),
    }
    const common = {
      sample,
      input,
      latencyMs: okLatency(startedAt),
      failed: "error" in result,
    }
    if (!("error" in result)) {
      const { text } = result
      return {
        ...common,
        message: text.slice(0, SUMMARY_LIMIT),
        output: { status: response?.status, body: { text } },
      }
    }
    if (response?.ok && result.completion) {
      const { code, textLength } = result.completion
      const finishReason = result.completion.finishReason?.slice(
        0,
        SUMMARY_LIMIT,
      )
      return {
        ...common,
        message: [code, finishReason]
          .filter(Boolean)
          .join(" · ")
          .slice(0, SUMMARY_LIMIT),
        output: {
          status: response.status,
          error: code,
          body: { finishReason, textLength },
        },
      }
    }
    if (!response || response.ok) {
      const message = response
        ? getErrorMessage(result.error)
        : toSanitizedErrorSummary(result.error, identitySecrets(target))
      return {
        ...common,
        message: message.slice(0, SUMMARY_LIMIT),
        output: {
          ...(response && { status: response.status }),
          error: message,
        },
      }
    }
    const raw = await response.text().catch(() => "")
    const body = readBody(raw)
    const message =
      extractHeuristicResponseErrorMessage(body) || raw || response.statusText
    return {
      ...common,
      message: message.slice(0, SUMMARY_LIMIT),
      output: { status: response.status, body },
    }
  }
  /** Whether the recorded response is an event stream rather than a complete JSON body. */
  const isEventStream = () =>
    response?.headers.get("content-type")?.includes("text/event-stream") ??
    false
  return { observe, exchange, isEventStream }
}
