import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { ROUTERPARK_SESSION_COOKIE_NAME } from "~/services/accountSiteDefinitions/identifiers"
import { createRouterParkKeyEditor } from "~/services/apiAdapters/routerpark/keyEditor"
import { ROUTERPARK_KEY_EDITOR_FIELDS as fields } from "~/services/apiAdapters/routerpark/keyResourceFields"
import { routerParkKeyResources } from "~/services/apiAdapters/routerpark/keyResources"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://routerpark.com"
const userId = "0f9f4d1e-6a3b-4c58-9d27-2b8e5a7c1f30"
const request = {
  baseUrl: origin,
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  accountId: "acc-routerpark",
  auth: { authType: AuthTypeEnum.Cookie, userId },
} satisfies ApiServiceRequest
const session = {
  user: { id: userId, name: "hang qi", email: "user@example.com" },
  expires: "2026-11-27T12:01:13.061Z",
}
const keyRow = {
  id: "5acd8e70-3957-4869-9de2-6c92aa3894a6",
  key: "sk-abcdefghijklmnopqrstuvwx0123456789ABCDEFGHIJKLMN",
  name: "native",
  userId,
  group: null,
  status: "active",
  expiresAt: null,
  quota: 2500,
  usedQuota: 300,
  unlimitedQuota: false,
  requestCount: 7,
  allowedModels: null,
  ipWhitelist: null,
  rateLimit: null,
  isPublic: false,
  description: null,
  lastUsedAt: null,
  createdAt: "2026-10-28T12:39:09.112Z",
  updatedAt: "2026-10-28T12:39:09.112Z",
}

const list = (rows: unknown[] = [keyRow]) =>
  server.use(
    http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
    http.get(`${origin}/api/user/api-keys`, () => HttpResponse.json(rows)),
  )

const openSession = () =>
  routerParkKeyResources.open({
    account: {
      id: "acc-routerpark",
      name: "Router Park",
      siteType: SITE_TYPES.ROUTERPARK,
    },
    request,
  })

const ref = {
  accountId: "acc-routerpark",
  siteType: SITE_TYPES.ROUTERPARK,
  scopeKey: "account",
  resourceId: keyRow.id,
}

