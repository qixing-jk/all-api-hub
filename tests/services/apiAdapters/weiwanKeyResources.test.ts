import { http, HttpResponse } from "msw"
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getKeyResourcePresentationPolicy } from "~/features/KeyManagement/presentation/keyResourcePresentationPolicy"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { createUserCommandProtectionBypassExecution } from "~/services/protectionBypass/client"
import {
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { registerBackgroundProtectionBypassExecutor } from "~/utils/browser/tempWindowFetch"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const token = (overrides: Record<string, unknown> = {}) => ({
  id: 21,
  user_id: 3956,
  key: "sk-inventory-secret",
  status: 1,
  name: "Existing key",
  created_time: 1,
  accessed_time: 0,
  expired_time: -1,
  remain_quota: 0,
  unlimited_quota: true,
  model_limits_enabled: false,
  model_limits: "",
  allow_ips: "",
  used_quota: 0,
  group: "",
  cross_group_retry: false,
  ...overrides,
})

const request = {
  baseUrl: "https://weiwan.me",
  accountId: "3956",
  auth: {
    authType: AuthTypeEnum.Cookie,
    userId: "3956",
    cookie: "storefront_qiyu_customer=browser-account",
  },
  protectionBypassExecution: createUserCommandProtectionBypassExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManageApiKeys,
    PROTECTION_BYPASS_SURFACES.Options,
  ),
}

