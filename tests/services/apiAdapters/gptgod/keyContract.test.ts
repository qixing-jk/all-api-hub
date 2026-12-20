import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { RESOURCE_FIELD_TYPES } from "~/services/apiAdapters/contracts/resourceNative"
import {
  createGptGodKeyEditor,
  GPTGOD_KEY_FIELD_IDS as field,
  toGptGodKeySnapshot,
  toGptGodKeyWrite,
} from "~/services/apiAdapters/gptgod/keyResourceEditor"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import {
  joinGptGodList,
  joinGptGodModels,
  splitGptGodList,
  type GptGodApiKey,
} from "~/services/apiService/gptgod/type"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

/**
 * Field formats verified live on 2026-11-03 (disposable keys, cleaned up),
 * with update semantics refreshed from the official 2026-11-27 console bundle:
 *
 * - `models` is a `|`-joined allow-list. The console's own tag input joins on
 *   `|` and its render splits on `|`; a comma-joined value round-trips as one
 *   literal model id.
 * - `ip_whitelist` is stored comma-joined, but the console splits typed input on
 *   `, ; whitespace` and newlines, and the server normalises them.
 * - Updates send only changed fields; omission preserves the current value.
 *   Explicit null, zero and empty strings still clear or exhaust restrictions.
 * - An update that sends `is_admin: 0` re-reads as 0.
 */

const origin = "https://gptgod.online"
const userId = "66348"
const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
  baseUrl: origin,
  accountId: "saved",
  auth: { authType: AuthTypeEnum.Cookie, userId },
}
const respond = (data: unknown, msg = "ok") =>
  HttpResponse.json({ code: 0, msg, data })

const groups = [
  {
    code: "default",
    name: "默认分组",
    is_default: 1,
    model_count: 235,
    models: ["*"],
  },
  {
    code: "codex",
    name: "codex",
    is_default: 0,
    model_count: 1,
    models: ["gpt-5.5"],
  },
]

const baseKey: GptGodApiKey = {
  id: 29735,
  title: "work",
  secret: "sk-sample-secret-value",
  tokens: null,
  models: "",
  is_admin: 0,
  group_code: "default",
  create_time: "2026-10-28 20:25:29",
  ip_whitelist: "",
}

beforeEach(async () => {
  const boundary = installCookieTransport("EGG_SESS", "gptgod.online")
  const cookie = (await browser.cookies.getAll({}))[0]!
  boundary.cookies.mockResolvedValue([
    { ...cookie, domain: "gptgod.online", name: "EGG_SESS" },
  ])
  server.use(
    http.get(`${origin}/api/user/groups`, () => respond(groups)),
    http.get(`${origin}/api/user/info`, () =>
      respond({
        uid: 66348,
        email: "owner@example.invalid",
        tokens: 10000,
        checkin: false,
      }),
    ),
  )
})

afterEach(() => vi.restoreAllMocks())

describe("GPT-GOD key field separators", () => {
  it("joins the model allow-list with the console's pipe separator", () => {
    expect(joinGptGodModels(["claude-opus-5", "claude-sonnet-5"])).toBe(
      "claude-opus-5|claude-sonnet-5",
    )
    expect(
      toGptGodKeyWrite({ ...toGptGodKeySnapshot(baseKey), models: ["a", "b"] })
        .models,
    ).toBe("a|b")
  })

  it("reads pipe-joined and legacy comma-joined model lists", () => {
    expect(splitGptGodList("claude-opus-5|claude-sonnet-5")).toEqual([
      "claude-opus-5",
      "claude-sonnet-5",
    ])
    // A key saved by an older extension build used commas.
    expect(splitGptGodList("claude-opus-5,claude-sonnet-5")).toEqual([
      "claude-opus-5",
      "claude-sonnet-5",
    ])
  })

  it("splits IP allow-list entries on the console's separators", () => {
    expect(splitGptGodList("192.0.2.1\n198.51.100.7")).toEqual([
      "192.0.2.1",
      "198.51.100.7",
    ])
    expect(splitGptGodList("192.0.2.1;198.51.100.7 203.0.113.9")).toEqual([
      "192.0.2.1",
      "198.51.100.7",
      "203.0.113.9",
    ])
    expect(joinGptGodList(["192.0.2.1", "198.51.100.7"])).toBe(
      "192.0.2.1,198.51.100.7",
    )
  })
})

const session = () =>
  getSiteTypeCapabilities(
    SITE_TYPES.GPTGOD,
  ).account!.keyResourceManagement!.open({
    account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
    request,
  })

