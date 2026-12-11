// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://gateway.example/login"}
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { BROWSER_LOGIN_SESSION_MODES } from "~/constants/browserLogin"
import { PASSWORD_UI_PHASES } from "~/services/accountLogin/passwordUiProtocol"
import type { PasswordUiReply } from "~/services/accountLogin/passwordUiProtocol"
import { handleNewApiPasswordUi } from "~/services/apiService/newApiFamily/passwordUi"
import { SUB2API_AUTH_STORAGE_KEYS } from "~/services/apiService/sub2api/auth/browserSession"
import { handleSub2ApiPasswordUi } from "~/services/apiService/sub2api/auth/passwordUi"

const fetchMock = vi.fn<typeof fetch>()
const request = {
  origin: "https://gateway.example",
  requestId: "ui-1",
  expectedIdentity: "17",
  credentials: { username: "alice", password: " secret " },
}
function invoke(details = {}) {
  return new Promise<PasswordUiReply>((resolve) =>
    handleNewApiPasswordUi({ ...request, ...details }, resolve),
  )
}
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  document.body.innerHTML = ""
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})
it("discards a verified dashboard bearer after expiry before probing the website session", async () => {
  vi.resetModules()
  const ui = await import("~/services/apiService/newApiFamily/passwordUi")
  ui.rememberVerifiedNewApiDashboardSession({
    token: "expired-token",
    expiresAt: Date.now() / 1000 - 1,
    sessionId: "test",
    user: { id: 17 },
  })
  expect(ui.readNewApiDashboardSessionAuth(request.origin)).toBeNull()
  fetchMock.mockResolvedValue(
    Response.json({ success: true, data: { id: 17 } }),
  )
  await new Promise((resolve) =>
    ui.handleNewApiPasswordUi(
      { ...request, phase: PASSWORD_UI_PHASES.Prepare },
      resolve,
    ),
  )
  expect(fetchMock).toHaveBeenCalledWith(
    "https://gateway.example/api/user/self",
    expect.objectContaining({ headers: {} }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
it("reuses the verified dashboard bearer for subsequent work without refreshing again", async () => {
  vi.resetModules()
  const ui = await import("~/services/apiService/newApiFamily/passwordUi")
  const auth = {
    access_token: "verified-bearer",
    token_type: "Bearer",
    access_expires_at: Date.now() / 1000 + 600,
    session: { sid: "session-a", current: true },
    user: { id: 17 },
  }
  fetchMock.mockImplementation(async (path, init) => {
    if (path === "https://gateway.example/api/user/self")
      return (init?.headers as Record<string, string>)?.Authorization
        ? Response.json({ success: true, data: { id: 17 } })
        : new Response(null, { status: 401 })
    if (path === "https://gateway.example/api/user/auth/refresh")
      return Response.json({ success: true, data: auth })
    throw new Error("Unexpected endpoint")
  })
  const result = await new Promise((resolve) =>
    ui.handleNewApiPasswordUi(
      { ...request, phase: PASSWORD_UI_PHASES.Prepare },
      resolve,
    ),
  )
  expect(result).toMatchObject({ status: "authenticated", identity: "17" })
  expect(ui.readNewApiDashboardSessionAuth(request.origin)).toMatchObject({
    success: true,
    data: auth,
  })
  expect(
    ui.readNewApiDashboardSessionAuth("https://another.example"),
  ).toBeNull()
  expect(
    fetchMock.mock.calls.filter(
      ([path]) => path === "https://gateway.example/api/user/auth/refresh",
    ),
  ).toHaveLength(1)
  vi.useFakeTimers()
  vi.setSystemTime((auth.access_expires_at + 1) * 1000)
  expect(ui.readNewApiDashboardSessionAuth(request.origin)).toBeNull()
})
it.each([handleNewApiPasswordUi, handleSub2ApiPasswordUi])(
  "keeps an unrecognized login choice in native UI instead of invoking API fallback (%#)",
  async (handler) => {
    vi.useFakeTimers()
    document.body.innerHTML =
      '<button type="button">Continue with GitHub</button><button type="button">Custom password login label</button>'
    fetchMock.mockImplementation(async (path) =>
      path === "https://gateway.example/api/status"
        ? Response.json({ success: true, data: {} })
        : path === "https://gateway.example/api/v1/settings/public"
          ? Response.json({ code: 0, data: {} })
          : new Response(null, { status: 401 }),
    )
    const result = new Promise((resolve) =>
      handler({ ...request, phase: PASSWORD_UI_PHASES.Prepare }, resolve),
    )
    await vi.advanceTimersByTimeAsync(3_500)
    await expect(result).resolves.toEqual({ kind: "manual" })
  },
)

it.each([
  "使用 邮箱或用户名 登录",
  "Sign in with Email or Username",
  "使用 信箱或使用者名 登錄",
  "メールアドレスまたはユーザー名でログイン",
  "Connectez-vous avec votre e-mail ou votre nom d'utilisateur",
  "Войти с email или именем пользователя",
  "Đăng nhập bằng Email hoặc Tên người dùng",
])(
  "opens New API's native password choice %s before submitting the form",
  async (label) => {
    document.body.innerHTML = `<button type="button">Continue with GitHub</button><button type="button" id="password-entry"><span>${label}</span></button>`
    let opened = 0
    const submitted = vi.fn((event: Event) => event.preventDefault())
    document.querySelector("#password-entry")!.addEventListener("click", () => {
      opened++
      document.body.innerHTML =
        '<form><input name="username"><input name="password" type="password"><button type="submit">继续</button><button type="button">忘记密码？</button></form>'
      document.querySelector("form")!.addEventListener("submit", submitted)
    })
    fetchMock.mockImplementation(async (path) =>
      path === "https://gateway.example/api/status"
        ? Response.json({ success: true, data: {} })
        : new Response(null, { status: 401 }),
    )
    await expect(
      invoke({ phase: PASSWORD_UI_PHASES.Prepare }),
    ).resolves.toEqual({
      kind: "ready",
    })
    vi.useFakeTimers()
    const submission = invoke({ phase: PASSWORD_UI_PHASES.Submit })
    await vi.runAllTimersAsync()
    await expect(submission).resolves.toEqual({ kind: "submitted" })
    expect(opened).toBe(1)
    expect(submitted).toHaveBeenCalledTimes(1)
    expect(
      document.querySelector<HTMLInputElement>('[name="username"]')!.value,
    ).toBe("alice")
    expect(
      fetchMock.mock.calls.some(
        ([path]) => path === "https://gateway.example/api/user/login",
      ),
    ).toBe(false)
  },
)

it("fills and submits the native login form without an API login mutation", async () => {
  document.body.innerHTML =
    '<form><input name="username"><input type="password"><button type="submit">Login</button></form>'
  const submitted = vi.fn((event: Event) => event.preventDefault())
  document.querySelector("form")!.addEventListener("submit", submitted)
  fetchMock.mockImplementation(async (path) => {
    if (path === "https://gateway.example/api/status")
      return Response.json({ success: true, data: {} })
    return new Response(null, { status: 401 })
  })
  await expect(invoke({ phase: PASSWORD_UI_PHASES.Prepare })).resolves.toEqual({
    kind: "ready",
  })
  vi.useFakeTimers()
  const submission = invoke({ phase: PASSWORD_UI_PHASES.Submit })
  await vi.runAllTimersAsync()
  await expect(submission).resolves.toEqual({
    kind: "submitted",
  })
  expect(
    document.querySelector<HTMLInputElement>('[name="username"]')!.value,
  ).toBe("alice")
  expect(
    document.querySelector<HTMLInputElement>('[type="password"]')!.value,
  ).toBe(" secret ")
  expect(submitted).toHaveBeenCalledTimes(1)
  expect(
    fetchMock.mock.calls.some(
      ([path]) => path === "https://gateway.example/api/user/login",
    ),
  ).toBe(false)
})

it.each(["legacy", "modern", "sub2api"])(
  "accepts the native %s login agreement once without selecting optional checkboxes",
  async (variant) => {
    const consent =
      variant === "modern"
        ? '<button id="legal-consent" type="button" role="checkbox" aria-checked="false"></button><label for="legal-consent">I agree to the terms</label>'
        : variant === "sub2api"
          ? '<input id="login-agreement-consent" type="checkbox"><label for="login-agreement-consent">I agree</label>'
          : '<label><input id="terms" type="checkbox">I agree to the <a href="/user-agreement">agreement</a> and <a href="/privacy-policy">privacy policy</a></label>'
    document.body.innerHTML = `<form><input name="username"><input type="password">${consent}<label><input id="marketing" type="checkbox">Send offers</label><label><input id="remember" type="checkbox">Remember me</label><button type="submit">Sign in</button></form>`
    const checkbox = document.querySelector<HTMLElement>(
      "#terms, #legal-consent, #login-agreement-consent",
    )!
    const submit = document.querySelector<HTMLButtonElement>('[type="submit"]')!
    if (variant !== "modern") submit.disabled = true
    if (variant === "sub2api") {
      document
        .querySelectorAll<HTMLInputElement>('input:not([type="checkbox"])')
        .forEach((input) => (input.disabled = true))
    }
    const accepted = vi.fn(() => {
      setTimeout(() => {
        checkbox.setAttribute("aria-checked", "true")
        document
          .querySelectorAll<HTMLInputElement | HTMLButtonElement>(
            "input, button",
          )
          .forEach((control) => (control.disabled = false))
      }, 30)
    })
    checkbox.addEventListener("click", accepted)
    const submitted = vi.fn((event: Event) => event.preventDefault())
    document.querySelector("form")!.addEventListener("submit", submitted)
    fetchMock.mockImplementation(async (path) =>
      path === "https://gateway.example/api/status"
        ? Response.json({ success: true, data: {} })
        : path === "https://gateway.example/api/v1/settings/public"
          ? Response.json({ code: 0, data: {} })
          : new Response(null, { status: 401 }),
    )
    const call = (phase: string) =>
      variant === "sub2api"
        ? new Promise((resolve) =>
            handleSub2ApiPasswordUi({ ...request, phase }, resolve),
          )
        : invoke({ phase })
    await expect(call(PASSWORD_UI_PHASES.Prepare)).resolves.toEqual({
      kind: "ready",
    })
    vi.useFakeTimers()
    const submission = call(PASSWORD_UI_PHASES.Submit)
    await vi.runAllTimersAsync()
    await expect(submission).resolves.toEqual({
      kind: "submitted",
    })
    expect(accepted).toHaveBeenCalledTimes(1)
    expect(submitted).toHaveBeenCalledTimes(1)
    expect(
      document.querySelector<HTMLInputElement>("#marketing")!.checked,
    ).toBe(false)
    expect(document.querySelector<HTMLInputElement>("#remember")!.checked).toBe(
      false,
    )
    await call(PASSWORD_UI_PHASES.Submit)
    expect(accepted).toHaveBeenCalledTimes(1)
    expect(submitted).toHaveBeenCalledTimes(1)
  },
)

it.each(["checked", "disabled"])(
  "preserves a %s native agreement without toggling it or bypassing it",
  async (state) => {
    document.body.innerHTML = `<form><input name="username"><input type="password"><input id="legal-consent" type="checkbox" ${state}><button type="submit">Sign in</button></form>`
    const consent = document.querySelector<HTMLInputElement>("#legal-consent")!
    const clicked = vi.fn()
    consent.addEventListener("click", clicked)
    const submitted = vi.fn((event: Event) => event.preventDefault())
    document.querySelector("form")!.addEventListener("submit", submitted)
    fetchMock.mockImplementation(async (path) =>
      path === "https://gateway.example/api/status"
        ? Response.json({ success: true, data: {} })
        : new Response(null, { status: 401 }),
    )
    await invoke({ phase: PASSWORD_UI_PHASES.Prepare })
    vi.useFakeTimers()
    const submission = invoke({ phase: PASSWORD_UI_PHASES.Submit })
    await vi.runAllTimersAsync()
    await expect(submission).resolves.toEqual({
      kind: state === "checked" ? "submitted" : "manual",
    })
    expect(clicked).not.toHaveBeenCalled()
    expect(submitted).toHaveBeenCalledTimes(state === "checked" ? 1 : 0)
    expect(
      fetchMock.mock.calls.some(
        ([path]) => path === "https://gateway.example/api/user/login",
      ),
    ).toBe(false)
  },
)

it("does not fall back to API when a visible verification widget is present", async () => {
  vi.useFakeTimers()
  document.body.innerHTML =
    '<div class="cf-turnstile"><iframe src="https://challenges.cloudflare.com/widget"></iframe></div>'
  fetchMock.mockImplementation(async (path) =>
    path === "https://gateway.example/api/status"
      ? Response.json({ success: true, data: {} })
      : new Response(null, { status: 401 }),
  )
  const preparation = invoke({ phase: PASSWORD_UI_PHASES.Prepare })
  await vi.runAllTimersAsync()
  await expect(preparation).resolves.toEqual({
    kind: "manual",
  })
})
it("reuses the verified target session for ordinary authentication without logging out", async () => {
  localStorage.setItem("user", JSON.stringify({ id: 17 }))
  fetchMock.mockResolvedValue(
    Response.json({ success: true, data: { id: 17 } }),
  )
  await expect(invoke({ phase: PASSWORD_UI_PHASES.Prepare })).resolves.toEqual({
    status: "authenticated",
    identity: "17",
  })
  expect(fetchMock).toHaveBeenCalledTimes(1)
})
it.each([17, 18])(
  "preserves shared browser identity %s and requests manual login when a fresh session is required",
  async (identity) => {
    fetchMock.mockResolvedValue(
      Response.json({ success: true, data: { id: identity } }),
    )
    await expect(
      invoke({
        phase: PASSWORD_UI_PHASES.Prepare,
        sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
        canResetSession: false,
      }),
    ).resolves.toEqual({ kind: "manual", reason: "session" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  },
)

it("requires a fresh native form after isolated logout and verifies the old session is gone", async () => {
  let loggedIn = true
  localStorage.setItem("user", JSON.stringify({ id: 17 }))
  fetchMock.mockImplementation(async (path) => {
    if (path === "https://gateway.example/api/user/logout") {
      loggedIn = false
      return Response.json({ success: true })
    }
    if (path === "https://gateway.example/api/user/self" && loggedIn)
      return Response.json({ success: true, data: { id: 17 } })
    return new Response(null, { status: 401 })
  })
  await expect(
    invoke({
      phase: PASSWORD_UI_PHASES.Prepare,
      sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
      canResetSession: true,
    }),
  ).resolves.toEqual({ kind: "reload" })
  expect(loggedIn).toBe(false)
  expect(localStorage.getItem("user")).toBeNull()
})
it("does not accept a wrong account after native submission", async () => {
  document.body.innerHTML =
    '<form><input name="username"><input type="password"><button type="submit">Login</button></form>'
  fetchMock.mockImplementation(async (path) =>
    path === "https://gateway.example/api/status"
      ? Response.json({ success: true, data: {} })
      : new Response(null, { status: 401 }),
  )
  await invoke({ phase: PASSWORD_UI_PHASES.Prepare })
  fetchMock.mockResolvedValue(
    Response.json({ success: true, data: { id: 18 } }),
  )
  await expect(invoke({ phase: PASSWORD_UI_PHASES.Observe })).resolves.toEqual({
    status: "identity_mismatch",
  })
})
it("uses native login evidence only after the server confirms the same account", async () => {
  document.body.innerHTML =
    '<form><input name="username"><input type="password"><button type="submit">Login</button></form>'
  fetchMock.mockImplementation(async (path) =>
    path === "https://gateway.example/api/status"
      ? Response.json({ success: true, data: {} })
      : new Response(null, { status: 401 }),
  )
  await invoke({ phase: PASSWORD_UI_PHASES.Prepare })
  localStorage.setItem("user", JSON.stringify({ id: 17, checked_in: true }))
  fetchMock.mockResolvedValue(
    Response.json({ success: true, data: { id: 17 } }),
  )
  await expect(invoke({ phase: PASSWORD_UI_PHASES.Observe })).resolves.toEqual({
    status: "authenticated",
    identity: "17",
    evidence: { checkedIn: true },
  })
})

it("preserves a newer Sub2API session if it changes during isolated logout", async () => {
  localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.accessToken, "old")
  localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.refreshToken, "old-refresh")
  fetchMock.mockImplementation(async (path) => {
    if (path === "https://gateway.example/api/v1/auth/me")
      return Response.json({ code: 0, data: { id: 17 } })
    localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.accessToken, "new")
    localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.refreshToken, "new-refresh")
    return Response.json({ code: 0 })
  })
  const result = await new Promise((resolve) =>
    handleSub2ApiPasswordUi(
      {
        ...request,
        phase: PASSWORD_UI_PHASES.Prepare,
        sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
        canResetSession: true,
      },
      resolve,
    ),
  )
  expect(result).toEqual({ status: "uncertain" })
  expect(localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.accessToken)).toBe(
    "new",
  )
  expect(localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.refreshToken)).toBe(
    "new-refresh",
  )
})

