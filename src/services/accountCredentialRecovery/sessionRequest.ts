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

export type ReadConsistentPage = <Page>(
  read: (request: ApiServiceRequest) => Promise<Page>,
) => Promise<Page>

/** Must propagate through collectors that otherwise allow partial metrics. */
export class RestartPagination extends Error {}

/**
 * Keep sequential pages on one verified Cookie generation. A first-page
 * recovery has no earlier observations to discard. Later recovery restarts
 * collection once, before the caller publishes any data or advances a cursor.
 */
export async function collectConsistentPages<T>(
  input: ApiServiceRequest,
  collect: (readPage: ReadConsistentPage) => Promise<T>,
): Promise<T> {
  const request = createCookieRecoverySessionRequest(input)
  const restart = new RestartPagination("Cookie changed during pagination")
  let hasPage = false
  const readPage = async <Page>(
    read: (request: ApiServiceRequest) => Promise<Page>,
  ) => {
    const auth = request.auth
    const page = await read(request)
    // The session observer replaces auth only after a successful verified retry.
    if (request.auth !== auth) {
      request.allowAccountCredentialRecovery = false
      if (hasPage) throw restart
    }
    hasPage = true
    return page
  }
  try {
    return await collect(readPage)
  } catch (error) {
    if (error !== restart) throw error
    return collect(readPage)
  }
}
