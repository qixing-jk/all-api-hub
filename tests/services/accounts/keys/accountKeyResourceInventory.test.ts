import { describe, expect, it, onTestFinished, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { fetchDisplayAccountKeyResourceInventory } from "~/services/accounts/keys/accountKeyResourceInventory"
import { buildAccountKeyResourceRuntimeKey } from "~/services/accounts/keys/accountRuntimeKeys"
import { accountRuntimeKeySecretCache } from "~/services/accounts/keys/accountRuntimeKeySecretCache"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { AuthTypeEnum } from "~/types"

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: vi.fn(),
}))

describe("fetchDisplayAccountKeyResourceInventory", () => {
  const account = {
    id: "account-example",
    name: "Example account",
    siteType: SITE_TYPES.NEW_API,
    baseUrl: "https://example.invalid",
    authType: AuthTypeEnum.AccessToken,
    userId: "user-example",
    token: "token-example",
  }

  it("rejects accounts without a native key-resource capability", async () => {
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: account.siteType,
    })
    await expect(
      fetchDisplayAccountKeyResourceInventory(account),
    ).rejects.toThrow("Account key resource inventory is not supported")
  })

  it("reconciles only a completely loaded scope and never revives removed or changed keys", async () => {
    const key = (resourceId: string, scopeKey = "default") =>
      buildAccountKeyResourceRuntimeKey(account, {
        ref: {
          accountId: account.id,
          siteType: account.siteType,
          scopeKey,
          resourceId,
        },
        label: "Example",
        secret: "",
        keyMask: { prefix: "Demo", suffix: "123" },
      })
    const kept = key("1")
    const removed = key("2")
    const changed = key("3")
    const other = key("1", "other")
    const denied = key("4")
    const replaced = key("5")
    const disclosed = key("6")
    const all = [kept, removed, changed, other, denied, replaced, disclosed]
    const cache = accountRuntimeKeySecretCache
    onTestFinished(() => {
      for (const item of all) cache.invalidate(item.resourceRef)
    })
    for (const item of all) {
      await cache.resolve(account, item, async () => "DemoSecret123")
    }
    const first = { ref: { ...kept.resourceRef }, keyMask: kept.keyMask }
    const list = vi
      .fn()
      .mockResolvedValueOnce({ items: [first], nextCursor: "more" })
      .mockRejectedValueOnce(new Error("incomplete"))
      .mockResolvedValueOnce({
        items: [
          first,
          {
            ref: changed.resourceRef,
            keyMask: { prefix: "Demo", suffix: "456" },
          },
          {
            ...first,
            ref: denied.resourceRef,
            runtimeKey: { secretAvailable: false },
          },
          {
            ...first,
            ref: replaced.resourceRef,
            runtimeKey: { createdAt: 1234 },
          },
          { ...first, ref: disclosed.resourceRef, runtimeSecret: "DemoNew123" },
        ],
      })
      .mockResolvedValueOnce({ items: [] })
    const open = vi.fn().mockResolvedValue({
      resolveDefaultScope: async () => ({ scopeKey: "default" }),
      openCollection: async () => ({ list }),
    })
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: account.siteType,
      account: { keyResourceManagement: { open } },
    })
    await expect(
      fetchDisplayAccountKeyResourceInventory(account),
    ).rejects.toThrow("incomplete")
    expect(cache.peek(account, removed)).toBe("DemoSecret123")
    await fetchDisplayAccountKeyResourceInventory(account)
    expect(cache.peek(account, kept)).toBe("DemoSecret123")
    for (const stale of [removed, changed, denied, replaced, disclosed]) {
      expect(cache.peek(account, stale)).toBeUndefined()
    }
    await fetchDisplayAccountKeyResourceInventory(account)
    expect(cache.peek(account, kept)).toBeUndefined()
    expect(cache.peek(account, other)).toBe("DemoSecret123")
    cache.syncInventory({ ...account, token: "new-login" }, "default", [])
    expect(cache.peek(account, other)).toBeUndefined()
  })

  it("keeps credentials on the request and forwards cancellation to native reads", async () => {
    const signal = new AbortController().signal
    const failure = new Error("inventory unavailable")
    const open = vi.fn().mockRejectedValue(failure)
    vi.mocked(getSiteTypeCapabilities).mockReturnValue({
      siteType: account.siteType,
      account: { keyResourceManagement: { open } },
    })

    await expect(
      fetchDisplayAccountKeyResourceInventory(account, { signal }),
    ).rejects.toBe(failure)
    expect(open).toHaveBeenCalledExactlyOnceWith(
      {
        account: {
          id: account.id,
          name: account.name,
          siteType: account.siteType,
        },
        request: expect.objectContaining({
          auth: expect.objectContaining({ accessToken: account.token }),
          protectionBypassExecution: expect.objectContaining({
            kind: "automatic",
            feature: "key_management",
          }),
          abortSignal: signal,
        }),
      },
      { signal },
    )
  })
})
