import { isRecord } from "~/utils/core/object"

import { invalidRefableResponse } from "./transport"

export type RefableModelIdentity = {
  name: string
  displayName: string
  /** Native upstream family the console routes this model through. */
  providerType: string
}

/** Normalize the model identity shared by console choices and catalog rows. */
export function parseRefableModelIdentity(
  value: unknown,
  endpoint: string,
): RefableModelIdentity {
  if (!isRecord(value) || typeof value.name !== "string" || !value.name.trim())
    return invalidRefableResponse(endpoint)
  return {
    name: value.name.trim(),
    displayName:
      typeof value.display_name === "string" && value.display_name.trim()
        ? value.display_name.trim()
        : value.name.trim(),
    providerType:
      typeof value.provider_type === "string" ? value.provider_type : "",
  }
}
