import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import {
  QULINK_POINTS_WALLET_ENDPOINT,
  QULINK_PREVIEW_HEADER,
  qulinkMutationRequest,
} from "~/services/apiService/newApiFamily/variants/qulinkPoints"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

// https://qulink.cyou/points/account?tab=keys manages the free points wallet.
// The separate /api/dist/token inventory cannot identify or edit these keys.
export interface QulinkKey {
  id: string
  name: string
  hint: string
  enabled: boolean
  models?: string[]
  secretAvailable?: boolean
  strategy?: string
  routingPreference?: string
  routeChoice?: string
  capScope: string
  cap: number | null
  remainingScopeMicro: number | null
  spentTotalMicro: number
  scale: number
  created?: string
}

export interface QulinkRoute {
  id: string
  asset: string
  available?: boolean
  public_code: string
  models: string[]
}

export const POINTS_KEY_ACTIONS = {
  Create: "keys",
  Reveal: "key-secret",
  Status: "key-status",
  Rename: "key-update",
  Delete: "key-delete",
} as const
export const POINTS_KEY_ASSET = "free"
const UNAVAILABLE_MODEL_SCOPE = "unavailable"
const DEFAULT_MAX_POINTS = 10000

export const isPointsKeyId = (id: string) => /^free:[1-9]\d*$/.test(id)

/** Validate the points inventory envelope and preserve its native resource ID. */
function parseKey(value: unknown, scale: number): QulinkKey {
  if (
    !isRecord(value) ||
    value.asset !== POINTS_KEY_ASSET ||
    typeof value.id !== "string" ||
    !isPointsKeyId(value.id) ||
    typeof value.name !== "string" ||
    typeof value.enabled !== "boolean" ||
    !Number.isSafeInteger(scale) ||
    scale <= 0
  )
    throw new Error("invalid_points_key")
  return {
    id: value.id,
    name: value.name,
    hint: typeof value.hint === "string" ? value.hint : "",
    enabled: value.enabled,
    strategy: typeof value.strategy === "string" ? value.strategy : undefined,
    routingPreference:
      typeof value.routingPreference === "string"
        ? value.routingPreference
        : undefined,
    routeChoice:
      typeof value.routeChoice === "string" ? value.routeChoice : undefined,
    secretAvailable:
      typeof value.secretAvailable === "boolean"
        ? value.secretAvailable
        : undefined,
    // Qulink displays an empty list as an unspecified scope, not a deny-all policy.
    models:
      value.modelScopeStatus !== UNAVAILABLE_MODEL_SCOPE &&
      Array.isArray(value.models) &&
      value.models.length > 0 &&
      value.models.every((m) => typeof m === "string")
        ? value.models
        : undefined,
    capScope: String(value.capScope),
    cap: typeof value.cap === "number" ? value.cap : null,
    remainingScopeMicro:
      typeof value.remainingScopeMicro === "number"
        ? value.remainingScopeMicro
        : null,
    spentTotalMicro: Number(value.spentTotalMicro),
    scale,
    created: typeof value.created === "string" ? value.created : undefined,
  }
}

/** Read masked points keys and retain the response scale for budget display. */
export async function listPointsKeys(request: ApiServiceRequest) {
  const response = await newApiFamilyRequests.payload<{
    keys: unknown[]
    micro_per_point: number
  }>(request, { endpoint: "/api/points/keys" })
  return response.keys.map((row) => parseKey(row, response.micro_per_point))
}

/** Scope the creation editor to available points providers and the account limit. */
export async function getPointsRoutes(request: ApiServiceRequest) {
  const catalogue = await newApiFamilyRequests.payload<{
    key_cap_max_points?: number
    routeChoices: QulinkRoute[]
  }>(request, { endpoint: "/api/points/catalogue" })
  const routes = catalogue.routeChoices.filter(
    (r) =>
      r.asset === POINTS_KEY_ASSET && r.available !== false && r.models.length,
  )
  const cap = catalogue.key_cap_max_points
  return {
    routes,
    maxPoints: typeof cap === "number" && cap > 0 ? cap : DEFAULT_MAX_POINTS,
  }
}

/** Bind each write or reveal to a fresh wallet preview and a unique operation ID. */
export async function pointsKeyAction(
  request: ApiServiceRequest,
  action: (typeof POINTS_KEY_ACTIONS)[keyof typeof POINTS_KEY_ACTIONS],
  body: Record<string, unknown>,
) {
  const { observer, ...read } = request
  const { token } = await newApiFamilyRequests.payload<{ token: string }>(
    read,
    { endpoint: QULINK_POINTS_WALLET_ENDPOINT },
  )
  request.abortSignal?.throwIfAborted()
  if (typeof token !== "string" || !token)
    throw new Error("missing_points_preview")
  const response = await newApiFamilyRequests.payload<{
    result?: unknown
    micro_per_point: number
    success?: boolean
    data?: unknown
  }>(qulinkMutationRequest(request), {
    endpoint: "/api/points/" + action,
    options: {
      method: "POST",
      headers: { [QULINK_PREVIEW_HEADER]: token },
      body: JSON.stringify({ ...body, operationId: crypto.randomUUID() }),
    },
  })
  const result = response.success === true ? response.data : response.result
  if (!isRecord(result)) throw new Error("invalid_points_key_result")
  if (action === POINTS_KEY_ACTIONS.Create)
    return parseKey(result, response.micro_per_point)
  if (action === POINTS_KEY_ACTIONS.Reveal) {
    if (
      result.keyId !== body.keyId ||
      typeof result.secret !== "string" ||
      !result.secret
    )
      throw new Error("invalid_points_secret")
    return result.secret
  }
  if (
    (action === POINTS_KEY_ACTIONS.Rename &&
      (result.id !== body.keyId || result.name !== body.name)) ||
    (action === POINTS_KEY_ACTIONS.Status && result.enabled !== body.enabled) ||
    (action === POINTS_KEY_ACTIONS.Delete && result.deleted !== true)
  )
    throw new Error("unconfirmed_points_key_operation")
  observer?.onMutationAccepted?.()
}