describe("GPT-GOD management permission", () => {
  it("keeps an existing management key's permission on an unrelated edit", async () => {
    const adminKey: GptGodApiKey = { ...baseKey, is_admin: 1 }
    let persisted = adminKey
    const write = vi.fn(
      async ({ request: httpRequest }: { request: Request }) => {
        const body = (await httpRequest.json()) as Partial<GptGodApiKey>
        persisted = {
          ...persisted,
          ...body,
        }
        return respond(undefined)
      },
    )
    server.use(
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [persisted], total: 1 }),
      ),
      http.post(`${origin}/api/user/api/update`, write),
    )

    const collection = await (await session()).openCollection("account")
    const row = (await collection.list()).items[0]!
    const editor = await collection.openEditEditor(row.ref, undefined, {
      snapshot: row,
    })
    await editor.submit({
      ...editor.initialValues,
      [field.Name]: "renamed",
    })
    expect(persisted.is_admin).toBe(1)
  })

  it("exposes management permission as an editable field so a user can change it", async () => {
    const editor = await (await session()).openCreateEditor("account")
    expect(editor.fields.map(({ fieldId }) => fieldId)).toContain(field.Admin)
  })

  it("uses the default group label unless creation supplies a name", async () => {
    const keys = await session()
    const standard = await keys.openCreateEditor("account")
    expect(standard.initialValues[field.Name]).toBe("默认分组 group (auto)")
    const named = await keys.openCreateEditor("account", undefined, {
      nameHint: "Project key",
    })
    expect(named.initialValues[field.Name]).toBe("Project key")
  })

  it("creates a model key in its selected group and rejects groups outside the selection", async () => {
    const write = vi.fn(async ({ request: incoming }: { request: Request }) => {
      expect(await incoming.json()).toMatchObject({
        title: "codex group (auto)",
        group_code: "codex",
        is_admin: 0,
      })
      return respond({ id: 29736, secret: "sk-created-key-secret" })
    })
    server.use(
      http.post(`${origin}/api/user/api/create`, write),
      http.post(`${origin}/api/user/api/list`, () =>
        respond({
          rows: [{ ...baseKey, id: 29736, group_code: "codex" }],
          total: 1,
        }),
      ),
    )

    const editor = await (
      await session()
    ).openCreateEditor("account", undefined, {
      preferredGroup: "codex",
      allowedGroups: ["codex"],
    })
    const groupField = editor.fields.find(
      ({ fieldId }) => fieldId === field.Group,
    )
    expect(
      groupField?.type === RESOURCE_FIELD_TYPES.Select && groupField.options,
    ).toEqual([expect.objectContaining({ value: "codex" })])
    expect(
      editor.validate({ ...editor.initialValues, [field.Group]: "default" })
        .valid,
    ).toBe(false)

    await editor.submit(editor.initialValues)
    expect(write).toHaveBeenCalledOnce()
  })

  it("requires a new group choice when the selected group disappeared", async () => {
    const write = vi.fn(() =>
      respond({ id: 29736, secret: "sk-created-key-secret" }),
    )
    server.use(http.post(`${origin}/api/user/api/create`, write))
    const editor = await (
      await session()
    ).openCreateEditor("account", undefined, {
      preferredGroup: "removed",
      allowedGroups: ["removed", "default"],
    })

    expect(editor.initialValues[field.Group]).toBe("")
    expect(editor.initialValues[field.Name]).toBe("default key (auto)")
    expect(editor.validate(editor.initialValues).valid).toBe(false)
    await expect(editor.submit(editor.initialValues)).rejects.toThrow()
    expect(write).not.toHaveBeenCalled()
  })

  it("never raises permission implicitly: a regular create keeps is_admin 0", async () => {
    const write = vi.fn(
      async ({ request: httpRequest }: { request: Request }) => {
        const body = (await httpRequest.json()) as Record<string, unknown>
        expect(body.is_admin).toBe(0)
        return respond({ id: 29736, secret: "sk-created-key-secret" })
      },
    )
    server.use(
      http.post(`${origin}/api/user/api/create`, write),
      http.post(`${origin}/api/user/api/list`, () =>
        respond({
          rows: [{ ...baseKey, id: 29736, title: "fresh" }],
          total: 1,
        }),
      ),
    )
    const editor = await (await session()).openCreateEditor("account")
    await editor.submit({ ...editor.initialValues, [field.Name]: "fresh" })
    expect(write).toHaveBeenCalledOnce()
  })
})

