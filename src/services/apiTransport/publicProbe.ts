import { composeAbortSignals } from "./abortableTask"
import {
  REQUEST_SCHEDULING_PRIORITIES,
  SITE_REQUEST_SOURCES,
  type RequestScheduling,
} from "./requestScheduling"
import {
  reportSiteRateLimitResponse,
  withSiteApiRequestTask,
} from "./siteRequestLimiter"

export const publicProbeScheduling: RequestScheduling = {
  priority: REQUEST_SCHEDULING_PRIORITIES.Foreground,
  source: SITE_REQUEST_SOURCES.Detection,
  deferOnCooldown: true,
}

/** Keep the slot until body consumption. A bad error body cannot hide HTTP throttling. */
export function readPublicProbe<T>(
  url: URL,
  options: RequestInit,
  read: (response: Response) => Promise<T>,
  scheduling = publicProbeScheduling,
  timeoutMs?: number,
) {
  return withSiteApiRequestTask(
    url.href,
    async () => {
      const request = composeAbortSignals([
        options.signal ?? undefined,
        timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
      ])
      try {
        const response = await fetch(url, {
          ...options,
          signal: request.signal,
        })
        reportSiteRateLimitResponse(url.href, response)
        return await read(response)
      } finally {
        request.dispose()
      }
    },
    options.signal ?? undefined,
    scheduling,
  )
}
