import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { RESOURCE_DISPLAY_FACT_KINDS } from "~/services/apiAdapters/contracts/resourceNative"
import { TEAMO_ROUTER_KEY_FIELDS as fields } from "~/services/apiAdapters/teamorouter/keyEditor"
import { teamRouterKeyResources } from "~/services/apiAdapters/teamorouter/keyResources"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const origin = "https://teamo.example"
const orgId = "139457"

const envelope = (data: unknown) => ({ code: "ok", message: "ok", data })

const wireKey = (overrides: Record<string, unknown> = {}) => ({
  api_key_record_id: 432_924,
  key_id: "ak-ec103b84642849e79c79e95380b3cdf0",
  key_prefix: "sk-teamo-c5f890e",
  name: "aah-key",
  status: "active",
  issued_at: "2026-10-28T20:25:58+08:00",
  last_used_at: null,
  owner_email: "teamorouter@example.com",
  owner_membership_id: "253171",
  owner_user_id: "u-1",
  request_used: 37,
  department_id: null,
  department_name: null,
  ...overrides,
})

const baseHandlers = (keys: object[]) => [
  http.get(`${origin}/api/user/me`, () =>
    HttpResponse.json({ user_id: "u-1", username: "teamorouter@example.com" }),
  ),
  http.get(`${origin}/v1/orgs/current`, () =>
    HttpResponse.json(envelope({ current_org: { org_id: orgId } })),
  ),
  http.get(`${origin}/v1/orgs/${orgId}/api-keys`, () =>
    HttpResponse.json(
      envelope({
        items: keys,
        page: 1,
        page_size: 100,
        total_count: keys.length,
        total_pages: keys.length ? 1 : 0,
      }),
    ),
  ),
]

const openSession = (accessToken = "sk-teamo-test", name?: string) =>
  teamRouterKeyResources.open({
    account: {
      id: "teamorouter-account",
      name,
      siteType: SITE_TYPES.TEAMO_ROUTER,
    },
    request: {
      accountId: "teamorouter-account",
      baseUrl: origin,
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        userId: "u-1",
        accessToken,
      },
    },
  })

const openCollection = async () =>
  (await openSession()).openCollection("account")

const ref = {
  accountId: "teamorouter-account",
  siteType: SITE_TYPES.TEAMO_ROUTER,
  scopeKey: "account",
  resourceId: "432924",
}

afterEach(() => vi.restoreAllMocks())