it("uses the native Sub2API email form and verifies its website token without exporting it", async () => {
  document.body.innerHTML =
    '<form><input id="email" type="email" autocomplete="email"><input id="password" type="password" autocomplete="current-password"><button type="button" aria-label="Show password"></button><button type="submit">Sign in</button><button type="button">Sign in with Passkey</button><button type="button">Continue with GitHub</button></form>'
  document.querySelector("form")!.addEventListener("submit", (event) => {
    event.preventDefault()
    localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.accessToken, "website-token")
  })
  fetchMock.mockImplementation(async (path) =>
    Response.json({
      code: 0,
      data: path === "https://gateway.example/api/v1/auth/me" ? { id: 17 } : {},
    }),
  )
  const subInvoke = (phase: string) =>
    new Promise((resolve) =>
      handleSub2ApiPasswordUi(
        {
          ...request,
          credentials: { username: "alice@example.com", password: " secret " },
          phase,
        },
        resolve,
      ),
    )
  await expect(subInvoke(PASSWORD_UI_PHASES.Prepare)).resolves.toEqual({
    kind: "ready",
  })
  vi.useFakeTimers()
  const submission = subInvoke(PASSWORD_UI_PHASES.Submit)
  await vi.runAllTimersAsync()
  await expect(submission).resolves.toEqual({
    kind: "submitted",
  })
  expect(document.querySelector<HTMLInputElement>("#email")!.value).toBe(
    "alice@example.com",
  )
  await expect(subInvoke(PASSWORD_UI_PHASES.Observe)).resolves.toEqual({
    status: "authenticated",
    identity: "17",
  })
  expect(
    fetchMock.mock.calls.some(
      ([path]) => path === "https://gateway.example/api/v1/auth/login",
    ),
  ).toBe(false)
})

