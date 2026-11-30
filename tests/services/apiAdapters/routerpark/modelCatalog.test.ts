import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  routerParkModelCatalog,
  routerParkModelPricing,
} from "~/services/apiAdapters/routerpark/modelCatalog"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const origin = "https://routerpark.com"
const request = {
  baseUrl: origin,
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "sk-routerpark",
    apiKey: "sk-routerpark",
  },
}

describe("Router Park model catalog", () => {
  beforeEach(() => {
    server.use(
      http.get(`${origin}/v1/models`, () =>
        HttpResponse.json({
          data: [{ id: "routerpark-model" }],
          has_more: false,
        }),
      ),
    )
  })

  afterEach(() => server.resetHandlers())

  it("reads model ids from the provider's data envelope", async () => {
    await expect(routerParkModelCatalog.fetchModels(request)).resolves.toEqual([
      { id: "routerpark-model" },
    ])
  })

  it("accepts string IDs alongside model descriptors", async () => {
    server.use(
      http.get(`${origin}/v1/models`, () =>
        HttpResponse.json({ data: ["string-model", { id: "object-model" }] }),
      ),
    )
    await expect(routerParkModelCatalog.fetchModels(request)).resolves.toEqual([
      { id: "string-model" },
      { id: "object-model" },
    ])
  })

  it("reads unavailable pricing from the public catalog without a runtime key", async () => {
    const authorizationHeaders: (string | null)[] = []
    server.use(
      http.get(`${origin}/v1/models`, ({ request }) => {
        authorizationHeaders.push(request.headers.get("Authorization"))
        return HttpResponse.json({
          data: [{ id: "routerpark-model" }],
          has_more: false,
        })
      }),
    )
    await expect(
      routerParkModelPricing.fetchPricing({
        ...request,
        auth: { authType: AuthTypeEnum.Cookie },
      }),
    ).resolves.toMatchObject({
      data: [expect.objectContaining({ model_name: "routerpark-model" })],
    })
    expect(authorizationHeaders).toEqual([null])
  })

  it("accepts a valid empty catalog for models and pricing", async () => {
    server.use(
      http.get(`${origin}/v1/models`, () =>
        HttpResponse.json({ data: [], has_more: false }),
      ),
    )

    await expect(routerParkModelCatalog.fetchModels(request)).resolves.toEqual(
      [],
    )
    await expect(
      routerParkModelPricing.fetchPricing(request),
    ).resolves.toMatchObject({ data: [] })
  })

  it("rejects malformed null model data for models and pricing", async () => {
    server.use(
      http.get(`${origin}/v1/models`, () =>
        HttpResponse.json({ data: null, has_more: false }),
      ),
    )

    await expect(routerParkModelCatalog.fetchModels(request)).rejects.toThrow(
      "invalid model list",
    )
    await expect(routerParkModelPricing.fetchPricing(request)).rejects.toThrow(
      "invalid model list",
    )
  })
})
