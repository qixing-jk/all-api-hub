import { act, renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  createAccountSource,
  type ModelManagementAccountSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import type { BatchVerifyModelItem } from "~/features/ModelList/verification/batchVerification"
import { useFavoriteTestKeys } from "~/features/ModelList/verification/useFavoriteTestKeys"
import { buildNewApiRuntimeKey } from "~~/tests/test-utils/accountKeyFixtures"
import {
  buildDisplaySiteData,
  buildNewApiToken,
} from "~~/tests/test-utils/factories"

const { fetchKeys } = vi.hoisted(() => ({ fetchKeys: vi.fn() }))

vi.mock("~/services/accounts/utils/apiServiceRequest", () => ({
  fetchDisplayAccountRuntimeKeys: fetchKeys,
}))

function item(
  accountId: string,
  options: { chooseFrom?: boolean; favorite?: boolean } = {},
): BatchVerifyModelItem & { source: ModelManagementAccountSource } {
  const account = buildDisplaySiteData({
    id: accountId,
    name: `Account ${accountId}`,
    siteType: SITE_TYPES.NEW_API,
  })
  const source = createAccountSource(account)
  const favorite =
    options.favorite === false
      ? undefined
      : {
          offerId: `favorite:${accountId}`,
          chooseFrom: options.chooseFrom ? [source] : undefined,
        }

  return {
    key: `favorite:${accountId}`,
    modelId: "gpt-4o",
    enableGroups: null,
    source,
    favorite,
  }
}

function runtimeKey(accountId: string, id: number) {
  const account = buildDisplaySiteData({
    id: accountId,
    siteType: SITE_TYPES.NEW_API,
  })
  return buildNewApiRuntimeKey(
    account,
    buildNewApiToken({ id, name: `Key ${id}`, key: `secret-${id}` }),
  )
}

describe("useFavoriteTestKeys", () => {
  beforeEach(() => {
    fetchKeys.mockReset()
  })

  it("reads account inventories only while an eligible favorite dialog is open", () => {
    const favorite = item("north", { chooseFrom: true })
    const ordinary = item("south", { favorite: false })
    const { rerender } = renderHook(
      ({ items, open }) => useFavoriteTestKeys(items, open),
      { initialProps: { items: [favorite], open: false } },
    )

    expect(fetchKeys).not.toHaveBeenCalled()
    rerender({ items: [ordinary], open: true })
    expect(fetchKeys).not.toHaveBeenCalled()
  })

  it("deduplicates account reads, exposes choices, and resolves the selected source", async () => {
    const first = item("north", { chooseFrom: true })
    const south = item("south")
    const second = {
      ...item("north"),
      key: "favorite:north-second",
      favorite: {
        ...first.favorite!,
        chooseFrom: [first.source, south.source],
      },
    }
    const ordinary = item("south", { favorite: false })
    const items = [first, second, ordinary]
    const northKey = runtimeKey("north", 7)
    const southKey = runtimeKey("south", 11)
    fetchKeys.mockImplementation((account: { id: string }) =>
      Promise.resolve(account.id === "north" ? [northKey] : [southKey]),
    )
    const { result } = renderHook(() => useFavoriteTestKeys(items, true))

    await waitFor(() => {
      expect(result.current.selection(first).inventory?.options).toHaveLength(1)
      expect(result.current.selection(second).inventory?.options).toHaveLength(
        2,
      )
    })
    expect(fetchKeys).toHaveBeenCalledTimes(2)
    expect(result.current.selection(first).selected).toBeUndefined()

    const option = result.current.selection(first).inventory!.options[0]!
    expect(option.label).toBe("Account north · Key 7")
    act(() => result.current.choose(first.key, option.value))
    expect(result.current.selection(first).selected).toEqual(option)
    expect(result.current.resolve(first)).toMatchObject({
      source: first.source,
      sourceIdentity: {
        kind: "account-runtime-key",
        id: expect.stringContaining("north"),
      },
    })
    const southOption = result.current
      .selection(second)
      .inventory!.options.find(
        (option) => option.source.account.id === "south",
      )!
    act(() => result.current.choose(second.key, southOption.value))
    expect(result.current.selection(second).selected).toEqual(southOption)
    expect(result.current.resolve(second)).toMatchObject({
      source: south.source,
      sourceIdentity: {
        kind: "account-runtime-key",
        runtimeKeyId: southKey.id,
      },
    })
    expect(result.current.resolve(ordinary)).toBe(ordinary)
  })

  it("selects the first compatible default key and leaves empty inventories unresolved", async () => {
    const withKeys = item("north")
    const withoutKeys = item("south")
    const items = [withKeys, withoutKeys]
    fetchKeys.mockImplementation((account: { id: string }) =>
      Promise.resolve(account.id === "north" ? [runtimeKey("north", 7)] : []),
    )
    const { result } = renderHook(() => useFavoriteTestKeys(items, true))

    await waitFor(() =>
      expect(result.current.selection(withKeys).selected?.keyId).toContain(
        ":7",
      ),
    )
    expect(result.current.resolve(withKeys)).toMatchObject({
      source: withKeys.source,
      sourceIdentity: { kind: "account-runtime-key" },
    })
    expect(result.current.selection(withoutKeys).inventory?.options).toEqual([])
    expect(result.current.resolve(withoutKeys)).toBeUndefined()
  })

  it("keeps usable choices when one saved account cannot be read", async () => {
    const available = item("north", { chooseFrom: true })
    const unavailable = item("south", { chooseFrom: true })
    fetchKeys.mockImplementation((account: { id: string }) =>
      account.id === "north"
        ? Promise.resolve([runtimeKey("north", 7)])
        : Promise.reject(new Error("unavailable")),
    )
    const items = [
      {
        ...available,
        favorite: {
          ...available.favorite!,
          chooseFrom: [available.source, unavailable.source],
        },
      },
    ]
    const { result } = renderHook(() => useFavoriteTestKeys(items, true))

    await waitFor(() =>
      expect(result.current.selection(available).inventory?.failed).toBe(true),
    )
    expect(result.current.selection(available).inventory?.options).toHaveLength(
      1,
    )
    expect(result.current.resolve(available)).toBeUndefined()
  })

  it("ignores an inventory response after the dialog closes", async () => {
    const favorite = item("north")
    const items = [favorite]
    let finishRead:
      ((keys: ReturnType<typeof runtimeKey>[]) => void) | undefined
    fetchKeys.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishRead = resolve
        }),
    )
    const { result, rerender } = renderHook(
      ({ open }) => useFavoriteTestKeys(items, open),
      { initialProps: { open: true } },
    )

    await waitFor(() => expect(fetchKeys).toHaveBeenCalledOnce())
    rerender({ open: false })
    await act(async () => {
      finishRead?.([runtimeKey("north", 7)])
    })
    expect(result.current.selection(favorite).inventory).toBeUndefined()
  })
})