function setupRegionLogin() {
  vi.useFakeTimers()
  const geniusOrigin = "https://codexcli.club"
  vi.stubGlobal("location", new URL("/login/", geniusOrigin))
  document.body.innerHTML = `
    <form action="${geniusOrigin}/login/">
      <input type="email" disabled>
      <input type="password" disabled>
      <button type="submit" disabled>Sign in</button>
    </form>
    <section role="dialog" aria-labelledby="service-region-restriction-title">
      <h2 id="service-region-restriction-title">Service region restrictions</h2>
      <input type="checkbox" data-testid="service-region-restriction-checkbox">
      <button type="button" data-testid="service-region-restriction-confirm">Confirm and continue</button>
    </section>
  `
  const confirm = document.querySelector<HTMLButtonElement>("section button")!
  const checkbox = document.querySelector<HTMLInputElement>("section input")!
  const submitted = vi.fn((event: Event) => event.preventDefault())
  document.querySelector("form")!.addEventListener("submit", submitted)
  fetchMock.mockImplementation(async () => Response.json({ code: 0, data: {} }))
  const call = (phase: string) =>
    new Promise<PasswordUiReply>((resolve) =>
      handleSub2ApiPasswordUi(
        {
          ...request,
          origin: geniusOrigin,
          credentials: {
            ...request.credentials,
            username: "alice@example.com",
          },
          phase,
        },
        resolve,
      ),
    )
  const enableForm = () =>
    document
      .querySelectorAll<HTMLInputElement | HTMLButtonElement>("form :disabled")
      .forEach((control) => (control.disabled = false))
  return { call, checkbox, confirm, submitted, enableForm }
}

