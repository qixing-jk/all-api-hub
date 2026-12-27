import { ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { personalRequest } from "./personal"

export const APIONE_MODEL_ACCESS = {
  All: "all",
  Allowlist: "allowlist",
} as const

export type ApioneKeyChanges = Partial<
  Pick<
    ApioneKey,
    | "name"
    | "pricingGroupId"
    | "enabled"
    | "allowedModels"
    | "expiresAt"
    | "inactiveExpirySeconds"
  >
> & {
  modelAccessMode?: (typeof APIONE_MODEL_ACCESS)[keyof typeof APIONE_MODEL_ACCESS]
}

export type ApioneKey = {
  id: number
  name: string
  prefix: string
  last4: string
  enabled: boolean
  pricingGroupId: number | null
  effectivePricingGroupId: number
  pricingGroupLocked: boolean
  modelAccessMode: string
  allowedModels: string[]
  scopes: string[]
  lastUsedAt: string | null
  createdAt: string
  expiresAt: string | null
  inactiveExpirySeconds: number
}

/** Read masked personal keys. The list also supplies editor details. */
export async function listKeys(request: ApiServiceRequest) {
  const { items } = await personalRequest<{ items: ApioneKey[] }>(request, {
    path: "/api-keys",
  })
  if (
    !Array.isArray(items) ||
    items.some((item) => !Number.isSafeInteger(item.id))
  )
    throw new ApiError("Invalid APIONE keys")
  return items
}
/** Load the groups available to API keys and the account default. */
export async function listGroups(request: ApiServiceRequest) {
  return personalRequest<{
    items: { id: number; name: string }[]
    keyDefaultId: number
    apiDefaultId: number
  }>(request, { path: "/pricing-groups" })
}
/** Issue an inference key under the personal workspace. */
export function createKey(request: ApiServiceRequest, body: ApioneKeyChanges) {
  return personalRequest<{ apiKey: ApioneKey; secret: string }>(request, {
    path: "/api-keys",
    method: "POST",
    body: {
      organizationId: 0,
      projectId: 0,
      scopes: ["inference:execute", "models:read"],
      ...body,
    },
  })
}
/** Apply only the fields changed in the editor. */
export async function updateKey(
  request: ApiServiceRequest,
  id: number,
  body: ApioneKeyChanges,
) {
  const result = await personalRequest<{ apiKey: ApioneKey }>(request, {
    path: `/api-keys/${id}`,
    method: "PATCH",
    body,
  })
  return result.apiKey
}
/** Remove the selected key from the personal workspace. */
export function deleteKey(request: ApiServiceRequest, id: number) {
  return personalRequest<void>(request, {
    path: `/api-keys/${id}`,
    method: "DELETE",
  })
}
