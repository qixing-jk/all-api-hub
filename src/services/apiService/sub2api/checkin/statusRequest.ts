import { fetchApiResponse } from "~/services/apiTransport/request"
import type {
  ApiServiceRequest,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"

export type CheckInDiscoveryReads = Map<
  string,
  { requestedAt: number; response: Promise<ApiTransportResponse<unknown>> }
>

/** Sibling parsers can share one passive GET for the exact same request in a discovery round. */
export function getCheckInStatusResponse(
  request: ApiServiceRequest,
  endpoint: string,
  reads?: CheckInDiscoveryReads,
  resetTimeZone?: string,
) {
  const pending = reads?.get(endpoint)
  if (
    pending &&
    (!resetTimeZone ||
      isCheckInObservationCurrent(pending.requestedAt, resetTimeZone))
  )
    return pending.response
  const requestedAt = Date.now()
  const response = fetchApiResponse<unknown>(request, {
    endpoint,
    options: { method: "GET", cache: "no-store" },
  })
  reads?.set(endpoint, { requestedAt, response })
  return response
}
