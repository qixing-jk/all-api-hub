import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { resolveAccountKeyForUserCommand } from "~/services/accounts/keys/accountKeyCommands"
import {
  buildAccountKeyResourceRuntimeKeyFromFacts,
  isAccountRuntimeKeyCompatibleWithModel,
} from "~/services/accounts/keys/accountRuntimeKeys"
import {
  fetchDisplayAccountRuntimeKeys,
  resolveDisplayAccountRuntimeKeySecret,
} from "~/services/accounts/utils/apiServiceRequest"
import { POINTS_KEY_FIELDS } from "~/services/apiAdapters/newApi/keys/qulinkKeyFields"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"

const siteType = SITE_TYPES.QULINK
const row = {
  id: "free:42",
  name: "Demo",
  hint: "sk-…123456",
  asset: "free",
  enabled: true,
  strategy: "fixed",
  routeChoice: "r",
  created: "2026-12-12T01:00:00Z",
  models: ["gpt-5.6"],
  cap: 1,
  capScope: "lifetime",
  remainingScopeMicro: 800000,
  spentTotalMicro: 200000,
}
const open = () =>
  getSiteTypeCapabilities(siteType).account!.keyResourceManagement!.open({
    account: { id: "a", siteType, name: "Qulink" },
    request: {
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      accountId: "a",
      baseUrl: "https://qulink.cyou",
      siteType,
      auth: { authType: AuthTypeEnum.Cookie, userId: "55" },
    },
  })

