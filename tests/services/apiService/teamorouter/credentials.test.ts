import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"

import {
  encodeTeamorouterCredentials,
  parseTeamorouterCredentials,
} from "~/services/apiService/teamorouter/credentials"
import {
  fetchTeamorouterIdentity,
  verifyTeamorouterCredentials,
} from "~/services/apiService/teamorouter/identity"
import { fetchTeamorouterPayload } from "~/services/apiService/teamorouter/transport"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const origin = "https://teamorouter.com"
const paired =
  'teamorouter-credentials:{"apiKey":"sk-teamo-key","consoleToken":"console-session"}'
const requestFor = (accessToken: string) => ({
  baseUrl: origin,
  directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
  auth: { authType: AuthTypeEnum.AccessToken, accessToken, userId: "u-owner" },
})
const rejectedCredential = () =>
  HttpResponse.json(
    { error: { type: "invalid_api_key", code: 401 } },
    { status: 401 },
  )

describe("TeamoRouter credential selection", () => {
  it("keeps a partially entered API key in the API key field", () => {
    expect(
      parseTeamorouterCredentials(
        encodeTeamorouterCredentials({ apiKey: "sk-", consoleToken: "" }),
      ),
    ).toEqual({ apiKey: "sk-", consoleToken: "" })
  })
  it.each(["POST", "PUT", "DELETE", "PATCH", "OPTIONS", "post", "options"])(
    "does not switch to the console or replay a rejected API-key %s",
    async (method) => {
      const headers: (string | null)[] = []
      server.use(
        http.all(`${origin}/api/test`, ({ request }) => {
          headers.push(request.headers.get("Authorization"))
          return new HttpResponse(null, { status: 401 })
        }),
      )
      await expect(
        fetchTeamorouterPayload(requestFor(paired), "/api/test", { method }),
      ).rejects.toMatchObject({ statusCode: 401 })
      expect(headers).toEqual(["Bearer sk-teamo-key"])
    },
  )
  it.each([undefined, "GET", "get"])(
    "continues a rejected API-key read with the same account's console credential (%s)",
    async (method) => {
      const headers: (string | null)[] = []
      server.use(
        http.get(`${origin}/api/user/me`, () =>
          HttpResponse.json({
            user_id: "u-owner",
            username: "owner@example.com",
          }),
        ),
        http.get(`${origin}/api/test`, ({ request }) => {
          const bearer = request.headers.get("Authorization")
          headers.push(bearer)
          return bearer === "Bearer sk-teamo-key"
            ? rejectedCredential()
            : HttpResponse.json({ data: "available" })
        }),
      )
      await expect(
        fetchTeamorouterPayload(requestFor(paired), "/api/test", { method }),
      ).resolves.toEqual({ data: "available" })
      expect(headers).toEqual(["Bearer sk-teamo-key", "Bearer console-session"])
    },
  )
  it("does not use console recovery to declare a rejected API key verified", async () => {
    const headers: (string | null)[] = []
    server.use(
      http.get(`${origin}/api/user/me`, ({ request }) => {
        const bearer = request.headers.get("Authorization")
        headers.push(bearer)
        return bearer === "Bearer sk-teamo-key"
          ? new HttpResponse(null, { status: 401 })
          : HttpResponse.json({
              user_id: "u-owner",
              username: "owner@example.com",
            })
      }),
    )
    await expect(
      verifyTeamorouterCredentials(requestFor(paired)),
    ).rejects.toMatchObject({ statusCode: 401 })
    expect(headers).toEqual(["Bearer sk-teamo-key"])
  })

  it.each([null, { error: { type: "proxy_rejection", code: 401 } }])(
    "does not send the companion bearer for an unrecognized gateway 401: %j",
    async (body) => {
      const reads: (string | null)[] = []
      server.use(
        http.get(`${origin}/*`, ({ request }) => {
          reads.push(request.headers.get("Authorization"))
          return HttpResponse.json(body, { status: 401 })
        }),
      )
      await expect(
        fetchTeamorouterPayload(requestFor(paired), "/api/test"),
      ).rejects.toMatchObject({ statusCode: 401, unattributedMessage: true })
      expect(reads).toEqual(["Bearer sk-teamo-key"])
    },
  )
  it.each(["other-account", "expired-console", "missing-identity", "aborted"])(
    "rejects unsafe read recovery: %s",
    async (scenario) => {
      const reads: (string | null)[] = []
      const controller = new AbortController()
      const request = requestFor(paired)
      if (scenario === "missing-identity") request.auth.userId = ""
      server.use(
        http.get(`${origin}/api/user/me`, () =>
          scenario === "expired-console"
            ? new HttpResponse(null, { status: 401 })
            : HttpResponse.json({
                user_id: scenario === "other-account" ? "u-other" : "u-owner",
                username: "owner@example.com",
              }),
        ),
        http.get(`${origin}/api/test`, ({ request }) => {
          reads.push(request.headers.get("Authorization"))
          if (scenario === "aborted") controller.abort()
          return rejectedCredential()
        }),
      )
      await expect(
        fetchTeamorouterPayload(
          { ...request, abortSignal: controller.signal },
          "/api/test",
        ),
      ).rejects.toThrow()
      expect(reads).toEqual(["Bearer sk-teamo-key"])
    },
  )
  it.each([400, 403, 429, 500])(
    "does not switch credentials for HTTP %i",
    async (status) => {
      const reads: (string | null)[] = []
      server.use(
        http.get(`${origin}/api/test`, ({ request }) => {
          reads.push(request.headers.get("Authorization"))
          return new HttpResponse(null, { status })
        }),
      )
      await expect(
        fetchTeamorouterPayload(requestFor(paired), "/api/test"),
      ).rejects.toThrow()
      expect(reads.every((value) => value === "Bearer sk-teamo-key")).toBe(true)
    },
  )
  it("stops if the alternate read is also rejected", async () => {
    const reads: (string | null)[] = []
    server.use(
      http.get(`${origin}/api/user/me`, () =>
        HttpResponse.json({
          user_id: "u-owner",
          username: "owner@example.com",
        }),
      ),
      http.get(`${origin}/api/test`, ({ request }) => {
        reads.push(request.headers.get("Authorization"))
        return rejectedCredential()
      }),
    )
    await expect(
      fetchTeamorouterPayload(requestFor(paired), "/api/test"),
    ).rejects.toMatchObject({ statusCode: 401 })
    expect(reads).toEqual(["Bearer sk-teamo-key", "Bearer console-session"])
  })
  it.each([
    "teamorouter-credentials:{broken",
    'teamorouter-credentials:{"apiKey":42,"consoleToken":"session"}',
    "teamorouter-console:",
  ])(
    "rejects an unusable credential before sending a request: %s",
    async (credential) => {
      let calls = 0
      server.use(
        http.get(`${origin}/api/user/me`, () => {
          calls++
          return HttpResponse.json({
            user_id: "u-owner",
            username: "owner@example.com",
          })
        }),
      )
      await expect(
        fetchTeamorouterIdentity(requestFor(credential)),
      ).rejects.toMatchObject({ statusCode: 401 })
      expect(calls).toBe(0)
    },
  )
  it.each([
    [paired, "sk-teamo-key"],
    ["teamorouter-console:console-session", "console-session"],
    ["sk-teamo-standalone", "sk-teamo-standalone"],
  ])(
    "sends the selected native credential, never its storage envelope (%s)",
    async (credential, expected) => {
      const headers: (string | null)[] = []
      server.use(
        http.get(`${origin}/api/user/me`, ({ request }) => {
          headers.push(request.headers.get("Authorization"))
          return HttpResponse.json({
            user_id: "u-owner",
            username: "owner@example.com",
          })
        }),
      )
      expect(
        (await fetchTeamorouterIdentity(requestFor(credential))).userId,
      ).toBe("u-owner")
      expect(headers).toEqual([`Bearer ${expected}`])
    },
  )
  it("does not guess that an untagged value is a console session", async () => {
    expect(parseTeamorouterCredentials("console-session")).toEqual({
      apiKey: "console-session",
      consoleToken: "",
    })
    await expect(
      fetchTeamorouterIdentity(requestFor("console-session")),
    ).rejects.toMatchObject({ statusCode: 401 })
  })
})