it("resumes a Sub2API password attempt by automatically confirming the native region prompt", async () => {
  const { call, checkbox, confirm, submitted, enableForm } = setupRegionLogin()
  confirm.disabled = true
  checkbox.addEventListener("change", () => {
    setTimeout(() => (confirm.disabled = !checkbox.checked), 30)
  })
  const accepted = vi.fn(() => {
    confirm.closest("section")!.remove()
    enableForm()
  })
  confirm.addEventListener("click", accepted)
  const prepared = vi.fn()
  const preparation = call(PASSWORD_UI_PHASES.Prepare).then(prepared)
  await vi.advanceTimersByTimeAsync(1_000)
  expect(checkbox.checked).toBe(true)
  await preparation
  expect(prepared).toHaveBeenCalledWith({ kind: "ready" })
  const submission = call(PASSWORD_UI_PHASES.Submit)
  await vi.runAllTimersAsync()
  await expect(submission).resolves.toEqual({ kind: "submitted" })
  expect(accepted).toHaveBeenCalledOnce()
  expect(submitted).toHaveBeenCalledOnce()
})

it.each(["missing", "disabled", "unresponsive"])(
  "leaves password login to the user when region confirmation is %s",
  async (state) => {
    const { call, checkbox, confirm, submitted } = setupRegionLogin()
    const accepted = vi.fn()
    confirm.addEventListener("click", accepted)
    if (state === "missing") confirm.remove()
    if (state === "disabled") confirm.disabled = true
    const preparation = call(PASSWORD_UI_PHASES.Prepare)
    await vi.runAllTimersAsync()
    await expect(preparation).resolves.toEqual({
      status: "interaction_required",
    })
    expect(checkbox.checked).toBe(state !== "missing")
    expect(accepted).toHaveBeenCalledTimes(state === "unresponsive" ? 1 : 0)
    expect(submitted).not.toHaveBeenCalled()
  },
)

