import { z } from "zod"

import {
  TRUSTED_ROUTER_ENDPOINTS,
  TRUSTED_ROUTER_RESPONSE_ERRORS,
} from "~/services/apiService/trustedrouter/constants"
import { fetchTrustedRouterManagement } from "~/services/apiService/trustedrouter/transport"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

// Not `.int()`: it rejects values above 2^53, so one key with a huge limit would
// fail the whole list.
const microdollarsSchema = z.number()
const nullableMicrodollarsSchema = microdollarsSchema.nullish()

/**
 * One key as returned by the list, detail, create and update routes. The
 * integer `*_microdollars` fields are read instead of their rounded USD twins.
 */
const trustedRouterKeySchema = z.object({
  hash: z.string().trim().min(1),
  name: z.string(),
  /** Masked secret, for example `sk-tr-v1-a...wxyz`. */
  label: z.string(),
  disabled: z.boolean(),
  management: z.boolean(),
  scopes: z.array(z.string()).default([]),
  created_at: z.string(),
  expires_at: z.string().nullish(),
  include_byok_in_limit: z.boolean().default(false),
  /** Limits only send alerts; the key keeps working past them. */
  budget_alert_only: z.boolean().default(false),
  reserved_microdollars: microdollarsSchema.default(0),
  usage_microdollars: microdollarsSchema,
  byok_usage_microdollars: microdollarsSchema.default(0),
  limit_microdollars: nullableMicrodollarsSchema,
  limit_remaining_microdollars: nullableMicrodollarsSchema,
  usage_daily_microdollars: nullableMicrodollarsSchema,
  usage_weekly_microdollars: nullableMicrodollarsSchema,
  usage_monthly_microdollars: nullableMicrodollarsSchema,
  limit_daily_microdollars: nullableMicrodollarsSchema,
  limit_weekly_microdollars: nullableMicrodollarsSchema,
  limit_monthly_microdollars: nullableMicrodollarsSchema,
  limit_daily_remaining_microdollars: nullableMicrodollarsSchema,
  limit_weekly_remaining_microdollars: nullableMicrodollarsSchema,
  limit_monthly_remaining_microdollars: nullableMicrodollarsSchema,
  limit_daily_resets_at: z.string().nullish(),
  limit_weekly_resets_at: z.string().nullish(),
  limit_monthly_resets_at: z.string().nullish(),
})

export type TrustedRouterKey = z.infer<typeof trustedRouterKeySchema>

/** Limits are USD. Zero blocks spending; an absent limit means unlimited. */
export type TrustedRouterKeyLimits = {
  limit?: number
  limit_daily?: number
  limit_weekly?: number
  limit_monthly?: number
}

export type TrustedRouterCreateKeyInput = TrustedRouterKeyLimits & {
  name: string
  expires_at?: string
}

/**
 * The update route ignores null values, so a limit can be changed here but only
 * removed in the TrustedRouter console. Expiry is fixed at creation.
 */
export type TrustedRouterUpdateKeyInput = TrustedRouterKeyLimits & {
  name?: string
  disabled?: boolean
}

/** Validates one response part and reports which one was malformed. */
function parse<T>(schema: z.ZodType<T>, value: unknown, error: string): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new Error(error)
  return parsed.data
}

const parseKey = (value: unknown) =>
  parse(trustedRouterKeySchema, value, TRUSTED_ROUTER_RESPONSE_ERRORS.Key)

/** Lists every key in the workspace; omitting `limit` disables pagination. */
export async function fetchTrustedRouterKeys(
  request: ApiServiceRequest,
): Promise<TrustedRouterKey[]> {
  const body = await fetchTrustedRouterManagement(
    request,
    TRUSTED_ROUTER_ENDPOINTS.keys,
  )
  return parse(
    z.array(trustedRouterKeySchema),
    body.data,
    TRUSTED_ROUTER_RESPONSE_ERRORS.KeyList,
  )
}

/** Reads one key by its hash. */
export async function fetchTrustedRouterKey(
  request: ApiServiceRequest,
  hash: string,
): Promise<TrustedRouterKey> {
  const body = await fetchTrustedRouterManagement(
    request,
    TRUSTED_ROUTER_ENDPOINTS.key(hash),
  )
  return parseKey(body.data)
}

/** Reads the hash of the key that signs this request. */
export async function fetchTrustedRouterCurrentKeyHash(
  request: ApiServiceRequest,
): Promise<string> {
  const body = await fetchTrustedRouterManagement(
    request,
    TRUSTED_ROUTER_ENDPOINTS.currentKey,
  )
  return parse(
    z.object({ hash: z.string().trim().min(1) }),
    body.data,
    TRUSTED_ROUTER_RESPONSE_ERRORS.CurrentKey,
  ).hash
}

/** Creates a key and returns its secret, which is never shown again. */
export async function createTrustedRouterKey(
  request: ApiServiceRequest,
  input: TrustedRouterCreateKeyInput,
): Promise<{ key: TrustedRouterKey; secret: string }> {
  const body = await fetchTrustedRouterManagement(
    request,
    TRUSTED_ROUTER_ENDPOINTS.keys,
    { method: "POST", body: input },
  )
  const parsed = parse(
    z.object({ data: trustedRouterKeySchema, key: z.string().trim().min(1) }),
    body,
    TRUSTED_ROUTER_RESPONSE_ERRORS.CreatedKey,
  )
  return { key: parsed.data, secret: parsed.key }
}

/** Changes only the fields that are sent. */
export async function updateTrustedRouterKey(
  request: ApiServiceRequest,
  hash: string,
  input: TrustedRouterUpdateKeyInput,
): Promise<TrustedRouterKey> {
  const body = await fetchTrustedRouterManagement(
    request,
    TRUSTED_ROUTER_ENDPOINTS.key(hash),
    { method: "PATCH", body: input },
  )
  return parseKey(body.data)
}

/** Deletes a key permanently. */
export async function deleteTrustedRouterKey(
  request: ApiServiceRequest,
  hash: string,
): Promise<void> {
  await fetchTrustedRouterManagement(
    request,
    TRUSTED_ROUTER_ENDPOINTS.key(hash),
    { method: "DELETE" },
  )
}
