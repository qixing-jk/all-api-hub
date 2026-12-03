import { describe, expect, it } from "vitest"

import {
  createOpenRouterHttpError,
  decodeOpenRouterResponseError,
} from "~/services/apiService/openrouter/responseError"
import { isAuthenticationRequiredError } from "~/services/apiTransport/errors"

const response = (body: unknown, status: number) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: {},
  body,
})

describe("decodeOpenRouterResponseError", () => {
  it("decodes the documented nested HTTP error and numeric code", () => {
    expect(
      decodeOpenRouterResponseError(
        response(
          {
            error: {
              code: 403,
              message: "Only management keys can perform this operation",
            },
          },
          403,
        ),
        { endpoint: "/credits" },
      ),
    ).toEqual({
      kind: "http",
      message: "Only management keys can perform this operation",
      upstreamCode: "403",
    })
  })

  it("does not interpret a successful response as an error", () => {
    expect(
      decodeOpenRouterResponseError(
        response({ error: { code: 200, message: "ignored" } }, 200),
        { endpoint: "/key" },
      ),
    ).toBeNull()
  })

  it("returns null for undocumented error shapes", () => {
    expect(
      decodeOpenRouterResponseError(response({ error: "denied" }, 401), {
        endpoint: "/key",
      }),
    ).toBeNull()
  })

  it("returns null when the nested error has no usable message", () => {
    expect(
      decodeOpenRouterResponseError(
        response({ error: { code: 401, message: "  " } }, 401),
        { endpoint: "/key" },
      ),
    ).toBeNull()
  })

  it("rejects undocumented string codes instead of guessing the envelope", () => {
    expect(
      decodeOpenRouterResponseError(
        response({ error: { code: "403", message: "Denied" } }, 403),
        { endpoint: "/credits" },
      ),
    ).toBeNull()
  })

  it("does not classify an undocumented 401 fallback as a site rejection", () => {
    const error = createOpenRouterHttpError(
      response({ proxy: "upstream unavailable" }, 401),
      "/key",
      "OpenRouter request failed",
    )

    expect(isAuthenticationRequiredError(error)).toBe(false)
    expect(error.unattributedMessage).toBe(true)
  })

  it("keeps a documented 401 error attributable to OpenRouter", () => {
    const error = createOpenRouterHttpError(
      response({ error: { code: 401, message: "Invalid API key" } }, 401),
      "/key",
      "OpenRouter request failed",
    )

    expect(isAuthenticationRequiredError(error)).toBe(true)
    expect(error.unattributedMessage).toBeUndefined()
  })
})
