import type { AccountRuntimeKeyModelAccess } from "~/services/accounts/keys/runtimeKeyModelAccess"
import { DEFAULT_MODEL_GROUP } from "~/services/models/constants"

/** Translate the remaining token protocol fields before runtime consumers see them. */
export function projectNewApiTokenModelAccess(token: {
  group?: string
  cross_group_retry?: boolean
  auto_groups?: string[] | null
  model_limits_enabled?: boolean
  model_limits?: string
  models?: string
}): AccountRuntimeKeyModelAccess {
  const parseAllowedModels = (value: string | undefined) => [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  ]
  // Compatible providers may use `models` for the token's own restrictions.
  // Preserve that precedence, including an explicitly enabled empty allow-list.
  const allowedModelIds = token.models?.trim()
    ? parseAllowedModels(token.models)
    : token.model_limits_enabled === true
      ? parseAllowedModels(token.model_limits)
      : null
  const suggestedModelIds = [
    ...new Set(
      [token.models, token.model_limits]
        .filter((value): value is string => typeof value === "string")
        .flatMap((value) => value.split(/[, \n]+/g))
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ]

  const group = token.group?.trim() || DEFAULT_MODEL_GROUP
  // New API's empty auto_groups inherits deployment-wide groups, which are
  // unavailable in token responses. Preserve a returned non-empty list even
  // when cross_group_retry is enabled because routing still starts from the
  // explicit auto-group boundary.
  const groups =
    group !== "auto"
      ? [group]
      : token.auto_groups?.length
        ? [
            ...new Set(
              token.auto_groups.map((value) => value.trim()).filter(Boolean),
            ),
          ]
        : null

  return {
    groups,
    allowedModelIds,
    suggestedModelIds,
  }
}
