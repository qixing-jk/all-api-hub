import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { fetchNofxoneIdentity } from "~/services/apiService/nofxone/identity"
import { readNofxone } from "~/services/apiService/nofxone/transport"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { registerWebRequestInterceptor } from "~/utils/browser/cookieHelper"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://nofxone.com"
const endpoint = "/api/auth/get-session"
const request = {
  baseUrl: origin,
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: { authType: AuthTypeEnum.Cookie },
}
const savedCookieRequest = {
  ...request,
  auth: {
    ...request.auth,
    cookie: "__Secure-better-auth.session_token=saved-account",
  },
}

describe("NofxOne Better Auth transport", () => {
  beforeEach(() => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it("rejects a session belonging to another saved identity", async () => {
    server.use(
      http.get(origin + endpoint, () =>
        HttpResponse.json({
          session: { userId: "other" },
          user: { id: "other", name: "Other" },
        }),
      ),
    )
    await expect(
      fetchNofxoneIdentity({
        ...request,
        auth: { ...request.auth, userId: "expected" },
      }),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH })
  })

  it("never dispatches a JSON request to a non-API console path", async () => {
    await expect(
      readNofxone(savedCookieRequest, "/en/sign-in"),
    ).rejects.toMatchObject({
      code: API_ERROR_CODES.FEATURE_UNSUPPORTED,
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it("blocks Firefox without interceptor permissions, then forwards only the saved session", async () => {
    vi.stubEnv("BROWSER", "firefox")
    vi.spyOn(browser.runtime, "getURL").mockImplementation(
      (path) => `moz-extension://test-extension/${path}`,
    )
    vi.mocked(browser.permissions.contains).mockResolvedValue(false)
    await expect(
      readNofxone(savedCookieRequest, endpoint),
    ).rejects.toMatchObject({
      code: API_ERROR_CODES.COOKIE_PERMISSION_REQUIRED,
    })
    expect(fetch).not.toHaveBeenCalled()
    vi.mocked(browser.permissions.contains).mockResolvedValue(true)
    const listener = vi
      .spyOn(browser.webRequest.onBeforeSendHeaders, "addListener")
      .mockImplementation(() => {})
    vi.spyOn(
      browser.webRequest.onBeforeSendHeaders,
      "removeListener",
    ).mockImplementation(() => {})
    registerWebRequestInterceptor([origin + "/*"])
    const intercept = listener.mock.calls.at(-1)![0]
    vi.mocked(browser.cookies.getAll).mockResolvedValue([
      { name: "other_login", value: "ambient" } as browser.cookies.Cookie,
    ])
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const headers = new Headers(init?.headers)
      headers.set("Cookie", "other_login=ambient")
      const result = await intercept({
        url: String(url),
        requestHeaders: [...headers].map(([name, value]) => ({ name, value })),
      } as browser.webRequest._OnBeforeSendHeadersDetails)
      const sent = result?.requestHeaders?.find(
        (h) => h.name.toLowerCase() === "cookie",
      )
      return Response.json({ cookie: sent?.value })
    })
    try {
      await expect(readNofxone(savedCookieRequest, endpoint)).resolves.toEqual({
        cookie: savedCookieRequest.auth.cookie,
      })
    } finally {
      registerWebRequestInterceptor([])
    }
    expect(browser.cookies.getAll).not.toHaveBeenCalled()
  })

  it("reads the signed-in identity using the console's secure browser session", async () => {
    server.use(
      http.get(`${origin}${endpoint}`, ({ request }) => {
        if (
          request.headers.get("cookie") !==
          "__Secure-better-auth.session_token=browser-account"
        ) {
          return HttpResponse.json(null)
        }
        return HttpResponse.json({
          session: { userId: "user-1" },
          user: { id: "user-1", name: "Nofx User" },
        })
      }),
    )

    await expect(fetchNofxoneIdentity(request)).resolves.toEqual({
      id: "user-1",
      username: "Nofx User",
    })
  })

  it("passes an HTTP 200 null session through for normal unauthenticated handling", async () => {
    server.use(http.get(`${origin}${endpoint}`, () => HttpResponse.json(null)))

    await expect(readNofxone(savedCookieRequest, endpoint)).resolves.toBeNull()
    await expect(
      fetchNofxoneIdentity(savedCookieRequest),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: API_ERROR_CODES.HTTP_401,
    })
  })

  it.each([{ body: "signed-in-html" }, { body: ["unexpected session array"] }])(
    "rejects non-object JSON $body as a parse error",
    async ({ body }) => {
      server.use(
        http.get(`${origin}${endpoint}`, () => HttpResponse.json(body)),
      )

      await expect(
        readNofxone(savedCookieRequest, endpoint),
      ).rejects.toMatchObject({
        code: API_ERROR_CODES.JSON_PARSE_ERROR,
      })
    },
  )
})