it("resumes without a region prompt once the console enables the password form", async () => {
  const { call, confirm, enableForm } = setupRegionLogin()
  confirm.closest("section")!.remove()
  const prepared = vi.fn()
  const preparation = call(PASSWORD_UI_PHASES.Prepare).then(prepared)
  await vi.advanceTimersByTimeAsync(100)
  expect(prepared).not.toHaveBeenCalled()
  enableForm()
  await vi.advanceTimersByTimeAsync(100)
  expect(prepared).toHaveBeenCalledWith({ kind: "ready" })
  await preparation
})

it("accepts the current Sub2API checkbox agreement automatically", async () => {
  vi.useFakeTimers()
  document.body.innerHTML = `
    <form><input type="email" disabled><input type="password" disabled>
      <input type="checkbox" id="login-agreement-consent">
      <button type="submit" disabled>Sign in</button></form>
  `
  const key = "sub2api_login_agreement_consent"
  const checkbox = document.querySelector<HTMLInputElement>(
    "#login-agreement-consent",
  )!
  const accepted = vi.fn(() => {
    localStorage.setItem(key, JSON.stringify({ revision: "current" }))
    document
      .querySelectorAll<HTMLInputElement | HTMLButtonElement>("form :disabled")
      .forEach((control) => (control.disabled = false))
  })
  checkbox.addEventListener("change", accepted)
  const submitted = vi.fn((event: Event) => event.preventDefault())
  document.querySelector("form")!.addEventListener("submit", submitted)
  fetchMock.mockImplementation(async () =>
    Response.json({
      code: 0,
      data: {
        login_agreement_enabled: true,
        login_agreement_mode: "checkbox",
        login_agreement_revision: "current",
        login_agreement_documents: [{ id: "terms", title: "Terms" }],
      },
    }),
  )
  const invoke = (phase: string) =>
    new Promise<PasswordUiReply>((resolve) =>
      handleSub2ApiPasswordUi(
        {
          ...request,
          phase,
          credentials: {
            username: "alice@example.test",
            password: "example-password",
          },
        },
        resolve,
      ),
    )
  const prepared = vi.fn()
  const preparation = invoke(PASSWORD_UI_PHASES.Prepare).then(prepared)
  await vi.advanceTimersByTimeAsync(1_000)
  await preparation
  expect(prepared).toHaveBeenCalledWith({ kind: "ready" })
  const submission = invoke(PASSWORD_UI_PHASES.Submit)
  await vi.runAllTimersAsync()
  await expect(submission).resolves.toEqual({ kind: "submitted" })
  expect(accepted).toHaveBeenCalledOnce()
  expect(submitted).toHaveBeenCalledOnce()
})

