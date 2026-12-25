import { act, renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { useManagedSiteKeyStatuses } from "~/features/KeyManagement/managedSite/useManagedSiteKeyStatuses"
import { KEY_RESOURCE_CARD_STATUSES } from "~/features/KeyManagement/presentation/keyResourceCard"
import {
  buildAccountKeyResourceRuntimeKey,
  buildServiceCredentialRuntimeKey,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { MANAGED_SITE_TOKEN_CHANNEL_STATUSES as statuses } from "~/services/managedSites/matching/tokenChannelStatus"
import { buildUserPreferences } from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { matchingResourceRef } from "~~/tests/test-utils/managedResourceMatching"
import { createAccount } from "~~/tests/utils/keyManagementFactories"

const { check, resolveSecret, verifyKey, analytics, complete } = vi.hoisted(
  () => ({
    check: vi.fn(),
    resolveSecret: vi.fn(),
    verifyKey: vi.fn(),
    analytics: vi.fn(),
    complete: vi.fn(),
  }),
)
let preferences = buildUserPreferences({
  newApi: {
    baseUrl: "https://managed.example",
    adminToken: "admin",
    userId: "1",
  },
})
let supported = true
vi.mock("~/contexts/UserPreferencesContext", () => ({
  useUserPreferencesContext: () => ({
    preferences,
    managedSiteType: SITE_TYPES.NEW_API,
  }),
}))
vi.mock("~/services/managedSites/utils/managedSite", () => ({
  supportsManagedSiteBaseUrlChannelLookup: () => supported,
}))
vi.mock(
  "~/services/managedSites/matching/tokenChannelStatus",
  async (original) => ({
    ...(await original<
      typeof import("~/services/managedSites/matching/tokenChannelStatus")
    >()),
    getManagedSiteTokenChannelStatus: check,
    resolveManagedSiteTokenChannelStatusWithVerifiedKey: verifyKey,
  }),
)
vi.mock("~/services/accounts/utils/apiServiceRequest", async (original) => ({
  ...(await original<
    typeof import("~/services/accounts/utils/apiServiceRequest")
  >()),
  resolveDisplayAccountRuntimeKeySecret: resolveSecret,
}))
vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: analytics,
}))

/** Hold a provider response until the test changes its owning source. */
function deferred<T = any>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

const account = createAccount({
  id: "account-example",
  siteType: SITE_TYPES.NEW_API,
})
const key = (id = "opaque-key"): AccountRuntimeKey =>
  buildAccountKeyResourceRuntimeKey(account, {
    ref: {
      accountId: account.id,
      siteType: account.siteType,
      scopeKey: "account",
      resourceId: id,
    },
    label: id,
    secret: "",
  })
const renderStatuses = (keys: AccountRuntimeKey[]) =>
  renderHook(({ keys }) => useManagedSiteKeyStatuses(keys), {
    initialProps: { keys },
  })

