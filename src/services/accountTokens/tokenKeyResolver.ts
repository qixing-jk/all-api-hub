import {
  hasUsableApiTokenKey,
  normalizeApiTokenKeyValue,
} from "~/services/accountTokens/apiTokenKey"
import {
  projectTokenCreatedAt,
  type TokenCreationTime,
} from "~/services/accountTokens/tokenCreatedAt"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

type TokenKeyLike = { id: number; key: string } & TokenCreationTime
type TokenSecretKeyFetcher = (
  request: ApiServiceRequest,
  tokenId: number,
) => Promise<string>

type SharedTokenSecretResolution = {
  auth: Pick<ApiServiceRequest["auth"], "authType" | "accessToken" | "cookie">
  cookieAuthSessionCookie?: string
  executionScope: string
  controller: AbortController
  consumers: number
  promise: Promise<string>
  settled: boolean
}

const resolvedTokenKeyPromises = new Map<string, SharedTokenSecretResolution>()

/** Pending reads may share a request only under the same execution policy. Never serialize login data. */
export function getKeyReadExecutionScope(request: ApiServiceRequest): string {
  return JSON.stringify(
    request.protectionBypassExecution ?? request.directRequestReason,
  )
}

const sameLogin = (
  entry: SharedTokenSecretResolution,
  request: ApiServiceRequest,
) =>
  entry.auth.authType === request.auth?.authType &&
  entry.auth.accessToken === request.auth?.accessToken &&
  entry.auth.cookie === request.auth?.cookie &&
  entry.cookieAuthSessionCookie === request.cookieAuthSessionCookie

const createAbortError = () =>
  new DOMException("The operation was aborted", "AbortError")

const consumeSharedResolution = async (
  entry: SharedTokenSecretResolution,
  signal?: AbortSignal,
): Promise<string> => {
  if (signal?.aborted) throw signal.reason ?? createAbortError()
  entry.consumers += 1
  return new Promise<string>((resolve, reject) => {
    let released = false
    const release = () => {
      if (released) return
      released = true
      signal?.removeEventListener("abort", onAbort)
      entry.consumers -= 1
    }
    const onAbort = () => {
      release()
      const reason = signal?.reason ?? createAbortError()
      if (!entry.settled && entry.consumers === 0)
        entry.controller.abort(reason)
      reject(reason)
    }
    signal?.addEventListener("abort", onAbort, { once: true })
    entry.promise.then(
      (secret) => {
        release()
        resolve(secret)
      },
      (error: unknown) => {
        release()
        reject(error)
      },
    )
  })
}

const buildTokenResolutionScopeKey = (request: ApiServiceRequest) =>
  [
    request.baseUrl.trim(),
    request.accountId ?? "",
    request.auth?.userId ?? "",
  ].join("|")

const buildTokenResolutionCacheKey = (
  request: ApiServiceRequest,
  token: TokenKeyLike,
) =>
  [
    buildTokenResolutionScopeKey(request),
    token.id,
    projectTokenCreatedAt(token),
    normalizeApiTokenKeyValue(token.key ?? ""),
  ].join("|")

const deleteTokenResolutionScopeEntries = (
  request: ApiServiceRequest,
  retainedKeys?: ReadonlySet<string>,
) => {
  const scopePrefix = `${buildTokenResolutionScopeKey(request)}|`

  for (const [cacheKey, entry] of resolvedTokenKeyPromises) {
    if (!cacheKey.startsWith(scopePrefix)) continue
    if (retainedKeys?.has(cacheKey) && sameLogin(entry, request)) continue
    resolvedTokenKeyPromises.delete(cacheKey)
  }
}

/**
 * Resolves a usable token secret key while preserving pass-through behavior for
 * legacy backends that still return full keys in inventory APIs.
 */
export async function resolveApiTokenKeyWithFetcher(
  request: ApiServiceRequest,
  token: TokenKeyLike,
  fetchTokenSecretKey: TokenSecretKeyFetcher,
): Promise<string> {
  const normalizedInventoryKey = normalizeApiTokenKeyValue(token.key ?? "")
  if (!normalizedInventoryKey || hasUsableApiTokenKey(normalizedInventoryKey)) {
    return normalizedInventoryKey
  }

  if (!Number.isFinite(token.id)) {
    throw new Error("token_secret_key_unresolvable")
  }
  if (request.abortSignal?.aborted)
    throw request.abortSignal.reason ?? createAbortError()

  const cacheKey = buildTokenResolutionCacheKey(request, token)
  const cached = resolvedTokenKeyPromises.get(cacheKey)
  const executionScope = getKeyReadExecutionScope(request)
  if (
    cached &&
    sameLogin(cached, request) &&
    !cached.controller.signal.aborted &&
    (cached.settled || cached.executionScope === executionScope)
  )
    return consumeSharedResolution(cached, request.abortSignal)

  const controller = new AbortController()
  const entry: SharedTokenSecretResolution = {
    auth: {
      authType: request.auth?.authType,
      accessToken: request.auth?.accessToken,
      cookie: request.auth?.cookie,
    },
    cookieAuthSessionCookie: request.cookieAuthSessionCookie,
    executionScope,
    controller,
    consumers: 0,
    promise: Promise.resolve(""),
    settled: false,
  }
  const evict = () => {
    if (resolvedTokenKeyPromises.get(cacheKey) === entry)
      resolvedTokenKeyPromises.delete(cacheKey)
  }
  entry.promise = Promise.resolve()
    .then(() =>
      fetchTokenSecretKey(
        { ...request, abortSignal: controller.signal },
        token.id,
      ),
    )
    .then(
      (secret) => {
        entry.settled = true
        if (controller.signal.aborted || !hasUsableApiTokenKey(secret)) evict()
        return secret
      },
      (error: unknown) => {
        entry.settled = true
        evict()
        throw error
      },
    )

  resolvedTokenKeyPromises.set(cacheKey, entry)
  return consumeSharedResolution(entry, request.abortSignal)
}

/**
 * Clears every resolved-key cache entry for the current account scope.
 */
export function invalidateResolvedApiTokenKeyCache(request: ApiServiceRequest) {
  deleteTokenResolutionScopeEntries(request)
}

/**
 * Keep only secrets for the current login and unchanged tokens in this inventory.
 */
export function syncResolvedApiTokenKeyCache(
  request: ApiServiceRequest,
  tokens: readonly TokenKeyLike[],
) {
  const validEntries = new Set(
    tokens
      .filter((token) => Number.isFinite(token.id))
      .map((token) => buildTokenResolutionCacheKey(request, token)),
  )

  deleteTokenResolutionScopeEntries(request, validEntries)
}
