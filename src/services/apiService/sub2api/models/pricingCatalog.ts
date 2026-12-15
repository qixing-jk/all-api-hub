import { fetchSub2ApiData } from "~/services/apiService/sub2api/account/dashboardRequest"
import {
  SUB2API_AVAILABLE_CHANNELS_ENDPOINT,
  SUB2API_MODEL_PLAZA_ENDPOINT,
} from "~/services/apiService/sub2api/type"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

export const fetchSub2ApiModelPlaza = (request: ApiServiceRequest) =>
  fetchSub2ApiData<unknown>(request, SUB2API_MODEL_PLAZA_ENDPOINT, {
    method: "GET",
  })

/**
 * Key fallback can use optional channel prices. Only a primary catalog read retries the plaza.
 * https://github.com/Wei-Shaw/sub2api/blob/b7dba62678a834080564966c002fd0ca2b328b7a/backend/internal/server/routes/user.go
 */
export async function fetchSub2ApiPricingCatalogs(request: ApiServiceRequest) {
  try {
    const channels = await fetchSub2ApiData<unknown>(
      request,
      SUB2API_AVAILABLE_CHANNELS_ENDPOINT,
      {
        method: "GET",
      },
    )
    return { channels }
  } catch (error) {
    if (request.abortSignal?.aborted) throw error
    return { channels: undefined }
  }
}
