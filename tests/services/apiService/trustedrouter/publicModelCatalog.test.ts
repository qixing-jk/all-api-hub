import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"

import { fetchTrustedRouterPublicModelCatalog } from "~/services/apiService/trustedrouter/publicModelCatalog"
import { server } from "~~/tests/msw/server"

const CATALOG_URL = "https://api.trustedrouter.com/v1/models"

describe("TrustedRouter public model catalog", () => {
  it("reads the catalog without sending a credential", async () => {
    let authorization: string | null = "unset"
    server.use(
      http.get(CATALOG_URL, ({ request }) => {
        authorization = request.headers.get("Authorization")
        return HttpResponse.json({
          data: [
            {
              id: "vendor/model",
              pricing: { prompt: "0.000001", completion: "0.000002" },
            },
          ],
        })
      }),
    )
    await expect(fetchTrustedRouterPublicModelCatalog()).resolves.toEqual([
      {
        id: "vendor/model",
        pricing: { prompt: "0.000001", completion: "0.000002" },
      },
    ])
    expect(authorization).toBeNull()
  })

  it.each([
    ["no model list", { error: "maintenance" }],
    ["a row without an id", { data: [{ pricing: {} }] }],
    ["a row without pricing", { data: [{ id: "vendor/model" }] }],
  ])("rejects a response with %s", async (_label, body) => {
    server.use(http.get(CATALOG_URL, () => HttpResponse.json(body)))
    await expect(fetchTrustedRouterPublicModelCatalog()).rejects.toMatchObject({
      code: "JSON_PARSE_ERROR",
      endpoint: "/models",
    })
  })

  it("reports a failed request with its status", async () => {
    server.use(
      http.get(CATALOG_URL, () => HttpResponse.json({}, { status: 503 })),
    )
    await expect(fetchTrustedRouterPublicModelCatalog()).rejects.toMatchObject({
      statusCode: 503,
    })
  })
})
