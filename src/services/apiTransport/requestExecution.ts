import { getRequestProtocol } from "~/services/apiAdapters/requestProtocol"
import {
  composeAbortSignals,
  startAbortableTask,
} from "~/services/apiTransport/abortableTask"
import { composeBrowserCookieSession } from "~/services/apiTransport/cookieOperationSession"
import {
  fetchWithHeaderOverrides,
  normalizeHeaderOverrides,
} from "~/services/apiTransport/headerOverrides"
import { isSafeHttpMethod } from "~/services/apiTransport/httpMethods"
import { assertNotProtectionResponse } from "~/services/apiTransport/response"
import {
  reportSiteRateLimit,
  resolveSiteRequestLimitKey,
  withSiteApiRequestLease,
} from "~/services/apiTransport/siteRequestLimiter"
import {
  API_OPERATION_SEMANTICS,
  type ApiOperationSemantics,
} from "~/services/apiTransport/type"
import type {
  ApiTransportRequest,
  ApiTransportRequestObserver,
  ApiTransportResponse,
} from "~/services/apiTransport/type"
import { observePricingWire } from "~/services/modelPricing/audit/session"
import { createLogger } from "~/utils/core/logger"

/** Execution controls shared by protocol-specific request preparation. */
type RequestExecutionControls = Pick<
  ApiTransportRequest,
  | "siteType"
  | "baseUrl"
  | "abortSignal"
  | "abortDeadline"
  | "requestTimeoutMs"
  | "requestScheduling"
  | "bypassSiteRequestLimit"
  | "isRequestCurrent"
  | "beforeDispatch"
  | "beforeMutationDispatch"
  | "observer"
  | "fetchObserver"
  | "requestHeaders"
  | "cookieSession"
  | "firefoxCookieBinding"
>

interface PreparedHttpRequest {
  url: string
  options: RequestInit
  operationSemantics?: ApiOperationSemantics
  beforeDispatch?: () => Promise<void>
}

interface PreparedRequestExecution {
  options: RequestInit
  beforeDispatch?: () => Promise<void>
  beforeLocalDispatch?: () => Promise<void>
  beforeHandoff?: () => void
  dispatch: () => Promise<Response>
  onDispatch: () => void
  onResponse: () => void
  onRateLimit: (retryAfter?: string) => void
}

const logger = createLogger("ApiTransportRequest")

/** Keeps optional lifecycle evidence isolated from transport results. */
export function notifyApiTransportObserver(
  observer: ApiTransportRequestObserver | undefined,
  ...notification:
    | [event: Exclude<keyof ApiTransportRequestObserver, "onCookieRecovered">]
    | [event: "onCookieRecovered", cookie: string, generation: number]
): void {
  try {
    if (notification[0] === "onCookieRecovered")
      observer?.onCookieRecovered?.(notification[1], notification[2])
    else observer?.[notification[0]]?.()
  } catch {
    logger.warn("API transport observer callback failed", {
      event: notification[0],
    })
  }
}

/** Check cancellation before the operation and after each asynchronous guard. */
function composeDispatchGuards(
  signal: AbortSignal | undefined,
  operation?: () => Promise<void>,
  endpoint?: () => Promise<void>,
  mutation?: () => Promise<void>,
) {
  if (!operation && !endpoint && !mutation) return undefined
  return async () => {
    signal?.throwIfAborted()
    for (const guard of [operation, endpoint, mutation]) {
      if (!guard) continue
      await guard()
      signal?.throwIfAborted()
    }
  }
}

/**
 * Executes prepared HTTP work under one cancellable site-limiter lease.
 * The runner owns response consumption and any explicitly selected browser
 * transport. Its completion retains the slot even after the caller times out.
 */
