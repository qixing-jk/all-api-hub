import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"

/** Keep the retry and later reads in sync without creating a private Cookie session. */
export function recoveredCookieFields(
  request: ApiServiceRequest,
  cookie: string,
) {
  return {
    auth: { ...request.auth, cookie },
    cookieAuthSessionCookie: cookie,
    ...(request.cookieSession
      ? { cookieSession: { ...request.cookieSession, cookieHeader: cookie } }
      : {}),
  }
}

/** Carry a recovered Cookie into later requests of one operation without mutating the caller. */
export function createCookieRecoverySessionRequest(
  input: ApiServiceRequest,
): ApiServiceRequest {
  if (
    !input.allowAccountCredentialRecovery ||
    input.auth.authType !== AuthTypeEnum.Cookie
  )
    return input

  const request: ApiServiceRequest = { ...input }
  const observer = input.observer
  let latestRecoveryGeneration = 0
  request.observer = {
    ...observer,
    onDispatch: () => observer?.onDispatch(),
    onResponse: () => observer?.onResponse(),
    onCookieRecovered(cookie, generation) {
      if (generation <= latestRecoveryGeneration) return
      latestRecoveryGeneration = generation
      Object.assign(request, recoveredCookieFields(request, cookie))
      observer?.onCookieRecovered?.(cookie, generation)
    },
  }
  return request
}
