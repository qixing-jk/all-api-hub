import { webcrypto } from "node:crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { SUB2API_PANEL_PROOF_REASONS } from "~/constants/sub2api"
import { accountSub2ApiAuthSession } from "~/services/accounts/accountSiteProfile/sub2apiAuthSession"
import { getSub2ApiPanelKeyThumbprint } from "~/services/apiService/sub2api/auth/panelProofProtocol"
import { fetchSub2ApiModelPlaza } from "~/services/apiService/sub2api/models/pricingCatalog"
import { createAccountModelPricingRequest } from "~/services/modelCatalog/accountRequest"
import { AuthTypeEnum } from "~/types"

const { storedKeys } = vi.hoisted(() => ({
  storedKeys: new Map<string, unknown>(),
}))

vi.mock("~/services/apiService/sub2api/auth/panelProofStore", () => ({
  getSub2ApiPanelSigningKey: async (origin: string) => {
    if (!storedKeys.has(origin)) {
      storedKeys.set(
        origin,
        await crypto.subtle.generateKey(
          { name: "ECDSA", namedCurve: "P-256" },
          false,
          ["sign", "verify"],
        ),
      )
    }
    return storedKeys.get(origin)
  },
  readSub2ApiPanelSigningKey: async (origin: string) => storedKeys.get(origin),
}))

describe("Sub2API model plaza panel proof", () => {
  beforeEach(() => {
    vi.stubGlobal("crypto", webcrypto)
    vi.stubGlobal("fetch", undefined)
    storedKeys.clear()
  })

  it("uses the shared proof transport for an account plaza read", async () => {
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign", "verify"],
    )
    storedKeys.set("https://sub2api.example", pair)
    const keyThumbprint = await getSub2ApiPanelKeyThumbprint(pair)
    const accessToken = `e30.${Buffer.from(
      JSON.stringify({ cnf: { jkt: keyThumbprint } }),
    ).toString("base64url")}.signature`
    const request = createAccountModelPricingRequest({
      id: "account-1",
      siteType: SITE_TYPES.SUB2API,
      baseUrl: "https://sub2api.example",
      authType: AuthTypeEnum.AccessToken,
      userId: "42",
      token: "stale-display-token",
      cookieAuthSessionCookie: undefined,
    })
    vi.spyOn(accountSub2ApiAuthSession, "getLatestAuth").mockResolvedValue({
      userId: "42",
      origin: "https://sub2api.example",
      accessToken,
    })
    const observed: { proofPresent: boolean; signatureValid?: boolean }[] = []
    const fetch = vi.fn(async (_url: string, options: RequestInit) => {
      expect(new Headers(options.headers).get("Authorization")).toBe(
        `Bearer ${accessToken}`,
      )
      const proof = new Headers(options.headers).get("X-Panel-Proof")
      if (!proof) {
        observed.push({ proofPresent: false })
        return Response.json(
          {
            code: 401,
            message: "Invalid browser request proof",
            reason: SUB2API_PANEL_PROOF_REASONS.Invalid,
          },
          { status: 401 },
        )
      }

      const [header, payload, signature] = proof.split(".") as [
        string,
        string,
        string,
      ]
      const decodedHeader = JSON.parse(
        Buffer.from(header, "base64url").toString(),
      )
      const decodedPayload = JSON.parse(
        Buffer.from(payload, "base64url").toString(),
      )
      expect(decodedPayload).toMatchObject({
        v: 2,
        htm: "GET",
        htu: "/api/v1/model-plaza",
      })
      const publicKey = await crypto.subtle.importKey(
        "jwk",
        decodedHeader.jwk,
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["verify"],
      )
      const signatureValid = await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        publicKey,
        Buffer.from(signature, "base64url"),
        new TextEncoder().encode(`${header}.${payload}`),
      )
      observed.push({ proofPresent: true, signatureValid })
      return Response.json({
        code: 0,
        message: "success",
        data: { groups: [] },
      })
    })
    vi.stubGlobal("fetch", fetch)

    await expect(fetchSub2ApiModelPlaza(request)).resolves.toEqual({
      groups: [],
    })
    expect(request.allowAccountCredentialRecovery).toBe(true)
    expect(observed).toEqual([{ proofPresent: true, signatureValid: true }])
  })
})