describe("Qulink points keys", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })
  it.each(["preview", "dispatch"])(
    "cancels key writes at %s without replaying them",
    async (stage) => {
      const controller = new AbortController()
      const payload = vi
        .spyOn(newApiFamilyRequests, "payload")
        .mockImplementation(async (request, { endpoint, options }) => {
          if (endpoint === "/api/points/wallets") {
            if (stage === "preview") controller.abort()
            return { token: "preview" }
          }
          if (options?.method === "POST") {
            request.observer?.onDispatch()
            controller.abort()
            request.abortSignal?.throwIfAborted()
            return { result: { deleted: true } }
          }
          return { keys: [row], micro_per_point: 1000000 }
        })
      const collection = await (await open()).openCollection("account")
      const ref = (await collection.list()).items[0]!.ref
      const result = collection.delete(ref, { signal: controller.signal })
      if (stage === "dispatch")
        await expect(result).rejects.toMatchObject({
          failure: { code: "mutation_state_uncertain" },
        })
      else
        await expect(result).rejects.toMatchObject({
          failure: { code: "aborted" },
        })
      expect(
        payload.mock.calls.filter(
          ([, options]) => options.options?.method === "POST",
        ),
      ).toHaveLength(stage === "preview" ? 0 : 1)
      expect(payload.mock.calls.at(-1)?.[0].abortSignal).toBe(controller.signal)
    },
  )
  it("binds each inventory, editor and secret read to its own caller", async () => {
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockImplementation(async (_request, { endpoint }) => {
        if (endpoint === "/api/points/catalogue")
          return {
            routeChoices: [
              { id: "r", asset: "free", public_code: "", models: ["a"] },
            ],
          }
        if (endpoint === "/api/points/wallets") return { token: "preview" }
        if (endpoint === "/api/points/key-secret")
          return { result: { keyId: row.id, secret: "sk-test" } }
        return { keys: [row], micro_per_point: 1000000 }
      })
    const session = await open()
    const collection = await session.openCollection("account")
    const signals = Array.from(
      { length: 4 },
      () => new AbortController().signal,
    )
    const ref = (await collection.list(undefined, { signal: signals[0] }))
      .items[0]!.ref
    await collection.openEditEditor(ref, { signal: signals[1] })
    const editor = await session.openCreateEditor("account", {
      signal: signals[2],
    })
    expect(editor.fields).toContainEqual(
      expect.objectContaining({
        options: expect.arrayContaining([{ value: "r", displayLabel: "r" }]),
      }),
    )
    await session.runtimeKey!.resolve(ref, { signal: signals[3] })
    const expected = [...signals, signals[3], signals[3]]
    expect(payload).toHaveBeenCalledTimes(expected.length)
    payload.mock.calls.forEach(([request], i) =>
      expect(request.abortSignal).toBe(expected[i]),
    )
  })
  it.each([AuthTypeEnum.Cookie, AuthTypeEnum.AccessToken])(
    "binds %s disclosure to the originating execution without promoting automatic inventory or reads",
    async (authType) => {
      const account = buildDisplaySiteData({
        siteType,
        authType,
        baseUrl: "https://qulink.cyou",
        token: authType === AuthTypeEnum.Cookie ? "" : "test-token",
      })
      const payload = vi
        .spyOn(newApiFamilyRequests, "payload")
        .mockImplementation(async (_request, { endpoint }) => {
          if (endpoint === "/api/points/keys")
            return { keys: [row], micro_per_point: 1000000 }
          if (endpoint === "/api/points/wallets") return { token: "preview" }
          if (endpoint === "/api/points/key-secret")
            return {
              success: true,
              data: { keyId: row.id, secret: "sk-fixture" },
            }
          throw new Error("Unexpected key operation")
        })
      const [key] = await fetchDisplayAccountRuntimeKeys(account)
      expect(
        payload.mock.calls[0]?.[0].protectionBypassExecution,
      ).toMatchObject({ kind: "automatic" })
      await resolveDisplayAccountRuntimeKeySecret(account, key!)
      expect(
        payload.mock.calls.at(-1)?.[0].protectionBypassExecution,
      ).toMatchObject({ kind: "automatic" })
      await resolveAccountKeyForUserCommand(account, key!)
      const [request, operation] = payload.mock.calls.at(-1)!
      expect(operation.endpoint).toBe("/api/points/key-secret")
      expect(request.forceTempWindow === true).toBe(
        authType === AuthTypeEnum.Cookie,
      )
      expect(request.protectionBypassExecution).toMatchObject(
        authType === AuthTypeEnum.Cookie
          ? { kind: "user_command", command: "manage_api_keys" }
          : { kind: "automatic" },
      )
    },
  )

  it("keeps point IDs, scoped models and status operations, and resolves only on demand", async () => {
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockResolvedValueOnce({ keys: [row], micro_per_point: 1000000 })
    const session = await open()
    const list = await (await session.openCollection("account")).list()
    expect(list.items[0]).toMatchObject({
      ref: { resourceId: "free:42" },
      displayName: "Demo",
      status: "enabled",
      actions: { canDisable: true, canUpdate: true, canDelete: true },
      fields: expect.arrayContaining([
        { fieldId: "strategy", kind: "text", value: "fixed" },
        { fieldId: "routeChoice", kind: "text", value: "r" },
      ]),
      runtimeKey: {
        createdAt: Date.parse(row.created),
        modelAccess: { groups: ["r"], allowedModelIds: ["gpt-5.6"] },
      },
    })
    expect(payload).toHaveBeenCalledTimes(1)
    payload
      .mockResolvedValueOnce({ keys: [row], micro_per_point: 1000000 })
      .mockResolvedValueOnce({ token: "preview" })
      .mockResolvedValueOnce({
        success: true,
        data: { keyId: row.id, secret: "sk-plaintext" },
      })
    expect(await session.runtimeKey!.resolve(list.items[0]!.ref)).toMatchObject(
      { secret: "sk-plaintext" },
    )
    expect(payload).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceTempWindow: true }),
      expect.objectContaining({
        endpoint: "/api/points/key-secret",
        options: expect.objectContaining({
          method: "POST",
          headers: { "x-preview-token": "preview" },
        }),
      }),
    )
  })
  it("can reveal the same key again after disabling it when the inventory still allows recovery", async () => {
    const inventory = (enabled: boolean) => ({
      keys: [{ ...row, enabled, secretAvailable: true }],
      micro_per_point: 1000000,
    })
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockResolvedValueOnce(inventory(true))
    const session = await open()
    const { items } = await (await session.openCollection("account")).list()
    expect(items[0]?.runtimeKey?.secretAvailable).toBe(true)

    for (const enabled of [true, true, false]) {
      payload
        .mockResolvedValueOnce(inventory(enabled))
        .mockResolvedValueOnce({ token: "preview" })
        .mockResolvedValueOnce({
          success: true,
          data: { keyId: row.id, secret: "sk-demo", existing: true },
        })
      expect(await session.runtimeKey!.resolve(items[0]!.ref)).toMatchObject({
        secret: "sk-demo",
      })
    }
    expect(
      payload.mock.calls.filter(
        ([, request]) => request.endpoint === "/api/points/key-secret",
      ),
    ).toHaveLength(3)
  })

  it("keeps mixed inventory manageable without revealing an unavailable secret or inventing a model scope", async () => {
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockResolvedValue({
        micro_per_point: 1000000,
        keys: [
          row,
          {
            ...row,
            id: "free:43",
            secretAvailable: false,
            modelScopeStatus: "unavailable",
            models: undefined,
          },
          {
            ...row,
            id: "free:44",
            modelScopeStatus: "unavailable",
            models: [],
          },
          { ...row, id: "free:45", models: [] },
        ],
      })
    const session = await open()
    const { items } = await (await session.openCollection("account")).list()
    expect(items).toHaveLength(4)
    const hidden = items[1]!
    expect(hidden.actions).toMatchObject({
      canDisable: true,
      canUpdate: true,
      canDelete: true,
    })
    expect(hidden.runtimeKey?.secretAvailable).toBe(false)
    expect(
      buildAccountKeyResourceRuntimeKeyFromFacts(
        buildDisplaySiteData({ siteType }),
        hidden,
      ).capabilities,
    ).toMatchObject({ copy: false, verify: false, export: false })
    expect(hidden.runtimeKey?.modelAccess.allowedModelIds).toBeUndefined()
    expect(items[2]?.runtimeKey?.modelAccess.allowedModelIds).toBeUndefined()
    const unspecified = buildAccountKeyResourceRuntimeKeyFromFacts(
      buildDisplaySiteData({ siteType }),
      items[3]!,
    )
    expect(unspecified.modelAccess.allowedModelIds).toBeUndefined()
    expect(
      isAccountRuntimeKeyCompatibleWithModel(unspecified, { id: "gpt-5.6" }),
    ).toBe(false)
    expect(await session.runtimeKey!.resolve(hidden.ref)).toEqual({
      kind: "unavailable",
    })
    expect(
      payload.mock.calls.every(
        ([, request]) => request.endpoint === "/api/points/keys",
      ),
    ).toBe(true)
  })

  it("creates with selected catalogue models and a lifetime cap then renames, toggles and deletes by opaque ID", async () => {
    let current = { ...row }
    const writes: Record<string, unknown>[] = []
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockImplementation(async (_request, { endpoint, options }) => {
        if (endpoint === "/api/points/wallets") return { token: "preview" }
        if (endpoint === "/api/points/catalogue")
          return {
            key_cap_max_points: 1250,
            routeChoices: [
              {
                id: "r",
                asset: "free",
                public_code: "P1",
                models: ["gpt-5.6"],
              },
            ],
          }
        if (!options?.method)
          return { keys: [current], micro_per_point: 1000000 }
        const body = JSON.parse(String(options.body))
        writes.push(body)
        if (endpoint === "/api/points/keys")
          return { result: current, micro_per_point: 1000000 }
        if (body.name) current = { ...current, name: body.name }
        if (typeof body.enabled === "boolean")
          current = { ...current, enabled: body.enabled }
        return {
          result: { ...body, id: body.keyId, deleted: true, updated: true },
        }
      })
    const session = await open()
    const editor = await session.openCreateEditor("account")
    expect(
      editor.validate({
        ...editor.initialValues,
        [POINTS_KEY_FIELDS.Models]: [],
      }),
    ).toMatchObject({ valid: false })
    expect(
      editor.validate({
        ...editor.initialValues,
        [POINTS_KEY_FIELDS.Cap]: 1251,
      }),
    ).toMatchObject({ valid: false })
    expect(
      editor.validate({ ...editor.initialValues, name: " " }),
    ).toMatchObject({ valid: false })
    expect(
      editor.validate({
        ...editor.initialValues,
        [POINTS_KEY_FIELDS.Route]: "removed",
      }),
    ).toMatchObject({ valid: false })
    const creating = new AbortController()
    const result = await editor.submit(
      {
        ...editor.initialValues,
        name: "Demo",
        [POINTS_KEY_FIELDS.Cap]: 1,
      },
      { signal: creating.signal },
    )
    expect(payload.mock.calls.at(-1)?.[0].abortSignal).toBe(creating.signal)
    const ref = result.facts!.ref
    expect(writes[0]).toMatchObject({
      name: "Demo",
      asset: "free",
      models: ["gpt-5.6"],
      strategy: "marketplace",
      cap: 1,
      capScope: "total",
      operationId: expect.any(String),
    })
    const collection = await session.openCollection("account")
    const edit = await collection.openEditEditor(ref)
    expect(edit.initialValues).toEqual({ name: "Demo" })
    current = { ...current, enabled: false }
    const updating = new AbortController()
    const renamed = await edit.submit(
      { name: "Changed" },
      { signal: updating.signal },
    )
    for (const [request] of payload.mock.calls.slice(-3))
      expect(request.abortSignal).toBe(updating.signal)
    expect(renamed.facts).toMatchObject({
      displayName: "Changed",
      status: "disabled",
    })
    expect(writes[1]).toEqual({
      keyId: row.id,
      name: "Changed",
      operationId: expect.any(String),
    })
    for (const action of ["enable", "disable"] as const) {
      const status = await collection.openEditEditor(ref, undefined, { action })
      expect((await status.submit({})).facts?.status).toBe(
        action === "enable" ? "enabled" : "disabled",
      )
    }
    await collection.delete(ref)
    expect(writes.at(-1)).toEqual({
      keyId: row.id,
      operationId: expect.any(String),
    })
    expect(new Set(writes.map((w) => w.operationId)).size).toBe(5)
  })

  it("distinguishes an unlimited key from an unknown cap and rejects a malformed reference before reveal", async () => {
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockResolvedValueOnce({
        keys: [
          {
            ...row,
            cap: null,
            capScope: "unlimited",
            routingPreference: "stability_first",
          },
          { ...row, id: "free:43", cap: null },
        ],
        micro_per_point: 1000000,
      })
    const session = await open()
    const { items } = await (await session.openCollection("account")).list()
    expect(items).toMatchObject([
      { displayFacts: [{ budget: { limitState: "unlimited" } }] },
      { displayFacts: [{ budget: { limitState: "unknown" } }] },
    ])
    expect(
      await session.runtimeKey!.resolve({
        ...items[0]!.ref,
        resourceId: "foreign:42",
      }),
    ).toMatchObject({ kind: "unavailable" })
    expect(payload).toHaveBeenCalledOnce()
  })

  it("reports an uncertain rename without retrying when accepted state cannot be refreshed", async () => {
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockImplementation(async (_, { endpoint, options }) => {
        if (endpoint === "/api/points/wallets") return { token: "preview" }
        if (options?.method === "POST")
          return { result: { id: row.id, name: "Changed" } }
        return {
          keys: payload.mock.calls.some(
            ([, options]) => options.options?.method === "POST",
          )
            ? []
            : [row],
          micro_per_point: 1000000,
        }
      })
    const collection = await (await open()).openCollection("account")
    const ref = (await collection.list()).items[0]!.ref
    const editor = await collection.openEditEditor(ref)
    await expect(editor.submit({ name: "Changed" })).rejects.toMatchObject({
      failure: { code: "mutation_state_uncertain" },
    })
    expect(
      payload.mock.calls.filter(
        ([, params]) => params.options?.method === "POST",
      ),
    ).toHaveLength(1)
  })
  it.each([{ id: "invalid" }, { asset: "paid" }, { enabled: "false" }])(
    "rejects malformed inventory rows %j",
    async (fields) => {
      vi.spyOn(newApiFamilyRequests, "payload").mockResolvedValueOnce({
        keys: [{ ...row, ...fields }],
        micro_per_point: 1000000,
      })
      const collection = await (await open()).openCollection("account")
      await expect(collection.list()).rejects.toThrow()
    },
  )
  it.each(["missing-token", "wrong-result", "missing-result"])(
    "does not retry an unconfirmed rename (%s)",
    async (reason) => {
      const payload = vi
        .spyOn(newApiFamilyRequests, "payload")
        .mockImplementation(async (_, { endpoint, options }) => {
          if (endpoint === "/api/points/wallets")
            return reason === "missing-token" ? {} : { token: "preview" }
          if (options?.method === "POST")
            return reason === "wrong-result"
              ? { result: { id: row.id, name: "other" } }
              : {}
          return { keys: [row], micro_per_point: 1000000 }
        })
      const collection = await (await open()).openCollection("account")
      const editor = await collection.openEditEditor(
        (await collection.list()).items[0]!.ref,
      )
      await expect(editor.submit({ name: "Changed" })).rejects.toThrow()
      expect(
        payload.mock.calls.filter(
          ([, params]) => params.options?.method === "POST",
        ),
      ).toHaveLength(reason === "missing-token" ? 0 : 1)
    },
  )

  it("rejects a reveal for a different key without retrying the operation", async () => {
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockResolvedValueOnce({ keys: [row], micro_per_point: 1000000 })
      .mockResolvedValueOnce({ keys: [row], micro_per_point: 1000000 })
      .mockResolvedValueOnce({ token: "preview" })
      .mockResolvedValueOnce({
        success: true,
        data: { keyId: "free:43", secret: "sk-unrelated" },
      })
    const session = await open()
    const list = await (await session.openCollection("account")).list()
    const result = await session.runtimeKey!.resolve(list.items[0]!.ref)
    expect(result).not.toHaveProperty("secret")
    expect(payload).toHaveBeenCalledTimes(4)
  })
  it("scopes model-list creation to the selected route and its available models", async () => {
    vi.spyOn(newApiFamilyRequests, "payload").mockResolvedValueOnce({
      routeChoices: [
        { id: "r", asset: "free", public_code: "P1", models: ["gpt-5.6"] },
        { id: "r2", asset: "free", public_code: "P2", models: ["other"] },
      ],
    })
    const editor = await (
      await open()
    ).openCreateEditor("account", undefined, { preferredGroup: "r" })
    expect(editor.initialValues).toMatchObject({
      pointsRoute: "r",
      models: ["gpt-5.6"],
    })
  })

  it("limits fixed routes to their own models and allows an explicit unlimited cap", async () => {
    const payload = vi
      .spyOn(newApiFamilyRequests, "payload")
      .mockResolvedValueOnce({
        routeChoices: [
          { id: "r", asset: "free", public_code: "P1", models: ["gpt-5.6"] },
          { id: "r2", asset: "free", public_code: "P1", models: ["second"] },
        ],
      })
    const session = await open()
    const editor = await session.openCreateEditor("account")
    const field = editor.fields.find(
      (f) => f.fieldId === POINTS_KEY_FIELDS.Route,
    )
    const routes = field && "options" in field ? (field.options ?? []) : []
    expect(routes.map((r) => r.value)).toEqual(["marketplace", "r", "r2"])
    const values = {
      ...editor.initialValues,
      [POINTS_KEY_FIELDS.Route]: "r",
      [POINTS_KEY_FIELDS.Unlimited]: true,
    }
    expect(editor.validate(values)).toMatchObject({ valid: false })
    payload
      .mockResolvedValueOnce({ token: "preview" })
      .mockResolvedValueOnce({ result: row, micro_per_point: 1000000 })
    await editor.submit({ ...values, [POINTS_KEY_FIELDS.Models]: ["gpt-5.6"] })
    expect(
      JSON.parse(String(payload.mock.calls.at(-1)?.[1].options?.body)),
    ).toMatchObject({
      strategy: "fixed",
      routeChoice: "r",
      models: ["gpt-5.6"],
      cap: null,
      capScope: "unlimited",
    })
  })
})