describe("GPT-GOD update write shape", () => {
  it("rejects a concurrent budget change when setting an unlimited key to zero", async () => {
    let persisted: GptGodApiKey = { ...baseKey, tokens: null }
    const write = vi.fn(() => respond(undefined))
    server.use(
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [persisted], total: 1 }),
      ),
      http.post(`${origin}/api/user/api/update`, write),
    )
    const collection = await (
      await getSiteTypeCapabilities(
        SITE_TYPES.GPTGOD,
      ).account!.keyResourceManagement!.open({
        account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
        request,
      })
    ).openCollection("account")
    const row = (await collection.list()).items[0]!
    const editor = await collection.openEditEditor(row.ref, undefined, {
      snapshot: row,
    })
    persisted = { ...persisted, tokens: 500 }

    await expect(
      editor.submit({
        ...editor.initialValues,
        [field.Unlimited]: false,
        [field.Credits]: 0,
      }),
    ).rejects.toMatchObject({
      failure: { code: "resource_changed" },
      mutationCertainty: "not-applied",
    })
    expect(write).not.toHaveBeenCalled()
    expect(persisted.tokens).toBe(500)
  })

  it("keeps a lost zero-budget write uncertain when readback has a different finite budget", async () => {
    let persisted: GptGodApiKey = { ...baseKey, tokens: null }
    let submitted: unknown
    const write = vi.fn(async ({ request: incoming }: { request: Request }) => {
      submitted = await incoming.json()
      // Another editor sets a finite budget while this write loses its response.
      // Merely observing a finite budget cannot confirm the requested zero.
      persisted = { ...persisted, tokens: 500 }
      return HttpResponse.error()
    })
    server.use(
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [persisted], total: 1 }),
      ),
      http.post(`${origin}/api/user/api/update`, write),
    )
    const collection = await (
      await getSiteTypeCapabilities(
        SITE_TYPES.GPTGOD,
      ).account!.keyResourceManagement!.open({
        account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
        request,
      })
    ).openCollection("account")
    const row = (await collection.list()).items[0]!
    const editor = await collection.openEditEditor(row.ref, undefined, {
      snapshot: row,
    })

    await expect(
      editor.submit({
        ...editor.initialValues,
        [field.Unlimited]: false,
        [field.Credits]: 0,
      }),
    ).rejects.toMatchObject({
      failure: { code: "mutation_state_uncertain" },
    })
    expect(write).toHaveBeenCalledOnce()
    expect(submitted).toEqual({ id: baseKey.id, tokens: 0 })
    expect(persisted.tokens).toBe(500)
  })

  it("preserves concurrent untouched limits and permissions during a rename", async () => {
    let persisted = {
      ...baseKey,
      tokens: 1000,
      models: "gpt-original",
      ip_whitelist: "192.0.2.1",
      is_admin: 1,
      status: 1,
      expire_time: "2027-01-01 12:00:00",
    }
    server.use(
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [persisted], total: 1 }),
      ),
      http.post(
        `${origin}/api/user/api/update`,
        async ({ request: incoming }) => {
          const patch = (await incoming.json()) as Partial<typeof persisted>
          // Inference and a native edit can land after the editor's fresh read.
          // The current console updates only supplied fields, including null/0.
          persisted = {
            ...persisted,
            tokens: 900,
            models: "gpt-restricted",
            ip_whitelist: "198.51.100.7",
            is_admin: 0,
            status: 0,
            expire_time: "2026-12-01 12:00:00",
            ...patch,
          }
          return respond(undefined)
        },
      ),
    )
    const collection = await (
      await getSiteTypeCapabilities(
        SITE_TYPES.GPTGOD,
      ).account!.keyResourceManagement!.open({
        account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
        request,
      })
    ).openCollection("account")
    const row = (await collection.list()).items[0]!
    const editor = await collection.openEditEditor(row.ref, undefined, {
      snapshot: row,
    })

    await editor.submit({ ...editor.initialValues, [field.Name]: "renamed" })

    expect(persisted).toMatchObject({
      title: "renamed",
      tokens: 900,
      models: "gpt-restricted",
      ip_whitelist: "198.51.100.7",
      is_admin: 0,
      status: 0,
      expire_time: "2026-12-01 12:00:00",
    })
  })

  it("sends only changed fields using the current console patch contract", async () => {
    let persisted: GptGodApiKey = baseKey
    let submitted: unknown
    server.use(
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [persisted], total: 1 }),
      ),
      http.post(
        `${origin}/api/user/api/update`,
        async ({ request: httpRequest }) => {
          const body = (await httpRequest.json()) as Record<string, unknown>
          submitted = body
          persisted = { ...persisted, title: String(body.title) }
          return respond(undefined)
        },
      ),
    )
    const collection = await (
      await getSiteTypeCapabilities(
        SITE_TYPES.GPTGOD,
      ).account!.keyResourceManagement!.open({
        account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
        request,
      })
    ).openCollection("account")
    const row = (await collection.list()).items[0]!
    const editor = await collection.openEditEditor(row.ref, undefined, {
      snapshot: row,
    })
    await editor.submit({ ...editor.initialValues, [field.Name]: "renamed" })
    expect(submitted).toEqual({ id: 29735, title: "renamed" })
  })

  it.each([0, null])(
    "keeps explicit clearing values when changing a credit budget to %s",
    async (tokens) => {
      let persisted: GptGodApiKey = {
        ...baseKey,
        tokens: 1000,
        models: "gpt-original",
        ip_whitelist: "192.0.2.1",
        is_admin: 1,
      }
      server.use(
        http.post(`${origin}/api/user/api/list`, () =>
          respond({ rows: [persisted], total: 1 }),
        ),
        http.post(
          `${origin}/api/user/api/update`,
          async ({ request: incoming }) => {
            const patch = (await incoming.json()) as Partial<GptGodApiKey>
            expect(patch).toEqual({
              id: 29735,
              tokens,
              models: "",
              ip_whitelist: "",
              is_admin: 0,
            })
            persisted = { ...persisted, ...patch }
            return respond(undefined)
          },
        ),
      )
      const collection = await (
        await getSiteTypeCapabilities(
          SITE_TYPES.GPTGOD,
        ).account!.keyResourceManagement!.open({
          account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
          request,
        })
      ).openCollection("account")
      const row = (await collection.list()).items[0]!
      const editor = await collection.openEditEditor(row.ref, undefined, {
        snapshot: row,
      })
      await editor.submit({
        ...editor.initialValues,
        [field.Unlimited]: tokens === null,
        [field.Credits]: 0,
        [field.Models]: [],
        [field.IpWhitelist]: "",
        [field.Admin]: false,
      })
      expect(persisted).toMatchObject({
        tokens,
        models: "",
        ip_whitelist: "",
        is_admin: 0,
      })
    },
  )

  it("rejects an out-of-range credit budget before dispatch", async () => {
    const write = vi.fn(() => respond(undefined))
    server.use(
      http.post(`${origin}/api/user/api/list`, () =>
        respond({ rows: [baseKey], total: 1 }),
      ),
      http.post(`${origin}/api/user/api/update`, write),
    )
    const collection = await (
      await getSiteTypeCapabilities(
        SITE_TYPES.GPTGOD,
      ).account!.keyResourceManagement!.open({
        account: { id: "saved", siteType: SITE_TYPES.GPTGOD },
        request,
      })
    ).openCollection("account")
    const row = (await collection.list()).items[0]!
    const editor = await collection.openEditEditor(row.ref, undefined, {
      snapshot: row,
    })
    await expect(
      editor.submit({
        ...editor.initialValues,
        [field.Unlimited]: false,
        [field.Credits]: -1,
      }),
    ).rejects.toMatchObject({
      failure: { code: "validation_failed" },
    })
    expect(write).not.toHaveBeenCalled()
  })
})

