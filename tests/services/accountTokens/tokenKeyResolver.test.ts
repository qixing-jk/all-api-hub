import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  formatOptionalSkPrefixSiteTokenAuthKey,
  formatOptionalSkPrefixSiteTokenComparableKey,
  formatOptionalSkPrefixTokenComparableKey,
  hasOptionalSkPrefixSiteTokenSemantics,
  normalizeApiTokenKeyValue,
} from "~/services/accountTokens/apiTokenKey"
import {
  invalidateResolvedApiTokenKeyCache,
  resolveApiTokenKeyWithFetcher,
  syncResolvedApiTokenKeyCache,
} from "~/services/accountTokens/tokenKeyResolver"
import {
  fetchTokenSecretKeyById,
  resolveApiTokenKey,
} from "~/services/apiService/newApiFamily/default/tokenKeyResolver"
import {
  API_DIRECT_REQUEST_REASONS,
  API_OPERATION_SEMANTICS,
} from "~/services/apiTransport/type"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  modelListExecution,
  userCommandExecution,
} from "~~/tests/services/protectionBypass/fixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"

const { mockedFetchApiData } = vi.hoisted(() => ({
  mockedFetchApiData: vi.fn(),
}))

vi.mock("~/services/apiService/newApiFamily/request", () => ({
  newApiFamilyRequests: {
    data: mockedFetchApiData,
  },
}))

function tokenRequest(accountId: string) {
  return {
    directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    baseUrl: "https://example.com",
    accountId,
    auth: {
      authType: AuthTypeEnum.AccessToken,
      userId: "1",
      accessToken: "token",
    },
  }
}