describe("Router Park key resources", () => {
  beforeEach(() => {
    installCookieTransport(ROUTERPARK_SESSION_COOKIE_NAME, "routerpark.com")
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("exposes the inventory secret for export without a reveal route", async () => {
    list()
    const session = await openSession()
    const collection = await session.openCollection("account")
    await expect(session.runtimeKey!.resolve(ref)).resolves.toEqual({
      kind: "resolved",
      secret: keyRow.key,
    })
    expect((await collection.list()).items[0]).toMatchObject({
      maskedLabel: expect.stringContaining("••"),
      status: "enabled",
      runtimeKey: { baseUrl: "https://routerpark.com/v1" },
    })
  })

  it.each([false, true])(
    "preserves a USD spending cap separately from funds (unlimited=%s)",
    async (unlimitedQuota) => {
      list([{ ...keyRow, unlimitedQuota }])
      const collection = await (await openSession()).openCollection("account")
      expect((await collection.list()).items[0]?.displayFacts).toEqual([
        expect.objectContaining({
          kind: "budget-constraint",
          budget: expect.objectContaining({
            asset: { kind: "currency", code: "USD" },
            limitState: unlimitedQuota ? "unlimited" : "finite",
            limit: unlimitedQuota
              ? expect.objectContaining({ status: "unknown" })
              : expect.objectContaining({ status: "known", value: "25" }),
            used: expect.objectContaining({ status: "known", value: "3" }),
            remaining: expect.objectContaining({ status: "unknown" }),
          }),
        }),
      ])
    },
  )

  it("reports a missing key as not found instead of creating one", async () => {
    list()
    const session = await openSession()
    await expect(
      session.runtimeKey!.resolve({ ...ref, resourceId: "missing" }),
    ).resolves.toMatchObject({
      kind: "unavailable",
      failure: { code: "not_found" },
    })
  })

  it("keeps a site-derived exhausted status unknown and hides its editor", async () => {
    list([{ ...keyRow, status: "exhausted" }])
    const collection = await (await openSession()).openCollection("account")
    const item = (await collection.list()).items[0]!
    expect(item.status).toBe("unknown")
    expect(item.actions.canUpdate).toBe(false)
  })

  it("creates with the console's own cents payload", async () => {
    list([])
    let body: unknown
    server.use(
      http.post(`${origin}/api/user/api-keys`, async ({ request: req }) => {
        body = await req.json()
        return HttpResponse.json({ ...keyRow, quota: 5000, name: "created" })
      }),
    )
    const session = await openSession()
    const editor = await session.openCreateEditor("account")
    await editor.submit({
      ...editor.initialValues,
      [fields.Name]: "created",
      [fields.Unlimited]: false,
      [fields.Quota]: 50,
    })
    expect(body).toEqual({
      name: "created",
      quota: 5000,
      unlimitedQuota: false,
    })
  })

  it("mirrors the console's create dialog defaults, which send $100 finite quota", () => {
    // Verified live 2026-11-03: submitting the native create dialog with only a
    // name POSTs `{quota: 10000, unlimitedQuota: false}`, so a finite $100 cap
    // is the site's own default rather than unlimited.
    const editor = createRouterParkKeyEditor()
    expect(editor.initialValues[fields.Unlimited]).toBe(false)
    expect(editor.initialValues[fields.Quota]).toBe(100)
    expect(
      editor.buildCommand({
        ...editor.initialValues,
        [fields.Name]: "created",
      }),
    ).toEqual({ name: "created", unlimited: false, quotaUsd: 100 })
  })

  it("rejects a quota above the console's own $100 cap before sending", async () => {
    const editor = createRouterParkKeyEditor()
    expect(
      editor.validate({
        ...editor.initialValues,
        [fields.Unlimited]: false,
        [fields.Quota]: 100.01,
      }),
    ).toMatchObject({ valid: false })
    expect(
      editor.validate({
        ...editor.initialValues,
        [fields.Unlimited]: false,
        [fields.Quota]: 100,
      }),
    ).toEqual({ valid: true })
  })

  it("rejects a zero cap because 0 is the console's unlimited sentinel", () => {
    const editor = createRouterParkKeyEditor()
    expect(
      editor.validate({
        ...editor.initialValues,
        [fields.Unlimited]: false,
        [fields.Quota]: 0,
      }),
    ).toMatchObject({ valid: false })
  })

  it("requires a non-blank key name even for an unlimited key", () => {
    const editor = createRouterParkKeyEditor()
    expect(
      editor.validate({
        [fields.Name]: " ",
        [fields.Unlimited]: true,
      }),
    ).toMatchObject({
      valid: false,
      issues: [{ fieldId: fields.Name, code: "required" }],
    })
  })

  it("opens the default account collection and leaves an unmodified unlimited key alone", async () => {
    const write = vi.fn(() => HttpResponse.error())
    list([
      { ...keyRow, quota: 0, unlimitedQuota: true },
      { ...keyRow, id: "unnamed", name: "" },
    ])
    server.use(http.patch(`${origin}/api/user/api-keys/:id`, write))
    const session = await openSession()
    const scope = await session.resolveDefaultScope()
    expect(scope.scopeKey).toBe("account")
    const collection = await session.openCollection(scope.scopeKey)
    const inventory = await collection.list(undefined, {
      signal: new AbortController().signal,
    })
    expect(
      inventory.items.find(({ ref }) => ref.resourceId === "unnamed")
        ?.displayName,
    ).toMatch(/^Key /)
    const editor = await collection.openEditEditor(ref)
    await expect(editor.submit(editor.initialValues)).resolves.toMatchObject({
      facts: { displayName: keyRow.name },
    })
    expect(write).not.toHaveBeenCalled()
  })

  it("re-enables an inactive key without overwriting its name or cap", async () => {
    let row = { ...keyRow, status: "inactive" }
    let written: unknown
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/api-keys`, () => HttpResponse.json([row])),
      http.patch(`${origin}/api/user/api-keys/:id`, async ({ request }) => {
        written = await request.json()
        row = { ...row, status: "active" }
        return HttpResponse.json(row)
      }),
    )
    const collection = await (await openSession()).openCollection("account")
    const editor = await collection.openEditEditor(ref)
    await expect(
      editor.submit({ ...editor.initialValues, [fields.Enabled]: true }),
    ).resolves.toMatchObject({
      facts: { displayName: keyRow.name, status: "enabled" },
    })
    expect(written).toEqual({ status: "active" })
  })

  it("sends unlimited as the console's 0 + flag sentinel", async () => {
    const editor = createRouterParkKeyEditor()
    expect(
      editor.buildCommand({
        ...editor.initialValues,
        [fields.Unlimited]: true,
      }),
    ).toMatchObject({ unlimited: true, quotaUsd: 0 })
  })

  it("merges an edit of name, quota and state, then confirms by re-reading", async () => {
    let row = { ...keyRow }
    let body: unknown
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/api-keys`, () => HttpResponse.json([row])),
      http.patch(
        `${origin}/api/user/api-keys/:id`,
        async ({ request: req }) => {
          body = await req.json()
          row = {
            ...row,
            name: "renamed",
            quota: 0,
            unlimitedQuota: true,
            status: "inactive",
          }
          return HttpResponse.json(row)
        },
      ),
    )
    const collection = await (await openSession()).openCollection("account")
    const editor = await collection.openEditEditor(ref)
    const result = await editor.submit({
      ...editor.initialValues,
      [fields.Name]: "renamed",
      [fields.Unlimited]: true,
      [fields.Enabled]: false,
    })
    expect(body).toEqual({
      name: "renamed",
      quota: 0,
      unlimitedQuota: true,
      status: "inactive",
    })
    expect(result.facts).toMatchObject({
      displayName: "renamed",
      status: "disabled",
    })
  })

  it("refuses to overwrite a concurrent change to a field it edits", async () => {
    let reads = 0
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/api-keys`, () => {
        reads += 1
        // The first read is the baseline; the second reports a new name.
        return HttpResponse.json([
          reads === 1 ? keyRow : { ...keyRow, name: "moved-on" },
        ])
      }),
    )
    const collection = await (await openSession()).openCollection("account")
    const editor = await collection.openEditEditor(ref)
    await expect(
      editor.submit({
        ...editor.initialValues,
        [fields.Name]: "renamed",
      }),
    ).rejects.toMatchObject({ failure: { code: "resource_changed" } })
  })

  it("keeps an explicitly refused mutation unapplied", async () => {
    list()
    server.use(
      http.patch(`${origin}/api/user/api-keys/:id`, () =>
        HttpResponse.json({ error: "名称已存在" }, { status: 409 }),
      ),
    )
    const collection = await (await openSession()).openCollection("account")
    const editor = await collection.openEditEditor(ref)
    await expect(
      editor.submit({
        ...editor.initialValues,
        [fields.Name]: "duplicate",
      }),
    ).rejects.toMatchObject({ failure: { code: "upstream_rejected" } })
  })

  it("deletes through the console route and refreshes the inventory", async () => {
    let rows: unknown[] = [keyRow]
    let deleted: string | undefined
    server.use(
      http.get(`${origin}/api/auth/session`, () => HttpResponse.json(session)),
      http.get(`${origin}/api/user/api-keys`, () => HttpResponse.json(rows)),
      http.delete(`${origin}/api/user/api-keys/:id`, ({ params }) => {
        deleted = String(params.id)
        rows = []
        return HttpResponse.json({ success: true })
      }),
    )
    const collection = await (await openSession()).openCollection("account")
    await collection.delete(ref)
    expect(deleted).toBe(keyRow.id)
    expect((await collection.list()).items).toEqual([])
  })
})
