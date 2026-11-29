export class InvalidBrowserSessionEndpointError extends Error {
  constructor() {
    super("Invalid browser session endpoint")
  }
}

/** Sends a credentialed, uncached request to a selected browser session origin. */
export async function fetchSameOriginSession(
  origin: string,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  // Firefox MV2 content scripts need an absolute URL to address the page.
  let endpoint: URL
  try {
    endpoint = new URL(path, origin)
  } catch {
    throw new InvalidBrowserSessionEndpointError()
  }
  if (
    endpoint.origin !== origin ||
    (endpoint.protocol !== "http:" && endpoint.protocol !== "https:")
  )
    throw new InvalidBrowserSessionEndpointError()

  return fetch(endpoint.href, {
    ...init,
    credentials: "include",
    cache: "no-store",
  })
}
