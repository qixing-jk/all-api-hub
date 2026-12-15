import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession/types"
import {
  fetchSub2ApiData,
  fetchSub2ApiDataWithRequest,
} from "~/services/apiService/sub2api/account/dashboardRequest"
import { recoverSub2ApiBrowserAuth } from "~/services/apiService/sub2api/auth/browserAuth"
import {
  extractSub2ApiKeyItems,
  parseSub2ApiEnvelope,
  parseSub2ApiNativeKey,
} from "~/services/apiService/sub2api/parsing"
import { getSafeErrorMessage } from "~/services/apiService/sub2api/redaction"
import { decodeSub2ApiResponseError } from "~/services/apiService/sub2api/responseError"
import {
  SUB2API_KEYS_ENDPOINT,
  SUB2API_PANEL_KEY_ERRORS,
  type Sub2ApiCreateKeyPayload,
  type Sub2ApiKeyData,
  type Sub2ApiKeyListData,
  type Sub2ApiNativeKey,
  type Sub2ApiUpdateKeyPayload,
} from "~/services/apiService/sub2api/type"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApi } from "~/services/apiTransport/request"
import {
  API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import {
  PROTECTION_BYPASS_EXECUTION_KINDS,
  PROTECTION_BYPASS_FEATURES,
} from "~/services/protectionBypass/contracts"
import { createLogger } from "~/utils/core/logger"
import { t } from "~/utils/i18n/core"

/**
 * Unified logger scoped to Sub2API site API overrides.
 */
const logger = createLogger("ApiService.Sub2API")

const DEFAULT_KEYS_PAGE = 1

const DEFAULT_KEYS_PAGE_SIZE = 100

const FULL_KEYS_PAGE_SIZE = 1000

const MAX_FULL_KEYS_PAGES = 1000

const SUB2API_KEY_INVENTORY_FAILURE_CODES = {
  DuplicateKey: "sub2api_key_inventory_duplicate_key",
  InvalidPagination: "sub2api_key_inventory_invalid_pagination",
  PageLimitExceeded: "sub2api_key_inventory_page_limit_exceeded",
  PageDidNotAdvance: "sub2api_key_inventory_page_did_not_advance",
} as const

const normalizePositiveInteger = (value: number, fallback: number): number =>
  Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback

const createSub2ApiKeysEndpoint = (page: number, size: number): string => {
  const searchParams = new URLSearchParams({
    page: normalizePositiveInteger(page, DEFAULT_KEYS_PAGE).toString(),
    page_size: normalizePositiveInteger(
      size,
      DEFAULT_KEYS_PAGE_SIZE,
    ).toString(),
  })

  return `${SUB2API_KEYS_ENDPOINT}?${searchParams.toString()}`
}

type Sub2ApiKeyPage = {
  tokens: Sub2ApiNativeKey[]
  totalPages: number
  reportedPage?: number
}

const parseSub2ApiKeyPage = (
  data: Sub2ApiKeyListData,
  endpoint: string,
  page: number,
  defaultUserId?: number | string,
): Sub2ApiKeyPage => {
  const reportedPage = Array.isArray(data) ? undefined : data.page
  const reportedTotalPages = Array.isArray(data) ? undefined : data.pages
  if (
    reportedPage !== undefined &&
    (!Number.isSafeInteger(reportedPage) || reportedPage <= 0)
  )
    throw createSub2ApiKeyInventoryError(
      endpoint,
      SUB2API_KEY_INVENTORY_FAILURE_CODES.InvalidPagination,
    )
  if (
    reportedTotalPages !== undefined &&
    (!Number.isSafeInteger(reportedTotalPages) || reportedTotalPages <= 0)
  )
    throw createSub2ApiKeyInventoryError(
      endpoint,
      SUB2API_KEY_INVENTORY_FAILURE_CODES.InvalidPagination,
    )

  return {
    tokens: extractSub2ApiKeyItems(data).map((item) =>
      parseSub2ApiNativeKey(item, { defaultUserId, endpoint }),
    ),
    totalPages: Array.isArray(data)
      ? DEFAULT_KEYS_PAGE
      : Math.max(page, reportedTotalPages ?? page),
    ...(reportedPage === undefined ? {} : { reportedPage }),
  }
}

const createSub2ApiKeyInventoryError = (
  endpoint: string,
  upstreamCode: (typeof SUB2API_KEY_INVENTORY_FAILURE_CODES)[keyof typeof SUB2API_KEY_INVENTORY_FAILURE_CODES],
) =>
  new ApiError(
    t("messages:errors.api.invalidResponseFormat"),
    undefined,
    endpoint,
    API_ERROR_CODES.JSON_PARSE_ERROR,
    upstreamCode,
  )

const fetchAccountTokenPage = async (
  request: ApiServiceRequest,
  page: number,
  endpoint: string,
): Promise<Sub2ApiKeyPage> => {
  try {
    const { data, request: hydratedRequest } =
      await fetchSub2ApiDataWithRequest<Sub2ApiKeyListData>(request, endpoint, {
        method: "GET",
        cache: "no-store",
      })
    return parseSub2ApiKeyPage(
      data,
      endpoint,
      page,
      hydratedRequest.auth?.userId,
    )
  } catch (error) {
    logger.error("Failed to fetch Sub2API keys", {
      accountId: request.accountId,
      endpoint,
      error: getSafeErrorMessage(error),
    })
    throw error
  }
}

const createBrowserSessionReadRequest = async (
  request: ApiServiceRequest,
  originalError: unknown,
): Promise<ApiServiceRequest> => {
  if (
    !(originalError instanceof ApiError) ||
    originalError.upstreamCode !==
      SUB2API_PANEL_KEY_ERRORS.IndependentSessionRequired
  )
    throw originalError
  const expectedUserId = request.auth?.userId
  if (expectedUserId == null || String(expectedUserId).trim() === "")
    throw originalError

  const browserAuth = await recoverSub2ApiBrowserAuth({
    baseUrl: request.baseUrl,
    expectedUserId: String(expectedUserId),
    ...(request.protectionBypassExecution
      ? { protectionBypassExecution: request.protectionBypassExecution }
      : {}),
    ...(request.fetchContext ? { fetchContext: request.fetchContext } : {}),
    ...(request.tempWindowRequestSource
      ? { tempWindowRequestSource: request.tempWindowRequestSource }
      : {}),
  })
  if (!browserAuth) throw originalError

  if (
    browserAuth.source === ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB &&
    browserAuth.fetchContext?.kind !==
      API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB
  )
    throw originalError

  return {
    ...request,
    auth: {
      ...request.auth,
      accessToken: browserAuth.accessToken,
      userId: browserAuth.userId ?? expectedUserId,
      refreshToken: undefined,
      tokenExpiresAt: undefined,
    },
    ...(browserAuth.fetchContext
      ? {
          fetchContext: browserAuth.fetchContext,
          ...(browserAuth.fetchContext.kind ===
          API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB
            ? {
                currentTabFallback:
                  API_TRANSPORT_CURRENT_TAB_FALLBACK_MODES.Forbid,
              }
            : {}),
        }
      : {}),
    ...(browserAuth.source === ACCOUNT_BROWSER_SESSION_SOURCES.TEMP_WINDOW
      ? { forceTempWindow: true }
      : {}),
  }
}

const fetchBrowserSessionKeyData = async <T>(
  request: ApiServiceRequest,
  endpoint: string,
) => {
  const body = await fetchApi<unknown>(request, {
    endpoint,
    options: { method: "GET", cache: "no-store" },
    errorResponseDecoder: decodeSub2ApiResponseError,
  })
  return parseSub2ApiEnvelope<T>(body, endpoint)
}

/** Reuse a recovered session for subsequent pages of this inventory only. */
function createKeyPageReader(request: ApiServiceRequest) {
  let browserSession: ApiServiceRequest | undefined
  return async (page: number, endpoint: string): Promise<Sub2ApiKeyPage> => {
    if (!browserSession) {
      try {
        return await fetchAccountTokenPage(request, page, endpoint)
      } catch (error) {
        browserSession = await createBrowserSessionReadRequest(request, error)
      }
    }
    const data = await fetchBrowserSessionKeyData<Sub2ApiKeyListData>(
      browserSession,
      endpoint,
    )
    return parseSub2ApiKeyPage(
      data,
      endpoint,
      page,
      browserSession.auth?.userId,
    )
  }
}

/** Fetch the complete API-token inventory for all key-management consumers. */
export async function fetchSub2ApiKeys(
  request: ApiServiceRequest,
): Promise<Sub2ApiNativeKey[]> {
  const tokens: Sub2ApiNativeKey[] = []
  const seenTokenIds = new Set<number>()
  const readPage = createKeyPageReader(request)
  let page = DEFAULT_KEYS_PAGE

  // Upstream paginates this endpoint and caps page_size at 1000:
  // https://github.com/Wei-Shaw/sub2api/blob/main/backend/internal/pkg/response/response.go
  while (true) {
    const endpoint = createSub2ApiKeysEndpoint(page, FULL_KEYS_PAGE_SIZE)
    const result = await readPage(page, endpoint)
    if (result.totalPages > MAX_FULL_KEYS_PAGES) {
      throw createSub2ApiKeyInventoryError(
        endpoint,
        SUB2API_KEY_INVENTORY_FAILURE_CODES.PageLimitExceeded,
      )
    }
    if (result.reportedPage !== undefined && result.reportedPage !== page) {
      throw createSub2ApiKeyInventoryError(
        endpoint,
        SUB2API_KEY_INVENTORY_FAILURE_CODES.PageDidNotAdvance,
      )
    }
    for (const token of result.tokens) {
      if (seenTokenIds.has(token.id)) {
        throw createSub2ApiKeyInventoryError(
          endpoint,
          SUB2API_KEY_INVENTORY_FAILURE_CODES.DuplicateKey,
        )
      }
      seenTokenIds.add(token.id)
    }
    tokens.push(...result.tokens)

    if (page >= result.totalPages) {
      return tokens
    }

    page += 1
  }
}

/** Fetch a native key without flattening its group identity or quota units. */
export async function fetchSub2ApiKey(
  request: ApiServiceRequest,
  keyId: number,
): Promise<Sub2ApiNativeKey> {
  const endpoint = `${SUB2API_KEYS_ENDPOINT}/${keyId}`
  const { data, request: hydrated } =
    await fetchSub2ApiDataWithRequest<Sub2ApiKeyData>(request, endpoint, {
      method: "GET",
      cache: "no-store",
    }).catch(async (error: unknown) => {
      // Only the Model List fallback needs a second read to resolve a masked inventory key.
      const execution = request.protectionBypassExecution
      if (
        execution?.kind !== PROTECTION_BYPASS_EXECUTION_KINDS.Automatic ||
        execution.feature !== PROTECTION_BYPASS_FEATURES.ModelList
      )
        throw error
      const session = await createBrowserSessionReadRequest(request, error)
      return {
        data: await fetchBrowserSessionKeyData<Sub2ApiKeyData>(
          session,
          endpoint,
        ),
        request: session,
      }
    })
  const key = parseSub2ApiNativeKey(data, {
    defaultUserId: hydrated.auth?.userId,
    endpoint,
  })
  if (key.id !== keyId)
    throw createSub2ApiKeyInventoryError(
      endpoint,
      SUB2API_KEY_INVENTORY_FAILURE_CODES.DuplicateKey,
    )
  return key
}

/** Sub2API accepts native group_id, USD quota, and whole expiry days on create. */
export async function createSub2ApiKey(
  request: ApiServiceRequest,
  payload: Sub2ApiCreateKeyPayload,
): Promise<Sub2ApiNativeKey | undefined> {
  const { data, request: hydrated } = await fetchSub2ApiDataWithRequest<
    Sub2ApiKeyData | undefined
  >(
    request,
    SUB2API_KEYS_ENDPOINT,
    { method: "POST", body: JSON.stringify(payload) },
    { allowMissingData: true },
  )
  return data
    ? parseSub2ApiNativeKey(data, { defaultUserId: hydrated.auth?.userId })
    : undefined
}

/** Update only the native fields selected by the provider editor. */
export async function updateSub2ApiKey(
  request: ApiServiceRequest,
  keyId: number,
  payload: Partial<Sub2ApiUpdateKeyPayload>,
): Promise<void> {
  await fetchSub2ApiData(
    request,
    `${SUB2API_KEYS_ENDPOINT}/${keyId}`,
    { method: "PUT", body: JSON.stringify(payload) },
    { allowMissingData: true },
  )
}

/**
 * Delete an API token in Sub2API by its ID.
 */
export async function deleteApiToken(
  request: ApiServiceRequest,
  tokenId: number,
): Promise<boolean> {
  const endpoint = `${SUB2API_KEYS_ENDPOINT}/${tokenId}`

  try {
    await fetchSub2ApiData<void>(
      request,
      endpoint,
      {
        method: "DELETE",
      },
      { allowMissingData: true },
    )

    return true
  } catch (error) {
    logger.error("Failed to delete Sub2API key", {
      accountId: request.accountId,
      tokenId,
      endpoint,
      error: getSafeErrorMessage(error),
    })
    throw error
  }
}
