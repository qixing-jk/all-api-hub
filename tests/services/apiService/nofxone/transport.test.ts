import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { NOFXONE_SESSION_COOKIE_NAME as loginName } from "~/services/apiService/nofxone/constants"
import { fetchNofxoneIdentity } from "~/services/apiService/nofxone/identity"
import { readNofxone } from "~/services/apiService/nofxone/transport"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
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
    cookie: `${loginName}=saved-account`,
  },
}

describe("NofxOne Better Auth transport", () => {
  beforeEach(() => {
    installCookieTransport(loginName, "nofxone.com")
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it.each(["auth", "fallback"])(
    "blocks conflicting saved logins from %s before dispatch without borrowing a browser login",
    async (source) => {
      const cookie = `Cookie: ${loginName}=A%3D=; other=x; ${loginName}=A%3D==`
      server.use(http.get(origin + endpoint, () => HttpResponse.json(null)))
      await expect(
        readNofxone(
          {
            ...request,
            auth: { ...request.auth, cookie: source === "auth" ? cookie : "" },
            cookieAuthSessionCookie:
              source === "auth" ? savedCookieRequest.auth.cookie : cookie,
          },
          endpoint,
        ),
      ).rejects.toMatchObject({
        code: API_ERROR_CODES.COOKIE_REQUEST_UNAVAILABLE,
      })
      expect(browser.cookies.getAll).not.toHaveBeenCalled()
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it("keeps repeated identical values and unknown saved names intact", async () => {
    const cookie = `${loginName}=A==; ${loginName}=A==; renamed=x; renamed=y; ${loginName.toUpperCase()}=B`
    let received: string | null = null
    server.use(
      http.get(origin + endpoint, ({ request }) => {
        received = request.headers.get("cookie")
        return HttpResponse.json(null)
      }),
    )
    await readNofxone(
      { ...request, auth: { ...request.auth, cookie } },
      endpoint,
    )
    expect(received).toBe(cookie)
    expect(browser.cookies.getAll).not.toHaveBeenCalled()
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
    const remove = vi
      .spyOn(browser.webRequest.onBeforeSendHeaders, "removeListener")
      .mockImplementation(() => {})
    const installed = vi
      .spyOn(browser.webRequest.onBeforeSendHeaders, "hasListener")
      .mockReturnValue(false)
    vi.mocked(fetch).mockResolvedValue(Response.json(null))
    await expect(
      readNofxone(savedCookieRequest, endpoint),
    ).rejects.toMatchObject({
      code: API_ERROR_CODES.COOKIE_REQUEST_UNAVAILABLE,
    })
    expect(fetch).not.toHaveBeenCalled()
    installed.mockReturnValue(true)
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const headers = new Headers(init?.headers)
      expect(init).toMatchObject({ credentials: "omit", redirect: "error" })
      expect([...headers.values()]).not.toContain(
        savedCookieRequest.auth.cookie,
      )
      expect(headers.has("all-api-hub")).toBe(false)
      const intercept = listener.mock.calls.at(-1)![0]
      const details = {
        url: String(url),
        originUrl: browser.runtime.getURL("options.html"),
        requestHeaders: [...headers].map(([name, value]) => ({ name, value })),
      } as browser.webRequest._OnBeforeSendHeadersDetails
      for (const other of [
        { originUrl: origin },
        { url: origin + "/api/other" },
        { requestHeaders: [] },
      ]) {
        expect(await intercept({ ...details, ...other })).toBeUndefined()
      }
      const result = await intercept(details)
      const sent = result?.requestHeaders?.find(
        (h) => h.name.toLowerCase() === "cookie",
      )
      expect(result?.requestHeaders).not.toContainEqual(
        expect.objectContaining({ name: "all-api-hub-request" }),
      )
      return Response.json({ cookie: sent?.value })
    })
    await expect(readNofxone(savedCookieRequest, endpoint)).resolves.toEqual({
      cookie: savedCookieRequest.auth.cookie,
    })
    expect(remove).toHaveBeenLastCalledWith(listener.mock.calls.at(-1)![0])
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({}))
    await expect(
      readNofxone(savedCookieRequest, endpoint),
    ).rejects.toMatchObject({
      code: API_ERROR_CODES.COOKIE_REQUEST_UNAVAILABLE,
    })
    expect(remove).toHaveBeenLastCalledWith(listener.mock.calls.at(-1)![0])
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

  it("reports a 202 null session as an unexpected response, without borrowing a login", async () => {
    server.use(
      http.get(origin + endpoint, () =>
        HttpResponse.json(null, { status: 202 }),
      ),
    )
    await expect(
      fetchNofxoneIdentity(savedCookieRequest),
    ).rejects.toMatchObject({
      statusCode: 202,
      code: API_ERROR_CODES.JSON_PARSE_ERROR,
    })
    expect(browser.cookies.getAll).not.toHaveBeenCalled()
  })

  it("preserves the HTTP failure and attribution for an empty 401", async () => {
    server.use(
      http.get(
        origin + endpoint,
        () => new HttpResponse(null, { status: 401 }),
      ),
    )
    await expect(
      fetchNofxoneIdentity(savedCookieRequest),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: API_ERROR_CODES.HTTP_401,
      unattributedMessage: true,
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
