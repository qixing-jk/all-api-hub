import { act, renderHook } from "@testing-library/react"
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { KEY_INVENTORY_CHECK_CONCURRENCY } from "~/features/KeyManagement/constants"
import { useKeySecretSearch } from "~/features/KeyManagement/inventory/useKeySecretSearch"
import {
  ACCOUNT_CREDENTIAL_EVIDENCE_SOURCES,
  ACCOUNT_CREDENTIAL_IDENTITY_STATUSES,
} from "~/services/accounts/keys/accountCredentialIdentityFacts"
import {
  AccountRuntimeKeySecretUnavailableError,
  buildAccountKeyResourceRuntimeKeyFromFacts,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { accountRuntimeKeySecretCache } from "~/services/accounts/keys/accountRuntimeKeySecretCache"
import { resolveDisplayAccountRuntimeKeySecret } from "~/services/accounts/utils/apiServiceRequest"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, type DisplaySiteData } from "~/types"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { nativeRowFromSeed } from "~~/tests/test-utils/keyManagement/TokenListHarness"
import {
  createAccount,
  createToken,
} from "~~/tests/utils/keyManagementFactories"

vi.mock(
  "~/services/accounts/utils/apiServiceRequest",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/accounts/utils/apiServiceRequest")
    >()),
    resolveDisplayAccountRuntimeKeySecret: vi.fn(),
  }),
)

const resolve = vi.mocked(resolveDisplayAccountRuntimeKeySecret)
const account: DisplaySiteData = createAccount({})
const other: DisplaySiteData = createAccount({
  id: "other",
  baseUrl: "https://other.example.com",
})
const accounts = [account, other]
const masked = (id: number, owner = account) => {
  const row = nativeRowFromSeed(
    owner,
    createToken({ id, name: id === 2 ? "Second" : "First", key: "Demo***123" }),
  )
  return {
    ...row,
    facts: { ...row.facts, keyMask: { prefix: "Demo", suffix: "123" } },
  }
}
const advance = (ms = 500) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