describe("GPT-GOD key restrictions and recovery", () => {
  const group = {
    code: "basic",
    name: "Basic",
    modelCount: 1,
    isDefault: false,
    models: ["one"],
  }
  const editor = createGptGodKeyEditor({
    request,
    groups: [group],
    intent: { modelContext: { modelId: "one" } },
  })
  it("uses the first available group and preserves the model intent in a partial draft", () => {
    expect(editor.initialValues).toMatchObject({
      [field.Group]: "basic",
      [field.Models]: ["one"],
    })
    expect(
      editor.buildCommand({ [field.Unlimited]: false }).values,
    ).toMatchObject({
      name: "",
      groupCode: "",
      models: ["one"],
      credits: 0,
      ipWhitelist: "",
    })
    const empty = createGptGodKeyEditor({ request, groups: [] })
    expect(empty.initialValues[field.Group]).toBe("default")
    expect(
      createGptGodKeyEditor({
        request,
        groups: [group],
        intent: { allowedGroups: [] },
      }).initialValues[field.Group],
    ).toBe("")
  })
  it.each([
    [field.Name, " "],
    [field.Unlimited, "true"],
    [field.Group, " "],
    [field.Models, "one"],
    [field.Models, [" "]],
    [field.IpWhitelist, 42],
    [field.IpWhitelist, "256.0.0.1"],
    [field.IpWhitelist, "192.0.2.1/33"],
    [field.IpWhitelist, "localhost"],
    [
      field.IpWhitelist,
      Array.from({ length: 101 }, (_, i) => "192.0.2." + i).join(","),
    ],
    [field.Admin, 1],
  ] as const)("rejects invalid values on %s (%#)", (fieldId, value) => {
    expect(
      editor.validate({ ...editor.initialValues, [fieldId]: value }),
    ).toMatchObject({ valid: false, issues: [{ fieldId }] })
  })
  it("accepts IPv4, IPv6 and CIDR lists", () => {
    const unrestricted = { ...editor.initialValues }
    delete unrestricted[field.IpWhitelist]
    expect(editor.validate(unrestricted)).toEqual({ valid: true })
    expect(
      editor.validate({
        ...editor.initialValues,
        [field.IpWhitelist]: "192.0.2.0/24; 2001:db8::/64,192.0.2.3",
      }),
    ).toEqual({ valid: true })
  })
  it("loads wildcard model options with cancellation and ignores unrelated fields", async () => {
    server.use(
      http.get(origin + "/api/user/models", () => respond([{ model: "one" }])),
    )
    const load = editor.loadOptions!
    await expect(load(field.Name, {})).resolves.toEqual([])
    await expect(load(field.Models, {})).resolves.toEqual([])
    await expect(
      load(
        field.Models,
        { [field.Group]: "default" },
        { signal: new AbortController().signal },
      ),
    ).resolves.toEqual([{ value: "one", displayLabel: "one" }])
  })
  it("sends configured restrictions when creating a finite key", async () => {
    let body: unknown
    server.use(
      http.post(origin + "/api/user/api/create", async ({ request }) => {
        body = await request.json()
        return respond({ id: 456, secret: "sk-sample-only-key" })
      }),
    )
    const form = await (await session()).openCreateEditor("account")
    await form.submit({
      ...form.initialValues,
      [field.Unlimited]: false,
      [field.Credits]: 250,
      [field.Models]: ["one", "two"],
      [field.IpWhitelist]: "192.0.2.1",
    })
    expect(body).toMatchObject({
      tokens: 250,
      models: "one|two",
      ip_whitelist: "192.0.2.1",
    })
  })
  it("keeps a nameless inventory row identifiable and deletes its exact ID", async () => {
    let body: unknown
    server.use(
      http.post(origin + "/api/user/api/list", () =>
        respond({ rows: [{ ...baseKey, title: "" }], total: 1 }),
      ),
      http.delete(origin + "/api/user/api/delete", async ({ request }) => {
        body = await request.json()
        return respond(null)
      }),
    )
    const keys = await session()
    const scope = await keys.resolveDefaultScope()
    const collection = await keys.openCollection(scope.scopeKey)
    const row = (
      await collection.list(undefined, { signal: new AbortController().signal })
    ).items[0]!
    expect(row.displayName).toBe("Key " + baseKey.id)
    await expect(keys.runtimeKey!.resolve(row.ref)).resolves.toMatchObject({
      kind: "unavailable",
    })
    await expect(
      collection.get({ ...row.ref, resourceId: " " }),
    ).rejects.toThrow()
    await collection.delete(row.ref)
    expect(body).toEqual({ id: baseKey.id })
  })
  it.each(["rejected", "offline", "missing", "converged"] as const)(
    "handles %s rename readback without replaying a write",
    async (mode) => {
      let persisted = baseKey
      const write = vi.fn(() =>
        mode === "rejected"
          ? HttpResponse.json({ code: -10, msg: "denied" })
          : respond(null),
      )
      server.use(
        http.post(origin + "/api/user/api/list", () => {
          if (write.mock.calls.length && mode === "offline")
            return HttpResponse.error()
          return respond(
            write.mock.calls.length
              ? { rows: [], total: 0 }
              : { rows: [persisted], total: 1 },
          )
        }),
        http.post(origin + "/api/user/api/update", write),
      )
      const collection = await (await session()).openCollection("account")
      const row = (await collection.list()).items[0]!
      const form = await collection.openEditEditor(row.ref, undefined, {
        snapshot: row,
      })
      if (mode === "converged") persisted = { ...baseKey, title: "renamed" }
      const result = form.submit({
        ...form.initialValues,
        [field.Name]: "renamed",
      })
      if (mode === "converged") await expect(result).resolves.toBeDefined()
      else
        await expect(result).rejects.toMatchObject({
          failure:
            mode === "rejected"
              ? { message: "denied" }
              : { code: "mutation_state_uncertain" },
        })
      expect(write).toHaveBeenCalledTimes(mode === "converged" ? 0 : 1)
    },
  )
})
