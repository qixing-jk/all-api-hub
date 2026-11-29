import {
  REQUEST_HISTORY_SAMPLE_LIMIT,
  REQUEST_OUTCOMES,
  type RequestOutcome,
} from "~/types/requestHistory"
import { toOptionalFiniteNumber } from "~/utils/core/number"
import { isRecord, isStringArray } from "~/utils/core/object"

import {
  REFABLE_ENDPOINTS,
  REFABLE_GROUP_BILLING_MODES,
  REFABLE_KEY_STATUSES,
  REFABLE_REQUEST_OUTCOMES,
} from "./constants"
import type {
  RefableGroup,
  RefableGroupBillingMode,
  RefableKey,
  RefableKeyOptions,
  RefableKeyStatus,
} from "./keys"
import { parseRefableModelIdentity } from "./modelIdentity"
import { invalidRefableResponse } from "./transport"

export const parseRefableNonNegativeInteger = (
  value: unknown,
): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined

const billingMode = (value: unknown): RefableGroupBillingMode =>
  value === REFABLE_GROUP_BILLING_MODES.PerRequest
    ? REFABLE_GROUP_BILLING_MODES.PerRequest
    : REFABLE_GROUP_BILLING_MODES.Token

const isKeyStatus = (value: unknown): value is RefableKeyStatus =>
  value === REFABLE_KEY_STATUSES.Active ||
  value === REFABLE_KEY_STATUSES.Disabled

/** One native key row; the console's own field set is the contract. */
export function parseRefableKey(value: unknown): RefableKey {
  const endpoint = REFABLE_ENDPOINTS.Keys
  if (!isRecord(value)) return invalidRefableResponse(endpoint)
  const id = parseRefableNonNegativeInteger(value.id)
  const quotaLimit =
    value.quota_limit === null
      ? null
      : toOptionalFiniteNumber(value.quota_limit)
  const usedAmount = toOptionalFiniteNumber(value.used_amount)
  const status = value.status
  const groupId =
    value.group_id === null
      ? null
      : parseRefableNonNegativeInteger(value.group_id)
  const rpmLimit = parseRefableNonNegativeInteger(value.rpm_limit)
  const concurrencyLimit = parseRefableNonNegativeInteger(
    value.concurrency_limit,
  )
  if (
    id === undefined ||
    id <= 0 ||
    typeof value.name !== "string" ||
    typeof value.key_prefix !== "string" ||
    !isKeyStatus(status) ||
    quotaLimit === undefined ||
    usedAmount === undefined ||
    !isStringArray(value.models) ||
    groupId === undefined ||
    rpmLimit === undefined ||
    concurrencyLimit === undefined ||
    !isStringArray(value.ip_whitelist) ||
    (value.expires_at !== null && typeof value.expires_at !== "string") ||
    (value.last_used_at !== null &&
      value.last_used_at !== undefined &&
      typeof value.last_used_at !== "string") ||
    typeof value.created_at !== "string"
  )
    return invalidRefableResponse(endpoint)
  return {
    id,
    name: value.name,
    maskedKey: value.key_prefix,
    secret: null,
    status,
    groupId,
    groupName: typeof value.group_name === "string" ? value.group_name : "",
    groupMultiplier: toOptionalFiniteNumber(value.group_multiplier) ?? 1,
    groupBillingMode: billingMode(value.group_billing_mode),
    modelIds: [...value.models],
    quotaLimitUsd: quotaLimit,
    usedAmountUsd: usedAmount,
    rpmLimit,
    concurrencyLimit,
    ipWhitelist: [...value.ip_whitelist],
    expiresAt: typeof value.expires_at === "string" ? value.expires_at : null,
    lastUsedAt:
      typeof value.last_used_at === "string" ? value.last_used_at : null,
    createdAt: value.created_at,
  }
}

/** Parse the native group/model choices without performing any requests. */
export function parseRefableKeyOptions(data: unknown): RefableKeyOptions {
  const endpoint = REFABLE_ENDPOINTS.KeyOptions
  if (!isRecord(data)) return invalidRefableResponse(endpoint)
  const { models, groups, models_by_group: modelsByGroup } = data
  if (!Array.isArray(models) || !Array.isArray(groups))
    return invalidRefableResponse(endpoint)
  const parsedModels = models.map((value) =>
    parseRefableModelIdentity(value, endpoint),
  )
  const parsedGroups = groups.map((value): RefableGroup => {
    if (!isRecord(value)) return invalidRefableResponse(endpoint)
    const id = parseRefableNonNegativeInteger(value.id)
    if (
      id === undefined ||
      id <= 0 ||
      typeof value.name !== "string" ||
      !value.name.trim()
    )
      return invalidRefableResponse(endpoint)
    const callMin = isRecord(value.per_call)
      ? toOptionalFiniteNumber(value.per_call.min)
      : undefined
    const callMax = isRecord(value.per_call)
      ? toOptionalFiniteNumber(value.per_call.max)
      : undefined
    return {
      id,
      name: value.name.trim(),
      ...(typeof value.description === "string" && value.description.trim()
        ? { description: value.description.trim() }
        : {}),
      rateMultiplier: toOptionalFiniteNumber(value.rate_multiplier) ?? 1,
      billingMode: billingMode(value.billing_mode),
      ...(callMin !== undefined &&
      callMax !== undefined &&
      callMin >= 0 &&
      callMax >= callMin
        ? { perCallPrice: { min: callMin, max: callMax } }
        : {}),
      ...(Array.isArray(value.recent)
        ? {
            requestHistory: value.recent
              .slice(-REQUEST_HISTORY_SAMPLE_LIMIT)
              .map((sample): RequestOutcome => {
                switch (isRecord(sample) ? sample.k : undefined) {
                  case REFABLE_REQUEST_OUTCOMES.Success:
                    return REQUEST_OUTCOMES.Success
                  case REFABLE_REQUEST_OUTCOMES.CallerError:
                    return REQUEST_OUTCOMES.CallerError
                  case REFABLE_REQUEST_OUTCOMES.UpstreamError:
                    return REQUEST_OUTCOMES.UpstreamError
                  default:
                    return REQUEST_OUTCOMES.Unknown
                }
              }),
          }
        : {}),
    }
  })
  const parsedByGroup: Record<string, readonly string[]> = {}
  if (isRecord(modelsByGroup))
    for (const [groupId, list] of Object.entries(modelsByGroup)) {
      if (!Array.isArray(list)) return invalidRefableResponse(endpoint)
      parsedByGroup[groupId] = list.map((model) => {
        if (typeof model !== "string") return invalidRefableResponse(endpoint)
        return model
      })
    }
  return {
    models: parsedModels,
    groups: parsedGroups,
    modelsByGroup: parsedByGroup,
  }
}
