import { expect, it, vi } from "vitest"

import {
  readRefableKeys,
  withDisposableRefableKey,
} from "~~/scripts/suites/refable/keys.mjs"

it("cleans the newly created key by id when a later UI assertion fails", async () => {
  let inventory = [{ id: 11, name: "existing" }]
  const deleteKey = vi.fn(async (id: number) => {
    inventory = inventory.filter((key) => key.id !== id)
  })
  await expect(
    withDisposableRefableKey(
      {
        name: "run-unique",
        renamedName: "run-unique-renamed",
        readKeys: async () => inventory,
        deleteKey,
      },
      async ({ markCreateAttempted }) => {
        markCreateAttempted()
        inventory.push({ id: 12, name: "run-unique" })
        throw new Error("secret dialog did not appear")
      },
    ),
  ).rejects.toThrow("secret dialog did not appear")
  expect(deleteKey).toHaveBeenCalledExactlyOnceWith(12)
  expect(inventory).toEqual([{ id: 11, name: "existing" }])
})

it("retains both the lifecycle and exact-id cleanup failures", async () => {
  let inventory: { id: number; name: string }[] = []
  await expect(
    withDisposableRefableKey(
      {
        name: "run",
        renamedName: "renamed",
        readKeys: async () => inventory,
        deleteKey: async () => {
          throw new Error("cleanup denied")
        },
      },
      async ({ markCreateAttempted, readCreated }) => {
        markCreateAttempted()
        inventory = [{ id: 22, name: "run" }]
        await readCreated()
        inventory = [{ id: 22, name: "renamed" }]
        throw new Error("edit failed")
      },
    ),
  ).rejects.toThrow(/edit failed.*cleanup denied/)
})

it("does not delete a pre-existing name match or an unrelated concurrent key", async () => {
  let inventory = [{ id: 1, name: "run" }]
  const deleteKey = vi.fn()
  await expect(
    withDisposableRefableKey(
      {
        name: "run",
        renamedName: "renamed",
        readKeys: async () => inventory,
        deleteKey,
      },
      async ({ markCreateAttempted }) => {
        markCreateAttempted()
        inventory = [...inventory, { id: 2, name: "someone else" }]
        throw new Error("create response lost")
      },
    ),
  ).rejects.toThrow(/creation outcome is uncertain/)
  expect(deleteKey).not.toHaveBeenCalled()
})

it("requires authoritative absence after cleanup instead of trusting a delete response", async () => {
  let inventory: { id: number; name: string }[] = []
  await expect(
    withDisposableRefableKey(
      {
        name: "run",
        renamedName: "renamed",
        readKeys: async () => inventory,
        deleteKey: async () => {},
      },
      async ({ markCreateAttempted, readCreated }) => {
        markCreateAttempted()
        inventory = [{ id: 22, name: "run" }]
        await readCreated()
      },
    ),
  ).rejects.toThrow(/22 remains after cleanup/)
})

it("does not issue cleanup writes when inventory recovery is unreadable", async () => {
  const readKeys = vi
    .fn()
    .mockResolvedValueOnce([])
    .mockRejectedValue(new Error("inventory unavailable"))
  const deleteKey = vi.fn()
  await expect(
    withDisposableRefableKey(
      { name: "run", renamedName: "renamed", readKeys, deleteKey },
      async ({ markCreateAttempted }) => {
        markCreateAttempted()
        throw new Error("create response lost")
      },
    ),
  ).rejects.toThrow(/create response lost.*inventory unavailable/)
  expect(deleteKey).not.toHaveBeenCalled()
})

it("collects every page before establishing cleanup ownership", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({ list: [{ id: 1, name: "first" }], total: 2 })
    .mockResolvedValueOnce({ list: [{ id: 2, name: "second" }], total: 2 })
  await expect(readRefableKeys(request)).resolves.toEqual([
    { id: 1, name: "first" },
    { id: 2, name: "second" },
  ])
})
