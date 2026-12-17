// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://qulink.cyou/login"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { passwordLoginRequest } from "~/services/accountLogin/passwordContent"
import {
  handleCompleteNewApiOAuth,
  handlePrepareNewApiOAuth,
} from "~/services/apiService/newApiFamily/oauth/newApiContent"

const request = {
  requestId: "qulink-login",
  origin: "https://qulink.cyou",
  loginProvider: "github",
  userIdHeader: "New-Api-User",
  completionPaths: ["/dashboard"],
}

const ok = (data?: unknown) =>
  new Response(JSON.stringify({ success: true, data }), { status: 200 })

const run = (handler: typeof handlePrepareNewApiOAuth, input = request) =>
  new Promise((resolve) => handler(input, resolve))

describe("Qulink browser authentication routes", () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    history.replaceState({}, "", "/login")
  })

  afterEach(() => vi.restoreAllMocks())

  it("routes password identity reads through Qulink dist paths", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(ok({ id: 42 }))

    await expect(
      passwordLoginRequest("/api/user/self", undefined, {
        "New-Api-User": "42",
      }),
    ).resolves.toMatchObject({ data: { id: 42 } })
    expect(fetch).toHaveBeenCalledWith(
      "https://qulink.cyou/api/dist/user/self",
      expect.objectContaining({ credentials: "include" }),
    )
  })

  it("routes OAuth logout and state requests through Qulink dist paths", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        ok({ github_oauth: true, github_client_id: "client" }),
      )
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(ok({ flow_token: "state" }))

    await expect(run(handlePrepareNewApiOAuth)).resolves.toMatchObject({
      success: true,
    })
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      "https://qulink.cyou/api/status",
      "https://qulink.cyou/api/dist/user/auth/logout",
      "https://qulink.cyou/api/dist/oauth/state",
    ])
  })

  it("uses Qulink's POST logout contract when modern logout is unavailable", async () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        ok({ github_oauth: true, github_client_id: "client" }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(ok("state"))

    await expect(run(handlePrepareNewApiOAuth)).resolves.toMatchObject({
      success: true,
    })
    expect(
      fetch.mock.calls.slice(1, 3).map(([, init]) => init?.method),
    ).toEqual(["POST", "POST"])
  })

  it("routes OAuth refresh and identity verification through Qulink dist paths", async () => {
    history.replaceState({}, "", "/dashboard")
    sessionStorage.setItem(
      "all-api-hub:oauth",
      JSON.stringify({
        ...request,
        modern: true,
      }),
    )
    const bundle = {
      access_token: "token",
      token_type: "Bearer",
      access_expires_at: Date.now() / 1000 + 300,
      user: { id: 42 },
      session: { sid: "session", current: true },
    }
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok(bundle))
      .mockResolvedValueOnce(ok({ id: 42 }))

    await expect(run(handleCompleteNewApiOAuth)).resolves.toEqual({
      success: true,
      userId: "42",
    })
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      "https://qulink.cyou/api/dist/user/auth/refresh",
      "https://qulink.cyou/api/dist/user/self",
    ])
  })
})
