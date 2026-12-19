import { describe, expect, it } from "vitest"

import {
  canCreateAccountKeyResources,
  canListAccountKeyResources,
  canListAccountRuntimeKeys,
  canResolveAccountRuntimeKeySecret,
  canRunAccountDefaultTokenAutomation,
  createStoredAccountKeyProductContext,
  getAccountKeyProductCapabilities,
  supportsAccountKeyCreation,
} from "~/services/accounts/keys/keyProductCapabilities"
import { AuthTypeEnum } from "~/types"
import {
  buildDisplaySiteData,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"

const account = buildDisplaySiteData({ siteType: "new-api" })

describe("native account key product capabilities", () => {
  it("allows New API key access without stored credentials only on Qulink", () => {
    const owner = {
      ...account,
      authType: AuthTypeEnum.Cookie,
      token: "",
      cookieAuthSessionCookie: "",
    }
    expect(
      canListAccountKeyResources({
        ...owner,
        siteType: "qulink",
        baseUrl: "https://qulink.cyou",
      }),
    ).toBe(true)
    expect(
      canListAccountKeyResources({ ...owner, baseUrl: "https://example.org" }),
    ).toBe(false)
  })

  it.each([
    ["sk_read-only", false],
    ["novita-console:session", true],
  ] as const)(
    "respects Novita credential operations for %s",
    (token, canManage) => {
      const owner = { ...account, siteType: "novita" as const, token }
      expect(getAccountKeyProductCapabilities(owner).resourceKeys).toEqual({
        list: true,
        create: canManage,
        update: true,
        delete: canManage,
      })
      expect(canRunAccountDefaultTokenAutomation(owner)).toBe(canManage)
    },
  )
  it.each([
    "new-api",
    "sub2api",
    "voapi-v2",
    "AIHubMix",
    "openrouter",
  ] as const)("enables native management for %s", (siteType) => {
    const owner = { ...account, siteType }
    expect(canListAccountKeyResources(owner)).toBe(true)
    expect(canCreateAccountKeyResources(owner)).toBe(true)
    expect(canListAccountRuntimeKeys(owner)).toBe(true)
    expect(supportsAccountKeyCreation(siteType)).toBe(true)
    expect(getAccountKeyProductCapabilities(owner)).not.toHaveProperty(
      "apiTokens",
    )
    expect(getAccountKeyProductCapabilities(owner)).not.toHaveProperty(
      "tokenMetadata",
    )
  })
  it("keeps singleton service credentials separate from resource CRUD", () => {
    const owner = { ...account, siteType: "sharedchat" as const }
    expect(canListAccountRuntimeKeys(owner)).toBe(true)
    expect(canCreateAccountKeyResources(owner)).toBe(false)
    expect(canResolveAccountRuntimeKeySecret(owner)).toBe(true)
  })
  it.each(["AIHubMix", "openrouter"] as const)(
    "does not advertise recoverable inventory secrets for %s",
    (siteType) => {
      expect(canResolveAccountRuntimeKeySecret({ ...account, siteType })).toBe(
        false,
      )
    },
  )
  it("derives automation from native creation policy", () => {
    expect(canRunAccountDefaultTokenAutomation(account)).toBe(true)
    expect(
      canRunAccountDefaultTokenAutomation({ ...account, siteType: "sub2api" }),
    ).toBe(true)
    expect(
      canRunAccountDefaultTokenAutomation({ ...account, siteType: "voapi-v2" }),
    ).toBe(true)
    expect(
      canRunAccountDefaultTokenAutomation({
        ...account,
        siteType: "openrouter",
      }),
    ).toBe(true)
  })
  it.each([
    { disabled: true },
    { id: "" },
    { baseUrl: "" },
    { userId: "" },
    { token: "" },
    { authType: AuthTypeEnum.None },
  ])("requires account readiness %j", (override) => {
    expect(canListAccountRuntimeKeys({ ...account, ...override })).toBe(false)
    expect(canCreateAccountKeyResources({ ...account, ...override })).toBe(
      false,
    )
  })
  it("accepts a cookie session and derives the same context from storage", () => {
    const stored = buildSiteAccount({
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "session=test" },
    })
    expect(createStoredAccountKeyProductContext(stored)).toMatchObject({
      id: stored.id,
      baseUrl: stored.site_url,
      cookieAuthSessionCookie: "session=test",
    })
    expect(
      canListAccountRuntimeKeys({
        ...account,
        token: "",
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "session=test",
      }),
    ).toBe(true)
  })
  it("exposes Luna browser-session key management through the bound page", () => {
    const owner = {
      ...account,
      baseUrl: "https://luna-ai.shop",
      siteType: "sub2api" as const,
      authType: AuthTypeEnum.Cookie,
      token: "",
      cookieAuthSessionCookie: undefined,
      userId: "2519",
    }
    expect(getAccountKeyProductCapabilities(owner).resourceKeys).toEqual({
      list: true,
      create: true,
      update: true,
      delete: true,
    })
    expect(canListAccountKeyResources(owner)).toBe(true)
    expect(canCreateAccountKeyResources(owner)).toBe(true)
    expect(canListAccountRuntimeKeys(owner)).toBe(true)
    expect(canResolveAccountRuntimeKeySecret(owner)).toBe(true)
  })
})