describe("Weiwan native key management", () => {
  let transport: ReturnType<typeof installCookieTransport>
  beforeAll(() => {
    transport = installCookieTransport("storefront_qiyu_customer", "weiwan.me")
  })

  it("advertises only storefront-supported key actions", () => {
    const capability = getSiteTypeCapabilities(SITE_TYPES.WEIWAN).account
      ?.keyResourceManagement

    expect(capability).toBeDefined()
    expect(
      capability?.operations?.({
        authType: AuthTypeEnum.Cookie,
      }),
    ).toEqual({ create: true, update: false, delete: true })
    expect(capability?.defaultCreation).toBe("requires-input")
    expect(getKeyResourcePresentationPolicy(SITE_TYPES.WEIWAN).editor).toBe(
      "name-only",
    )
  })

  it.each([
    ["different account", "3957", "authentication_failed"],
    ["missing account", undefined, "authentication_failed"],
    ["different token-path login", "3956", "unavailable"],
  ] as const)(
    "blocks create and delete before dispatch for a %s",
    async (_, userId, code) => {
      const conflictingLogin = userId === request.auth.userId
      if (conflictingLogin) {
        const [login] = await browser.cookies.getAll({})
        transport.cookies.mockResolvedValue([
          login!,
          { ...login!, path: "/api/token", value: "other-account" },
        ])
        onTestFinished(() => {
          transport.cookies.mockResolvedValue([login!])
        })
      }
      server.use(
        http.get("https://weiwan.me/api/token/", () =>
          HttpResponse.json({
            success: true,
            data: { page: 1, page_size: 100, total: 1, items: [token()] },
          }),
        ),
        http.get("https://weiwan.me/api/storefront/session", () =>
          HttpResponse.json({
            success: true,
            data: { authenticated: true, user: { id: 3956, username: "me" } },
          }),
        ),
      )
      const execute = vi.fn()
      onTestFinished(registerBackgroundProtectionBypassExecutor({ execute }))
      const session = await getSiteTypeCapabilities(
        SITE_TYPES.WEIWAN,
      ).account!.keyResourceManagement!.open({
        account: { id: request.accountId, siteType: SITE_TYPES.WEIWAN },
        request: {
          ...request,
          auth: {
            ...request.auth,
            userId,
            cookie: conflictingLogin ? undefined : request.auth.cookie,
          },
        },
      })
      const scope = await session.resolveDefaultScope()
      const collection = await session.openCollection(scope.scopeKey)
      const row = (await collection.list()).items[0]!
      const editor = await session.openCreateEditor(scope.scopeKey)
      const error = { failure: { code } }
      await expect(
        editor.submit({ ...editor.initialValues, name: "Disposable key" }),
      ).rejects.toMatchObject(error)
      await expect(collection.delete(row.ref)).rejects.toMatchObject(error)
      expect(execute).not.toHaveBeenCalled()
    },
  )

  it.each(["confirmed", "unavailable"])(
    "reconciles a success-only create once when the inventory is %s",
    async (outcome) => {
      const execute = vi.fn().mockResolvedValue({
        success: true,
        status: 200,
        data: { success: true },
      })
      onTestFinished(registerBackgroundProtectionBypassExecutor({ execute }))
      server.use(
        http.get("https://weiwan.me/api/storefront/session", () =>
          HttpResponse.json({
            success: true,
            data: { authenticated: true, user: { id: 3956, username: "me" } },
          }),
        ),
        http.get("https://weiwan.me/api/token/", () => {
          const after = execute.mock.calls.length > 0
          if (after && outcome === "unavailable")
            return HttpResponse.json({ success: true, data: [] })
          const items = [token()]
          if (after) items.push(token({ id: 22, name: "New key" }))
          return HttpResponse.json({
            success: true,
            data: { page: 1, page_size: 100, total: items.length, items },
          })
        }),
      )
      const session = await getSiteTypeCapabilities(
        SITE_TYPES.WEIWAN,
      ).account!.keyResourceManagement!.open({
        account: { id: request.accountId, siteType: SITE_TYPES.WEIWAN },
        request,
      })
      const editor = await session.openCreateEditor("account")
      const result = editor.submit({ ...editor.initialValues, name: "New key" })
      if (outcome === "confirmed")
        await expect(result).resolves.toMatchObject({
          facts: { ref: { resourceId: "22" } },
        })
      else
        await expect(result).rejects.toMatchObject({
          failure: { code: "mutation_state_uncertain" },
        })
      expect(execute).toHaveBeenCalledTimes(1)
    },
  )

  it("pins the session verified for each page-origin create and delete even when browser cookies rotate", async () => {
    const { cookies } = transport
    const [login] = await browser.cookies.getAll({})
    onTestFinished(() => {
      cookies.mockResolvedValue([login!])
    })
    const verified: string[] = []
    const capability = getSiteTypeCapabilities(SITE_TYPES.WEIWAN).account!
      .keyResourceManagement!
    const existing = token()
    const created = token({
      id: 22,
      name: "Disposable key",
      key: "sk-once-only",
    })
    const list = vi.fn(() =>
      HttpResponse.json({
        success: true,
        data: { page: 1, page_size: 100, total: 1, items: [existing] },
      }),
    )
    const execute = vi
      .fn()
      .mockResolvedValueOnce({
        success: true,
        status: 200,
        data: { success: true, data: created },
      })
      .mockResolvedValueOnce({
        success: true,
        status: 200,
        data: { success: true },
      })
    onTestFinished(registerBackgroundProtectionBypassExecutor({ execute }))
    server.use(
      http.get(
        "https://weiwan.me/api/storefront/session",
        ({ request: native }) => {
          verified.push(native.headers.get("Cookie")!)
          cookies.mockResolvedValue([{ ...login!, value: "rotated-account" }])
          return HttpResponse.json({
            success: true,
            data: { authenticated: true, user: { id: 3956, username: "me" } },
          })
        },
      ),
      http.get("https://weiwan.me/api/token/", ({ request: native }) => {
        expect(native.headers.get("New-Api-User")).toBe("3956")
        return list()
      }),
    )

    const session = await capability.open({
      account: { id: "3956", siteType: SITE_TYPES.WEIWAN },
      request: { ...request, auth: { ...request.auth, cookie: undefined } },
    })
    expect(session.provisioning?.rename).toBeUndefined()
    const scope = await session.resolveDefaultScope()
    const collection = await session.openCollection(scope.scopeKey)
    const inventory = await collection.list()

    expect(inventory.items).toHaveLength(1)
    expect(inventory.items[0]?.displayName).toBe("Existing key")
    expect(inventory.items[0]?.actions).toMatchObject({
      canUpdate: false,
      canDelete: true,
    })
    const editor = await session.openCreateEditor(scope.scopeKey)
    expect(editor.fields.map((field) => field.fieldId)).toEqual(["name"])
    const result = await editor.submit({
      ...editor.initialValues,
      name: "Disposable key",
    })
    expect(result.facts?.runtimeSecret).toBe("sk-once-only")
    const create = execute.mock.calls[0]![0].task
    expect(create).toMatchObject({
      kind: "explicit_page_fetch",
      params: {
        siteType: SITE_TYPES.WEIWAN,
        fetchUrl: "https://weiwan.me/api/token/",
        cookieAuthSessionCookie: request.auth.cookie,
        fetchOptions: { method: "POST" },
      },
    })
    const headers = new Headers(create.params.fetchOptions.headers)
    expect(headers.get("New-Api-User")).toBe("3956")
    expect(headers.has("Cookie")).toBe(false)
    expect(JSON.parse(create.params.fetchOptions.body)).toEqual({
      name: "Disposable key",
      expired_time: -1,
      remain_quota: 0,
      unlimited_quota: true,
      model_limits_enabled: false,
      model_limits: "",
      allow_ips: "",
      group: "",
      cross_group_retry: false,
    })
    await collection.delete(result.facts!.ref)
    expect(execute).toHaveBeenCalledTimes(2)
    expect(execute.mock.calls[1]![0].task).toMatchObject({
      kind: "explicit_page_fetch",
      params: {
        siteType: SITE_TYPES.WEIWAN,
        fetchUrl: "https://weiwan.me/api/token/22",
        cookieAuthSessionCookie: "storefront_qiyu_customer=rotated-account",
        fetchOptions: { method: "DELETE" },
      },
    })
    expect(verified).toEqual([
      request.auth.cookie,
      "storefront_qiyu_customer=rotated-account",
    ])
    expect(capability.operations?.(request.auth)).toEqual({
      create: true,
      update: false,
      delete: true,
    })
  })
})
