import { createProviderJsonRequests } from "~/services/apiService/common/providerRequest"

import { resolveNewApiFamilyEndpoint } from "./dialect"
import { decodeNewApiResponseError } from "./responseError"

/** Keep endpoint routing identical for default and variant response contracts. */
export function createNewApiFamilyRequests(decode = decodeNewApiResponseError) {
  const providerRequests = createProviderJsonRequests(decode)

  /** Route every response projection through the same deployment dialect. */
  function routedOptions(
    request: Parameters<typeof providerRequests.data>[0],
    options: Parameters<typeof providerRequests.data>[1],
  ) {
    return {
      ...options,
      endpoint: resolveNewApiFamilyEndpoint(
        request.baseUrl,
        options.endpoint,
        options.options?.method,
      ),
    }
  }

  /** New API-family JSON requests with provider-owned response decoding. */
  const requests: typeof providerRequests = {
    data: (request, options) =>
      providerRequests.data(request, routedOptions(request, options)),
    envelope: (request, options) =>
      providerRequests.envelope(request, routedOptions(request, options)),
    payload: (request, options) =>
      providerRequests.payload(request, routedOptions(request, options)),
  }

  return requests
}

export const newApiFamilyRequests = createNewApiFamilyRequests()