it("does not use API fallback on an existing native second-factor screen", async () => {
  vi.useFakeTimers()
  document.body.innerHTML =
    '<form><input autocomplete="one-time-code"><button>Verify</button></form>'
  fetchMock.mockImplementation(async (path) =>
    path === "https://gateway.example/api/status"
      ? Response.json({ success: true, data: {} })
      : new Response(null, { status: 401 }),
  )
  const preparation = invoke({ phase: PASSWORD_UI_PHASES.Prepare })
  await vi.runAllTimersAsync()
  await expect(preparation).resolves.toEqual({
    kind: "manual",
  })
})

it.each([
  [Response.json({ success: false }), false],
  [Response.json({ success: true, data: { id: 17, checked_in: false } }), true],
  [Response.json({ success: true, data: {} }), false],
  [Response.json({ success: false }), true],
  [new Response(null, { status: 503 }), false],
])(
  "does not trust malformed or unavailable New API native sessions (%j cached=%s)",
  async (response, cached) => {
    const body = response.ok ? await response.clone().json() : null
    if (cached) localStorage.setItem("user", JSON.stringify({ id: 17 }))
    fetchMock.mockImplementation(async () => response.clone())
    const result = await invoke({ phase: PASSWORD_UI_PHASES.Prepare })
    if (response.ok && cached && body?.success === true && body?.data?.id)
      expect(result).toMatchObject({ status: "authenticated", identity: "17" })
    else if (!response.ok)
      expect(result).toEqual({ status: "failed", reason: "invalid_response" })
    else expect(result).toEqual({ status: "uncertain" })
    expect(
      fetchMock.mock.calls.some(
        ([path]) => path === "https://gateway.example/api/user/login",
      ),
    ).toBe(false)
  },
)