describe("managed-site status for runtime keys", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    check.mockReset().mockResolvedValue({ status: statuses.NOT_ADDED })
    resolveSecret.mockReset().mockImplementation(async (_account, value) => ({
      ...value,
      secret: "resolved-secret",
    }))
    verifyKey.mockReset().mockReturnValue({ status: statuses.ADDED })
    analytics.mockReturnValue({ complete })
    preferences = buildUserPreferences({
      newApi: {
        baseUrl: "https://managed.example",
        adminToken: "admin",
        userId: "1",
      },
    })
    supported = true
  })

  it("checks native and singleton sources, caches results and keeps channel plaintext out of state", async () => {
    const native = key()
    const service = buildServiceCredentialRuntimeKey(account, {
      kind: "singleton_service_key",
      service: "codex",
      label: "Codex",
      key: "service-secret",
      isAuthenticated: true,
    })
    check.mockResolvedValue({
      status: statuses.NOT_ADDED,
      resolvedChannelKeysByResourceKey: { channel: "private-channel-secret" },
    })
    const view = renderStatuses([native, service])
    await waitFor(() =>
      expect(
        Object.values(view.result.current.states).every(
          (value) => !value.isChecking,
        ),
      ).toBe(true),
    )
    expect(check).toHaveBeenCalledTimes(2)
    expect(check.mock.calls.map(([input]) => input.runtimeKey)).toEqual([
      native,
      service,
    ])
    // Both keys belong to one scan, so they share its channel search cache.
    expect(atIndex(check.mock.calls, 0)[0].operationContext).toBe(
      atIndex(check.mock.calls, 1)[0].operationContext,
    )
    expect(JSON.stringify(view.result.current.states)).not.toContain(
      "private-channel-secret",
    )
    view.rerender({ keys: [native, service] })
    expect(check).toHaveBeenCalledTimes(2)
    expect(analytics).not.toHaveBeenCalled()
  })

  it("keeps unchanged in-flight requests when another account finishes loading", async () => {
    const pending = deferred()
    check.mockReturnValueOnce(pending.promise)
    const first = key("first")
    const second = key("second")
    const view = renderStatuses([first])
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1))
    const signal = atIndex(check.mock.calls, 0)[0].signal as AbortSignal
    view.rerender({ keys: [first, second] })
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2))
    expect(signal.aborted).toBe(false)
    // A later scan must not reuse searches that could predate its own edits.
    expect(atIndex(check.mock.calls, 1)[0].operationContext).not.toBe(
      atIndex(check.mock.calls, 0)[0].operationContext,
    )
    await act(async () => pending.resolve({ status: statuses.ADDED }))
    expect(atIndex(view.result.current.states, first.id).result?.status).toBe(
      statuses.ADDED,
    )
  })

  it("gives a manual refresh its own channel search cache", async () => {
    const first = key("first")
    const view = renderStatuses([first])
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1))
    const scanContext = atIndex(check.mock.calls, 0)[0].operationContext

    await act(async () => {
      await view.result.current.refresh()
    })

    expect(check).toHaveBeenCalledTimes(2)
    expect(atIndex(check.mock.calls, 1)[0].operationContext).not.toBe(
      scanContext,
    )
  })

  it.each([
    { keyMask: { prefix: "updated", suffix: "456" } },
    { createdAt: 1234 },
    { providerSecretAvailable: false as const },
  ])(
    "rechecks a masked source when its inventory evidence changes (%o)",
    async (change) => {
      const before = {
        ...key(),
        keyMask: { prefix: "original", suffix: "123" },
      }
      check.mockResolvedValueOnce({ status: statuses.ADDED })
      const view = renderStatuses([before])
      await waitFor(() =>
        expect(view.result.current.states[before.id]?.result?.status).toBe(
          statuses.ADDED,
        ),
      )
      view.rerender({ keys: [{ ...before, ...change }] })
      await waitFor(() =>
        expect(view.result.current.states[before.id]?.result?.status).toBe(
          statuses.NOT_ADDED,
        ),
      )
      expect(check).toHaveBeenCalledTimes(2)
    },
  )

  it.each(["credentials", "endpoint", "models"])(
    "invalidates the same identity when its %s change",
    async (change) => {
      const pending = deferred()
      check.mockReturnValueOnce(pending.promise)
      const before = key()
      const view = renderStatuses([before])
      await waitFor(() => expect(check).toHaveBeenCalledTimes(1))
      const signal = atIndex(check.mock.calls, 0)[0].signal as AbortSignal
      const after = {
        ...before,
        ...(change === "models"
          ? {
              modelAccess: {
                groups: ["new"],
                allowedModelIds: null,
                suggestedModelIds: [],
              },
            }
          : {
              account: {
                ...before.account,
                ...(change === "credentials"
                  ? { token: "new-account-auth" }
                  : { baseUrl: "https://changed.example" }),
              },
            }),
      }
      view.rerender({ keys: [after] })
      await waitFor(() => expect(check).toHaveBeenCalledTimes(2))
      expect(signal.aborted).toBe(true)
      await act(async () => pending.resolve({ status: statuses.ADDED }))
      expect(
        atIndex(view.result.current.states, before.id).result?.status,
      ).toBe(statuses.NOT_ADDED)
    },
  )

  it("invalidates private evidence on target configuration changes and ignores stale results", async () => {
    const pending = deferred()
    check.mockReturnValueOnce(pending.promise)
    const source = key()
    const view = renderStatuses([source])
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1))
    const signal = atIndex(check.mock.calls, 0)[0].signal as AbortSignal
    preferences = {
      ...preferences,
      newApi: { ...preferences.newApi, adminToken: "rotated-admin" },
    }
    view.rerender({ keys: [source] })
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2))
    expect(signal.aborted).toBe(true)
    await act(async () =>
      pending.resolve({
        status: statuses.ADDED,
        resolvedChannelKeysByResourceKey: { channel: "stale-secret" },
      }),
    )
    expect(atIndex(view.result.current.states, source.id).result?.status).toBe(
      statuses.NOT_ADDED,
    )
    await act(async () => view.result.current.refreshKey(source))
    expect(
      check.mock.lastCall?.[0].resolvedChannelKeysByResourceKey,
    ).toBeUndefined()
  })

  it("preserves the replacement check when an older import completes", async () => {
    const original = key()
    const view = renderStatuses([original])
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1))
    view.rerender({ keys: [] })
    const pending = deferred()
    check.mockReturnValueOnce(pending.promise)
    view.rerender({
      keys: [{ ...original, baseUrl: "https://replacement.test" }],
    })
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2))
    const signal = check.mock.lastCall![0].signal
    await act(async () => view.result.current.refreshKey(original))
    expect(signal.aborted).toBe(false)
    expect(check).toHaveBeenCalledTimes(2)
    await act(async () => pending.resolve({ status: statuses.NOT_ADDED }))
  })

  it("forces only the requested key and discards its superseded result", async () => {
    const firstResponse = deferred()
    const otherResponse = deferred()
    check
      .mockReturnValueOnce(firstResponse.promise)
      .mockReturnValueOnce(otherResponse.promise)
    const first = key("first")
    const other = key("other")
    const view = renderStatuses([first, other])
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2))
    const firstSignal = atIndex(check.mock.calls, 0)[0].signal as AbortSignal
    const otherSignal = atIndex(check.mock.calls, 1)[0].signal as AbortSignal
    await act(async () =>
      view.result.current.refreshKey(first, {
        resolvedChannelKeysByResourceKey: { channel: "verified-key" },
      }),
    )
    expect(firstSignal.aborted).toBe(true)
    expect(otherSignal.aborted).toBe(false)
    expect(check.mock.lastCall?.[0].resolvedChannelKeysByResourceKey).toEqual({
      channel: "verified-key",
    })
    await act(async () => {
      firstResponse.resolve({ status: statuses.ADDED })
      otherResponse.resolve({ status: statuses.ADDED })
    })
    expect(atIndex(view.result.current.states, first.id).result?.status).toBe(
      statuses.NOT_ADDED,
    )
    expect(atIndex(view.result.current.states, other.id).result?.status).toBe(
      statuses.ADDED,
    )
  })

  it("removes disappeared keys and does not reuse their evidence on return", async () => {
    const source = key()
    check.mockResolvedValueOnce({
      status: statuses.ADDED,
      resolvedChannelKeysByResourceKey: { channel: "old" },
    })
    const view = renderStatuses([source])
    await waitFor(() =>
      expect(view.result.current.states[source.id]?.result?.status).toBe(
        statuses.ADDED,
      ),
    )
    view.rerender({ keys: [] })
    expect(view.result.current.states).toEqual({})
    view.rerender({ keys: [source] })
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2))
    expect(
      check.mock.lastCall?.[0].resolvedChannelKeysByResourceKey,
    ).toBeUndefined()
  })

  it("settles thrown checks and allows a manual retry", async () => {
    const source = key()
    check.mockRejectedValueOnce(new Error("provider request failed"))
    const view = renderStatuses([source])
    await waitFor(() =>
      expect(view.result.current.states[source.id]?.isChecking).toBe(false),
    )
    expect(atIndex(view.result.current.states, source.id).result?.status).toBe(
      "unknown",
    )
    await act(async () => view.result.current.refresh())
    expect(atIndex(view.result.current.states, source.id).result?.status).toBe(
      statuses.NOT_ADDED,
    )
    expect(analytics).toHaveBeenCalledTimes(1)
  })

  it("confirms an opaque source with a verified channel key without reloading inventory", async () => {
    const source = key()
    const view = renderStatuses([source])
    await waitFor(() =>
      expect(view.result.current.states[source.id]?.isChecking).toBe(false),
    )
    const resourceRef = matchingResourceRef("channel-1")
    await act(async () =>
      view.result.current.confirm(
        source,
        {
          status: KEY_RESOURCE_CARD_STATUSES.Unknown,
          reason: "exact-verification-unavailable",
        },
        { resourceRef, channelKey: "verified-secret" },
      ),
    )
    expect(verifyKey).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenKey: "resolved-secret",
        resourceRef,
        channelKey: "verified-secret",
      }),
    )
    expect(check).toHaveBeenCalledTimes(1)
    expect(atIndex(view.result.current.states, source.id).result?.status).toBe(
      statuses.ADDED,
    )
  })

  it("cannot overwrite a newer check after delayed secret confirmation", async () => {
    const source = key()
    const pending = deferred()
    resolveSecret.mockReturnValueOnce(pending.promise)
    const view = renderStatuses([source])
    await waitFor(() =>
      expect(view.result.current.states[source.id]?.isChecking).toBe(false),
    )
    let confirmation: Promise<unknown>
    act(() => {
      confirmation = view.result.current.confirm(
        source,
        {
          status: KEY_RESOURCE_CARD_STATUSES.Unknown,
          reason: "exact-verification-unavailable",
        },
        {
          resourceRef: matchingResourceRef("channel-1"),
          channelKey: "verified",
        },
      )
    })
    await act(async () => view.result.current.refreshKey(source))
    await act(async () => {
      pending.resolve({ ...source, secret: "late" })
      await confirmation
    })
    expect(verifyKey).not.toHaveBeenCalled()
    expect(atIndex(view.result.current.states, source.id).result?.status).toBe(
      statuses.NOT_ADDED,
    )
  })

  it("aborts on unmount and restarts checks during StrictMode remount", async () => {
    const source = key()
    const pending = deferred()
    check.mockReturnValueOnce(pending.promise)
    const view = renderHook(() => useManagedSiteKeyStatuses([source]), {
      reactStrictMode: true,
    })
    await waitFor(() =>
      expect(view.result.current.states[source.id]?.result?.status).toBe(
        statuses.NOT_ADDED,
      ),
    )
    expect(
      (atIndex(check.mock.calls, 0)[0].signal as AbortSignal).aborted,
    ).toBe(true)
    view.unmount()
    await act(async () => pending.resolve({ status: statuses.ADDED }))
  })

  it("does no provider work when matching is unsupported", async () => {
    supported = false
    const source = key()
    const view = renderStatuses([source])
    await act(async () => view.result.current.refresh())
    expect(check).not.toHaveBeenCalled()
    expect(view.result.current.states).toEqual({})
  })

  it("limits a batch to four checks and never dispatches removed queued targets", async () => {
    const pending = Array.from({ length: 4 }, () => deferred())
    for (const response of pending) check.mockReturnValueOnce(response.promise)
    const keys = Array.from({ length: 6 }, (_, index) => key(`key-${index}`))
    const view = renderStatuses(keys)
    await waitFor(() => expect(check).toHaveBeenCalledTimes(4))
    view.rerender({ keys: keys.filter((_, index) => index !== 4) })
    await act(async () =>
      atIndex(pending, 0).resolve({ status: statuses.ADDED }),
    )
    await waitFor(() => expect(check).toHaveBeenCalledTimes(5))
    expect(check.mock.lastCall?.[0].runtimeKey.id).toBe(atIndex(keys, 5).id)
    expect(view.result.current.states[atIndex(keys, 4).id]).toBeUndefined()
    await act(async () => {
      for (const response of pending.slice(1))
        response.resolve({ status: statuses.ADDED })
    })
    expect(
      Object.values(view.result.current.states).every(
        (state) => !state.isChecking,
      ),
    ).toBe(true)
  })
})
