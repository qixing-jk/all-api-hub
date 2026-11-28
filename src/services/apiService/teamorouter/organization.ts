import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { TEAMO_ROUTER_ENDPOINTS } from "./constants"
import { invalidTeamorouterResponse } from "./parsing"
import { fetchTeamorouterPayload } from "./transport"

export type TeamorouterOrg = {
  /** Numeric organisation id, the scope every billing and key route requires. */
  orgId: string
  name: string
  role: string | null
  membershipId: string | null
}

/**
 * `/v1/orgs/current` is the only trustworthy source of the account scope. The
 * gateway does **not** validate a `org_id` query against the credential: any id
 * answers a synthetic `org:<id>` balance, so callers must never accept one from
 * the user or from a saved draft.
 */
function parseTeamorouterOrg(body: unknown): TeamorouterOrg {
  const endpoint = TEAMO_ROUTER_ENDPOINTS.CurrentOrg
  const currentOrg = isRecord(body) ? body.current_org : undefined
  if (!isRecord(currentOrg)) return invalidTeamorouterResponse(endpoint)
  const orgId = currentOrg.org_id
  if (typeof orgId !== "string" || !/^\d+$/.test(orgId.trim()))
    return invalidTeamorouterResponse(endpoint)
  return {
    orgId: orgId.trim(),
    name: typeof currentOrg.name === "string" ? currentOrg.name : "",
    role: typeof currentOrg.role === "string" ? currentOrg.role : null,
    membershipId:
      typeof currentOrg.membership_id === "string"
        ? currentOrg.membership_id
        : null,
  }
}

/** Reads the account's current organisation. */
async function fetchTeamorouterOrg(
  request: ApiServiceRequest,
): Promise<TeamorouterOrg> {
  return parseTeamorouterOrg(
    await fetchTeamorouterPayload(request, TEAMO_ROUTER_ENDPOINTS.CurrentOrg),
  )
}

/** Reads only the organisation scope id every org-scoped route needs. */
export async function fetchTeamorouterOrgId(
  request: ApiServiceRequest,
): Promise<string> {
  return (await fetchTeamorouterOrg(request)).orgId
}
