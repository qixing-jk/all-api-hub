import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ACCOUNT_BROWSER_SESSION_SOURCES } from "~/services/accountBrowserSession"
import { fetchCurrentUser } from "~/services/apiService/sub2api/account/accountData"
import {
  decodeSub2ApiResponseError,
  readSub2ApiJwtAuthRejection,
} from "~/services/apiService/sub2api/responseError"
import { SUB2API_SESSION_BINDING_MISMATCH_CODE } from "~/services/apiService/sub2api/type"
import { mapCompatibilityResponse } from "~/services/apiTransport/compatibilityResponse"
import {
  API_ERROR_CODES,
  ApiError,
  isAuthenticationRequiredError,
} from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type { ApiTransportResponse } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const { resolveAccountBrowserSession } = vi.hoisted(() => ({
  resolveAccountBrowserSession: vi.fn(),
}))

vi.mock("~/services/accountBrowserSession", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/services/accountBrowserSession")
  >()),
  resolveAccountBrowserSession,
}))

const response = (
  body: unknown,
  status = 400,
): ApiTransportResponse<unknown> => ({
  ok: false,
  status,
  headers: {},
  body,
})

describe("decodeSub2ApiResponseError", () => {
  beforeEach(() => {
    server.resetHandlers()
    resolveAccountBrowserSession.mockReset()
  })

  it("recognizes only documented native JWT rejection codes", () => {
    expect(
      readSub2ApiJwtAuthRejection({
        code: "TOKEN_EXPIRED",
        message: "Token has expired",
      }),
    ).toEqual({ code: "TOKEN_EXPIRED", message: "Token has expired" })
    expect(
      readSub2ApiJwtAuthRejection({
        code: "PROXY_AUTH_REQUIRED",
        message: "Proxy login required",
      }),
    ).toBeNull()
  })

  it.each([
    ["INVALID_TOKEN", "Invalid token"],
    ["TOKEN_EXPIRED", "Token has expired"],
  ])(
    "retries auth/me with website credentials after %s",
    async (code, message) => {
      const origin = "https://sub2.example.invalid"
      const attemptedBearers: (string | null)[] = []
      resolveAccountBrowserSession.mockResolvedValue({
        accessToken: "new-website-jwt",
        userId: "17",
        source: ACCOUNT_BROWSER_SESSION_SOURCES.EXISTING_TAB,
      })
      server.use(
        http.get(origin + "/api/v1/auth/me", ({ request }) => {
          const bearer = request.headers.get("authorization")
          attemptedBearers.push(bearer)
          return bearer === "Bearer new-website-jwt"
            ? HttpResponse.json({
                code: 0,
                message: "success",
                data: { id: 17, username: "member", balance: 10 },
              })
            : HttpResponse.json({ code, message }, { status: 401 })
        }),
      )

      await expect(
        fetchCurrentUser({
          baseUrl: origin,
          allowAccountCredentialRecovery: true,
          directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
          auth: {
            authType: AuthTypeEnum.AccessToken,
            userId: "17",
            accessToken: "expired-jwt",
          },
        }),
      ).resolves.toMatchObject({ userId: 17, username: "member" })
      expect(attemptedBearers).toEqual([
        "Bearer expired-jwt",
        "Bearer new-website-jwt",
      ])
      expect(resolveAccountBrowserSession).toHaveBeenCalledOnce()
    },
  )

  it.each([
    {
      name: "expired token",
      body: { code: 401, message: "JWT expired" },
      contentType: "application/json",
      expected: true,
    },
    {
      name: "string JWT rejection code",
      body: { code: "INVALID_TOKEN", message: "Invalid token" },
      contentType: "application/json",
      expected: true,
    },
    {
      name: "string expired-token code",
      body: { code: "TOKEN_EXPIRED", message: "Token has expired" },
      contentType: "application/json",
      expected: true,
    },
    {
      name: "string JWT rejection code without a message",
      body: { code: "INVALID_TOKEN", message: " " },
      contentType: "application/json",
      expected: false,
    },
    {
      name: "session binding without a message",
      body: { code: SUB2API_SESSION_BINDING_MISMATCH_CODE },
      contentType: "application/json",
      expected: true,
    },
    {
      name: "HTML protection",
      body: "<html>Verify browser</html>",
      contentType: "text/html",
      expected: false,
    },
    {
      name: "unknown proxy JSON",
      body: { error: "proxy authorization required" },
      contentType: "application/json",
      expected: false,
    },
    {
      name: "unverified string error code",
      body: { code: "PROXY_AUTH_REQUIRED", message: "Proxy login required" },
      contentType: "application/json",
      expected: false,
    },
    {
      name: "empty JSON",
      body: {},
      contentType: "application/json",
      expected: false,
    },
    {
      name: "plain text",
      body: "Unauthorized",
      contentType: "text/plain",
      expected: false,
    },
  ])(
    "only admits recognized authentication failures: $name",
    ({ body, contentType, expected }) => {
      let failure: unknown
      try {
        mapCompatibilityResponse(
          {
            ok: false,
            status: 401,
            headers: { "content-type": contentType },
            body,
          },
          {
            endpoint: "/api/v1/auth/me",
            responseType: "json",
            onlyData: true,
            decodeApplicationError: true,
            errorResponseDecoder: decodeSub2ApiResponseError,
          },
        )
      } catch (error) {
        failure = error
      }
      expect(failure).toBeInstanceOf(ApiError)
      expect(isAuthenticationRequiredError(failure)).toBe(expected)
    },
  )

  it("uses only a valid failed Sub2API envelope message", () => {
    expect(
      decodeSub2ApiResponseError(
        response({ code: 401, message: "  JWT expired  ", data: null }, 401),
        { endpoint: "/api/v1/auth/me" },
      ),
    ).toEqual({
      kind: "business",
      message: "JWT expired",
      upstreamCode: "401",
    })
  })

  it("prefers the deployment machine reason over the numeric HTTP code", () => {
    expect(
      decodeSub2ApiResponseError(
        response(
          {
            code: 403,
            message:
              "custom keys, IP restrictions, and rate limits are restricted to administrators",
            reason: "API_KEY_ADVANCED_SETTINGS_ADMIN_ONLY",
          },
          403,
        ),
        { endpoint: "/api/v1/keys" },
      ),
    ).toEqual({
      kind: "business",
      message:
        "custom keys, IP restrictions, and rate limits are restricted to administrators",
      upstreamCode: "API_KEY_ADVANCED_SETTINGS_ADMIN_ONLY",
    })
  })

  it.each(["invalid reason!", "line\nbreak", "A".repeat(65)])(
    "preserves the numeric code when the deployment reason is invalid: %#",
    (reason) => {
      expect(
        decodeSub2ApiResponseError(
          response({ code: 403, message: "Rejected", reason }, 403),
          { endpoint: "/api/v1/keys" },
        ),
      ).toEqual({
        kind: "business",
        message: "Rejected",
        upstreamCode: "403",
      })
    },
  )

  it("preserves the verified session-binding mismatch code", () => {
    expect(
      decodeSub2ApiResponseError(
        response(
          {
            code: SUB2API_SESSION_BINDING_MISMATCH_CODE,
            message: "Session network fingerprint changed",
          },
          401,
        ),
        { endpoint: "/api/v1/auth/me" },
      ),
    ).toEqual({
      kind: "business",
      message: "Session network fingerprint changed",
      upstreamCode: SUB2API_SESSION_BINDING_MISMATCH_CODE,
    })
  })

  it("preserves the primary JWT rejection code when a deployment adds a reason", () => {
    expect(
      decodeSub2ApiResponseError(
        response(
          {
            code: "TOKEN_EXPIRED",
            message: "Token has expired",
            reason: "ACCESS_TOKEN_EXPIRED",
          },
          401,
        ),
        { endpoint: "/api/v1/auth/me" },
      ),
    ).toEqual({
      kind: "business",
      message: "Token has expired",
      upstreamCode: "TOKEN_EXPIRED",
    })
  })

  it("preserves the session-binding mismatch code when its message is unusable", () => {
    expect(
      decodeSub2ApiResponseError(
        response(
          { code: SUB2API_SESSION_BINDING_MISMATCH_CODE, message: "   " },
          401,
        ),
        { endpoint: "/api/v1/auth/me" },
      ),
    ).toEqual({
      kind: "business",
      message: "Sub2API request failed: 401",
      upstreamCode: SUB2API_SESSION_BINDING_MISMATCH_CODE,
    })
  })

  it("keeps the authentication code authoritative when a deployment adds a reason", () => {
    expect(
      decodeSub2ApiResponseError(
        response(
          {
            code: SUB2API_SESSION_BINDING_MISMATCH_CODE,
            reason: "NETWORK_CHANGED",
            message: "Session network fingerprint changed",
          },
          401,
        ),
        { endpoint: "/api/v1/auth/me" },
      ),
    ).toEqual({
      kind: "business",
      message: "Session network fingerprint changed",
      upstreamCode: SUB2API_SESSION_BINDING_MISMATCH_CODE,
    })
  })

  it.each([
    { code: 0, message: "legacy success message" },
    { code: 41, message: "   ", msg: "legacy msg must not be inferred" },
    { code: "41", message: "wrong code type" },
    { message: "missing code" },
  ])("falls back for an unknown or unusable envelope: %#", (body) => {
    expect(
      decodeSub2ApiResponseError(response(body, 503), {
        endpoint: "/api/v1/keys",
      }),
    ).toEqual({
      kind: "http",
      message: "Sub2API request failed: 503",
      unattributedMessage: true,
    })
  })

  it("owns unusable non-2xx responses at the Sub2API request seam", async () => {
    server.use(
      http.get("https://sub2.example.invalid/api/v1/auth/me", () =>
        HttpResponse.json(
          {
            code: 41,
            message: "   ",
            msg: "legacy msg must not be inferred",
          },
          { status: 503 },
        ),
      ),
    )

    await expect(
      fetchCurrentUser({
        directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        baseUrl: "https://sub2.example.invalid",
        auth: {
          authType: AuthTypeEnum.AccessToken,
          accessToken: "example-jwt",
        },
      }),
    ).rejects.toMatchObject({
      message: "Sub2API request failed: 503",
      statusCode: 503,
      code: API_ERROR_CODES.HTTP_OTHER,
    })
  })
})
