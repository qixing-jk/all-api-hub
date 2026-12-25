import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { MIDCODE_KEY_EDITOR_FIELDS as midcodeFields } from "~/services/apiAdapters/midcode/keyResourceFields"
import { midcodeKeyResources } from "~/services/apiAdapters/midcode/keyResources"
import {
  encodeMidcodeCredentials,
  MIDCODE_ENDPOINTS,
  MIDCODE_OFFICIAL_PRICE_STATUSES,
} from "~/services/apiService/midcode/constants"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const origin = "https://midcode.example.invalid"
const accountToken = "a".repeat(64)

const profile = {
  id: 404,
  username: "limb",
  email: "",
  role: "user",
  group: "",
}

/** The raw wire row the console list route answers with. */
const wireRow = {
  id: 511,
  name: "existing",
  key_type: "low_price",
  key_prefix: "370f3bcd0891",
  raw_key: "b".repeat(64),
  viewable: true,
  is_active: true,
  total_consumed: 2_000_000,
  today_consumed: 1_000_000,
  model_groups: [
    {
      id: 2064,
      api_key_id: 511,
      group_id: 6,
      priority: 1,
      group: {
        id: 6,
        code: "claude",
        name: "claude",
        model_provider: "Anthropic",
        model_count: 9,
        is_active: true,
      },
    },
  ],
  needs_group_binding: false,
  last_used_at: "2026-10-27T12:00:00Z",
  created_at: "2026-10-20T12:00:00Z",
}

const groups = [
  {
    id: 6,
    code: "claude",
    name: "claude",
    model_provider: "Anthropic",
    model_count: 9,
    is_active: true,
  },
  {
    id: 3,
    code: "gpt-plus",
    name: "gpt-plus",
    model_provider: "OpenAI",
    model_count: 6,
    is_active: true,
  },
]

const openSession = async (accessToken = accountToken) =>
  await midcodeKeyResources.open({
    account: {
      id: "midcode-account",
      name: "MidCode",
      siteType: SITE_TYPES.MIDCODE,
    },
    request: {
      directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
      accountId: "midcode-account",
      baseUrl: origin,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        userId: "404",
        accessToken,
      },
    },
  })
const openCollection = async () =>
  (await openSession()).openCollection("account")

const ref = {
  accountId: "midcode-account",
  siteType: SITE_TYPES.MIDCODE,
  scopeKey: "account",
  resourceId: "511",
}

const mockKeys = (rows: object[]) =>
  server.use(
    http.get(`${origin}${MIDCODE_ENDPOINTS.Keys}`, () =>
      HttpResponse.json({
        api_keys: rows.map((row) => ({ ...wireRow, ...row })),
      }),
    ),
  )