describe("TeamoRouter key resources", () => {
  it.each([
    ["sk-teamo-c5f890e-full", "possible"],
    [
      'teamorouter-credentials:{"apiKey":"sk-teamo-c5f890e-full","consoleToken":"private-session"}',
      "possible",
    ],
    ["teamorouter-console:private-session", "unknown"],
  ])(
    "annotates stored credentials without treating a prefix as proof: %s",
    async (token, status) => {
      server.use(
        ...baseHandlers([wireKey(), wireKey({ api_key_record_id: 432925 })]),
      )
      const session = await openSession(token)
      const collection = await session.openCollection("account")
      const page = await collection.list()
      for (const row of page.items) {
        expect(row.accountCredentialIdentity?.status).toBe(status)
        expect(row.runtimeSecret).toBeUndefined()
        expect(
          (await collection.get(row.ref)).accountCredentialIdentity?.status,
        ).toBe(status)
      }
    },
  )

  it("opens the console's name-only create form", async () => {
    server.use(...baseHandlers([wireKey()]))
    const session = await openSession()
    expect(await session.resolveDefaultScope()).toMatchObject({
      scopeKey: "account",
      isDefault: true,
    })
    const editor = await session.openCreateEditor("account", undefined, {
      nameHint: "aah-provisioned",
    })
    expect(editor.fields).toEqual([
      { fieldId: fields.Name, type: "text", required: true },
    ])
    expect(editor.initialValues[fields.Name]).toBe("aah-provisioned")
  })

  it("requires a non-blank name before creating", async () => {
    server.use(...baseHandlers([]))
    const session = await openSession()
    const editor = await session.openCreateEditor("account")
    await expect(editor.submit({ [fields.Name]: "   " })).rejects.toMatchObject(
      { failure: { code: "validation_failed" } },
    )
  })

  it("creates a key and hands the one-time secret to the credential flow", async () => {
    server.use(
      ...baseHandlers([
        wireKey({ api_key_record_id: 111, name: "existing" }),
        wireKey(),
      ]),
      http.post(`${origin}/v1/orgs/${orgId}/api-keys`, async ({ request }) => {
        const body = (await request.json()) as { name?: string }
        expect(body).toEqual({ name: "disposable" })
        return HttpResponse.json(
          envelope({
            api_key: "sk-teamo-createdsecret",
            api_key_record: {
              api_key_record_id: 432_924,
              key_id: "ak-created",
              key_prefix: "sk-teamo-c5f890e",
              name: "disposable",
              org_id: orgId,
              owner_membership_id: "253171",
              status: "active",
            },
          }),
        )
      }),
    )
    const session = await openSession()
    const editor = await session.openCreateEditor("account")
    const result = await editor.submit(
      { [fields.Name]: "disposable" },
      {
        signal: new AbortController().signal,
      },
    )
    expect(result.createdSecret).toMatchObject({
      secret: "sk-teamo-createdsecret",
      credential: {
        baseUrl: "https://api.teamorouter.com",
        accountName: "TeamoRouter",
      },
      correlation: { kind: "account-key-resource", ref },
    })
    expect(result.facts?.ref).toEqual(ref)
    expect(result.facts?.displayName).toBe("aah-key")
    expect(result.facts?.status).toBe("enabled")
  })

  it("projects the masked inventory and revoke-only lifecycle", async () => {
    server.use(
      ...baseHandlers([
        wireKey({ last_used_at: "2026-10-28T21:00:00+08:00" }),
        wireKey({ api_key_record_id: 430_382, status: "revoked", name: "old" }),
      ]),
    )
    const collection = await openCollection()
    const page = await collection.list()
    const [active, revoked] = page.items
    expect(active).toMatchObject({
      displayName: "aah-key",
      maskedLabel: "sk-teamo-c5f890e••••••••",
      status: "enabled",
      runtimeSecret: undefined,
      actions: { canUpdate: false, canDelete: false, canRevoke: true },
    })
    expect(active?.displayFacts).toContainEqual({
      fieldId: "accessed_time",
      kind: "last-used",
      timestampMs: Date.parse("2026-10-28T21:00:00+08:00"),
    })
    expect(active?.fields).toEqual(
      expect.arrayContaining([
        {
          fieldId: fields.OwnerEmail,
          kind: RESOURCE_DISPLAY_FACT_KINDS.Text,
          value: "teamorouter@example.com",
        },
        {
          fieldId: fields.RequestCount,
          kind: RESOURCE_DISPLAY_FACT_KINDS.Number,
          value: 37,
        },
      ]),
    )
    expect(revoked).toMatchObject({
      status: "disabled",
      actions: { canRevoke: false },
    })
  })

  it("identifies an unnamed inventory row without fabricating an owner or request count", async () => {
    server.use(
      ...baseHandlers([
        wireKey({
          name: null,
          owner_email: null,
          request_used: null,
        }),
      ]),
    )
    const collection = await openCollection()
    const page = await collection.list()
    expect(page.items).toHaveLength(1)
    expect(page.items[0]).toMatchObject({
      displayName: "TeamoRouter #432924",
      fields: [],
    })
  })

  it("delivers the one-time secret when an accepted create cannot be read back", async () => {
    let createCount = 0
    let readbackRefused = false
    server.use(...baseHandlers([]))
    server.use(
      http.get(`${origin}/v1/orgs/${orgId}/api-keys`, () => {
        if (createCount) {
          readbackRefused = true
          return HttpResponse.json({
            code: "forbidden",
            message: "Access denied",
          })
        }
        return HttpResponse.json(
          envelope({
            items: [],
            page: 1,
            page_size: 100,
            total_count: 0,
            total_pages: 0,
          }),
        )
      }),
      http.post(`${origin}/v1/orgs/${orgId}/api-keys`, () => {
        createCount++
        return HttpResponse.json(
          envelope({
            api_key: "sk-teamo-createdsecret",
            api_key_record: { ...wireKey(), org_id: orgId },
          }),
        )
      }),
    )
    const editor = await (await openSession()).openCreateEditor("account")
    const result = await editor.submit({ [fields.Name]: "disposable" })
    expect(result).toMatchObject({
      facts: null,
      createdSecret: {
        secret: "sk-teamo-createdsecret",
        displayName: "disposable",
        correlation: {
          kind: "account-create",
          accountId: "teamorouter-account",
        },
        secretAvailability: "create-response-only",
        credential: { baseUrl: "https://api.teamorouter.com" },
      },
    })
    await expect(
      editor.submit({ [fields.Name]: "disposable" }),
    ).rejects.toThrow()
    expect(createCount).toBe(1)
    expect(readbackRefused).toBe(true)
  })

  it.each([undefined, {}, { api_key_record_id: "invalid" }])(
    "retains confirmed plaintext without usable creation metadata: %j",
    async (createdRecord) => {
      server.use(
        ...baseHandlers([]),
        http.post(`${origin}/v1/orgs/${orgId}/api-keys`, () =>
          HttpResponse.json(
            envelope({
              api_key: "sk-teamo-createdsecret",
              api_key_record: createdRecord,
            }),
          ),
        ),
      )
      const editor = await (await openSession()).openCreateEditor("account")
      const result = await editor.submit({ [fields.Name]: "disposable" })
      expect(result).toMatchObject({
        facts: null,
        createdSecret: {
          secret: "sk-teamo-createdsecret",
          correlation: {
            kind: "account-create",
            accountId: "teamorouter-account",
          },
        },
      })
    },
  )

  it.each([
    { inventory: [] },
    { inventory: [wireKey({ api_key_record_id: 999 })] },
    { inventory: [{}] },
  ])(
    "retains the secret without inventing detail from an incomplete inventory: $inventory",
    async ({ inventory }) => {
      server.use(
        ...baseHandlers(inventory),
        http.post(`${origin}/v1/orgs/${orgId}/api-keys`, () =>
          HttpResponse.json(
            envelope({
              api_key: "sk-teamo-createdsecret",
              api_key_record: { api_key_record_id: 432_924 },
            }),
          ),
        ),
      )
      const editor = await (await openSession()).openCreateEditor("account")
      const result = await editor.submit({ [fields.Name]: "disposable" })
      expect(result.facts).toBeNull()
      expect(result.createdSecret?.secret).toBe("sk-teamo-createdsecret")
    },
  )

  it.each([undefined, "", "sk-teamo-masked••••"])(
    "keeps a create without usable plaintext uncertain: %j",
    async (secret) => {
      let createCount = 0
      server.use(
        ...baseHandlers([wireKey()]),
        http.post(`${origin}/v1/orgs/${orgId}/api-keys`, () => {
          createCount++
          return HttpResponse.json(
            envelope({ api_key: secret, api_key_record: wireKey() }),
          )
        }),
      )
      const editor = await (await openSession()).openCreateEditor("account")
      await expect(
        editor.submit({ [fields.Name]: "disposable" }),
      ).rejects.toMatchObject({
        failure: { code: "mutation_state_uncertain" },
      })
      await expect(
        editor.submit({ [fields.Name]: "disposable" }),
      ).rejects.toThrow()
      expect(createCount).toBe(1)
    },
  )

  it("never exposes a runtime secret for the masked inventory", async () => {
    server.use(...baseHandlers([wireKey()]))
    const session = await openSession()
    await expect(
      session.runtimeKey?.resolve(ref, {
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
  })

  it("revokes the key and reads the revoked record back", async () => {
    let revoked = false
    server.use(
      http.get(`${origin}/api/user/me`, () =>
        HttpResponse.json({ user_id: "u-1", username: "a@b.c" }),
      ),
      http.get(`${origin}/v1/orgs/current`, () =>
        HttpResponse.json(envelope({ current_org: { org_id: orgId } })),
      ),
      http.post(`${origin}/v1/orgs/${orgId}/api-keys/432924/revoke`, () => {
        revoked = true
        return HttpResponse.json(
          envelope({
            api_key_record_id: 432_924,
            revoked: true,
            revoked_at: "2026-10-28T20:40:53+08:00",
          }),
        )
      }),
      http.get(`${origin}/v1/orgs/${orgId}/api-keys`, () =>
        HttpResponse.json(
          envelope({
            items: [wireKey({ status: revoked ? "revoked" : "active" })],
            page: 1,
            page_size: 100,
            total_count: 1,
            total_pages: 1,
          }),
        ),
      ),
    )
    const collection = await openCollection()
    const result = await collection.revoke?.(ref)
    expect(revoked).toBe(true)
    expect(result).toMatchObject({
      status: "disabled",
      actions: { canRevoke: false },
    })
  })

  it("refuses an edit surface the console does not have", async () => {
    server.use(...baseHandlers([wireKey()]))
    const collection = await openCollection()
    await expect(collection.openEditEditor(ref)).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
  })

  it("reports an uncertain revoke when the accepted response still reads back as active", async () => {
    let attempts = 0
    server.use(
      ...baseHandlers([wireKey()]),
      http.post(`${origin}/v1/orgs/${orgId}/api-keys/432924/revoke`, () => {
        attempts++
        return HttpResponse.json(
          envelope({ api_key_record_id: 432924, revoked: true }),
        )
      }),
    )
    const collection = await openCollection()
    await expect(collection.revoke!(ref)).rejects.toMatchObject({
      failure: { code: "mutation_state_uncertain" },
    })
    expect(attempts).toBe(1)
    expect(await collection.get(ref)).toMatchObject({ status: "enabled" })
  })

  it("rejects deletion of a key whose native lifecycle only supports revocation", async () => {
    server.use(...baseHandlers([wireKey()]))
    const collection = await openCollection()
    await expect(collection.delete(ref)).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
    expect(await collection.get(ref)).toMatchObject({ status: "enabled" })
  })
})
