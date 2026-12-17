// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://qulink.cyou/login"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { BROWSER_LOGIN_SESSION_MODES } from "~/constants/browserLogin"
import { passwordLoginRequest } from "~/services/accountLogin/passwordContent"
import { PASSWORD_UI_PHASES } from "~/services/accountLogin/passwordUiProtocol"
import {
  handleClearNewApiOAuthEvidence,
  handleCompleteNewApiOAuth,
  handlePrepareNewApiOAuth,
} from "~/services/apiService/newApiFamily/oauth/newApiContent"
import {
  handleClearNewApiPasswordLogin,
  handleNewApiPasswordLogin,
} from "~/services/apiService/newApiFamily/passwordLogin"
import { handleNewApiPasswordUi } from "~/services/apiService/newApiFamily/passwordUi"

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

  const login = {
    ...request,
    expectedIdentity: "42",
    credentials: { username: "user", password: "fixture" },
  }
  it.each([false, true])(
    "clears only the observed Qulink password identity (replaced=%s)",
    async (replaced) => {
      const fetch = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(ok({}))
        .mockResolvedValueOnce(ok({ id: 42 }))
        .mockResolvedValueOnce(ok({ id: 42 }))
        .mockResolvedValueOnce(ok({ id: 42 }))
        .mockResolvedValueOnce(ok())
      await expect(
        new Promise((resolve) => handleNewApiPasswordLogin(login, resolve)),
      ).resolves.toMatchObject({ identity: "42" })
      expect(localStorage.getItem("dist_user_id")).toBe("42")
      expect(localStorage.getItem("user")).toBeNull()
      if (replaced) localStorage.setItem("dist_user_id", "43")
      await new Promise((resolve) =>
        handleClearNewApiPasswordLogin(login, resolve),
      )
      expect(fetch.mock.calls.at(-1)?.[1]?.method).toBe("POST")
      expect(localStorage.getItem("dist_user_id")).toBe(replaced ? "43" : null)
    },
  )
  it("resets a Qulink password form session with the distribution identity and a POST", async () => {
    localStorage.setItem("dist_user_id", "42")
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Unexpected Qulink session request"))
      .mockResolvedValueOnce(ok({ id: 42 }))
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(
      new Promise((resolve) =>
        handleNewApiPasswordUi(
          {
            ...login,
            phase: PASSWORD_UI_PHASES.Prepare,
            sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
            canResetSession: true,
          },
          resolve,
        ),
      ),
    ).resolves.toEqual({ kind: "reload" })
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://qulink.cyou/api/dist/user/self",
      "https://qulink.cyou/api/dist/user/logout",
      "https://qulink.cyou/api/dist/user/self",
      "https://qulink.cyou/api/dist/user/auth/refresh",
    ])
    expect(fetch).toHaveBeenCalledWith(
      "https://qulink.cyou/api/dist/user/logout",
      expect.objectContaining({ method: "POST", body: "{}" }),
    )
    expect(localStorage.getItem("dist_user_id")).toBeNull()
  })
  it("verifies and clears the legacy OAuth identity from the Qulink session", async () => {
    history.replaceState({}, "", "/dashboard")
    sessionStorage.setItem(
      "all-api-hub:oauth",
      JSON.stringify({ ...request, modern: false }),
    )
    localStorage.setItem("dist_user_id", "42")
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ id: 42 }))
      .mockResolvedValueOnce(ok())
    await expect(run(handleCompleteNewApiOAuth)).resolves.toEqual({
      success: true,
      userId: "42",
    })
    await expect(run(handleClearNewApiOAuthEvidence)).resolves.toEqual({
      success: true,
    })
    expect(fetch.mock.calls.at(-1)?.[1]?.method).toBe("POST")
    expect(localStorage.getItem("dist_user_id")).toBeNull()
  })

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