it.each([
  new Response(null, { status: 503 }),
  Response.json({ code: 1 }),
  Response.json({ code: 0, data: {} }),
])(
  "does not authenticate an invalid Sub2API native session (%j)",
  async (response) => {
    localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.accessToken, "existing")
    fetchMock.mockResolvedValue(response)
    await expect(
      new Promise((resolve) =>
        handleSub2ApiPasswordUi(
          { ...request, phase: PASSWORD_UI_PHASES.Prepare },
          resolve,
        ),
      ),
    ).resolves.toEqual({ status: "uncertain" })
    expect(localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.accessToken)).toBe(
      "existing",
    )
  },
)

it.each([false, true])(
  "adopts modern New API auth in memory and protects concurrent logout changes (changed=%s)",
  async (changed) => {
    vi.resetModules()
    const { handleNewApiPasswordUi: isolatedHandler } =
      await import("~/services/apiService/newApiFamily/passwordUi")
    let loggedOut = false
    fetchMock.mockImplementation(async (path, init) => {
      if (path === "https://gateway.example/api/user/self") {
        if (
          (init?.headers as Record<string, string>)?.Authorization &&
          !loggedOut
        )
          return Response.json({ success: true, data: { id: 17 } })
        return new Response(null, { status: 401 })
      }
      if (path === "https://gateway.example/api/user/auth/refresh")
        return loggedOut
          ? new Response(null, { status: 401 })
          : Response.json({
              success: true,
              data: {
                access_token: "native-bearer",
                token_type: "Bearer",
                access_expires_at: Date.now() / 1000 + 600,
                session: { sid: "native-sid", current: true },
                user: { id: 17 },
              },
            })
      if (path === "https://gateway.example/api/user/auth/logout") {
        expect(init?.headers).toMatchObject({ "X-Auth-Session": "native-sid" })
        loggedOut = true
        if (changed) localStorage.setItem("user", JSON.stringify({ id: 18 }))
        return Response.json({ success: true })
      }
      throw new Error("Unexpected endpoint")
    })
    const result = await new Promise((resolve) =>
      isolatedHandler(
        {
          ...request,
          phase: PASSWORD_UI_PHASES.Prepare,
          sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
          canResetSession: true,
        },
        resolve,
      ),
    )
    expect(result).toEqual(
      changed ? { status: "uncertain" } : { kind: "reload" },
    )
    expect(JSON.stringify(result)).not.toMatch(/native-bearer|native-sid/)
    expect(localStorage.getItem("user")).toBe(
      changed ? JSON.stringify({ id: 18 }) : null,
    )
  },
)

