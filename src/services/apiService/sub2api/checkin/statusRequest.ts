import { fetchApiResponse } from "~/services/apiTransport/request"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"

export type CheckInDiscoveryReads = Map<
  string,
  Promise<ApiTransportResponse<unknown>>
>

/** Sibling parsers can share one passive GET for the exact same request in a discovery round. */
export function getCheckInStatusResponse(
  request: ApiServiceRequest,
  endpoint: string,
  reads?: CheckInDiscoveryReads,
) {
  const pending = reads?.get(endpoint)
  if (pending) return pending
  const response = fetchApiResponse<unknown>(request, {
    endpoint,
    options: { method: "GET", cache: "no-store" },
  })
  reads?.set(endpoint, response)
  return response
}
