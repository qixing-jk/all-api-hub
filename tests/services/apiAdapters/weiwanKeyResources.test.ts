import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getKeyResourcePresentationPolicy } from "~/features/KeyManagement/presentation/keyResourcePresentationPolicy"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import * as defaultKeyManagement from "~/services/apiService/newApiFamily/default/keyManagement"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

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
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
}

describe("Weiwan native key management", () => {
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

  it("lists, creates, and deletes storefront keys through the shared resource contract", async () => {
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
    const create = vi
      .spyOn(defaultKeyManagement, "createApiToken")
      .mockResolvedValue(created)
    const remove = vi
      .spyOn(defaultKeyManagement, "deleteApiToken")
      .mockResolvedValue(true)
    server.use(
      http.get("https://weiwan.me/api/token/", ({ request: native }) => {
        expect(native.headers.get("New-Api-User")).toBe("3956")
        return list()
      }),
    )

    const session = await capability.open({
      account: { id: "3956", siteType: SITE_TYPES.WEIWAN },
      request,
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
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ forceTempWindow: true }),
      {
        name: "Disposable key",
        expired_time: -1,
        remain_quota: 0,
        unlimited_quota: true,
        model_limits_enabled: false,
        model_limits: "",
        allow_ips: "",
        group: "",
        cross_group_retry: false,
      },
    )

    await collection.delete(result.facts!.ref)
    expect(remove).toHaveBeenCalledWith(
      expect.objectContaining({ forceTempWindow: true }),
      22,
    )
    expect(capability.operations?.(request.auth)).toEqual({
      create: true,
      update: false,
      delete: true,
    })
  })
})
