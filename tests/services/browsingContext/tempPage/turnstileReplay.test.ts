import { describe, expect, it } from "vitest"

import { applyTurnstileTokenToRequest } from "~/services/browsingContext/tempPage/turnstileReplay"

describe("applyTurnstileTokenToRequest", () => {
  it("appends the token to the query string by default", () => {
    const fetchOptions = { method: "POST", body: "{}" }
    const result = applyTurnstileTokenToRequest({
      fetchUrl: "https://example.com/api/checkin?month=2026-12",
      fetchOptions,
      token: "token-abc",
    })

    expect(result.fetchUrl).toBe(
      "https://example.com/api/checkin?month=2026-12&turnstile=token-abc",
    )
    expect(result.fetchOptions).toBe(fetchOptions)
  })

  it("uses the configured query parameter name", () => {
    const result = applyTurnstileTokenToRequest({
      fetchUrl: "https://example.com/api/checkin",
      fetchOptions: { method: "POST" },
      token: "token-abc",
      placement: "query",
      paramName: "cf-turnstile-response",
    })

    expect(result.fetchUrl).toBe(
      "https://example.com/api/checkin?cf-turnstile-response=token-abc",
    )
  })

  it("merges the token into a JSON object body without changing the URL", () => {
    const result = applyTurnstileTokenToRequest({
      fetchUrl: "https://example.com/api/checkin",
      fetchOptions: {
        method: "POST",
        body: JSON.stringify({ existing: 7 }),
        headers: { Authorization: "Bearer saved" },
      },
      token: "token-abc",
      placement: "json-body",
      paramName: "turnstile_token",
    })

    expect(result.fetchUrl).toBe("https://example.com/api/checkin")
    expect(JSON.parse(result.fetchOptions.body as string)).toEqual({
      existing: 7,
      turnstile_token: "token-abc",
    })
    expect(new Headers(result.fetchOptions.headers).get("Content-Type")).toBe(
      "application/json",
    )
    expect(new Headers(result.fetchOptions.headers).get("Authorization")).toBe(
      "Bearer saved",
    )
  })

  it("creates a JSON body when placement is configured without an existing body", () => {
    const result = applyTurnstileTokenToRequest({
      fetchUrl: "https://example.com/api/checkin",
      fetchOptions: { method: "POST" },
      token: "token-abc",
      placement: "json-body",
      paramName: "turnstile_token",
    })

    expect(result.fetchUrl).toBe("https://example.com/api/checkin")
    expect(JSON.parse(result.fetchOptions.body as string)).toEqual({
      turnstile_token: "token-abc",
    })
  })

  it.each(["null", "[]", "7"])(
    "rejects a non-object JSON token body (%s)",
    (body) => {
      expect(() =>
        applyTurnstileTokenToRequest({
          fetchUrl: "https://example.com/api/checkin",
          fetchOptions: { method: "POST", body },
          token: "token-abc",
          placement: "json-body",
          paramName: "turnstile_token",
        }),
      ).toThrow("Turnstile JSON body must be an object")
    },
  )

  it("attaches the token as an HTTP header while preserving URL, body and other headers", () => {
    const result = applyTurnstileTokenToRequest({
      fetchUrl: "https://example.com/api/user/checkin",
      fetchOptions: {
        method: "POST",
        body: "{}",
        credentials: "omit",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer saved",
        },
      },
      token: "turnstile-token",
      placement: "header",
      paramName: "X-Turnstile-Token",
    })

    expect(result.fetchUrl).toBe("https://example.com/api/user/checkin")
    expect(result.fetchOptions.body).toBe("{}")
    expect(result.fetchOptions.credentials).toBe("omit")
    const headers = new Headers(result.fetchOptions.headers)
    expect(headers.get("X-Turnstile-Token")).toBe("turnstile-token")
    expect(headers.get("Content-Type")).toBe("application/json")
    expect(headers.get("Authorization")).toBe("Bearer saved")
  })

  it("replaces an existing token header case-insensitively", () => {
    const result = applyTurnstileTokenToRequest({
      fetchUrl: "https://example.com/api/user/checkin",
      fetchOptions: {
        method: "POST",
        headers: { "x-turnstile-token": "stale" },
      },
      token: "fresh",
      placement: "header",
      paramName: "X-Turnstile-Token",
    })

    const headers = new Headers(result.fetchOptions.headers)
    expect(headers.get("X-Turnstile-Token")).toBe("fresh")
    expect(Array.from(headers.keys())).toEqual(["x-turnstile-token"])
  })

  it("rejects header placement without a valid, non-reserved header name", () => {
    const input = {
      fetchUrl: "https://example.com/api/user/checkin",
      fetchOptions: { method: "POST" },
      token: "turnstile-token",
      placement: "header" as const,
    }
    expect(() => applyTurnstileTokenToRequest(input)).toThrow(
      "Invalid Turnstile token header name",
    )
    expect(() =>
      applyTurnstileTokenToRequest({ ...input, paramName: "X Turnstile" }),
    ).toThrow("Invalid Turnstile token header name")
    expect(() =>
      applyTurnstileTokenToRequest({ ...input, paramName: "Authorization" }),
    ).toThrow("Invalid Turnstile token header name")
    expect(() =>
      applyTurnstileTokenToRequest({ ...input, paramName: "Cookie" }),
    ).toThrow("Invalid Turnstile token header name")
  })
})