describe("token key resolver", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedFetchApiData.mockReset()
  })

  it("normalizeApiTokenKeyValue trims whitespace without adding sk- prefixes", () => {
    expect(normalizeApiTokenKeyValue("  plain-key  ")).toBe("plain-key")
    expect(normalizeApiTokenKeyValue("sk-already")).toBe("sk-already")
  })

  it("formats auth/display keys for optional sk-prefix compatible site types only", () => {
    expect(hasOptionalSkPrefixSiteTokenSemantics(SITE_TYPES.NEW_API)).toBe(true)
    expect(hasOptionalSkPrefixSiteTokenSemantics(SITE_TYPES.MODELFLARE)).toBe(
      true,
    )
    expect(hasOptionalSkPrefixSiteTokenSemantics(SITE_TYPES.VELOERA)).toBe(true)
    expect(hasOptionalSkPrefixSiteTokenSemantics(SITE_TYPES.ONE_HUB)).toBe(true)
    expect(hasOptionalSkPrefixSiteTokenSemantics(SITE_TYPES.DONE_HUB)).toBe(
      true,
    )
    expect(hasOptionalSkPrefixSiteTokenSemantics(SITE_TYPES.ANYROUTER)).toBe(
      true,
    )
    expect(hasOptionalSkPrefixSiteTokenSemantics(SITE_TYPES.SUB2API)).toBe(
      false,
    )
    expect(hasOptionalSkPrefixSiteTokenSemantics(SITE_TYPES.AIHUBMIX)).toBe(
      false,
    )

    expect(
      formatOptionalSkPrefixSiteTokenAuthKey(" plain-key ", SITE_TYPES.VELOERA),
    ).toBe("sk-plain-key")
    expect(
      formatOptionalSkPrefixSiteTokenAuthKey("sk-already", SITE_TYPES.DONE_HUB),
    ).toBe("sk-already")
    expect(
      formatOptionalSkPrefixSiteTokenAuthKey("plain-key", SITE_TYPES.SUB2API),
    ).toBe("plain-key")
    expect(
      formatOptionalSkPrefixSiteTokenAuthKey("   ", SITE_TYPES.NEW_API),
    ).toBe("")
  })

  it("formats comparable keys for optional sk-prefix semantics", () => {
    expect(formatOptionalSkPrefixTokenComparableKey(" sk-abc ")).toBe("abc")
    expect(
      formatOptionalSkPrefixSiteTokenComparableKey(
        "sk-abc",
        SITE_TYPES.NEW_API,
      ),
    ).toBe("abc")
    expect(
      formatOptionalSkPrefixSiteTokenComparableKey(
        "sk-abc",
        SITE_TYPES.SUB2API,
      ),
    ).toBe("sk-abc")
  })

  it("resolveApiTokenKey fetches the explicit secret when inventory key is masked", async () => {
    mockedFetchApiData.mockResolvedValueOnce({ key: "resolved-secret" })

    const request = tokenRequest("account-1")

    const result = await resolveApiTokenKey(request, {
      id: 7,
      key: "sk-abcd************wxyz",
    })

    expect(mockedFetchApiData).toHaveBeenCalledWith(
      expect.objectContaining(request),
      {
        endpoint: "/api/token/7/key",
        operationSemantics: API_OPERATION_SEMANTICS.Read,
        options: {
          method: "POST",
        },
      },
    )
    expect(result).toBe("resolved-secret")
  })

  it("resolveApiTokenKey passes through legacy full keys without an extra fetch", async () => {
    const request = tokenRequest("account-2")

    const result = await resolveApiTokenKey(request, {
      id: 8,
      key: "sk-direct-secret",
    })

    expect(mockedFetchApiData).not.toHaveBeenCalled()
    expect(result).toBe("sk-direct-secret")
  })

  it("resolveApiTokenKey deduplicates concurrent masked-key fetches", async () => {
    mockedFetchApiData.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ key: "deduped-secret" }), 0)
        }),
    )

    const request = tokenRequest("account-3")

    const maskedToken = {
      id: 9,
      key: "sk-zzzz************yyyy",
    }

    const [first, second] = await Promise.all([
      resolveApiTokenKey(request, maskedToken),
      resolveApiTokenKey(request, maskedToken),
    ])

    expect(mockedFetchApiData).toHaveBeenCalledTimes(1)
    expect(first).toBe("deduped-secret")
    expect(second).toBe("deduped-secret")
  })

  it("keeps a pending automatic refusal separate from a manual token read", async () => {
    const { baseUrl, accountId, auth } = tokenRequest("execution")
    const request = { baseUrl, accountId, auth }
    const token = { id: 94, key: "sk-abc***123" }
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce("manual-result")
    const automatic = resolveApiTokenKeyWithFetcher(
      { ...request, protectionBypassExecution: modelListExecution },
      token,
      load,
    )
    const manual = resolveApiTokenKeyWithFetcher(
      {
        ...request,
        protectionBypassExecution: userCommandExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManageApiKeys,
        ),
      },
      token,
      load,
    )
    await expect(automatic).rejects.toThrow("unavailable")
    await expect(manual).resolves.toBe("manual-result")
    expect(load).toHaveBeenCalledTimes(2)
  })

  it("shares interleaved reads within each policy and retains success after another policy fails", async () => {
    const { baseUrl, accountId, auth } = tokenRequest("interleaved")
    const automatic = {
      baseUrl,
      accountId,
      auth,
      protectionBypassExecution: modelListExecution,
    }
    const manual = {
      ...automatic,
      protectionBypassExecution: userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManageApiKeys,
      ),
    }
    const token = { id: 95, key: "sk-abc***123" }
    const other = createDeferred<string>()
    const load = vi
      .fn()
      .mockResolvedValueOnce("first-result")
      .mockReturnValueOnce(other.promise)
      .mockResolvedValue("duplicate")
    const first = resolveApiTokenKeyWithFetcher(automatic, token, load)
    const second = resolveApiTokenKeyWithFetcher(manual, token, load)
    const third = resolveApiTokenKeyWithFetcher(automatic, token, load)
    const fourth = resolveApiTokenKeyWithFetcher(manual, token, load)
    await expect(first).resolves.toBe("first-result")
    other.reject(new Error("unavailable"))
    await Promise.all([
      expect(second).rejects.toThrow("unavailable"),
      expect(fourth).rejects.toThrow("unavailable"),
    ])
    expect(load).toHaveBeenCalledTimes(2)
    await expect(third).resolves.toBe("first-result")
    await expect(
      resolveApiTokenKeyWithFetcher(manual, token, load),
    ).resolves.toBe("first-result")
    expect(load).toHaveBeenCalledTimes(2)
  })

  it("keeps a shared reveal alive when one consumer cancels", async () => {
    const {
      promise,
      resolve: finish,
      reject,
    } = createDeferred<{ key: string }>()
    let fetchSignal: AbortSignal | undefined
    mockedFetchApiData.mockImplementationOnce(
      (request: { abortSignal?: AbortSignal }) => {
        fetchSignal = request.abortSignal
        request.abortSignal?.addEventListener("abort", () =>
          reject(request.abortSignal?.reason),
        )
        return promise
      },
    )
    const request = tokenRequest("account-shared-cancel")
    const token = { id: 90, key: "sk-shared************mask" }
    const searchController = new AbortController()
    const searchRead = resolveApiTokenKey(
      { ...request, abortSignal: searchController.signal },
      token,
    )
    await vi.waitFor(() => expect(fetchSignal).toBeDefined())
    const saveRead = resolveApiTokenKey(request, token)

    searchController.abort()
    await expect(searchRead).rejects.toMatchObject({ name: "AbortError" })
    expect(fetchSignal?.aborted).toBe(false)

    finish({ key: "shared-secret" })
    await expect(saveRead).resolves.toBe("shared-secret")
    expect(mockedFetchApiData).toHaveBeenCalledTimes(1)
  })

  it.each([null, new DOMException("Cancelled", "AbortError")])(
    "rejects an already cancelled read before fetching (%s)",
    async (reason) => {
      const request = tokenRequest("cancelled")
      const token = { id: 42, key: "Demo***123" }
      const controller = new AbortController()
      const load = vi.fn()
      controller.abort(reason)
      await expect(
        resolveApiTokenKeyWithFetcher(
          { ...request, abortSignal: controller.signal },
          token,
          load,
        ),
      ).rejects.toMatchObject({ name: "AbortError" })
      expect(load).not.toHaveBeenCalled()
    },
  )

  it("does not deliver a previous login's secret to pending callers", async () => {
    const request = tokenRequest("pending-login")
    const token = { id: 42, key: "Demo***123" }
    const stale = createDeferred<string>()
    const pending = resolveApiTokenKeyWithFetcher(
      request,
      token,
      () => stale.promise,
    )
    const updated = {
      ...request,
      auth: { ...request.auth, accessToken: "changed" },
    }
    await resolveApiTokenKeyWithFetcher(updated, token, async () => "current")
    stale.resolve("previous")
    await expect(pending).rejects.toMatchObject({ name: "AbortError" })
  })

  it("does not evict a refreshed login's result when the previous read fails late", async () => {
    const token = { id: 42, key: "Demo***123" }
    const request = tokenRequest("late-failure")
    const updated = {
      ...request,
      auth: { ...request.auth, accessToken: "changed" },
    }
    const stale = createDeferred<string>()
    const load = vi
      .fn()
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce("replacement")
    const pending = resolveApiTokenKeyWithFetcher(request, token, load)
    await expect(
      resolveApiTokenKeyWithFetcher(updated, token, load),
    ).resolves.toBe("replacement")
    stale.reject(new Error("previous login"))
    await expect(pending).rejects.toThrow("previous login")
    syncResolvedApiTokenKeyCache(updated, [token])
    await expect(
      resolveApiTokenKeyWithFetcher(updated, token, load),
    ).resolves.toBe("replacement")
    expect(load).toHaveBeenCalledTimes(2)
  })

  it.each([null, new DOMException("Cancelled", "AbortError")])(
    "aborts an exclusive reveal when its only consumer cancels (%s)",
    async (reason) => {
      let fetchSignal: AbortSignal | undefined
      mockedFetchApiData.mockImplementationOnce(
        (request: { abortSignal?: AbortSignal }) => {
          fetchSignal = request.abortSignal
          return new Promise((_resolve, reject) => {
            request.abortSignal?.addEventListener("abort", () =>
              reject(request.abortSignal?.reason),
            )
          })
        },
      )
      const controller = new AbortController()
      const pending = resolveApiTokenKey(
        {
          baseUrl: "https://example.com",
          accountId: "account-exclusive-cancel",
          directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
          abortSignal: controller.signal,
          auth: { authType: AuthTypeEnum.AccessToken, accessToken: "token" },
        },
        { id: 91, key: "sk-exclusive************mask" },
      )
      await vi.waitFor(() => expect(fetchSignal).toBeDefined())

      controller.abort(reason)

      await expect(pending).rejects.toMatchObject({ name: "AbortError" })
      expect(fetchSignal?.aborted).toBe(true)
    },
  )

  it("resolveApiTokenKeyWithFetcher reuses the shared dedupe/cache path for custom site fetchers", async () => {
    const fetchSecretKey = vi.fn().mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve("custom-secret"), 0)
        }),
    )

    const request = tokenRequest("account-custom-fetcher")

    const maskedToken = {
      id: 71,
      key: "sk-mask************site",
    }

    const [first, second] = await Promise.all([
      resolveApiTokenKeyWithFetcher(request, maskedToken, fetchSecretKey),
      resolveApiTokenKeyWithFetcher(request, maskedToken, fetchSecretKey),
    ])

    expect(fetchSecretKey).toHaveBeenCalledTimes(1)
    expect(fetchSecretKey).toHaveBeenCalledWith(
      expect.objectContaining(request),
      71,
    )
    expect(first).toBe("custom-secret")
    expect(second).toBe("custom-secret")
  })

  it("resolveApiTokenKey returns an empty normalized key without fetching", async () => {
    const request = tokenRequest("account-empty")

    const result = await resolveApiTokenKey(request, {
      id: 10,
      key: "   ",
    })

    expect(result).toBe("")
    expect(mockedFetchApiData).not.toHaveBeenCalled()
  })

  it("resolveApiTokenKey normalizes non-masked inventory keys without fetching", async () => {
    const request = tokenRequest("account-plain")

    const result = await resolveApiTokenKey(request, {
      id: 11,
      key: "plain-secret",
    })

    expect(result).toBe("plain-secret")
    expect(mockedFetchApiData).not.toHaveBeenCalled()
  })

  it("resolveApiTokenKey rejects masked keys that cannot be resolved by id", async () => {
    const request = tokenRequest("account-unresolvable")

    await expect(
      resolveApiTokenKey(request, {
        id: Number.NaN,
        key: "sk-abc************xyz",
      }),
    ).rejects.toThrow("token_secret_key_unresolvable")

    expect(mockedFetchApiData).not.toHaveBeenCalled()
  })

  it("fetchTokenSecretKeyById rejects when the secret endpoint returns a blank key", async () => {
    mockedFetchApiData.mockResolvedValueOnce({ key: "   " })

    const request = tokenRequest("account-missing-secret")

    await expect(fetchTokenSecretKeyById(request, 12)).rejects.toThrow(
      "token_secret_key_missing",
    )
  })

  it("fetchTokenSecretKeyById rejects when the secret endpoint omits the key field", async () => {
    mockedFetchApiData.mockResolvedValueOnce({})

    const request = tokenRequest("account-missing-key-field")

    await expect(fetchTokenSecretKeyById(request, 16)).rejects.toThrow(
      "token_secret_key_missing",
    )
  })

  it("drops a reused token ID when its creation time changes behind the same mask", async () => {
    const request = {
      baseUrl: "https://example.com",
      accountId: "account-recreated",
      auth: {
        authType: AuthTypeEnum.AccessToken,
        userId: "1",
        accessToken: "a",
      },
      directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
    }
    const token = { id: 123, key: "Demo****321", created_time: 1700000000 }
    const replacement = { ...token, created_time: 1700000001 }
    const load = vi
      .fn()
      .mockResolvedValueOnce("first")
      .mockResolvedValueOnce("second")
    await resolveApiTokenKeyWithFetcher(request, token, load)
    syncResolvedApiTokenKeyCache(request, [replacement])
    await expect(
      resolveApiTokenKeyWithFetcher(request, replacement, load),
    ).resolves.toBe("second")
  })

  it("does not reuse a masked token's plaintext after a login change", async () => {
    const token = { id: 123, key: "Demo****321" }
    const request = {
      baseUrl: "https://example.com",
      accountId: "account-login-change",
      auth: {
        authType: AuthTypeEnum.AccessToken,
        userId: "1",
        accessToken: "a",
      },
      directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
    }
    const load = vi
      .fn()
      .mockResolvedValueOnce("first")
      .mockResolvedValueOnce("second")
      .mockResolvedValueOnce("third")
    await resolveApiTokenKeyWithFetcher(request, token, load)
    const updated = { ...request, auth: { ...request.auth, accessToken: "b" } }
    await expect(
      resolveApiTokenKeyWithFetcher(updated, token, load),
    ).resolves.toBe("second")
    syncResolvedApiTokenKeyCache(request, [token])
    await expect(
      resolveApiTokenKeyWithFetcher(updated, token, load),
    ).resolves.toBe("third")
  })

  it("invalidateResolvedApiTokenKeyCache clears cached entries for the current scope", async () => {
    mockedFetchApiData
      .mockResolvedValueOnce({ key: "first-secret" })
      .mockResolvedValueOnce({ key: "second-secret" })

    const request = tokenRequest("account-invalidate")
    const token = {
      id: 13,
      key: "sk-mask************key",
    }

    await expect(resolveApiTokenKey(request, token)).resolves.toBe(
      "first-secret",
    )

    invalidateResolvedApiTokenKeyCache(request)

    await expect(resolveApiTokenKey(request, token)).resolves.toBe(
      "second-secret",
    )
    expect(mockedFetchApiData).toHaveBeenCalledTimes(2)
  })

  it("syncResolvedApiTokenKeyCache drops stale cached entries when inventory changes", async () => {
    mockedFetchApiData
      .mockResolvedValueOnce({ key: "first-secret" })
      .mockResolvedValueOnce({ key: "refetched-secret" })

    const request = tokenRequest("account-sync")
    const token = {
      id: 14,
      key: "sk-old************mask",
    }

    await expect(resolveApiTokenKey(request, token)).resolves.toBe(
      "first-secret",
    )

    syncResolvedApiTokenKeyCache(request, [
      {
        id: 14,
        key: "sk-new************mask",
      },
    ])

    await expect(resolveApiTokenKey(request, token)).resolves.toBe(
      "refetched-secret",
    )
    expect(mockedFetchApiData).toHaveBeenCalledTimes(2)
  })

  it("invalidateResolvedApiTokenKeyCache only clears entries inside the matching scope", async () => {
    mockedFetchApiData
      .mockResolvedValueOnce({ key: "scoped-secret" })
      .mockResolvedValueOnce({ key: "other-secret" })
      .mockResolvedValueOnce({ key: "refetched-scoped-secret" })

    const scopedRequest = {
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      baseUrl: "https://example.com",
      accountId: "account-scope-a",
      auth: {
        authType: AuthTypeEnum.AccessToken,
        accessToken: "token-a",
      },
    }
    const otherRequest = {
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      baseUrl: "https://example.com",
      accountId: "account-scope-b",
      auth: {
        authType: AuthTypeEnum.AccessToken,
        userId: "2",
        accessToken: "token-b",
      },
    }
    const scopedToken = {
      id: 17,
      key: "sk-scope************one",
    }
    const otherToken = {
      id: 18,
      key: "sk-scope************two",
    }

    await expect(resolveApiTokenKey(scopedRequest, scopedToken)).resolves.toBe(
      "scoped-secret",
    )
    await expect(resolveApiTokenKey(otherRequest, otherToken)).resolves.toBe(
      "other-secret",
    )

    invalidateResolvedApiTokenKeyCache(scopedRequest)

    await expect(resolveApiTokenKey(scopedRequest, scopedToken)).resolves.toBe(
      "refetched-scoped-secret",
    )
    await expect(resolveApiTokenKey(otherRequest, otherToken)).resolves.toBe(
      "other-secret",
    )

    expect(mockedFetchApiData).toHaveBeenCalledTimes(3)
  })

  it("syncResolvedApiTokenKeyCache evicts masked-key cache entries when inventory no longer includes the key", async () => {
    mockedFetchApiData
      .mockResolvedValueOnce({ key: "stable-secret" })
      .mockResolvedValueOnce({ key: "refetched-secret" })

    const request = {
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      baseUrl: "https://example.com",
      accountId: "account-stable-sync",
      auth: {
        authType: AuthTypeEnum.AccessToken,
        accessToken: "token",
      },
    }
    const token = {
      id: 19,
      key: "sk-stable************mask",
    }

    await expect(resolveApiTokenKey(request, token)).resolves.toBe(
      "stable-secret",
    )

    // Simulate a malformed wire response with an omitted key.
    const missingKey = { id: token.id, key: undefined as unknown as string }
    syncResolvedApiTokenKeyCache(request, [missingKey])

    await expect(resolveApiTokenKey(request, missingKey)).resolves.toBe("")

    await expect(resolveApiTokenKey(request, token)).resolves.toBe(
      "refetched-secret",
    )

    expect(mockedFetchApiData).toHaveBeenCalledTimes(2)
  })

  it("retries a successful reveal that still returned a mask", async () => {
    const request = {
      baseUrl: "https://example.com",
      accountId: "account-still-masked",
      auth: { authType: AuthTypeEnum.AccessToken, accessToken: "token" },
      directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
    }
    const token = { id: 16, key: "Demo****321" }
    mockedFetchApiData
      .mockResolvedValueOnce({ key: token.key })
      .mockResolvedValueOnce({ key: "DemoPlain321" })
    await expect(resolveApiTokenKey(request, token)).resolves.toBe(token.key)
    await expect(resolveApiTokenKey(request, token)).resolves.toBe(
      "DemoPlain321",
    )
  })

  it("clears rejected masked-key fetches from cache so later retries can refetch", async () => {
    mockedFetchApiData
      .mockRejectedValueOnce(new Error("temporary failure"))
      .mockResolvedValueOnce({ key: "retry-secret" })

    const request = tokenRequest("account-retry")
    const token = {
      id: 15,
      key: "sk-retry************mask",
    }

    await expect(resolveApiTokenKey(request, token)).rejects.toThrow(
      "temporary failure",
    )
    await expect(resolveApiTokenKey(request, token)).resolves.toBe(
      "retry-secret",
    )

    expect(mockedFetchApiData).toHaveBeenCalledTimes(2)
  })
})
