import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  createBananaRouterKeyEditor,
  editBananaRouterKeyEditor,
} from "~/services/apiAdapters/bananarouter/keyEditor"
import {
  BANANAROUTER_KEY_FACT_FIELDS as factFields,
  BANANAROUTER_KEY_EDITOR_FIELDS as fields,
} from "~/services/apiAdapters/bananarouter/keyResourceFields"
import { bananaRouterKeyResources } from "~/services/apiAdapters/bananarouter/keyResources"
import { ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  BANANAROUTER_ENDPOINTS,
  BANANAROUTER_KEY_STATUSES,
  BANANAROUTER_QUOTA_MODES,
} from "~/services/apiService/bananarouter/constants"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const origin = "https://bananarouter.com"
const token = "probe-console-token"

const profile = {
  id: 2651,
  username: "probe-user",
  balance: 333,
  creditLimit: 0,
}

const group = {
  id: 4,
  name: "default",
  code: "gemini-3-1-flash-image-preview",
  description: "高性价比！精选推荐分组！",
  groupType: "public",
  modelId: 1,
  providerId: 3,
  providerName: "Gemini",
  modelName: "gemini-3.1-flash-image",
  modelCode: "gemini-3.1-flash-image-preview",
  modelDisplayName: "gemini-3.1-flash-image",
  billingType: "per_call",
  pricingShape: "resolution_bucket",
  price1k: 0.12,
  price2k: 0.15,
  price4k: 0.2,
}

const wireKey = {
  id: 6386,
  name: "probe key",
  keyPrefix: "sk-9591e",
  keyMasked: "sk-9591e*******************************************",
  status: BANANAROUTER_KEY_STATUSES.Active,
  maxRetries: 3,
  quotaMode: "count",
  quotaLimit: 100,
  quotaUsed: 30,
  quotaAmountLimit: 0,
  quotaAmountUsed: 0,
  remark: "",
  createdAt: "2026-10-28T23:57:20+08:00",
}

const wireGroups = [
  {
    id: 122598,
    tokenId: 6386,
    groupId: 4,
    groupName: "default",
    groupCode: group.code,
    groupType: "public",
    modelId: 1,
    modelName: group.modelName,
    modelDisplayName: group.modelDisplayName,
    modelCode: group.modelCode,
    priority: 0,
    createdAt: "2026-10-28T23:57:20+08:00",
  },
]

const ref = {
  accountId: "bananarouter-account",
  siteType: SITE_TYPES.BANANAROUTER,
  scopeKey: "account",
  resourceId: "6386",
}

const openSession = async (extra: Parameters<typeof server.use> = []) => {
  server.use(
    http.get(`${origin}${BANANAROUTER_ENDPOINTS.Profile}`, () =>
      HttpResponse.json(profile),
    ),
    http.get(`${origin}${BANANAROUTER_ENDPOINTS.TokenGroups}`, () =>
      HttpResponse.json({ groups: [group], providers: [] }),
    ),
    ...extra,
  )
  return bananaRouterKeyResources.open({
    account: {
      id: "bananarouter-account",
      name: "BananaRouter",
      siteType: SITE_TYPES.BANANAROUTER,
    },
    request: {
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      accountId: "bananarouter-account",
      baseUrl: origin,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        accessToken: token,
        userId: "2651",
      },
    },
  })
}

const openCollection = async (extra: Parameters<typeof server.use> = []) =>
  (await openSession(extra)).openCollection("account")

const mockInventory = (rows: object[] = [{}], groups = wireGroups) => [
  http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}`, () =>
    HttpResponse.json({
      items: rows.map((row) => ({ ...wireKey, ...row })),
      page: 1,
      pageSize: 100,
      total: rows.length,
      totalPages: 1,
    }),
  ),
  http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/:id/groups`, () =>
    HttpResponse.json(groups),
  ),
]

afterEach(() => vi.restoreAllMocks())