export async function executePreparedRequest<T>(
  request: RequestExecutionControls,
  prepared: PreparedHttpRequest,
  run: (execution: PreparedRequestExecution) => Promise<T>,
): Promise<T> {
  const abortSignal = prepared.options.signal ?? request.abortSignal
  const signals = [abortSignal, request.abortDeadline?.signal]
  const { isRequestCurrent } = request
  const beforeHandoff = isRequestCurrent
    ? () => {
        if (!isRequestCurrent()) {
          throw new DOMException("Superseded", "AbortError")
        }
      }
    : undefined
  const startRequest = () => {
    let taskFailure: { error: unknown } | undefined
    const execution = startAbortableTask(
      async (signal) => {
        // Each replay can start a new wait within the same operation. Pair
        // dispatch with the first response or the end of a failed execution.
        let pending = false
        const setPending = (next: boolean) => {
          if (!request.fetchObserver || pending === next) return
          pending = next
          try {
            if (pending) request.fetchObserver.onDispatch()
            else request.fetchObserver.onSettled()
          } catch {
            logger.warn("Fetch observer callback failed")
          }
        }
        try {
          beforeHandoff?.()
          request.abortDeadline?.start()
          let dispatchObserved = false
          const onDispatch = () => {
            setPending(true)
            if (dispatchObserved) return
            dispatchObserved = true
            notifyApiTransportObserver(request.observer, "onDispatch")
          }
          let responseObserved = false
          const onResponse = () => {
            setPending(false)
            if (responseObserved) return
            responseObserved = true
            notifyApiTransportObserver(request.observer, "onResponse")
          }
          let rateLimitObserved = false
          const onRateLimit = (retryAfter?: string) => {
            if (rateLimitObserved) return
            rateLimitObserved = true
            reportSiteRateLimit(
              resolveSiteRequestLimitKey(prepared.url),
              retryAfter,
            )
          }
          const options = { ...prepared.options, signal }
          const beforeDispatch = composeDispatchGuards(
            signal,
            request.beforeDispatch,
            prepared.beforeDispatch,
            prepared.operationSemantics === API_OPERATION_SEMANTICS.Mutation ||
              (!prepared.operationSemantics &&
                !isSafeHttpMethod(options.method?.toUpperCase() ?? "GET"))
              ? request.beforeMutationDispatch
              : undefined,
          )
          // A draft belongs to the initiating page. Check it locally without
          // treating it as a guard the background must run after handoff.
          const beforeLocalDispatch = beforeHandoff
            ? async () => {
                if (beforeDispatch) await beforeDispatch()
                signal?.throwIfAborted()
                beforeHandoff()
              }
            : beforeDispatch

          return await run({
            options,
            beforeDispatch,
            beforeLocalDispatch,
            beforeHandoff,
            dispatch: async () => {
              const overrides = normalizeHeaderOverrides(request.requestHeaders)
              const send = async (requestOptions: RequestInit) => {
                // Custom headers were applied before protocol preparation. Keep
                // its final values (or removals) when applying browser overrides.
                const finalHeaders = new Headers(requestOptions.headers)
                const finalOverrides = Object.fromEntries(
                  Object.keys(overrides)
                    .filter((name) => finalHeaders.has(name))
                    .map((name) => [name, finalHeaders.get(name)!]),
                )
                const binding = request.firefoxCookieBinding
                const cookieSession =
                  request.cookieSession ??
                  (binding
                    ? await composeBrowserCookieSession(
                        binding,
                        new URL(prepared.url),
                        binding.storeId,
                      )
                    : undefined)
                if (binding) signal?.throwIfAborted()
                try {
                  return await fetchWithHeaderOverrides(
                    prepared.url,
                    requestOptions,
                    finalOverrides,
                    {
                      cookieSession,
                      beforeDispatch: beforeLocalDispatch,
                      onDispatch,
                    },
                  )
                } finally {
                  setPending(false)
                }
              }
              const effectiveHeaders = new Headers(options.headers)
              for (const [name, value] of Object.entries(overrides))
                effectiveHeaders.set(name, value)
              const protocol = await getRequestProtocol(request.siteType)
              const effectiveOptions = { ...options, headers: effectiveHeaders }
              const response = protocol
                ? await protocol.fetch(prepared.url, effectiveOptions, send)
                : await send(effectiveOptions)
              onResponse()
              if (response.status === 429)
                onRateLimit(response.headers.get("retry-after") ?? undefined)
              return response
            },
            onDispatch,
            onResponse,
            onRateLimit,
          })
        } catch (error) {
          taskFailure = { error }
          throw error
        } finally {
          setPending(false)
        }
      },
      {
        signals,
        timeoutMs: request.abortDeadline ? undefined : request.requestTimeoutMs,
      },
    )

    return {
      ...execution,
      result: execution.result.catch((error) => {
        // A response getter can abort and then throw a more specific inspection
        // error before the abort race callback runs. Preserve that failure.
        if (taskFailure) throw taskFailure.error
        throw error
      }),
    }
  }

  if (
    typeof request.bypassSiteRequestLimit === "function" &&
    request.bypassSiteRequestLimit() ===
      resolveSiteRequestLimitKey(prepared.url)
  )
    return await startRequest().result

  const admissionAbort = composeAbortSignals([
    ...signals,
    request.requestScheduling?.queueSignal,
  ])
  try {
    return await withSiteApiRequestLease(
      resolveSiteRequestLimitKey(prepared.url),
      startRequest,
      admissionAbort.signal,
      request.requestScheduling,
      request.siteType,
    )
  } finally {
    admissionAbort.dispose()
  }
}

/**
 * Reads a prepared direct request as JSON without adding headers or replaying
 * it in a browser context. Undecodable bodies become null so the adapter can
 * classify HTTP failures before validating its own successful response shape.
 */
export async function fetchPreparedJsonResponse(
  request: RequestExecutionControls,
  prepared: PreparedHttpRequest,
): Promise<ApiTransportResponse> {
  return await executePreparedRequest(
    request,
    prepared,
    async ({ dispatch }) => {
      const response = await dispatch()
      assertNotProtectionResponse(
        undefined,
        response.status,
        prepared.url,
        response.headers,
      )
      let body: unknown
      let text: string | undefined
      try {
        text = await response.text()
        body = JSON.parse(text)
      } catch {
        body = null
      }
      assertNotProtectionResponse(
        text,
        response.status,
        prepared.url,
        response.headers,
      )

      if (
        (import.meta.env.MODE === "development" ||
          import.meta.env.MODE === "test") &&
        response.ok
      )
        observePricingWire(request.siteType, prepared.url, body)
      return {
        ok: response.ok,
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        body,
      }
    },
  )
}
