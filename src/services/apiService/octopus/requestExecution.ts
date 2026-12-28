import { SITE_TYPES } from "~/constants/siteType"
import {
  OCTOPUS_AUTH_MODES,
  OCTOPUS_COOKIE_API_VERSIONS,
  octopusAuthManager,
} from "~/services/apiService/octopus/auth"
import {
  fetchOctopusV013Channels,
  octopusCookieError,
  resolveOctopusCookieApiVersion,
} from "~/services/apiService/octopus/cookieProtocol"
import { fetchOctopusCookieApi } from "~/services/apiService/octopus/cookieTransport"
import { currentOctopusContract } from "~/services/apiService/octopus/current"
import { legacyOctopusContract } from "~/services/apiService/octopus/legacy"
import {
  OCTOPUS_API_OPERATIONS,
  type OctopusApiOperation,
} from "~/services/apiService/octopus/operations"
import {
  createOctopusRequestHeaders,
  throwIfOctopusRequestAborted,
  type OctopusRequestInit,
} from "~/services/apiService/octopus/requestContext"
import {
  getOctopusEnvelopeData,
  getOctopusErrorCode,
  getOctopusMutationErrorMessage,
  OctopusMutationApiError,
  octopusRequestError,
  parseOctopusEnvelope,
} from "~/services/apiService/octopus/responseProtocol"
import { octopusV013Contract } from "~/services/apiService/octopus/v013"
import { ApiError } from "~/services/apiTransport/errors"
import type { ReadWriteBudget } from "~/services/apiTransport/requestScheduling"
import {
  reportSiteRateLimitResponse,
  SiteRequestDeferred,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import { type OctopusApiResponse } from "~/types/octopus"
import type { OctopusConfig } from "~/types/octopusConfig"
import { getErrorMessage } from "~/utils/core/error"
import { normalizeBaseUrl } from "~/utils/core/url"

/**
 * 执行 Octopus API 请求
 */
export async function fetchOctopusApi<T>(
  config: OctopusConfig,
  operation: OctopusApiOperation,
  options: OctopusRequestInit = {},
  requestKind: "read" | "mutation" = "read",
  retryAfterUnauthorized = true,
): Promise<OctopusApiResponse<T>> {
  const signal = options.signal ?? undefined
  const isMutation = requestKind === "mutation"
  let fetchStarted = false
  let responseReceived = false
  let mutationUnauthorized = false
  let responseStatus: number | undefined
  let pair: ReadWriteBudget | undefined

  try {
    throwIfOctopusRequestAborted(signal)
    const session = await octopusAuthManager.getValidSession(config, {
      signal,
      requestScheduling: options.requestScheduling,
    })
    throwIfOctopusRequestAborted(signal)
    const baseUrl = normalizeBaseUrl(config.baseUrl)

    const {
      protectionBypassExecution,
      resourceBinding,
      requestScheduling,
      ...fetchOptions
    } = options
    if (
      session.mode === OCTOPUS_AUTH_MODES.Cookie &&
      session.apiVersion === OCTOPUS_COOKIE_API_VERSIONS.V013 &&
      operation.kind === OCTOPUS_API_OPERATIONS.ListChannels
    ) {
      const channels = await fetchOctopusV013Channels({
        config,
        session,
        baseUrl,
        signal,
        protectionBypassExecution: options.protectionBypassExecution,
        resourceBinding: options.resourceBinding,
        requestScheduling,
      })
      session.confirmed = true
      return { success: true, data: channels as T, message: "success" }
    }

    if (
      session.mode === OCTOPUS_AUTH_MODES.Cookie &&
      (session.confirmed === false || session.apiVersion === undefined) &&
      (isMutation ||
        operation.kind === OCTOPUS_API_OPERATIONS.FetchRemoteModels)
    ) {
      await resolveOctopusCookieApiVersion({
        config,
        session,
        baseUrl,
        signal,
        protectionBypassExecution,
        resourceBinding,
        requestScheduling,
      })
    }

    const usesV013Contract =
      session.mode === OCTOPUS_AUTH_MODES.Cookie &&
      session.apiVersion === OCTOPUS_COOKIE_API_VERSIONS.V013
    let existingV013Detail
    if (
      usesV013Contract &&
      operation.kind === OCTOPUS_API_OPERATIONS.UpdateChannel
    ) {
      // v0.13 replaces the entire channel. Avoid waiting on other batch work
      // with a prepared snapshot of the administrator's settings.
      pair = requestScheduling?.budget?.beginReadWrite?.()
      if (pair) signal?.addEventListener("abort", pair.release, { once: true })
      const detailEndpoint = octopusV013Contract.detailEndpoint(
        operation.input.id,
      )
      const detailResponse = await fetchOctopusCookieApi({
        config,
        session,
        baseUrl,
        endpoint: detailEndpoint,
        fetchOptions: signal ? { signal } : {},
        protectionBypassExecution,
        resourceBinding,
        requestScheduling:
          pair && requestScheduling
            ? { ...requestScheduling, budget: pair.read }
            : requestScheduling,
      })
      if (!detailResponse.success) {
        throw octopusCookieError(
          detailResponse,
          detailEndpoint,
          requestScheduling,
        )
      }
      existingV013Detail = octopusV013Contract.parseDetail(
        getOctopusEnvelopeData(detailEndpoint, detailResponse.data),
      )
    }

    const contract =
      session.mode === OCTOPUS_AUTH_MODES.Bearer
        ? legacyOctopusContract
        : currentOctopusContract
    const nativeRequest = usesV013Contract
      ? octopusV013Contract.createRequest(
          operation,
          fetchOptions,
          existingV013Detail,
        )
      : contract.createRequest(operation, fetchOptions)
    const { endpoint } = nativeRequest
    let data: unknown

    if (session.mode === OCTOPUS_AUTH_MODES.Cookie) {
      const confirmationOperation: OctopusApiOperation = {
        kind: OCTOPUS_API_OPERATIONS.ListChannels,
      }
      const confirmationRequest = currentOctopusContract.createRequest(
        confirmationOperation,
        signal ? { signal } : {},
      )
      if (isMutation && session.confirmed === false) {
        const confirmation = await fetchOctopusCookieApi({
          config,
          session,
          baseUrl,
          endpoint: confirmationRequest.endpoint,
          fetchOptions: confirmationRequest.init,
          protectionBypassExecution,
          resourceBinding,
          requestScheduling,
        })
        if (!confirmation.success) {
          throw octopusCookieError(
            confirmation,
            confirmationRequest.endpoint,
            requestScheduling,
            "Octopus session confirmation failed",
          )
        }
        const confirmationEnvelope = parseOctopusEnvelope(
          confirmationRequest.endpoint,
          confirmation.data,
        )
        if (
          confirmationEnvelope.success === false ||
          (confirmationEnvelope.code !== undefined &&
            confirmationEnvelope.code !== 200)
        ) {
          throw new Error(
            typeof confirmationEnvelope.message === "string"
              ? confirmationEnvelope.message
              : "Octopus session confirmation failed",
          )
        }
        currentOctopusContract.normalizeResponse(
          confirmationOperation,
          confirmationEnvelope.data,
        )
        session.confirmed = true
      }
      // Once the temporary-context bridge is invoked, absence of lifecycle
      // evidence cannot prove that an upstream mutation was never dispatched.
      fetchStarted = true
      const remote = await fetchOctopusCookieApi({
        config,
        session,
        baseUrl,
        endpoint,
        fetchOptions: nativeRequest.init,
        onUnauthorized: () => {
          mutationUnauthorized = isMutation
        },
        protectionBypassExecution,
        resourceBinding,
        requestScheduling:
          pair && requestScheduling
            ? { ...requestScheduling, budget: pair.write }
            : requestScheduling,
      })

      fetchStarted =
        remote.transportLifecycle?.upstreamRequestDispatched ?? true
      responseReceived =
        remote.transportLifecycle?.upstreamResponseReceived ??
        remote.status !== undefined
      responseStatus = remote.status
      if (!remote.success) {
        if (
          operation.kind === OCTOPUS_API_OPERATIONS.ListChannels &&
          remote.status === 404
        ) {
          const channels = await fetchOctopusV013Channels({
            config,
            session,
            baseUrl,
            signal,
            protectionBypassExecution,
            resourceBinding,
            requestScheduling,
          })
          session.apiVersion = OCTOPUS_COOKIE_API_VERSIONS.V013
          session.confirmed = true
          return { success: true, data: channels as T, message: "success" }
        }
        throw octopusCookieError(remote, endpoint, requestScheduling)
      }
      data = remote.data
      if (operation.kind === OCTOPUS_API_OPERATIONS.ListChannels) {
        session.apiVersion = OCTOPUS_COOKIE_API_VERSIONS.V012
      }
      session.confirmed = true
    } else {
      const retryAuth = await withSiteApiRequestTask(
        baseUrl,
        async () => {
          fetchStarted = true
          const response = await fetch(`${baseUrl}${endpoint}`, {
            ...nativeRequest.init,
            signal,
            headers: createOctopusRequestHeaders(
              session,
              nativeRequest.init.headers,
            ),
          })
          reportSiteRateLimitResponse(baseUrl, response)
          responseReceived = true
          responseStatus = response.status

          if (response.status === 401 && retryAfterUnauthorized) {
            octopusAuthManager.clearCache(config.baseUrl, config.username)
            return true
          }

          // 检查 HTTP 状态码，处理非成功响应
          if (!response.ok) {
            const contentType = response.headers.get("Content-Type") || ""
            let errorMessage: string

            // Read body once as text, then try to parse as JSON
            const rawBody = await response.text()

            if (contentType.includes("application/json")) {
              // 尝试解析 JSON 错误响应
              try {
                const errorData = JSON.parse(rawBody) as unknown
                const errorRecord =
                  typeof errorData === "object" &&
                  errorData !== null &&
                  !Array.isArray(errorData)
                    ? (errorData as Record<string, unknown>)
                    : undefined
                errorMessage = getErrorMessage(
                  errorRecord?.message,
                  getErrorMessage(errorRecord?.error, "Octopus request failed"),
                )
              } catch {
                errorMessage = rawBody
              }
            } else {
              // 非 JSON 响应，使用已读取的文本
              errorMessage = rawBody
            }

            throw octopusRequestError(
              `HTTP ${response.status} ${response.statusText}: ${errorMessage}`,
              response.status,
              endpoint,
              requestScheduling,
            )
          }

          // 检查 Content-Type 是否为 JSON
          const contentType = response.headers.get("Content-Type") || ""
          if (!contentType.includes("application/json")) {
            const text = await response.text()
            throw new Error(
              `Expected JSON response but got ${contentType || "unknown content type"}: ${text.slice(0, 200)}`,
            )
          }

          try {
            data = await response.json()
          } catch {
            throw new Error(`Failed to parse JSON response from ${endpoint}`)
          }
          return false
        },
        signal,
        requestScheduling,
        SITE_TYPES.OCTOPUS,
      )
      if (retryAuth)
        return await fetchOctopusApi(
          config,
          operation,
          options,
          requestKind,
          false,
        )
    }

    // Octopus 返回格式: { success: boolean, data?: T, message?: string }
    // 或者 { code: number, message: string, data?: T }
    const responseData = parseOctopusEnvelope(endpoint, data)
    if (
      responseData.success === false ||
      (responseData.code !== undefined && responseData.code !== 200)
    ) {
      const message = getErrorMessage(
        responseData.message,
        "API request failed",
      )
      if (isMutation) {
        throw new OctopusMutationApiError(message, {
          dispatch: "dispatched",
          responseReceived: true,
          confirmedNonApplication: true,
          raw: data,
          statusCode: responseStatus,
          code: getOctopusErrorCode(data),
        })
      }
      throw new Error(message)
    }

    const normalizedData = usesV013Contract
      ? octopusV013Contract.normalizeResponse(operation, responseData.data)
      : contract.normalizeResponse(operation, responseData.data)
    return {
      success: true,
      data: (normalizedData as T | undefined) ?? null,
      message: (responseData.message as string) || "success",
    }
  } catch (error) {
    // Deferring login or the second attempt does not undo the first response.
    if (mutationUnauthorized && error instanceof SiteRequestDeferred) {
      throw new OctopusMutationApiError("HTTP 401: Unauthorized", {
        dispatch: "dispatched",
        responseReceived: true,
        confirmedNonApplication: true,
        statusCode: 401,
        raw: error,
      })
    }
    if (
      error instanceof SiteRequestDeferred ||
      !isMutation ||
      error instanceof OctopusMutationApiError
    ) {
      throw error
    }
    // A failed preliminary request is not evidence of mutation dispatch.
    if (error instanceof ApiError) responseStatus ??= error.statusCode
    throw new OctopusMutationApiError(getOctopusMutationErrorMessage(error), {
      dispatch: fetchStarted ? "dispatched" : "not-dispatched",
      responseReceived,
      confirmedNonApplication: !fetchStarted,
      raw: error,
      ...(responseStatus === undefined ? {} : { statusCode: responseStatus }),
      code: getOctopusErrorCode(error),
    })
  } finally {
    if (pair) {
      signal?.removeEventListener("abort", pair.release)
      pair.release()
    }
  }
}
