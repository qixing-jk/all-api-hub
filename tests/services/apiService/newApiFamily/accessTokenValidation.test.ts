import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { validateNewApiAccessToken } from "~/services/apiService/newApiFamily/accessTokens/validation"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { createUserCommandProtectionBypassExecution } from "~/services/protectionBypass/client"
import {
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const target = {
  baseUrl: "https://new-api-verification.example.invalid",
  siteType: SITE_TYPES.NEW_API,
  userId: " 17 ",
  accessToken: " fixture-token ",
}
const endpoint = "/api/user/self"
const url = target.baseUrl + endpoint
const migration = {
  ...target,
  baseUrl: "https://anyrouter.top",
  protectionBypassExecution: createUserCommandProtectionBypassExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ReauthenticateAccount,
    PROTECTION_BYPASS_SURFACES.Options,
  ),
}

describe("validateNewApiAccessToken", () => {
  it("runs consecutive AnyRouter migration probes once each with fresh, isolated credentials", async () => {
    const runtime = vi
      .spyOn(browser.runtime, "sendMessage")
      .mockResolvedValueOnce({
        success: true,
        status: 200,
        headers: { "content-type": "text/html" },
        data: '<html><script>const marker = "acw_sc__v2";</script></html>',
      })
      .mockResolvedValueOnce({
        success: true,
        status: 200,
        data: { success: true, data: { id: 18 } },
      })
    try {
      await expect(validateNewApiAccessToken(migration)).resolves.toEqual({
        status: "unavailable",
      })
      expect(runtime).toHaveBeenCalledOnce()
      await expect(
        validateNewApiAccessToken({
          ...migration,
          accessToken: "replacement",
        }),
      ).resolves.toEqual({ status: "identity_mismatch" })
      expect(runtime).toHaveBeenCalledTimes(2)
      for (const [index, token] of ["fixture-token", "replacement"].entries()) {
        const message = runtime.mock.calls[index]?.[0]
        expect(message).toMatchObject({
          execution: migration.protectionBypassExecution,
          task: {
            kind: "explicit_page_fetch",
            params: {
              fetchUrl: migration.baseUrl + endpoint,
              authType: AuthTypeEnum.AccessToken,
              cookieAuthSessionCookie: undefined,
              fetchOptions: {
                method: "GET",
                credentials: "omit",
                cache: "no-store",
                redirect: "error",
                headers: {
                  Authorization: `Bearer ${token}`,
                  "New-API-User": "17",
                },
              },
            },
          },
        })
        expect(message).not.toHaveProperty(
          "task.params.fetchOptions.useNativeSessionCookies",
        )
        expect(message).not.toHaveProperty("task.params.fallbackDiagnostic")
      }
    } finally {
      runtime.mockRestore()
    }
  })

  it.each([
    {
      status: 403,
      data: '<meta name="aliyun_waf_aa">',
      expected: "unavailable",
    },
    {
      status: 403,
      data: { success: false, message: "Rejected" },
      expected: "invalid",
    },
    {
      status: 429,
      data: '<meta name="aliyun_waf_aa">',
      expected: "unavailable",
    },
  ])(
    "classifies page HTTP $status as $expected without replay",
    async ({ status, data, expected }) => {
      const runtime = vi
        .spyOn(browser.runtime, "sendMessage")
        .mockResolvedValue({
          success: false,
          status,
          data,
        })
      try {
        await expect(validateNewApiAccessToken(migration)).resolves.toEqual({
          status: expected,
        })
        expect(runtime).toHaveBeenCalledOnce()
      } finally {
        runtime.mockRestore()
      }
    },
  )

  it("verifies the exact credential with an isolated GET and bounded timeout", async () => {
    const request = vi.spyOn(newApiFamilyRequests, "data")
    const runtime = vi.spyOn(browser.runtime, "sendMessage")
    const controller = new AbortController()
    const received = vi.fn()
    server.use(
      http.get(url, ({ request }) => {
        received(
          request.headers.get("Authorization"),
          request.headers.get("New-API-User"),
          request.headers.get("Cookie"),
        )
        return HttpResponse.json({ success: true, data: { id: " 17 " } })
      }),
    )
    try {
      await expect(
        validateNewApiAccessToken({
          ...target,
          abortSignal: controller.signal,
        }),
      ).resolves.toEqual({ status: "valid" })
      expect(received).toHaveBeenCalledExactlyOnceWith(
        "Bearer fixture-token",
        "17",
        null,
      )
      expect(request).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          baseUrl: target.baseUrl,
          siteType: SITE_TYPES.NEW_API,
          directRequestReason: API_DIRECT_REQUEST_REASONS.CredentialIsolation,
          allowAccountCredentialRecovery: false,
          forceTempWindow: false,
          requestTimeoutMs: 10_000,
          abortSignal: controller.signal,
          auth: {
            authType: AuthTypeEnum.AccessToken,
            userId: "17",
            accessToken: "fixture-token",
          },
        }),
        {
          endpoint,
          currentTabTransport: "disabled",
          tempWindowFallback: { codes: [], statusCodes: [] },
          options: { method: "GET", credentials: "omit", redirect: "error" },
        },
      )
      expect(runtime).not.toHaveBeenCalled()
    } finally {
      request.mockRestore()
      runtime.mockRestore()
    }
  })

  it.each([
    { id: 17, expected: "valid" },
    { id: 18, expected: "identity_mismatch" },
    { id: "", expected: "unavailable" },
    { id: null, expected: "unavailable" },
    { id: true, expected: "unavailable" },
  ])(
    "classifies the returned account ID $id as $expected",
    async ({ id, expected }) => {
      server.use(
        http.get(url, () => HttpResponse.json({ success: true, data: { id } })),
      )
      await expect(validateNewApiAccessToken(target)).resolves.toEqual({
        status: expected,
      })
    },
  )

  it.each([401, 403])(
    "classifies an attributable HTTP %i as invalid without browser fallback",
    async (status) => {
      const runtime = vi.spyOn(browser.runtime, "sendMessage")
      const received = vi.fn(() =>
        HttpResponse.json(
          { success: false, message: "Credential rejected" },
          { status },
        ),
      )
      server.use(http.get(url, received))
      try {
        await expect(validateNewApiAccessToken(target)).resolves.toEqual({
          status: "invalid",
        })
        expect(received).toHaveBeenCalledOnce()
        expect(runtime).not.toHaveBeenCalled()
      } finally {
        runtime.mockRestore()
      }
    },
  )

  it.each([
    {
      name: "network error",
      reply: () => HttpResponse.error(),
    },
    {
      name: "HTTP 503",
      reply: () =>
        HttpResponse.json(
          { success: false, message: "Unavailable" },
          { status: 503 },
        ),
    },
    {
      name: "WAF challenge",
      reply: () =>
        HttpResponse.html("Please wait", {
          status: 403,
          headers: { "cf-mitigated": "challenge" },
        }),
    },
    {
      name: "unattributed 403 HTML",
      reply: () => HttpResponse.html("<h1>Forbidden</h1>", { status: 403 }),
    },
    {
      name: "malformed JSON",
      reply: () =>
        new HttpResponse("not JSON", {
          headers: { "Content-Type": "application/json" },
        }),
    },
    {
      name: "unmarked HTTP 200 HTML",
      reply: () => HttpResponse.html("<script>page</script>"),
    },
  ])("keeps $name inconclusive", async ({ reply }) => {
    const runtime = vi.spyOn(browser.runtime, "sendMessage")
    server.use(http.get(url, reply))
    try {
      await expect(validateNewApiAccessToken(target)).resolves.toEqual({
        status: "unavailable",
      })
      expect(runtime).not.toHaveBeenCalled()
    } finally {
      runtime.mockRestore()
    }
  })

  it("treats an internal request timeout as unavailable", async () => {
    const request = vi
      .spyOn(newApiFamilyRequests, "data")
      .mockRejectedValueOnce(
        new DOMException("Request timed out", "TimeoutError"),
      )
    try {
      await expect(validateNewApiAccessToken(target)).resolves.toEqual({
        status: "unavailable",
      })
      expect(request).toHaveBeenCalledOnce()
    } finally {
      request.mockRestore()
    }
  })

  it.each([
    { baseUrl: "ftp://example.invalid" },
    { baseUrl: "https://user:password@example.invalid" },
    { baseUrl: "" },
    { accessToken: " " },
    { userId: " " },
    { siteType: SITE_TYPES.APIYI },
  ])("skips an ineligible target %o", async (invalid) => {
    const request = vi.spyOn(newApiFamilyRequests, "data")
    try {
      await expect(
        validateNewApiAccessToken({ ...target, ...invalid }),
      ).resolves.toEqual({ status: "unavailable" })
      expect(request).not.toHaveBeenCalled()
    } finally {
      request.mockRestore()
    }
  })

  it("propagates cancellation even if the request resolves after the signal aborts", async () => {
    const controller = new AbortController()
    const request = vi
      .spyOn(newApiFamilyRequests, "data")
      .mockImplementationOnce(async () => {
        controller.abort()
        return { id: 17 } as never
      })
    try {
      await expect(
        validateNewApiAccessToken({
          ...target,
          abortSignal: controller.signal,
        }),
      ).rejects.toMatchObject({ name: "AbortError" })
      expect(request).toHaveBeenCalledOnce()
      await expect(
        validateNewApiAccessToken({
          ...target,
          abortSignal: controller.signal,
        }),
      ).rejects.toMatchObject({ name: "AbortError" })
      expect(request).toHaveBeenCalledOnce()
    } finally {
      request.mockRestore()
    }
  })
})