describe("BananaRouter key resources", () => {
  it("rejects invalid quotas, retry counts and expiry, then submits only the active CNY limit", () => {
    const editor = createBananaRouterKeyEditor({
      groups: [{ ...group, prices: {} }],
    })
    const values = {
      ...editor.initialValues,
      [fields.Groups]: ["4"],
      [fields.Name]: "key",
    }
    for (const [field, value] of [
      [fields.Name, " "],
      [fields.QuotaMode, "other"],
      [fields.MaxRetries, -1],
      [fields.RequestLimit, 1.5],
      [fields.ExpiresAt, "bad-date"],
    ] as const) {
      expect(editor.validate?.({ ...values, [field]: value })).toMatchObject({
        valid: false,
        issues: [{ fieldId: field }],
      })
    }
    const amount = {
      ...values,
      [fields.QuotaMode]: "amount",
      [fields.RequestLimit]: 99,
      [fields.AmountLimit]: 1.25,
    }
    expect(
      editor.validate?.({ ...amount, [fields.AmountLimit]: -1 }),
    ).toMatchObject({ valid: false, issues: [{ fieldId: fields.AmountLimit }] })
    expect(editor.validate?.(amount)).toMatchObject({ valid: true })
    expect(editor.buildCommand(amount)).toMatchObject({
      payload: { quotaLimit: 0, quotaMode: "amount", quotaAmountLimit: 1.25 },
    })
  })

  it("reports no keys and no matching detail for an empty inventory", async () => {
    const collection = await openCollection(mockInventory([]))
    expect((await collection.list()).items).toEqual([])
    await expect(collection.get(ref)).rejects.toMatchObject({
      failure: { code: "not_found" },
    })
  })

  it("keeps fallback labels and unavailable dates for incomplete key metadata", async () => {
    const collection = await openCollection(
      mockInventory(
        [{ name: "", createdAt: "invalid", expiredAt: "invalid" }],
        [{ ...atIndex(wireGroups, 0), groupName: "" }],
      ),
    )
    const facts = await collection.get(ref, {
      signal: new AbortController().signal,
    })
    expect(facts.displayName).toBe("BananaRouter #6386")
    expect(facts.displayFacts).toContainEqual(
      expect.objectContaining({
        fieldId: factFields.Groups,
        value: [group.code],
      }),
    )
    expect(facts.displayFacts).toContainEqual(
      expect.objectContaining({ fieldId: "expiry", timestampMs: null }),
    )
  })

  it("rejects masked reveal results and deletes only the selected token in the default scope", async () => {
    const remove = vi.fn(() => HttpResponse.json({}))
    const session = await openSession([
      ...mockInventory(),
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386/secret`, () =>
        HttpResponse.json({ key: wireKey.keyMasked }),
      ),
      http.delete(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386`, remove),
    ])
    expect((await session.resolveDefaultScope()).scopeKey).toBe("account")
    await expect(session.runtimeKey!.resolve(ref)).resolves.toMatchObject({
      kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Unavailable,
      failure: { code: "unavailable" },
    })
    await (await session.openCollection("account")).delete(ref)
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it("returns a preflight 429 as a rate-limited reveal failure", async () => {
    const session = await openSession([
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}`, ({ request }) =>
        new URL(request.url).searchParams.get("page") === "1"
          ? HttpResponse.json(
              { message: "slow down" },
              { status: 429, headers: { "Retry-After": "1" } },
            )
          : HttpResponse.json({ items: [], total: 0 }),
      ),
    ])
    await expect(session.runtimeKey!.resolve(ref)).resolves.toMatchObject({
      kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Unavailable,
      failure: { rateLimited: true },
    })
  })

  it("keeps route identifiers when the console omits display labels", () => {
    const editor = createBananaRouterKeyEditor({
      groups: [{ ...group, prices: {}, name: "", modelDisplayName: "" }],
    })
    expect(
      editor.fields.find((field) => field.fieldId === fields.Groups),
    ).toMatchObject({
      options: [
        expect.objectContaining({
          displayLabel: group.modelCode,
          secondaryLabel: group.code,
        }),
      ],
    })
  })

  it("preserves second-precision expiry when only renaming a key", () => {
    const expiredAt = "2027-01-02T03:04:59.750Z"
    const key = {
      ...wireKey,
      quotaMode: BANANAROUTER_QUOTA_MODES.Count,
      expiredAt,
      groups: [
        {
          groupId: 4,
          groupName: "default",
          groupCode: group.code,
          modelName: group.modelName,
          modelCode: group.modelCode,
          priority: 0,
        },
      ],
    }
    const editor = editBananaRouterKeyEditor(key)
    expect(
      editor.buildCommand({
        ...editor.initialValues,
        [fields.Name]: "renamed",
      }).payload.expiredAt,
    ).toBe(expiredAt)
  })
  it("projects the console's own request-count quota and routing group", async () => {
    const collection = await openCollection(mockInventory())
    const facts = await collection.get(ref)
    expect(facts.status).toBe("enabled")
    expect(facts.displayFacts).toContainEqual(
      expect.objectContaining({
        fieldId: factFields.RequestLimit,
        kind: "budget-constraint",
        budget: expect.objectContaining({
          asset: {
            kind: "quota",
            id: "bananarouter:requests",
            label: "requests",
            displayScale: 1,
            displayLabel: "requests",
          },
          limitState: "finite",
          limit: expect.objectContaining({ value: "100" }),
          used: expect.objectContaining({ value: "30" }),
          remaining: expect.objectContaining({ status: "unknown" }),
        }),
      }),
    )
    expect(facts.displayFacts).toContainEqual({
      fieldId: factFields.Groups,
      kind: "group",
      value: ["default"],
      emptyValue: "ungrouped",
    })
    expect(facts.displayFacts).toContainEqual({
      fieldId: "expiry",
      kind: "expiry",
      timestampMs: "never",
    })
    expect(facts.actions).toMatchObject({
      canUpdate: true,
      canDelete: true,
      canEnable: false,
      canDisable: true,
      canRotate: false,
    })
  })

  it("loads only the requested key's groups during secret resolution", async () => {
    const session = await openSession([
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}`, () =>
        HttpResponse.json({
          items: [wireKey, { ...wireKey, id: 6387 }],
          page: 1,
          pageSize: 100,
          total: 2,
          totalPages: 1,
        }),
      ),
      http.get(
        `${origin}${BANANAROUTER_ENDPOINTS.Tokens}/:id/groups`,
        ({ params }) =>
          params.id === "6387"
            ? HttpResponse.json({ error: "unrelated failure" }, { status: 500 })
            : HttpResponse.json(wireGroups),
      ),
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386/secret`, () =>
        HttpResponse.json({ key: "sk-target-secret" }),
      ),
    ])
    await expect(session.runtimeKey!.resolve(ref)).resolves.toMatchObject({
      kind: "resolved",
      secret: "sk-target-secret",
    })
  })

  it("derives lifecycle availability from the registered status actions", async () => {
    const collection = await openCollection(
      mockInventory([{ status: BANANAROUTER_KEY_STATUSES.Disabled }]),
    )
    // The capability owns the enable/disable handlers; the projected facts must
    // follow them rather than declaring their own booleans.
    const disabled = await collection.get(ref)
    expect(disabled.actions).toMatchObject({
      canEnable: true,
      canDisable: false,
    })
  })

  it("preserves the CNY spending cap and usage without inventing remaining funds", async () => {
    const collection = await openCollection(
      mockInventory([
        {
          quotaMode: "amount",
          quotaLimit: 0,
          quotaAmountLimit: 12.5,
          quotaAmountUsed: 2.5,
        },
      ]),
    )
    const facts = await collection.get(ref)
    expect(facts.displayFacts).toContainEqual(
      expect.objectContaining({
        fieldId: factFields.AmountLimit,
        kind: "budget-constraint",
        budget: expect.objectContaining({
          asset: { kind: "currency", code: "CNY" },
          limitState: "finite",
          limit: expect.objectContaining({ value: "12.5" }),
          used: expect.objectContaining({ value: "2.5" }),
          remaining: expect.objectContaining({ status: "unknown" }),
        }),
      }),
    )
    expect(
      facts.displayFacts?.some(
        (fact) => fact.fieldId === factFields.RequestLimit,
      ),
    ).toBe(false)
  })

  it("maps a disabled or past-expiry token to the console's own lifecycle", async () => {
    const collection = await openCollection(
      mockInventory([
        { id: 7001, status: BANANAROUTER_KEY_STATUSES.Disabled },
        { id: 7002, expiredAt: "2020-01-01T00:00:00+08:00" },
      ]),
    )
    const page = await collection.list()
    expect(page.items.map((item) => item.status)).toEqual([
      "disabled",
      "expired",
    ])
  })

  it("resolves the runtime secret from the console's reveal route", async () => {
    const session = await openSession([
      ...mockInventory(),
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386/secret`, () =>
        HttpResponse.json({ key: "sk-revealed-secret" }),
      ),
    ])
    await expect(session.runtimeKey!.resolve(ref)).resolves.toMatchObject({
      kind: "resolved",
      secret: "sk-revealed-secret",
    })
  })

  it("reports an unavailable secret instead of inventing one when reveal fails", async () => {
    const session = await openSession([
      ...mockInventory(),
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386/secret`, () =>
        HttpResponse.json(
          {
            error: {
              code: "TOKEN_SECRET_UNAVAILABLE",
              message: "secret unavailable",
            },
          },
          { status: 409 },
        ),
      ),
    ])
    await expect(session.runtimeKey!.resolve(ref)).resolves.toMatchObject({
      kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Unavailable,
      failure: {
        code: "unavailable",
        message: "secret unavailable",
        upstreamCode: "TOKEN_SECRET_UNAVAILABLE",
      },
    })
  })

  it.each([
    [401, "UNAUTHORIZED", "authentication_failed", "Please sign in again"],
    [403, "FORBIDDEN", "permission_denied", "Token reveal is not allowed"],
    [429, "RATE_LIMITED", "unavailable", "Try again later"],
  ] as const)(
    "preserves reveal failure details for HTTP %s",
    async (status, upstreamCode, code, message) => {
      const session = await openSession([
        ...mockInventory(),
        http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386/secret`, () =>
          HttpResponse.json(
            { error: { code: upstreamCode, message } },
            { status },
          ),
        ),
      ])
      await expect(session.runtimeKey!.resolve(ref)).resolves.toMatchObject({
        kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Unavailable,
        failure: { code, message, upstreamCode },
      })
    },
  )

  it("offers the console's own group metadata in the create editor", async () => {
    const session = await openSession()
    server.use(
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.TokenGroups}`, () =>
        HttpResponse.json({
          groups: [
            { ...group, pricingShape: "fixed_call", pricePerCall: 0.12 },
          ],
        }),
      ),
    )
    const editor = await session.openCreateEditor("account")
    const groupField = editor.fields.find(
      (field): field is Extract<typeof field, { options: unknown }> =>
        "options" in field && field.fieldId === fields.Groups,
    )
    expect(groupField?.options).toEqual([
      {
        value: "4",
        displayLabel: group.modelDisplayName,
        secondaryLabel: "default",
        badgeLabel: "¥0.12",
        description: group.description,
      },
    ])
    expect(editor.initialValues[fields.Groups]).toEqual([])
  })

  it("maps compatible-key group codes to native IDs and rejects unrelated routes", async () => {
    const session = await openSession([
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.TokenGroups}`, () =>
        HttpResponse.json({
          groups: [
            group,
            {
              ...group,
              id: 9,
              code: "another-model",
              modelCode: "another-model",
            },
          ],
          providers: [],
        }),
      ),
    ])
    const editor = await session.openCreateEditor("account", undefined, {
      nameHint: "Compatible image key",
      preferredGroup: group.code,
      allowedGroups: [group.code],
    })
    expect(editor.initialValues[fields.Groups]).toEqual(["4"])
    expect(
      editor.fields.find((field) => field.fieldId === fields.Groups),
    ).toMatchObject({ options: [expect.objectContaining({ value: "4" })] })
    await expect(
      editor.submit({ ...editor.initialValues, [fields.Groups]: ["9"] }),
    ).rejects.toMatchObject({ failure: { code: "validation_failed" } })
    const empty = await session.openCreateEditor("account", undefined, {
      nameHint: "Empty scope",
      preferredGroup: group.code,
      allowedGroups: [],
    })
    expect(empty.initialValues[fields.Groups]).toEqual([])
    expect(
      empty.fields.find((field) => field.fieldId === fields.Groups),
    ).toMatchObject({ options: [] })
  })

  it("creates a token with the console's ordered group bindings and a response secret", async () => {
    const written: unknown[] = []
    const created = { ...wireKey, id: 6390, name: "created", quotaLimit: 0 }
    let inventoryRows: object[] = []
    const session = await openSession([
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}`, () =>
        HttpResponse.json({
          items: inventoryRows,
          page: 1,
          pageSize: 100,
          total: inventoryRows.length,
          totalPages: 1,
        }),
      ),
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/:id/groups`, () =>
        HttpResponse.json([]),
      ),
      http.post(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}`, async (info) => {
        written.push(await info.request.json())
        // The console's list route is the read model for the created record.
        inventoryRows = [created]
        return HttpResponse.json({
          id: created.id,
          name: created.name,
          key: "sk-created-secret",
          keyPrefix: "sk-crea",
          maxRetries: 3,
          quotaMode: "count",
          quotaLimit: 0,
          quotaAmountLimit: 0,
        })
      }),
    ])
    const editor = await session.openCreateEditor("account")
    const submitted = await editor.submit({
      ...editor.initialValues,
      [fields.Name]: "created",
      [fields.Groups]: ["4"],
    })
    expect(submitted.createdSecret).toMatchObject({
      secret: "sk-created-secret",
      secretAvailability: "recoverable",
    })
    expect(submitted.facts?.ref.resourceId).toBe("6390")
    expect(written[0]).toMatchObject({
      name: "created",
      expiredAt: "",
      groupBindings: [{ groupId: 4, priority: 0 }],
    })
  })

  it("refuses a full-form write when the token moved under the dialog", async () => {
    const collection = await openCollection(
      mockInventory([{ name: "current", maxRetries: 5 }]),
    )
    const editor = await collection.openEditEditor(ref)
    // The fresh read now differs from the dialog's baseline.
    server.use(
      http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}`, () =>
        HttpResponse.json({
          items: [{ ...wireKey, name: "changed elsewhere" }],
          page: 1,
          pageSize: 100,
          total: 1,
          totalPages: 1,
        }),
      ),
    )
    const written = vi.fn(() => HttpResponse.json(wireKey))
    server.use(
      http.put(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386`, written),
    )
    await expect(
      editor.submit({
        ...editor.initialValues,
        [fields.Name]: "renamed",
      }),
    ).rejects.toMatchObject({ failure: { code: "resource_changed" } })
    expect(written).not.toHaveBeenCalled()
  })

  it.each(["order", "priority"])(
    "refuses to overwrite a concurrent routing %s change",
    async (change) => {
      const groups = [
        atIndex(wireGroups, 0),
        { ...atIndex(wireGroups, 0), id: 122599, groupId: 7, priority: 1 },
      ]
      const collection = await openCollection(mockInventory([{}], groups))
      server.use(
        http.get(`${origin}${BANANAROUTER_ENDPOINTS.TokenGroups}`, () =>
          HttpResponse.json({
            groups: [group, { ...group, id: 7, code: "second" }],
          }),
        ),
      )
      const editor = await collection.openEditEditor(ref)
      const changed =
        change === "order"
          ? [
              { ...atIndex(groups, 1), priority: 0 },
              { ...atIndex(groups, 0), priority: 1 },
            ]
          : groups.map((group) => ({ ...group, priority: group.priority + 2 }))
      const written = vi.fn(() => HttpResponse.json(wireKey))
      server.use(
        http.get(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386/groups`, () =>
          HttpResponse.json(changed),
        ),
        http.put(`${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386`, written),
      )
      await expect(
        editor.submit({ ...editor.initialValues, [fields.Name]: "renamed" }),
      ).rejects.toMatchObject({ failure: { code: "resource_changed" } })
      expect(written).not.toHaveBeenCalled()
    },
  )

  it("does not offer a lifecycle switch inside the full-form editor", async () => {
    // The console's row actions own enable/disable. A switch in the full-form
    // dialog would be a dead control, and the full-form write must not carry a
    // lifecycle value either.
    const written: unknown[] = []
    const collection = await openCollection(mockInventory())
    server.use(
      http.put(
        `${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386`,
        async (info) => {
          written.push(await info.request.json())
          return HttpResponse.json(wireKey)
        },
      ),
    )
    const editor = await collection.openEditEditor(ref)
    expect(editor.fields.map((field) => field.fieldId)).not.toContain("enabled")
    await editor.submit({ ...editor.initialValues, [fields.Name]: "renamed" })
    expect(written[0]).not.toHaveProperty("status")
  })

  it.each([
    [
      "enable",
      BANANAROUTER_KEY_STATUSES.Disabled,
      BANANAROUTER_KEY_STATUSES.Active,
    ],
    [
      "disable",
      BANANAROUTER_KEY_STATUSES.Active,
      BANANAROUTER_KEY_STATUSES.Disabled,
    ],
  ] as const)(
    "sends only the lifecycle field for a %s action",
    async (action, initial, status) => {
      const written: unknown[] = []
      const collection = await openCollection(
        mockInventory([{ status: initial }]),
      )
      const editor = await collection.openEditEditor(ref, undefined, {
        action,
      })
      server.use(
        http.put(
          `${origin}${BANANAROUTER_ENDPOINTS.Tokens}/6386`,
          async (info) => {
            written.push(await info.request.json())
            return HttpResponse.json({ ...wireKey, status })
          },
        ),
      )
      await editor.submit(editor.initialValues)
      expect(written[0]).toEqual({ status })
    },
  )
})
