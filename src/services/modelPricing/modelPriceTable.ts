import { observePriceTable } from "~/services/modelPricing/audit/session"
import {
  buildLiteLlmPricingPlan,
  LITELLM_TOKEN_FIELDS,
} from "~/services/modelPricing/liteLlmPricingPlan"
import { TOKENS_PER_MILLION } from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import { isAbortError as isSharedAbortError } from "~/services/verification/aiApiVerification/utils"
import { isRecord } from "~/utils/core/object"

export type ModelPriceTableEntry = {
  pricingPlan?: PricingPlan
  input?: number | string | null
  output?: number | string | null
  cache_read?: number | string | null
  cache_write?: number | string | null
  cache_write_1h?: number | string | null
  cache_write_12h?: number | string | null
}

export type ModelPriceTable = {
  source: string
  source_date?: string
  models: Record<string, ModelPriceTableEntry>
}

export const LITELLM_MODEL_PRICE_TABLE_URL =
  "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json"

const LITELLM_MODEL_PRICE_TABLE_PAGE_URL =
  "https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json"

export const MODEL_PRICE_TABLE_FETCH_TIMEOUT_MS = 10_000

const toFiniteNonNegativeNumber = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value
  }

  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
  }

  return undefined
}

const toUsdPerMillion = (value: unknown): number | undefined => {
  const pricePerToken = toFiniteNonNegativeNumber(value)
  return typeof pricePerToken === "number"
    ? pricePerToken * TOKENS_PER_MILLION
    : undefined
}

export const normalizeLiteLlmPriceTable = (
  payload: unknown,
): ModelPriceTable => {
  if (!isRecord(payload)) {
    throw new Error("Invalid LiteLLM price table payload")
  }

  const models = Object.fromEntries(
    Object.entries(payload).flatMap(([modelId, value]) => {
      if (modelId === "sample_spec" || !isRecord(value)) {
        return []
      }

      const cleaned: ModelPriceTableEntry = {}
      for (const { field, price } of LITELLM_TOKEN_FIELDS) {
        const amount = toUsdPerMillion(value[field])
        if (amount !== undefined) cleaned[price] = amount
      }

      const plan = buildLiteLlmPricingPlan(
        value,
        LITELLM_MODEL_PRICE_TABLE_PAGE_URL,
      )
      if (plan) cleaned.pricingPlan = plan

      return Object.keys(cleaned).length > 0 ? [[modelId, cleaned]] : []
    }),
  )

  return {
    source: LITELLM_MODEL_PRICE_TABLE_PAGE_URL,
    models,
  }
}

const composeAbortSignals = (
  timeoutController: AbortController,
  abortSignal?: AbortSignal,
) => {
  if (!abortSignal) {
    return {
      signal: timeoutController.signal,
      cleanup: () => {},
    }
  }

  if (typeof AbortSignal.any === "function") {
    return {
      signal: AbortSignal.any([abortSignal, timeoutController.signal]),
      cleanup: () => {},
    }
  }

  const relayAbort = () => {
    timeoutController.abort(abortSignal.reason)
  }
  if (abortSignal.aborted) {
    relayAbort()
  } else {
    abortSignal.addEventListener("abort", relayAbort, { once: true })
  }

  return {
    signal: timeoutController.signal,
    cleanup: () => abortSignal.removeEventListener("abort", relayAbort),
  }
}

const isCallerAbortError = (error: unknown, abortSignal?: AbortSignal) =>
  Boolean(abortSignal?.aborted && isSharedAbortError(error, abortSignal))

/**
 * Loads the official-price snapshot used by optional catalog estimation.
 *
 * Source: LiteLLM model_prices_and_context_window.json. Values are USD per
 * token and are normalized to this app's USD-per-1M-token display units.
 */
export async function loadModelPriceTable(
  abortSignal?: AbortSignal,
): Promise<ModelPriceTable> {
  const controller = new AbortController()
  const composedSignal = composeAbortSignals(controller, abortSignal)
  const timeoutId = setTimeout(
    () => controller.abort(),
    MODEL_PRICE_TABLE_FETCH_TIMEOUT_MS,
  )
  let response: Response

  try {
    response = await fetch(LITELLM_MODEL_PRICE_TABLE_URL, {
      signal: composedSignal.signal,
    })
  } catch (error) {
    if (isCallerAbortError(error, abortSignal)) {
      throw error
    }

    if (controller.signal.aborted) {
      throw new Error("Timed out loading LiteLLM price table", {
        cause: error,
      })
    }

    throw new Error("Failed to load LiteLLM price table", { cause: error })
  } finally {
    composedSignal.cleanup()
    clearTimeout(timeoutId)
  }

  if (!response.ok) {
    throw new Error("Failed to load LiteLLM price table")
  }

  const body: unknown = await response.json()
  if (import.meta.env.MODE === "development" || import.meta.env.MODE === "test")
    observePriceTable(body)
  return normalizeLiteLlmPriceTable(body)
}