it("preserves legacy New API cached login when isolated logout fails", async () => {
  localStorage.setItem("user", JSON.stringify({ id: 17 }))
  fetchMock.mockImplementation(async (path) =>
    Response.json(
      path === "https://gateway.example/api/user/self"
        ? { success: true, data: { id: 17 } }
        : { success: false },
    ),
  )
  await expect(
    invoke({
      phase: PASSWORD_UI_PHASES.Prepare,
      sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
      canResetSession: true,
    }),
  ).resolves.toEqual({ status: "uncertain" })
  expect(localStorage.getItem("user")).toBe(JSON.stringify({ id: 17 }))
})
it.each([false, true])(
  "cleans only the unchanged Sub2API native session during logout (refresh changed=%s)",
  async (changed) => {
    localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.accessToken, "owned")
    localStorage.setItem(
      SUB2API_AUTH_STORAGE_KEYS.refreshToken,
      "owned-refresh",
    )
    fetchMock.mockImplementation(async (path) => {
      if (path === "https://gateway.example/api/v1/auth/me")
        return Response.json({ code: 0, data: { id: 17 } })
      if (changed)
        localStorage.setItem(
          SUB2API_AUTH_STORAGE_KEYS.refreshToken,
          "new-refresh",
        )
      return Response.json({ code: 0 })
    })
    await expect(
      new Promise((resolve) =>
        handleSub2ApiPasswordUi(
          {
            ...request,
            phase: PASSWORD_UI_PHASES.Prepare,
            sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
            canResetSession: true,
          },
          resolve,
        ),
      ),
    ).resolves.toEqual(changed ? { status: "uncertain" } : { kind: "reload" })
    expect(localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.refreshToken)).toBe(
      changed ? "new-refresh" : null,
    )
  },
)
it("does not proceed from invalid Sub2API public login settings", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ code: 1 }))
  await expect(
    new Promise((resolve) =>
      handleSub2ApiPasswordUi(
        { ...request, phase: PASSWORD_UI_PHASES.Prepare },
        resolve,
      ),
    ),
  ).resolves.toEqual({ status: "uncertain" })
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

it.each([
  ["network", "failed", "network_error"],
  ["json-error", "uncertain", undefined],
  ["waf", "interaction_required", "verification_required"],
])(
  "classifies preflight %s without submitting credentials",
  async (kind, status, reason) => {
    if (kind === "network") fetchMock.mockRejectedValue(new Error("private"))
    else
      fetchMock.mockResolvedValue(
        kind === "waf"
          ? new Response('<meta name="aliyun_waf_aa">', { status: 403 })
          : Response.json({ success: false }, { status: 503 }),
      )
    await expect(
      invoke({ phase: PASSWORD_UI_PHASES.Prepare }),
    ).resolves.toEqual({ status, ...(reason ? { reason } : {}) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  },
)

it("keeps WAF uncertainty and verification when revoking a modern session", async () => {
  vi.resetModules()
  const { handleNewApiPasswordUi: handler } =
    await import("~/services/apiService/newApiFamily/passwordUi")
  localStorage.setItem("user", JSON.stringify({ id: 17 }))
  fetchMock.mockImplementation(async (path, init) => {
    if (path === "https://gateway.example/api/user/self")
      return (init?.headers as Record<string, string>)?.Authorization
        ? Response.json({ success: true, data: { id: 17 } })
        : new Response(null, { status: 401 })
    if (path === "https://gateway.example/api/user/auth/refresh")
      return Response.json({
        success: true,
        data: {
          access_token: "native-bearer",
          token_type: "Bearer",
          access_expires_at: Date.now() / 1000 + 600,
          session: { sid: "native-sid", current: true },
          user: { id: 17 },
        },
      })
    if (path === "https://gateway.example/api/user/auth/logout")
      return new Response('<meta name="aliyun_waf_bb" content="secret">')
    throw new Error("Unexpected endpoint")
  })
  const result = await new Promise((resolve) =>
    handler(
      {
        ...request,
        phase: PASSWORD_UI_PHASES.Prepare,
        sessionMode: BROWSER_LOGIN_SESSION_MODES.Fresh,
        canResetSession: true,
      },
      resolve,
    ),
  )
  expect(result).toEqual({
    status: "uncertain",
    reason: "verification_required",
  })
  expect(localStorage.getItem("user")).toBe(JSON.stringify({ id: 17 }))
  expect(
    fetchMock.mock.calls.filter(
      ([path]) => path === "https://gateway.example/api/user/auth/logout",
    ),
  ).toHaveLength(1)
})