describe("MidCode key resources", () => {
  beforeEach(() => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Profile}`, () =>
        HttpResponse.json(profile),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.ModelGroups}`, () =>
        HttpResponse.json({ groups }),
      ),
    )
  })
  afterEach(() => vi.restoreAllMocks())

  it("refuses key management when the credential belongs to another saved identity", async () => {
    const inventory = vi.fn(() => HttpResponse.json({ api_keys: [wireRow] }))
    const create = vi.fn(() => HttpResponse.json({ key: "c".repeat(64) }))
    const remove = vi.fn(() => HttpResponse.json({ message: "deleted" }))
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Profile}`, () =>
        HttpResponse.json({ ...profile, id: 405 }),
      ),
      http.get(`${origin}${MIDCODE_ENDPOINTS.Keys}`, inventory),
      http.post(`${origin}${MIDCODE_ENDPOINTS.Keys}`, create),
      http.delete(`${origin}${MIDCODE_ENDPOINTS.Keys}/511`, remove),
    )
    await expect(openSession()).rejects.toMatchObject({
      failure: {
        code: "authentication_failed",
        message: "MidCode account identity mismatch",
      },
    })
    expect(inventory).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it("offers the console's own groups as ordered options", async () => {
    const editor = await (await openSession()).openCreateEditor("account")
    const groupField = editor.fields.find(
      (field): field is Extract<typeof field, { options: unknown }> =>
        "options" in field && field.fieldId === midcodeFields.Groups,
    )
    expect(groupField?.options).toMatchObject([
      { value: "6", displayLabel: "claude", secondaryLabel: "Anthropic" },
      { value: "3", displayLabel: "gpt-plus", secondaryLabel: "OpenAI" },
    ])
    expect(editor.initialValues).toMatchObject({
      [midcodeFields.Groups]: [],
    })
  })

  it("retains provider categories, model counts and official price ratios for informed group choices", async () => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.ModelGroups}`, () =>
        HttpResponse.json({
          groups: [
            {
              ...groups[0],
              model_provider_id: 4,
              model_provider_sort_order: 2,
              official_discount_status:
                MIDCODE_OFFICIAL_PRICE_STATUSES.Available,
              official_discount_bps: 2500,
              description: "Priority pool",
            },
          ],
        }),
      ),
    )
    const editor = await (await openSession()).openCreateEditor("account")
    const field = editor.fields.find(
      (field) => "options" in field && field.fieldId === midcodeFields.Groups,
    )
    expect(field && "options" in field && field.options[0]).toMatchObject({
      category: { id: "4", label: "Anthropic", order: 2 },
      description: "Priority pool",
      facts: {
        modelCount: 9,
        code: "claude",
        officialPriceRatio: 0.25,
        officialPriceStatus: "available",
      },
    })
  })

  it.each([
    accountToken,
    encodeMidcodeCredentials({
      apiKey: accountToken,
      consoleToken: "fixture-jwt",
    }),
  ])(
    "identifies the account access key before deletion",
    async (credential) => {
      mockKeys([{ raw_key: accountToken }])
      const collection = await (
        await openSession(credential)
      ).openCollection("account")
      expect((await collection.get(ref)).accountCredentialIdentity).toEqual({
        status: "confirmed",
        source: "provider",
      })
    },
  )

  it("does not identify another or unreadable key as the account credential", async () => {
    mockKeys([{}])
    expect(
      (await (await openCollection()).get(ref)).accountCredentialIdentity,
    ).toEqual({
      status: "mismatch",
      source: "provider",
    })
    mockKeys([{ raw_key: "", viewable: false }])
    expect(
      (await (await openCollection()).get(ref)).accountCredentialIdentity,
    ).toEqual({
      status: "unknown",
      source: "none",
    })
  })

  it("requires a name and at least one routing group", async () => {
    const editor = await (await openSession()).openCreateEditor("account")
    expect(
      editor.validate({
        [midcodeFields.Name]: " ",
        [midcodeFields.Groups]: ["6"],
      }),
    ).toMatchObject({
      valid: false,
      issues: [{ fieldId: midcodeFields.Name, code: "required" }],
    })
    expect(
      editor.validate({
        ...editor.initialValues,
        [midcodeFields.Name]: "k",
      }),
    ).toMatchObject({
      valid: false,
      issues: [{ fieldId: midcodeFields.Groups, code: "required" }],
    })
    expect(
      editor.validate({
        [midcodeFields.Name]: "x".repeat(65),
        [midcodeFields.Groups]: ["6"],
      }),
    ).toMatchObject({
      valid: false,
      issues: [{ fieldId: midcodeFields.Name, code: "out_of_range" }],
    })
    // The console rejects an unknown group id just like the editor does.
    expect(
      editor.validate({
        [midcodeFields.Name]: "k",
        [midcodeFields.Groups]: ["999"],
      }),
    ).toMatchObject({
      valid: false,
      issues: [{ fieldId: midcodeFields.Groups, code: "unsupported_option" }],
    })
    expect(
      editor.validate({
        [midcodeFields.Name]: "k",
        [midcodeFields.Groups]: ["6"],
      }),
    ).toEqual({ valid: true })
  })

  it("preserves disabled-provider bindings while allowing active groups to change", async () => {
    const disabledGroup = {
      ...groups[0],
      model_provider_id: 4,
      model_provider_active: false,
    }
    mockKeys([
      { model_groups: [{ group_id: 6, priority: 1, group: disabledGroup }] },
    ])
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.ModelGroups}`, () =>
        HttpResponse.json({ groups: [groups[1]] }),
      ),
    )
    const session = await openSession()
    const editor = await (
      await session.openCollection("account")
    ).openEditEditor(ref)
    const field = editor.fields.find((field) => "options" in field)
    expect(field && "options" in field && field.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: "6", disabled: true }),
      ]),
    )
    expect(
      editor.validate({ ...editor.initialValues, groups: ["6", "3"] }),
    ).toEqual({ valid: true })
    expect(
      editor.validate({ ...editor.initialValues, groups: ["3"] }),
    ).toMatchObject({ valid: false })
    const create = await session.openCreateEditor("account")
    expect(
      create.validate({ ...create.initialValues, groups: ["6"] }),
    ).toMatchObject({ valid: false })
  })

  it("lets an inactive group under an active provider be removed before saving", async () => {
    const inactiveGroup = { ...groups[0], is_active: false }
    mockKeys([
      { model_groups: [{ group_id: 6, priority: 1, group: inactiveGroup }] },
    ])
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.ModelGroups}`, () =>
        HttpResponse.json({ groups: [groups[1]] }),
      ),
    )
    const editor = await (await openCollection()).openEditEditor(ref)
    const field = editor.fields.find((field) => "options" in field)
    expect(field && "options" in field && field.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          value: "6",
          disabled: false,
          selectionDisabled: true,
        }),
      ]),
    )
    expect(
      editor.validate({ ...editor.initialValues, groups: ["6", "3"] }),
    ).toMatchObject({ valid: false })
    expect(editor.validate({ ...editor.initialValues, groups: ["3"] })).toEqual(
      { valid: true },
    )
  })

  it("projects the inventory's native groups and spend counters", async () => {
    mockKeys([{}])
    const key = await (
      await openCollection()
    ).get(ref, { signal: new AbortController().signal })
    expect(key.status).toBe("enabled")
    expect(key.displayFacts).toEqual(
      expect.arrayContaining([
        {
          fieldId: "groups",
          kind: "group",
          value: ["claude"],
          emptyValue: "ungrouped",
        },
        expect.objectContaining({
          fieldId: "todayConsumed",
          kind: "budget-constraint",
          metric: "used",
          budget: expect.objectContaining({
            asset: { kind: "currency", code: "CNY" },
            used: expect.objectContaining({ value: "1", status: "known" }),
            limitState: "unknown",
            window: {
              kind: "periodic",
              period: "day",
              timeZone: "Asia/Shanghai",
            },
          }),
        }),
        expect.objectContaining({
          fieldId: "totalConsumed",
          kind: "budget-constraint",
          metric: "used",
          budget: expect.objectContaining({
            asset: { kind: "currency", code: "CNY" },
            used: expect.objectContaining({ value: "2", status: "known" }),
            limitState: "unknown",
            window: { kind: "lifetime" },
          }),
        }),
      ]),
    )
  })

  it("lists saved keys with stable locators and keeps incomplete rows usable", async () => {
    mockKeys([
      { name: "", created_at: null, last_used_at: null },
      {
        id: 512,
        name: "without joined group metadata",
        model_groups: [null, { group_id: 0 }, { group_id: 6, priority: 1 }],
      },
    ])
    const collection = await openCollection()
    await expect(
      (await openSession()).resolveDefaultScope(),
    ).resolves.toMatchObject({ scopeKey: "account" })
    const inventory = await collection.list()
    expect(inventory.items).toMatchObject([
      {
        ref,
        displayName: "MidCode #511",
        runtimeKey: { modelAccess: { groups: ["claude"] } },
      },
      {
        ref: { ...ref, resourceId: "512" },
        displayName: "without joined group metadata",
        runtimeKey: { modelAccess: { groups: [] } },
      },
    ])
    await expect(
      collection.get(inventory.items[1]!.ref),
    ).resolves.toMatchObject({
      displayName: "without joined group metadata",
    })
  })

  it.each([
    { rows: null, label: "inventory without a key array" },
    { rows: [null], label: "inventory with a non-object key" },
    {
      rows: [{ ...wireRow, id: 0 }],
      label: "inventory with an invalid key ID",
    },
    {
      rows: [{ ...wireRow, name: null }],
      label: "inventory with an invalid key name",
    },
  ])(
    "rejects $label without presenting an empty inventory",
    async ({ rows }) => {
      server.use(
        http.get(`${origin}${MIDCODE_ENDPOINTS.Keys}`, () =>
          HttpResponse.json({ api_keys: rows }),
        ),
      )
      await expect((await openCollection()).list()).rejects.toMatchObject({
        failure: { code: "unavailable" },
      })
    },
  )

  it("rejects a malformed routing-group list when opening the key editor", async () => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.ModelGroups}`, () =>
        HttpResponse.json({ groups: null }),
      ),
    )
    await expect(
      (await openSession()).openCreateEditor("account"),
    ).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
  })

  it("keeps valid routing groups when the catalog includes incomplete entries", async () => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.ModelGroups}`, () =>
        HttpResponse.json({
          groups: [null, { id: 0 }, { ...groups[0], name: "" }],
        }),
      ),
    )
    const editor = await (await openSession()).openCreateEditor("account")
    expect(
      editor.fields.find((field) => field.fieldId === midcodeFields.Groups),
    ).toMatchObject({
      options: [{ value: "6", displayLabel: "claude" }],
    })
  })

  it("resolves a runtime secret only from a viewable inventory row", async () => {
    mockKeys([{}])
    await expect(
      (await openSession()).runtimeKey!.resolve(ref, {
        signal: new AbortController().signal,
      }),
    ).resolves.toMatchObject({ kind: "resolved", secret: "b".repeat(64) })
  })

  it("reports the current read permission even if the key ID has not changed", async () => {
    mockKeys([{}])
    const collection = await openCollection()
    const readable = (await collection.list()).items[0]!
    expect(readable.runtimeSecret).toBe(wireRow.raw_key)
    expect(readable.runtimeKey?.secretAvailable).toBe(true)

    mockKeys([{ viewable: false, raw_key: "" }])
    const restricted = (await collection.list()).items[0]!
    expect(restricted.ref).toEqual(readable.ref)
    expect(restricted.runtimeSecret).toBeUndefined()
    expect(restricted.runtimeKey?.secretAvailable).toBe(false)
  })

  it("does not offer a non-viewable key as a runtime credential", async () => {
    mockKeys([{ viewable: false, raw_key: "" }])
    expect(await (await openSession()).runtimeKey!.resolve(ref)).toMatchObject({
      kind: "unavailable",
    })
  })

  it("flags an inactive key rather than treating it as usable", async () => {
    mockKeys([{ is_active: false }])
    const key = await (await openCollection()).get(ref)
    expect(key.status).toBe("disabled")
  })

  it("creates a key with the console's own name and group payload", async () => {
    const created: unknown[] = []
    const secret = "c".repeat(64)
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Keys}`, () =>
        HttpResponse.json({ api_keys: [] }),
      ),
      http.post(`${origin}${MIDCODE_ENDPOINTS.Keys}`, async (info) => {
        created.push(await info.request.json())
        return HttpResponse.json(
          { key: secret, note: "store this key safely" },
          { status: 201 },
        )
      }),
    )
    const editor = await (await openSession()).openCreateEditor("account")
    // The console serves the new row back with its plaintext, which is how the
    // created resource is identified.
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Keys}`, () =>
        HttpResponse.json({
          api_keys: [
            { ...wireRow, id: 512, name: "disposable", raw_key: secret },
          ],
        }),
      ),
    )
    const result = await editor.submit({
      [midcodeFields.Name]: "disposable",
      [midcodeFields.Groups]: ["6", "3"],
    })
    expect(created[0]).toEqual({ name: "disposable", group_ids: [6, 3] })
    // A recoverable key belongs in the inventory's reveal/copy flow, without
    // interrupting creation with a one-time-secret acknowledgement.
    expect(result.createdSecret).toBeUndefined()
    expect(result.facts?.displayName).toBe("disposable")
    expect(
      await (await openSession()).runtimeKey!.resolve(result.facts!.ref),
    ).toMatchObject({ kind: "resolved", secret })
  })

  it("reports a create without a plaintext instead of a phantom success", async () => {
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Keys}`, () =>
        HttpResponse.json({ api_keys: [] }),
      ),
      http.post(`${origin}${MIDCODE_ENDPOINTS.Keys}`, () =>
        HttpResponse.json({ note: "no key" }, { status: 201 }),
      ),
    )
    const editor = await (await openSession()).openCreateEditor("account")
    await expect(
      editor.submit({
        [midcodeFields.Name]: "disposable",
        [midcodeFields.Groups]: ["6"],
      }),
    ).rejects.toMatchObject({ failure: expect.anything() })
  })

  it.each([true, false])(
    "completes creation after the first successful readback (viewable: %s)",
    async (viewable) => {
      const secret = "c".repeat(64)
      let created = false
      let readbackStarted = false
      server.use(
        http.post(`${origin}${MIDCODE_ENDPOINTS.Keys}`, () => {
          created = true
          return HttpResponse.json({ key: secret }, { status: 201 })
        }),
        http.get(`${origin}${MIDCODE_ENDPOINTS.Keys}`, () => {
          if (!created) return HttpResponse.json({ api_keys: [] })
          if (readbackStarted)
            return HttpResponse.json({ error: "rate limited" }, { status: 429 })
          readbackStarted = true
          return HttpResponse.json({
            api_keys: [
              {
                ...wireRow,
                id: 512,
                name: "disposable",
                raw_key: secret,
                viewable,
              },
            ],
          })
        }),
      )
      const editor = await (await openSession()).openCreateEditor("account")

      const result = await editor.submit({
        [midcodeFields.Name]: "disposable",
        [midcodeFields.Groups]: ["6"],
      })

      expect(result.facts).toMatchObject({
        displayName: "disposable",
        ref: { resourceId: "512" },
      })
      if (viewable) expect(result.createdSecret).toBeUndefined()
      else
        expect(result.createdSecret).toMatchObject({
          secret,
          correlation: { ref: { resourceId: "512" } },
        })
    },
  )

  it.each([401, 403, 429, 200])(
    "locks creation after an accepted write whose readback returns %s",
    async (status) => {
      let accepted = false
      const written = vi.fn(() => {
        accepted = true
        return HttpResponse.json({ key: "c".repeat(64) }, { status: 201 })
      })
      server.use(
        http.get(`${origin}${MIDCODE_ENDPOINTS.Keys}`, () =>
          accepted && status !== 200
            ? HttpResponse.json({ error: "readback refused" }, { status })
            : HttpResponse.json({ api_keys: [] }),
        ),
        http.post(`${origin}${MIDCODE_ENDPOINTS.Keys}`, written),
      )
      const editor = await (await openSession()).openCreateEditor("account")
      const values = {
        [midcodeFields.Name]: "disposable",
        [midcodeFields.Groups]: ["6"],
      }
      await expect(editor.submit(values)).rejects.toMatchObject({
        failure: { code: "mutation_state_uncertain" },
      })
      await expect(editor.submit(values)).rejects.toMatchObject({
        failure: { code: "validation_failed" },
      })
      expect(written).toHaveBeenCalledTimes(1)
    },
  )

  it("replaces the whole ordered group list and never renames", async () => {
    mockKeys([{}])
    const written: { method: string; url: string; body: unknown }[] = []
    server.use(
      http.put(
        `${origin}${MIDCODE_ENDPOINTS.Keys}/511/model-groups`,
        async (info) => {
          written.push({
            method: "PUT",
            url: info.request.url,
            body: await info.request.json(),
          })
          return HttpResponse.json({ groups: [] })
        },
      ),
    )
    const collection = await openCollection()
    const editor = await collection.openEditEditor(ref)
    // The name is create-only; the edit editor does not present it at all.
    expect(editor.fields.map((field) => field.fieldId)).toEqual([
      midcodeFields.Groups,
    ])
    expect(editor.initialValues).toMatchObject({
      [midcodeFields.Groups]: ["6"],
    })
    await editor.submit({
      [midcodeFields.Name]: "existing",
      [midcodeFields.Groups]: ["3", "6"],
    })
    expect(written[0]).toMatchObject({
      method: "PUT",
      body: { group_ids: [3, 6] },
    })
  })

  it.each([
    { change: "membership", latestIds: [3] },
    { change: "priority only", latestIds: [3, 6] },
  ])(
    "refuses an ordering write after a $change change",
    async ({ latestIds }) => {
      const bindings = (ids: number[]) =>
        ids.map((id, index) => ({
          group_id: id,
          priority: index + 1,
          group: groups.find((group) => group.id === id),
        }))
      mockKeys([{ model_groups: bindings([6, 3]) }])
      const written = vi.fn(() => HttpResponse.json({ groups: [] }))
      server.use(
        http.put(
          `${origin}${MIDCODE_ENDPOINTS.Keys}/511/model-groups`,
          written,
        ),
      )
      const collection = await openCollection()
      const editor = await collection.openEditEditor(ref)
      mockKeys([{ model_groups: bindings(latestIds) }])
      await expect(
        editor.submit({
          ...editor.initialValues,
          [midcodeFields.Groups]: ["3"],
        }),
      ).rejects.toMatchObject({ failure: { code: "resource_changed" } })
      expect(written).not.toHaveBeenCalled()
    },
  )

  it("locks editing after an accepted group write whose readback is refused", async () => {
    let accepted = false
    const written = vi.fn(() => {
      accepted = true
      return HttpResponse.json({ groups: [] })
    })
    server.use(
      http.get(`${origin}${MIDCODE_ENDPOINTS.Keys}`, () =>
        accepted
          ? HttpResponse.json({ error: "readback refused" }, { status: 429 })
          : HttpResponse.json({ api_keys: [wireRow] }),
      ),
      http.put(`${origin}${MIDCODE_ENDPOINTS.Keys}/511/model-groups`, written),
    )
    const editor = await (await openCollection()).openEditEditor(ref)
    const values = {
      ...editor.initialValues,
      [midcodeFields.Groups]: ["3", "6"],
    }
    await expect(editor.submit(values)).rejects.toMatchObject({
      failure: { code: "mutation_state_uncertain" },
    })
    await expect(editor.submit(values)).rejects.toMatchObject({
      failure: { code: "validation_failed" },
    })
    expect(written).toHaveBeenCalledTimes(1)
  })

  it("surfaces an upstream rejection instead of reporting a saved key", async () => {
    mockKeys([{}])
    server.use(
      http.put(`${origin}${MIDCODE_ENDPOINTS.Keys}/511/model-groups`, () =>
        HttpResponse.json({ error: "请至少选择一个模型分组" }, { status: 400 }),
      ),
    )
    const collection = await openCollection()
    const editor = await collection.openEditEditor(ref)
    await expect(
      editor.submit({
        [midcodeFields.Name]: "existing",
        [midcodeFields.Groups]: ["3"],
      }),
    ).rejects.toMatchObject({ failure: { code: "upstream_rejected" } })
  })

  it("deletes a key through the collection", async () => {
    mockKeys([])
    const deleted = vi.fn(() =>
      HttpResponse.json({ message: "API Key 已删除" }),
    )
    server.use(http.delete(`${origin}${MIDCODE_ENDPOINTS.Keys}/511`, deleted))
    await (await openCollection()).delete(ref)
    expect(deleted).toHaveBeenCalled()
  })
})
