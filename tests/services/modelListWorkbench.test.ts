import { beforeEach, describe, expect, it, vi } from "vitest"
import { browser } from "wxt/browser"

import { Storage } from "@plasmohq/storage"

import {
  MODEL_LIST_PREFERENCES_STORAGE_KEY,
  MODEL_LIST_WORKBENCH_STORAGE_KEY,
} from "~/services/core/storageKeys"
import {
  getLowestComparablePrice,
  modelListWorkbench,
} from "~/services/modelList/workbench"

describe("modelListWorkbench", () => {
  const storage = new Storage({ area: "local" })

  beforeEach(async () => {
    await storage.remove(MODEL_LIST_WORKBENCH_STORAGE_KEY)
    await storage.remove(MODEL_LIST_PREFERENCES_STORAGE_KEY)
  })

  it("corrects an ID in place without moving history, replacing a duplicate or resurrecting a removed favorite", async () => {
    await modelListWorkbench.saveFavorite({ id: "typo", name: "My model" })
    await modelListWorkbench.saveFavorite({ id: "other", name: "Other" })
    await modelListWorkbench.saveTestSummary("typo", "Failed", 1)
    const { snapshots } = await modelListWorkbench.read()
    const correct = (id: string) =>
      modelListWorkbench.correctFavoriteId("typo", id, (value) =>
        value.toLowerCase(),
      )
    await expect(correct("OTHER")).rejects.toThrow()
    const events: string[][] = []
    const observe = (changes: Record<string, unknown>) => {
      events.push(Object.keys(changes).sort())
    }
    browser.storage.onChanged.addListener(observe)
    try {
      await correct("fixed")
      expect(events).toEqual([
        [
          MODEL_LIST_PREFERENCES_STORAGE_KEY,
          MODEL_LIST_WORKBENCH_STORAGE_KEY,
        ].sort(),
      ])
    } finally {
      browser.storage.onChanged.removeListener(observe)
    }

    await expect(correct("different")).rejects.toThrow()
    expect(await modelListWorkbench.read()).toEqual({
      favorites: [
        { id: "fixed", name: "My model" },
        { id: "other", name: "Other" },
      ],
      snapshots,
    })
  })

  it("keeps favorite names and the latest source snapshot available offline", async () => {
    await modelListWorkbench.saveFavorite({
      id: "gpt-4o-2024-11-20",
      name: "GPT-4o",
      vendor: "OpenAI",
      type: "chat",
    })
    await modelListWorkbench.saveSnapshot({
      modelId: "gpt-4o-2024-11-20",
      capturedAt: 1_799_999_000_000,
      lowestPrice: { amount: 0.38, currency: "USD", unit: "per-million" },
      sources: [
        {
          id: "account:one",
          name: "Northstar",
          group: "default",
          price: { amount: 0.38, currency: "USD", unit: "per-million" },
          stale: false,
        },
      ],
      testSummary: "All checks passed",
    })

    expect(await modelListWorkbench.read()).toEqual({
      favorites: [
        {
          id: "gpt-4o-2024-11-20",
          name: "GPT-4o",
          vendor: "OpenAI",
          type: "chat",
        },
      ],
      snapshots: [
        {
          modelId: "gpt-4o-2024-11-20",
          capturedAt: 1_799_999_000_000,
          lowestPrice: { amount: 0.38, currency: "USD", unit: "per-million" },
          sources: [
            {
              id: "account:one",
              name: "Northstar",
              group: "default",
              price: { amount: 0.38, currency: "USD", unit: "per-million" },
              stale: false,
            },
          ],
          testSummary: "All checks passed",
        },
      ],
    })
    expect(await storage.get(MODEL_LIST_PREFERENCES_STORAGE_KEY)).toMatchObject(
      { favoriteModelIds: ["gpt-4o-2024-11-20"] },
    )
  })

  it("persists a test summary without replacing price sources", async () => {
    await modelListWorkbench.saveFavorite({ id: "gpt-4o", name: "GPT-4o" })
    await modelListWorkbench.saveSnapshot({
      modelId: "gpt-4o",
      capturedAt: 100,
      sources: [
        {
          id: "account:one",
          name: "Northstar",
          price: { amount: 0.38, currency: "USD", unit: "per-million" },
          stale: false,
        },
      ],
    })

    await modelListWorkbench.saveTestSummary("gpt-4o", "1 passed", 200)

    expect((await modelListWorkbench.read()).snapshots).toEqual([
      {
        modelId: "gpt-4o",
        capturedAt: 100,
        lowestPrice: { amount: 0.38, currency: "USD", unit: "per-million" },
        sources: [
          {
            id: "account:one",
            name: "Northstar",
            price: { amount: 0.38, currency: "USD", unit: "per-million" },
            stale: false,
          },
        ],
        testSummary: "1 passed",
        testCapturedAt: 200,
      },
    ])
  })

  it("merges passive quotes under the lock without reverting another page's test or sources", async () => {
    const row = (id: string) => ({ id, name: id, stale: false })
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 100,
      sources: [row("A")],
    })
    const [oldPage] = (await modelListWorkbench.read()).snapshots
    await modelListWorkbench.saveTestSummary("model", "1 passed", 200)
    await modelListWorkbench.saveSnapshot({
      ...oldPage!,
      capturedAt: 300,
      sources: [row("B")],
    })
    expect((await modelListWorkbench.read()).snapshots).toEqual([
      {
        modelId: "model",
        capturedAt: 300,
        sources: [{ ...row("A"), catalogUpdatedAt: 100 }, row("B")],
        testSummary: "1 passed",
        testCapturedAt: 200,
      },
    ])
  })

  it("writes a changed comparison scenario when source rows are unchanged", async () => {
    const row = (id: string, scenario: string, catalogUpdatedAt: number) => ({
      id,
      name: id,
      price: { amount: 1, currency: "USD", unit: "request" },
      scenario: { key: scenario },
      catalogUpdatedAt,
      stale: false,
    })

    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 100,
      sources: [row("A", "X", 100)],
    })
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 200,
      sources: [row("B", "Y", 200)],
    })
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 300,
      sources: [row("A", "X", 100)],
    })

    expect((await modelListWorkbench.read()).snapshots[0]).toMatchObject({
      scenario: { key: "X" },
    })
  })

  it("persists test-only results without creating a price snapshot timestamp", async () => {
    await modelListWorkbench.saveFavorite({ id: "gpt-4o", name: "GPT-4o" })

    await modelListWorkbench.saveTestSummary("gpt-4o", "1 passed", 200)
    await modelListWorkbench.saveTestSummary("gpt-4o", "1 failed", 300)

    expect((await modelListWorkbench.read()).snapshots).toEqual([
      {
        modelId: "gpt-4o",
        sources: [],
        testSummary: "1 failed",
        testCapturedAt: 300,
      },
    ])
  })

  it("restores previously saved favorite ids even before names are indexed", async () => {
    await storage.set(MODEL_LIST_PREFERENCES_STORAGE_KEY, {
      favoriteModelIds: ["previously-saved-model"],
    })

    expect((await modelListWorkbench.read()).favorites).toEqual([
      { id: "previously-saved-model", name: "previously-saved-model" },
    ])
  })

  it("preserves other model-list preference data when favorites change", async () => {
    await storage.set(MODEL_LIST_PREFERENCES_STORAGE_KEY, {
      favoriteModelIds: [],
      viewMode: "table",
      savedFilter: "openai",
    })

    await modelListWorkbench.saveFavorite({ id: "gpt-4o", name: "GPT-4o" })

    expect(await storage.get(MODEL_LIST_PREFERENCES_STORAGE_KEY)).toEqual({
      favoriteModelIds: ["gpt-4o"],
      viewMode: "table",
      savedFilter: "openai",
    })
  })

  it("preserves an existing favorite id and snapshot when another alias is starred", async () => {
    const identity = (id: string) => id.replace(/-latest$/, "")
    await modelListWorkbench.saveFavorite(
      { id: "gpt-4o", name: "GPT-4o" },
      identity,
    )
    await modelListWorkbench.saveSnapshot({
      modelId: "gpt-4o",
      capturedAt: 100,
      sources: [],
      testSummary: "Passed",
    })

    await modelListWorkbench.saveFavorite(
      { id: "gpt-4o-latest", name: "GPT-4o Latest" },
      identity,
    )

    expect(await modelListWorkbench.read()).toEqual({
      favorites: [{ id: "gpt-4o", name: "GPT-4o Latest" }],
      snapshots: [
        {
          modelId: "gpt-4o",
          capturedAt: 100,
          sources: [],
          testSummary: "Passed",
        },
      ],
    })
  })

  it("updates one source while retaining failed source quotes in a partial refresh", async () => {
    await modelListWorkbench.saveSnapshot({
      modelId: "gpt-4o",
      capturedAt: 100,
      lowestPrice: { amount: 0.38, currency: "USD", unit: "per-million" },
      sources: [
        {
          id: "account:one",
          name: "Northstar",
          price: { amount: 0.38, currency: "USD", unit: "per-million" },
          stale: false,
        },
        {
          id: "account:two",
          name: "Aurora",
          price: { amount: 0.41, currency: "USD", unit: "per-million" },
          stale: false,
        },
      ],
    })

    await modelListWorkbench.applyRefresh("gpt-4o", {
      capturedAt: 200,
      successfulSources: [
        {
          id: "account:one",
          name: "Northstar",
          price: { amount: 0.35, currency: "USD", unit: "per-million" },
        },
      ],
      failedSourceIds: ["account:two"],
    })

    expect((await modelListWorkbench.read()).snapshots[0]).toEqual({
      modelId: "gpt-4o",
      capturedAt: 200,
      lowestPrice: { amount: 0.35, currency: "USD", unit: "per-million" },
      refreshFailedAt: 200,
      sources: [
        {
          id: "account:one",
          name: "Northstar",
          price: { amount: 0.35, currency: "USD", unit: "per-million" },
          catalogUpdatedAt: 200,
          stale: false,
        },
        {
          id: "account:two",
          name: "Aurora",
          price: { amount: 0.41, currency: "USD", unit: "per-million" },
          catalogUpdatedAt: 200,
          stale: true,
          staleReason: "failed",
        },
      ],
    })
  })

  it.each([true, false])(
    "keeps non-participants out of a refreshed minimum (B failed: %s)",
    async (failed) => {
      const source = (name: string, amount: number) => ({
        id: name + ":",
        name,
        price: { amount, currency: "USD", unit: "request" },
      })
      await modelListWorkbench.applyRefresh("model", {
        capturedAt: 100,
        successfulSources: [source("A", 1), source("B", 0.2), source("C", 0.1)],
        failedSourceIds: [],
      })
      await modelListWorkbench.applyRefresh("model", {
        capturedAt: 200,
        successfulSources: [source("A", 0.5)],
        failedSourceIds: failed ? ["B:"] : [],
      })
      const saved = (await modelListWorkbench.read()).snapshots[0]
      expect(saved?.lowestPrice?.amount).toBe(0.5)
      expect(saved?.sources).toEqual([
        { ...source("A", 0.5), catalogUpdatedAt: 200, stale: false },
        {
          ...source("B", 0.2),
          catalogUpdatedAt: 200,
          stale: true,
          staleReason: failed ? "failed" : "skipped",
        },
        {
          ...source("C", 0.1),
          catalogUpdatedAt: 200,
          stale: true,
          staleReason: "skipped",
        },
      ])
      expect(saved?.refreshFailedAt).toBe(failed ? 200 : undefined)
    },
  )

  it("replaces every previous group on a refreshed source and clears a lost minimum", async () => {
    const refresh = (group: string, amount?: number) =>
      modelListWorkbench.applyRefresh("model", {
        capturedAt: 200,
        failedSourceIds: [],
        successfulSources: [
          {
            id: `a:runtime-key:one:${group}`,
            name: "Account",
            accountId: "a",
            group,
            ...(amount === undefined
              ? {}
              : { price: { amount, currency: "USD", unit: "request" } }),
          },
        ],
      })
    await refresh("old", 0.1)
    await refresh("new", 0.5)
    const changed = (await modelListWorkbench.read()).snapshots[0]
    expect(changed?.sources.map((row) => row.group)).toEqual(["new"])
    expect(changed?.lowestPrice?.amount).toBe(0.5)
    await refresh("new")
    expect(
      (await modelListWorkbench.read()).snapshots[0]?.lowestPrice,
    ).toBeUndefined()
  })

  it.each([0, 400])(
    "does not advance A's manual time when B has observation time %i",
    async (observedAt) => {
      const row = (id: string, amount: number) => ({
        id,
        name: id,
        stale: false,
        price: { amount, currency: "USD", unit: "request" },
      })
      await modelListWorkbench.applyRefresh("model", {
        capturedAt: 200,
        successfulSources: [row("A", 1)],
        failedSourceIds: [],
      })
      await modelListWorkbench.saveSnapshot({
        modelId: "model",
        capturedAt: 500,
        sources: [{ ...row("B", 6), catalogUpdatedAt: observedAt }],
      })
      expect((await modelListWorkbench.read()).snapshots[0]?.capturedAt).toBe(
        observedAt || 200,
      )
      await modelListWorkbench.saveSnapshot({
        modelId: "model",
        capturedAt: 600,
        sources: [{ ...row("A", 5), catalogUpdatedAt: 300 }],
      })
      const [saved] = (await modelListWorkbench.read()).snapshots
      expect(saved?.lowestPrice?.amount).toBe(5)
      expect(saved?.capturedAt).toBe(observedAt || 300)
    },
  )

  it.each([
    [1, 4],
    [4, 1],
    [1, undefined],
    [undefined, 1],
  ])(
    "retains the lowest complete alias across passive and manual writes (%s, %s)",
    async (first, second) => {
      const rows = [first, second].map((amount) => ({
        id: "account:one:vip",
        name: "A",
        group: "vip",
        stale: false,
        price:
          amount === undefined
            ? undefined
            : { amount, currency: "USD", unit: "request" },
      }))
      await modelListWorkbench.saveSnapshot({
        modelId: "model",
        capturedAt: 100,
        sources: rows,
      })
      const check = async () => {
        const [snapshot] = (await modelListWorkbench.read()).snapshots
        expect(snapshot?.sources).toHaveLength(1)
        expect(snapshot?.sources[0]?.price?.amount).toBe(1)
        expect(snapshot?.lowestPrice?.amount).toBe(1)
      }
      await check()
      await modelListWorkbench.applyRefresh("model", {
        capturedAt: 200,
        successfulSources: rows,
        failedSourceIds: [],
      })
      await check()
    },
  )

  it("keeps a single source group for aliases resolving to the same favorite", async () => {
    const row = {
      id: "account:one:vip",
      name: "A",
      group: "vip",
      stale: false,
      catalogUpdatedAt: 100,
    }
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      sources: [row, row],
    })
    expect((await modelListWorkbench.read()).snapshots[0]?.sources).toEqual([
      row,
    ])
  })

  it("replaces the complete set of groups while keeping unrelated legacy quote times", async () => {
    const row = (key: string, group: string, amount: number) => ({
      id: key + ":" + group,
      group,
      name: key,
      stale: false,
      price: { amount, currency: "USD", unit: "request" },
    })
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 200,
      sources: [row("a:key", "old", 1), row("b", "vip", 2)],
    })
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 500,
      sources: [
        { ...row("a:key", "new", 5), catalogUpdatedAt: 400 },
        { ...row("a:key", "new:vip", 6), catalogUpdatedAt: 400 },
      ],
    })
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 600,
      sources: [{ ...row("b", "vip", 7), catalogUpdatedAt: 300 }],
    })
    const [saved] = (await modelListWorkbench.read()).snapshots
    expect(saved?.lowestPrice?.amount).toBe(5)
    expect(saved?.sources.map((source) => source.id)).toEqual([
      "a:key:new",
      "a:key:new:vip",
      "b:vip",
    ])
    expect(saved?.capturedAt).toBe(400)
  })

  it("retains newer manual quotes and failures while accepting fresh catalog sources", async () => {
    const row = (id: string, amount: number) => ({
      id: id + ":",
      name: id,
      stale: false,
      price: { amount, currency: "USD", unit: "request" },
    })
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [row("A", 1), row("B", 3)],
      failedSourceIds: [],
    })
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 300,
      successfulSources: [row("A", 1)],
      failedSourceIds: ["B:"],
    })
    const [manual] = (await modelListWorkbench.read()).snapshots
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 400,
      sources: [
        { ...row("A", 2), catalogUpdatedAt: 100 },
        { ...row("B", 0.1), catalogUpdatedAt: 0 },
      ],
    })
    expect((await modelListWorkbench.read()).snapshots).toEqual([manual])
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 500,
      sources: [
        { ...row("A", 2), catalogUpdatedAt: 100 },
        { ...row("B", 0.6), catalogUpdatedAt: 450 },
      ],
    })
    const [updated] = (await modelListWorkbench.read()).snapshots
    expect(updated?.sources.map((source) => source.price?.amount)).toEqual([
      1, 0.6,
    ])
    expect(updated?.lowestPrice?.amount).toBe(0.6)
    expect(updated?.refreshFailedAt).toBeUndefined()
  })

  it("does not delay recovery of a failed source when another catalog advances", async () => {
    const row = (id: string) => ({ id, name: id, stale: false })
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 100,
      successfulSources: [row("A"), row("B")],
      failedSourceIds: [],
    })
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [row("B")],
      failedSourceIds: ["A"],
    })
    for (const [id, catalogUpdatedAt] of [
      ["B", 400],
      ["A", 300],
    ] as const) {
      await modelListWorkbench.saveSnapshot({
        modelId: "model",
        sources: [{ ...row(id), catalogUpdatedAt }],
      })
    }
    const [saved] = (await modelListWorkbench.read()).snapshots
    expect(saved?.refreshFailedAt).toBeUndefined()
    expect(saved?.capturedAt).toBe(400)
    expect(saved?.sources.every((source) => !source.stale)).toBe(true)
  })

  it("keeps the first failure even without a matching saved source until a newer catalog arrives", async () => {
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [],
      failedSourceIds: ["a"],
    })
    const save = (catalogUpdatedAt: number) =>
      modelListWorkbench.saveSnapshot({
        modelId: "model",
        capturedAt: 500,
        sources: [{ id: "a:", name: "A", stale: false, catalogUpdatedAt }],
      })
    for (const time of [0, 100, 200]) {
      await save(time)
      expect((await modelListWorkbench.read()).snapshots).toEqual([
        {
          modelId: "model",
          sources: [],
          refreshFailedAt: 200,
          missingSourceIds: ["a"],
        },
      ])
    }
    await save(300)
    const [saved] = (await modelListWorkbench.read()).snapshots
    expect(saved?.refreshFailedAt).toBeUndefined()
    expect(saved?.capturedAt).toBe(300)
    expect(saved?.sources).toHaveLength(1)
  })

  it("clears a missing plaza only on plaza recovery, even after a newer key catalog", async () => {
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 100,
      successfulSources: [],
      failedSourceIds: ["one"],
    })
    const observe = (id: string, catalogUpdatedAt: number) =>
      modelListWorkbench.saveSnapshot({
        modelId: "model",
        sources: [
          {
            id,
            accountId: "one",
            name: "Northstar",
            stale: false,
            catalogUpdatedAt,
          },
        ],
      })
    await observe("one:runtime-key:alpha:", 300)
    expect((await modelListWorkbench.read()).snapshots[0]).toMatchObject({
      missingSourceIds: ["one"],
      refreshFailedAt: 100,
    })
    await observe("one:", 200)
    const [saved] = (await modelListWorkbench.read()).snapshots
    expect(saved?.sources).toHaveLength(2)
    expect(saved?.missingSourceIds).toBeUndefined()
    expect(saved?.refreshFailedAt).toBeUndefined()
  })

  it("records a failed first attempt without inventing a quote and clears it on retry", async () => {
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 100,
      successfulSources: [],
      failedSourceIds: [],
    })
    expect((await modelListWorkbench.read()).snapshots).toEqual([
      { modelId: "model", sources: [], refreshFailedAt: 100 },
    ])
    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [{ id: "a:", name: "A" }],
      failedSourceIds: [],
    })
    expect((await modelListWorkbench.read()).snapshots).toEqual([
      {
        modelId: "model",
        sources: [{ id: "a:", name: "A", catalogUpdatedAt: 200, stale: false }],
        capturedAt: 200,
      },
    ])
  })

  it("creates the first local snapshot from a successful favorite refresh", async () => {
    await modelListWorkbench.saveFavorite({ id: "gpt-4o", name: "GPT-4o" })

    await modelListWorkbench.applyRefresh("gpt-4o", {
      capturedAt: 200,
      successfulSources: [
        {
          id: "account:one:default",
          name: "Northstar",
          accountId: "account-one",
          group: "default",
          price: { amount: 0.35, currency: "USD", unit: "per-million" },
        },
      ],
      failedSourceIds: [],
    })

    expect((await modelListWorkbench.read()).snapshots[0]).toEqual({
      modelId: "gpt-4o",
      capturedAt: 200,
      lowestPrice: { amount: 0.35, currency: "USD", unit: "per-million" },
      sources: [
        {
          id: "account:one:default",
          name: "Northstar",
          accountId: "account-one",
          group: "default",
          price: { amount: 0.35, currency: "USD", unit: "per-million" },
          catalogUpdatedAt: 200,
          stale: false,
        },
      ],
    })
  })

  it("retains the complete prior snapshot when every source refresh fails", async () => {
    const previous = {
      modelId: "gpt-4o",
      capturedAt: 100,
      lowestPrice: { amount: 0.38, currency: "USD", unit: "per-million" },
      sources: [
        {
          id: "account:one",
          name: "Northstar",
          price: { amount: 0.38, currency: "USD", unit: "per-million" },
          stale: false,
        },
      ],
    }
    await modelListWorkbench.saveSnapshot(previous)

    await modelListWorkbench.applyRefresh("gpt-4o", {
      capturedAt: 200,
      successfulSources: [],
      failedSourceIds: ["account:one"],
    })

    expect((await modelListWorkbench.read()).snapshots[0]).toEqual({
      ...previous,
      sources: previous.sources.map((source) => ({
        ...source,
        catalogUpdatedAt: 200,
        stale: true,
        staleReason: "failed",
      })),
      refreshFailedAt: 200,
    })
  })

  it("removes a prior quote when a successful refresh confirms the model is absent", async () => {
    await modelListWorkbench.saveSnapshot({
      modelId: "gpt-4o",
      capturedAt: 100,
      lowestPrice: { amount: 0.38, currency: "USD", unit: "per-million" },
      sources: [
        {
          id: "account:one",
          name: "Northstar",
          price: { amount: 0.38, currency: "USD", unit: "per-million" },
          stale: false,
        },
      ],
    })

    await modelListWorkbench.applyRefresh("gpt-4o", {
      capturedAt: 200,
      successfulSources: [],
      failedSourceIds: [],
      notFoundSourceIds: ["account:one"],
    })

    expect((await modelListWorkbench.read()).snapshots[0]).toEqual({
      modelId: "gpt-4o",
      capturedAt: 200,
      sources: [],
      notFoundAt: 200,
      notFoundSourceTimestamps: { "account:one": 200 },
    })
  })

  it("keeps real failures visible while dropping a different confirmed missing source", async () => {
    await modelListWorkbench.saveSnapshot({
      modelId: "gpt-4o",
      capturedAt: 100,
      lowestPrice: { amount: 0.1, currency: "USD", unit: "per-million" },
      sources: [
        {
          id: "account:one:",
          name: "Northstar",
          price: { amount: 0.1, currency: "USD", unit: "per-million" },
          stale: false,
        },
        {
          id: "account:two:",
          name: "Aurora",
          price: { amount: 0.2, currency: "USD", unit: "per-million" },
          stale: false,
        },
      ],
    })

    await modelListWorkbench.applyRefresh("gpt-4o", {
      capturedAt: 200,
      successfulSources: [],
      failedSourceIds: ["account:one"],
      notFoundSourceIds: ["account:two"],
    })

    expect((await modelListWorkbench.read()).snapshots[0]).toMatchObject({
      refreshFailedAt: 200,
      sources: [
        {
          id: "account:one:",
          stale: true,
          staleReason: "failed",
        },
      ],
    })
    expect((await modelListWorkbench.read()).snapshots[0]?.lowestPrice).toEqual(
      {
        amount: 0.1,
        currency: "USD",
        unit: "per-million",
      },
    )
  })

  it("clears a tied saved minimum when all of its sources are confirmed absent", async () => {
    const price = { amount: 1, currency: "USD", unit: "request" }
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 100,
      lowestPrice: price,
      sources: [
        { id: "north:", name: "North", price, stale: false },
        { id: "south:", name: "South", price, stale: false },
      ],
    })

    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [],
      failedSourceIds: [],
      notFoundSourceIds: ["north", "south"],
    })

    expect((await modelListWorkbench.read()).snapshots[0]).toMatchObject({
      capturedAt: 200,
      sources: [],
      notFoundAt: 200,
    })
    expect(
      (await modelListWorkbench.read()).snapshots[0]?.lowestPrice,
    ).toBeUndefined()
  })

  it("keeps per-source absence ordering across a mixed refresh", async () => {
    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 100,
      lowestPrice: { amount: 1, currency: "USD", unit: "request" },
      sources: [
        {
          id: "north:",
          name: "North",
          price: { amount: 1, currency: "USD", unit: "request" },
          stale: false,
        },
        {
          id: "south:default",
          name: "South",
          group: "default",
          price: { amount: 2, currency: "USD", unit: "request" },
          stale: false,
        },
      ],
    })

    await modelListWorkbench.applyRefresh("model", {
      capturedAt: 200,
      successfulSources: [
        {
          id: "north:",
          name: "North",
          price: { amount: 0.8, currency: "USD", unit: "request" },
        },
      ],
      failedSourceIds: [],
      notFoundSourceIds: ["south:default"],
    })

    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 300,
      sources: [
        {
          id: "south:default",
          name: "South",
          group: "default",
          price: { amount: 0.2, currency: "USD", unit: "request" },
          stale: false,
          catalogUpdatedAt: 100,
        },
      ],
    })

    expect((await modelListWorkbench.read()).snapshots[0]).toMatchObject({
      capturedAt: 200,
      lowestPrice: { amount: 0.8, currency: "USD", unit: "request" },
      sources: [
        {
          id: "north:",
          price: { amount: 0.8, currency: "USD", unit: "request" },
          stale: false,
        },
      ],
      notFoundSourceTimestamps: { south: 200 },
    })

    await modelListWorkbench.saveSnapshot({
      modelId: "model",
      capturedAt: 201,
      sources: [
        {
          id: "south:default",
          name: "South",
          group: "default",
          price: { amount: 0.2, currency: "USD", unit: "request" },
          stale: false,
          catalogUpdatedAt: 201,
        },
      ],
    })

    expect((await modelListWorkbench.read()).snapshots[0]).toMatchObject({
      capturedAt: 201,
      sources: [
        {
          id: "north:",
          price: { amount: 0.8, currency: "USD", unit: "request" },
        },
        {
          id: "south:default",
          price: { amount: 0.2, currency: "USD", unit: "request" },
        },
      ],
    })
    expect(
      (await modelListWorkbench.read()).snapshots[0]?.notFoundSourceTimestamps,
    ).toBeUndefined()
  })

  it.each([true, false])(
    "does not restore an absent offer from an older catalog (old first: %s)",
    async (oldFirst) => {
      const old = {
        modelId: "model",
        sources: [
          {
            id: "north:",
            name: "North",
            stale: false,
            catalogUpdatedAt: 100,
            price: { amount: 1, currency: "USD", unit: "request" },
          },
        ],
      }
      if (oldFirst) await modelListWorkbench.saveSnapshot(old)
      await modelListWorkbench.applyRefresh("model", {
        capturedAt: 200,
        successfulSources: [],
        failedSourceIds: [],
        notFoundSourceIds: ["north"],
      })
      if (!oldFirst) await modelListWorkbench.saveSnapshot(old)
      const [absent] = (await modelListWorkbench.read()).snapshots
      expect(absent?.sources).toEqual([])
      expect(absent?.lowestPrice).toBeUndefined()
      expect(absent?.notFoundAt).toBe(200)
      await modelListWorkbench.saveSnapshot({
        ...old,
        sources: old.sources.map((row) => ({ ...row, catalogUpdatedAt: 300 })),
      })
      const [recovered] = (await modelListWorkbench.read()).snapshots
      expect(recovered?.sources).toHaveLength(1)
      expect(recovered?.notFoundAt).toBeUndefined()
    },
  )

  it("marks every retained quote stale after a total failure following a partial refresh", async () => {
    await modelListWorkbench.saveSnapshot({
      modelId: "gpt-4o",
      capturedAt: 100,
      lowestPrice: { amount: 0.38, currency: "USD", unit: "per-million" },
      sources: [
        {
          id: "account:one",
          name: "Northstar",
          price: { amount: 0.38, currency: "USD", unit: "per-million" },
          stale: false,
        },
        {
          id: "account:two",
          name: "Aurora",
          price: { amount: 0.41, currency: "USD", unit: "per-million" },
          stale: false,
        },
      ],
    })

    await modelListWorkbench.applyRefresh("gpt-4o", {
      capturedAt: 200,
      successfulSources: [
        {
          id: "account:one",
          name: "Northstar",
          price: { amount: 0.35, currency: "USD", unit: "per-million" },
        },
      ],
      failedSourceIds: ["account:two"],
    })
    await modelListWorkbench.applyRefresh("gpt-4o", {
      capturedAt: 300,
      successfulSources: [],
      failedSourceIds: ["account:one", "account:two"],
    })

    const snapshot = (await modelListWorkbench.read()).snapshots[0]
    expect(snapshot?.sources).toEqual([
      {
        id: "account:one",
        name: "Northstar",
        price: { amount: 0.35, currency: "USD", unit: "per-million" },
        catalogUpdatedAt: 300,
        stale: true,
        staleReason: "failed",
      },
      {
        id: "account:two",
        name: "Aurora",
        price: { amount: 0.41, currency: "USD", unit: "per-million" },
        catalogUpdatedAt: 300,
        stale: true,
        staleReason: "failed",
      },
    ])
    expect(getLowestComparablePrice(snapshot?.sources ?? [])).toBeUndefined()
    expect(snapshot?.lowestPrice).toEqual({
      amount: 0.35,
      currency: "USD",
      unit: "per-million",
    })
  })

  it("keeps known failure reasons only on stale sources and accepts older rows", async () => {
    const source = { name: "Example", stale: true }
    await storage.set(MODEL_LIST_WORKBENCH_STORAGE_KEY, {
      schemaVersion: 1,
      snapshots: [
        {
          modelId: "gpt-4o",
          sources: [
            { ...source, id: "old" },
            { ...source, id: "unknown", staleReason: "other" },
            { ...source, id: "fresh", stale: false, staleReason: "failed" },
            { ...source, id: "A", staleReason: "failed" },
            { ...source, id: "B", staleReason: "skipped" },
          ],
        },
      ],
    })

    const { snapshots } = await modelListWorkbench.read()
    expect(snapshots[0]?.sources).toEqual([
      { ...source, id: "old" },
      { ...source, id: "unknown" },
      { ...source, id: "fresh", stale: false },
      { ...source, id: "A", staleReason: "failed" },
      { ...source, id: "B", staleReason: "skipped" },
    ])
  })

  it("does not replace a workbench storage version it cannot read", async () => {
    const futureValue = {
      schemaVersion: 2,
      favorites: [{ id: "saved-by-a-newer-version", name: "Keep me" }],
      snapshots: [],
    }
    await storage.set(MODEL_LIST_WORKBENCH_STORAGE_KEY, futureValue)

    await expect(modelListWorkbench.read()).rejects.toThrow(
      "Unsupported model-list workbench storage version",
    )
    await expect(
      modelListWorkbench.saveFavorite({ id: "gpt-4o", name: "GPT-4o" }),
    ).rejects.toThrow("Unsupported model-list workbench storage version")
    await expect(
      modelListWorkbench.addFavorites(
        [{ id: "gpt-4o", name: "GPT-4o", vendor: "Northstar" }],
        (id) => id,
      ),
    ).rejects.toThrow("Unsupported model-list workbench storage version")
    expect(
      await storage.get(MODEL_LIST_PREFERENCES_STORAGE_KEY),
    ).toBeUndefined()
    expect(await storage.get(MODEL_LIST_WORKBENCH_STORAGE_KEY)).toEqual(
      futureValue,
    )
  })

  it("keeps both favorite keys unchanged when a coordinated add fails and retries metadata", async () => {
    await modelListWorkbench.saveFavorite({ id: "existing", name: "Existing" })
    const preferencesBefore = await storage.get(
      MODEL_LIST_PREFERENCES_STORAGE_KEY,
    )
    const workbenchBefore = await storage.get(MODEL_LIST_WORKBENCH_STORAGE_KEY)
    const originalSet = browser.storage.local.set.bind(browser.storage.local)
    const setSpy = vi
      .spyOn(browser.storage.local, "set")
      .mockImplementation(async (items) => {
        if (MODEL_LIST_WORKBENCH_STORAGE_KEY in items)
          throw new Error("workbench write failed")
        await originalSet(items)
      })

    try {
      await expect(
        modelListWorkbench.addFavorites(
          [{ id: "gpt-4o", name: "GPT-4o", vendor: "Northstar" }],
          (id) => id,
        ),
      ).rejects.toThrow("workbench write failed")
      expect(await storage.get(MODEL_LIST_PREFERENCES_STORAGE_KEY)).toEqual(
        preferencesBefore,
      )
      expect(await storage.get(MODEL_LIST_WORKBENCH_STORAGE_KEY)).toEqual(
        workbenchBefore,
      )
    } finally {
      setSpy.mockRestore()
    }

    await modelListWorkbench.addFavorites(
      [{ id: "gpt-4o", name: "GPT-4o", vendor: "Northstar" }],
      (id) => id,
    )
    expect((await modelListWorkbench.read()).favorites).toContainEqual({
      id: "gpt-4o",
      name: "GPT-4o",
      vendor: "Northstar",
    })
  })

  it("keeps both favorite keys unchanged when a favorite update commit fails", async () => {
    await modelListWorkbench.saveFavorite({ id: "existing", name: "Existing" })
    const preferencesBefore = await storage.get(
      MODEL_LIST_PREFERENCES_STORAGE_KEY,
    )
    const workbenchBefore = await storage.get(MODEL_LIST_WORKBENCH_STORAGE_KEY)
    const originalSet = browser.storage.local.set.bind(browser.storage.local)
    const setSpy = vi
      .spyOn(browser.storage.local, "set")
      .mockImplementation(async (items) => {
        if (MODEL_LIST_WORKBENCH_STORAGE_KEY in items)
          throw new Error("workbench write failed")
        await originalSet(items)
      })

    try {
      await expect(
        modelListWorkbench.saveFavorite({ id: "gpt-4o", name: "GPT-4o" }),
      ).rejects.toThrow("workbench write failed")
      expect(await storage.get(MODEL_LIST_PREFERENCES_STORAGE_KEY)).toEqual(
        preferencesBefore,
      )
      expect(await storage.get(MODEL_LIST_WORKBENCH_STORAGE_KEY)).toEqual(
        workbenchBefore,
      )
    } finally {
      setSpy.mockRestore()
    }
  })

  it("keeps both favorite keys unchanged when a favorite removal commit fails", async () => {
    await modelListWorkbench.saveFavorite({ id: "existing", name: "Existing" })
    const preferencesBefore = await storage.get(
      MODEL_LIST_PREFERENCES_STORAGE_KEY,
    )
    const workbenchBefore = await storage.get(MODEL_LIST_WORKBENCH_STORAGE_KEY)
    const originalSet = browser.storage.local.set.bind(browser.storage.local)
    const setSpy = vi
      .spyOn(browser.storage.local, "set")
      .mockImplementation(async (items) => {
        if (MODEL_LIST_WORKBENCH_STORAGE_KEY in items)
          throw new Error("workbench write failed")
        await originalSet(items)
      })

    try {
      await expect(
        modelListWorkbench.removeFavorite(" existing "),
      ).rejects.toThrow("workbench write failed")
      expect(await storage.get(MODEL_LIST_PREFERENCES_STORAGE_KEY)).toEqual(
        preferencesBefore,
      )
      expect(await storage.get(MODEL_LIST_WORKBENCH_STORAGE_KEY)).toEqual(
        workbenchBefore,
      )
    } finally {
      setSpy.mockRestore()
    }
  })
})