describe("full key inventory searches", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    resolve.mockReset()
  })
  afterEach(() => vi.useRealTimers())

  it("reserves command execution for an explicit retry after an automatic read fails", async () => {
    const owner = createAccount({
      siteType: SITE_TYPES.QULINK,
      authType: AuthTypeEnum.Cookie,
    })
    const accounts = [owner]
    const rows = [masked(1, owner)]
    resolve
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockImplementation(async (_, key) => ({
        ...key,
        secret: "sk-DemoMiddle123",
      }))
    const { result } = renderHook(() =>
      useKeySecretSearch({ rows, accounts, search: "DemoMiddle123" }),
    )
    expect(result.current.pending).toBe(true)
    act(() => result.current.searchAll())
    await advance()
    expect(resolve).toHaveBeenCalledOnce()
    expect(
      resolve.mock.calls[0]?.[2]?.protectionBypassExecution,
    ).toBeUndefined()
    expect(result.current.incomplete).toBe(true)
    act(() => result.current.searchAll())
    await advance()
    expect(resolve.mock.calls[1]?.[2]?.protectionBypassExecution).toMatchObject(
      { command: PROTECTION_BYPASS_USER_COMMANDS.ManageApiKeys },
    )
    expect(result.current.incomplete).toBe(false)
  })

  it("checks pasted keys case-insensitively even with an uppercase optional prefix", async () => {
    const row = masked(1)
    row.facts.keyMask.suffix = "End"
    const rows = [row]
    resolve.mockImplementation(async (_, key) => ({
      ...key,
      secret: "sk-DemoMiddleEnd",
    }))
    const { result } = renderHook(() =>
      useKeySecretSearch({ rows, accounts, search: "SK-demomiddleEND" }),
    )
    await advance()
    expect(resolve).toHaveBeenCalledOnce()
    expect(result.current.matches(row)).toBe(true)
  })

  it("checks a mask exposing only the optional sk- prefix even without identifying edges", async () => {
    const seed = masked(1)
    const row = {
      ...seed,
      facts: {
        ...seed.facts,
        maskedLabel: "sk-******",
        keyMask: { prefix: "sk-", suffix: "" },
      },
    }
    const rows = [row]
    resolve.mockImplementation(async (_, key) => ({
      ...key,
      secret: "sk-short",
    }))
    const { result } = renderHook(() =>
      useKeySecretSearch({ rows, accounts, search: "sk-short" }),
    )
    await advance()
    expect(result.current.matches(row)).toBe(true)
  })

  it("checks linked and confirmed account credentials locally, never guessed identities", () => {
    const owner: DisplaySiteData = createAccount({
      siteType: SITE_TYPES.OPENROUTER,
      token: "sk-owner-123",
    })
    const linked = nativeRowFromSeed(owner, createToken({ id: 1 }))
    const confirmed = nativeRowFromSeed(owner, createToken({ id: 2 }))
    confirmed.facts = {
      ...confirmed.facts,
      accountCredentialIdentity: {
        status: ACCOUNT_CREDENTIAL_IDENTITY_STATUSES.Confirmed,
        source: ACCOUNT_CREDENTIAL_EVIDENCE_SOURCES.Provider,
      },
    }
    const possible = nativeRowFromSeed(owner, createToken({ id: 3 }))
    possible.facts = {
      ...possible.facts,
      accountCredentialIdentity: {
        status: ACCOUNT_CREDENTIAL_IDENTITY_STATUSES.Possible,
        source: ACCOUNT_CREDENTIAL_EVIDENCE_SOURCES.MaskedKey,
      },
    }
    const input = {
      rows: [linked, confirmed, possible],
      accounts: [owner],
      getLinkedKey: (row: typeof linked) =>
        row === linked ? "sk-linked-123" : undefined,
    }
    const { result, rerender } = renderHook(
      (search: string) => useKeySecretSearch({ ...input, search }),
      { initialProps: "linked" },
    )
    expect(result.current.matches(linked)).toBe(true)
    rerender("owner")
    expect(result.current.matches(confirmed)).toBe(true)
    expect(result.current.matches(possible)).toBe(false)
    expect(result.current.pending).toBe(false)
    expect(resolve).not.toHaveBeenCalled()
  })

  it("uses an associated credential locally even when the site could also reveal it", async () => {
    const row = masked(1)
    const input = {
      rows: [row],
      accounts,
      getLinkedKey: () => "sk-DemoLinkedMiddle123",
    }
    const { result, rerender } = renderHook(
      (search: string) => useKeySecretSearch({ ...input, search }),
      { initialProps: "kEdMiD" },
    )
    expect(result.current.matches(row)).toBe(true)
    rerender("sk-DemoOther123")
    await advance()
    expect(result.current.matches(row)).toBe(false)
    expect(result.current.canSearchAll).toBe(false)
    expect(resolve).not.toHaveBeenCalled()
  })

  it("offers an explicit full scan for a hidden middle fragment", async () => {
    const first = masked(1)
    const second = masked(2)
    const rows = [first, second]
    resolve.mockImplementation(async (_, key) => ({
      ...key,
      secret: key.label === "First" ? "sk-DemoMiddle123" : "sk-DemoOther123",
    }))
    const { result } = renderHook(() =>
      useKeySecretSearch({ rows, accounts, search: "Middle" }),
    )

    expect(result.current.matches(first)).toBe(false)
    expect(result.current.canSearchAll).toBe(true)
    expect(resolve).not.toHaveBeenCalled()

    act(() => result.current.onSearchAllKeys!())
    expect(result.current.pending).toBe(true)
    expect(result.current.onSearchAllKeys).toBeUndefined()
    await advance()

    expect(resolve).toHaveBeenCalledTimes(2)
    expect(result.current.matches(first)).toBe(true)
    expect(result.current.matches(second)).toBe(false)
    expect(result.current.pending).toBe(false)
    expect(result.current.canSearchAll).toBe(false)
  })

  it("finds cached middle fragments immediately and limits a retry to outstanding reads", async () => {
    const cached = masked(1)
    const remaining = masked(2)
    const rows = [cached, remaining]
    onTestFinished(() => {
      accountRuntimeKeySecretCache.invalidate(cached.facts.ref)
    })
    await accountRuntimeKeySecretCache.resolve(
      account,
      buildAccountKeyResourceRuntimeKeyFromFacts(account, cached.facts),
      async () => "DemoSecretPart123",
    )
    const { result, rerender } = renderHook(
      (search: string) => useKeySecretSearch({ rows, accounts, search }),
      { initialProps: "secretpart" },
    )
    expect(result.current.matches(cached)).toBe(true)
    expect(result.current.pending).toBe(false)
    rerender("missing")
    resolve
      .mockRejectedValueOnce(new Error("read failed"))
      .mockImplementation(async (_, key) => ({
        ...key,
        secret: "DemoMissing123",
      }))
    act(() => result.current.searchAll())
    await advance()
    expect(result.current.incomplete).toBe(true)
    expect(result.current.onSearchAllKeys).toBeUndefined()
    expect(result.current.canSearchAll).toBe(true)
    act(() => result.current.searchAll())
    await advance()
    expect(result.current.matches(remaining)).toBe(true)
    expect(resolve.mock.calls.map(([, key]) => key.label)).toEqual([
      "Second",
      "Second",
    ])
  })

  it("does not silently start a large scan of opaque keys or resume a cancelled scan", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => {
      const row = masked(i + 1)
      return {
        ...row,
        facts: { ...row.facts, keyMask: undefined, maskedLabel: "********" },
      }
    })
    resolve.mockImplementation(async (_, key) => ({
      ...key,
      secret: "DemoFragment123",
    }))
    const { result, rerender } = renderHook(
      (search: string) => useKeySecretSearch({ rows, accounts, search }),
      { initialProps: "fragment" },
    )
    await advance()
    expect(resolve).not.toHaveBeenCalled()
    expect(result.current.canSearchAll).toBe(true)
    act(() => result.current.searchAll())
    rerender("")
    rerender("fragment")
    await advance()
    expect(resolve.mock.calls.length).toBeLessThanOrEqual(1)
    expect(result.current.pending).toBe(false)
    expect(result.current.canSearchAll).toBe(true)
  })

  it.each(["automatic", "manual"])(
    "checks matching keys in parallel and stops dispatching on %s search cancellation",
    async (mode) => {
      const rows = Array.from({ length: 7 }, (_, index) => masked(index + 1))
      const { promise: wait, resolve: release } = createDeferred<void>()
      resolve.mockImplementation(async (_, key) => {
        await wait
        if (mode === "manual") throw new Error("cancelled read")
        return { ...key, secret: "sk-DemoRight123" }
      })
      const { result, rerender } = renderHook(
        (search: string) => useKeySecretSearch({ rows, accounts, search }),
        { initialProps: "sk-DemoOld123" },
      )
      await advance(200)
      rerender(mode === "manual" ? "Right" : "sk-DemoRight123")
      await advance(250)
      expect(resolve).not.toHaveBeenCalled()
      if (mode === "manual") act(() => result.current.searchAll())
      await advance()
      expect(resolve).toHaveBeenCalledTimes(KEY_INVENTORY_CHECK_CONCURRENCY)
      rerender("")
      expect(resolve.mock.calls[0]?.[2]?.abortSignal?.aborted).toBe(true)
      release()
      await advance()
      expect(result.current.pending).toBe(false)
      expect(result.current.incomplete).toBe(false)
      expect(rows.filter((row) => result.current.matches(row))).toEqual(rows)
      expect(resolve).toHaveBeenCalledTimes(KEY_INVENTORY_CHECK_CONCURRENCY)
    },
  )

  it("keeps a candidate uncertain when a successful reveal still returns a mask", async () => {
    const row = masked(1)
    const rows = [row]
    resolve.mockImplementation(async (_, key) => ({
      ...key,
      secret: "sk-Demo****123",
    }))
    const { result } = renderHook(() =>
      useKeySecretSearch({ rows, accounts, search: "sk-DemoRight123" }),
    )
    await advance()
    expect(result.current.pending).toBe(false)
    expect(result.current.incomplete).toBe(true)
    expect(result.current.matches(row)).toBe(true)
  })

  it("skips a throttled origin for this scan and lets the shared scheduler handle a manual retry", async () => {
    const failing = masked(1)
    const limited = masked(2)
    const skipped = masked(3)
    const match = masked(4, other)
    const rows = [failing, limited, masked(5), masked(6), skipped, match]
    resolve
      .mockRejectedValueOnce(
        new AccountRuntimeKeySecretUnavailableError(
          "unavailable",
          undefined,
          true,
        ),
      )
      .mockRejectedValueOnce(new Error("untrusted response"))
      .mockImplementation(async (_, key) => ({
        ...key,
        secret: "sk-DemoRight123",
      }))
    const { result, rerender } = renderHook(
      (search: string) => useKeySecretSearch({ rows, accounts, search }),
      { initialProps: "sk-DemoRight123" },
    )
    await advance()
    expect(resolve.mock.calls.map(([owner]) => owner.id)).toEqual([
      account.id,
      account.id,
      account.id,
      account.id,
      other.id,
    ])
    expect(result.current.incomplete).toBe(true)
    expect(result.current.pending).toBe(false)
    expect(rows.filter((row) => result.current.matches(row))).toEqual(rows)
    act(() => result.current.searchAll())
    await advance()
    // Two failed and one deferred. Successful rows stay checked.
    expect(resolve).toHaveBeenCalledTimes(8)
    expect(result.current.incomplete).toBe(false)
    rerender("sk-DemoNext123")
    await advance()
    expect(resolve).toHaveBeenCalledTimes(14)
    expect(result.current.matches(match)).toBe(false)
  })

  it("does not present a mask collision as a match while a reveal is pending", async () => {
    const first = masked(1)
    const second = masked(2)
    const rows = [first, second]
    resolve.mockImplementation(async (_, key) => ({
      ...key,
      secret: key.label === "Second" ? "sk-DemoRight123" : "sk-DemoWrong123",
    }))
    const { result } = renderHook(() =>
      useKeySecretSearch({ rows, accounts, search: "sk-DemoRight123" }),
    )
    expect(result.current.pending).toBe(true)
    expect(result.current.matches(first)).toBe(false)
    expect(result.current.matches(second)).toBe(false)
    await advance()
    expect(result.current.pending).toBe(false)
    expect(result.current.matches(first)).toBe(false)
    expect(result.current.matches(second)).toBe(true)
  })
})
