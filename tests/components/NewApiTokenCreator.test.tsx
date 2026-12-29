import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState, type ComponentProps } from "react"
import { expect, it, vi } from "vitest"

import { NewApiTokenCreator } from "~/features/AccountManagement/components/AccountDialog/newApiToken/NewApiTokenCreator"
import { resolveAccountSiteRouteUrl } from "~/services/accounts/utils/siteRouteResolver"
import { openNewApiAccessTokenCreation } from "~/services/apiService/newApiFamily/accessTokens/client"
import {
  NewApiTokenCreationUncertainError,
  type NewApiAccessTokenCreation,
} from "~/services/apiService/newApiFamily/accessTokens/creation"
import { createTokenIssuanceJournal } from "~/services/apiService/newApiFamily/accessTokens/issuanceJournal"
import {
  NewApiTokenSessionError,
  NEW_API_TOKEN_SESSION_ERRORS as SESSION_ERRORS,
} from "~/services/apiService/newApiFamily/accessTokens/sessionError"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { createTab, getCurrentTab, getTab } from "~/utils/browser/tabs"
import { createDeferred } from "~~/tests/test-utils/deferred"

const { reloadSite, focusSite } = vi.hoisted(() => ({
  reloadSite: vi.fn(),
  focusSite: vi.fn(),
}))

function TokenCreator(
  props: Omit<
    ComponentProps<typeof NewApiTokenCreator>,
    "reviewing" | "onReviewingChange"
  >,
) {
  const [reviewing, setReviewing] = useState(false)
  return (
    <NewApiTokenCreator
      {...props}
      reviewing={reviewing}
      onReviewingChange={setReviewing}
    />
  )
}

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("~/services/apiService/newApiFamily/accessTokens/client", () => ({
  openNewApiAccessTokenCreation: vi.fn(),
  reloadNewApiTokenTab: reloadSite,
  focusNewApiTokenTab: focusSite,
}))
vi.mock(
  "~/services/accounts/utils/siteRouteResolver",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/accounts/utils/siteRouteResolver")
    >()),
    resolveAccountSiteRouteUrl: vi.fn(),
  }),
)
vi.mock("~/utils/browser/tabs", () => ({
  createTab: vi.fn(),
  getCurrentTab: vi.fn(),
  getActiveTab: vi.fn(),
  getTab: vi.fn(),
}))

const selfHostedSite = "https://self-hosted-new-api.example.invalid"

function expectSiteFocus(tabId: number, cookieStoreId?: string) {
  expect(focusSite).toHaveBeenCalledExactlyOnceWith(
    selfHostedSite,
    tabId,
    cookieStoreId,
    expect.any(AbortSignal),
  )
}

function renderCreator(siteUrl = selfHostedSite, footer?: HTMLElement) {
  const onReturnToAccount = vi.fn()
  const { unmount } = render(
    <TokenCreator
      siteUrl={siteUrl}
      userId="42"
      footer={footer ?? null}
      onBusyChange={vi.fn()}
      onCreated={vi.fn()}
      onReturnToAccount={onReturnToAccount}
    />,
  )
  return { onReturnToAccount, unmount }
}

function mockSession(methods = [{ method: "password", available: true }]) {
  const flow = {
    load: vi.fn().mockResolvedValue({
      catalog: {
        default_expiry_days: 30,
        groups: [
          {
            resources: [{ resource: "profile", actions: [{ action: "read" }] }],
          },
        ],
      },
      verification: { methods, oauth_providers: [] },
    }),
    create: vi.fn(),
    reconnect: vi.fn(),
  }
  vi.mocked(openNewApiAccessTokenCreation).mockResolvedValueOnce({
    tabId: 19,
    flow: flow as unknown as NewApiAccessTokenCreation,
    cancel: vi.fn(),
  })
  return flow
}

it("counts the full wait across the website session and token options", async () => {
  vi.useFakeTimers()
  try {
    const { promise, resolve } =
      createDeferred<
        Awaited<ReturnType<typeof openNewApiAccessTokenCreation>>
      >()
    vi.mocked(openNewApiAccessTokenCreation).mockReturnValueOnce(promise)
    renderCreator()
    await act(() => vi.advanceTimersByTimeAsync(2000))
    await act(() =>
      resolve({
        tabId: 19,
        flow: {
          load: () => new Promise(() => {}),
        } as unknown as NewApiAccessTokenCreation,
        cancel: vi.fn(),
      }),
    )
    expect(screen.getByRole("status")).toHaveAccessibleName(
      "common:status.loading",
    )
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(
      screen.getByRole("button", { name: "tokenCreation.createOnSite" }),
    ).toBeVisible()
  } finally {
    vi.useRealTimers()
  }
})

it("offers the website by default after a slow load and resolves its token page on click", async () => {
  vi.useFakeTimers()
  try {
    vi.mocked(openNewApiAccessTokenCreation).mockReturnValueOnce(
      new Promise(() => {}),
    )
    vi.mocked(getCurrentTab).mockResolvedValueOnce({
      windowId: 5,
      cookieStoreId: "firefox-container-2",
    } as Awaited<ReturnType<typeof getCurrentTab>>)
    vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValueOnce(
      `${selfHostedSite}/profile`,
    )
    const { onReturnToAccount } = renderCreator()

    expect(screen.getByRole("status")).toHaveAccessibleName(
      "common:status.loading",
    )
    await act(() => vi.advanceTimersByTimeAsync(2999))
    expect(
      screen.queryByRole("button", { name: "tokenCreation.createOnSite" }),
    ).not.toBeInTheDocument()
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(screen.getByRole("status")).toHaveAccessibleName(
      "tokenCreation.slowLoading",
    )
    const siteAction = screen.getByRole("button", {
      name: "tokenCreation.createOnSite",
    })
    expect(siteAction).toHaveAccessibleDescription(
      "tokenCreation.siteFallbackSlow",
    )
    expect(createTab).not.toHaveBeenCalled()
    expect(resolveAccountSiteRouteUrl).not.toHaveBeenCalled()
    vi.useRealTimers()
    await userEvent.setup().click(siteAction)
    expect(createTab).toHaveBeenCalledWith(`${selfHostedSite}/profile`, true, {
      windowId: 5,
      cookieStoreId: "firefox-container-2",
    })
    expect(onReturnToAccount).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
  }
})

function renderWithFooter() {
  const { container } = render(<footer />)
  const footer = container.querySelector("footer")!
  const { onReturnToAccount } = renderCreator(selfHostedSite, footer)
  return { footer: within(footer), onReturnToAccount }
}

it("cancels a site session that finishes opening after the user leaves creation", async () => {
  const pending =
    createDeferred<Awaited<ReturnType<typeof openNewApiAccessTokenCreation>>>()
  vi.mocked(openNewApiAccessTokenCreation).mockReturnValueOnce(pending.promise)
  const session = {
    tabId: 19,
    flow: { load: vi.fn() } as unknown as NewApiAccessTokenCreation,
    cancel: vi.fn(),
  }
  const { unmount } = renderCreator()
  await waitFor(() =>
    expect(openNewApiAccessTokenCreation).toHaveBeenCalledOnce(),
  )
  const signal = vi.mocked(openNewApiAccessTokenCreation).mock.lastCall?.[4]
  expect(signal?.aborted).toBe(false)
  unmount()
  expect(signal?.aborted).toBe(true)
  await act(() => pending.resolve(session))
  expect(session.cancel).toHaveBeenCalledOnce()
  expect(session.flow.load).not.toHaveBeenCalled()
})

it("aborts a stale refresh before a reopened creator prepares a new session", async () => {
  const user = userEvent.setup()
  const reload = createDeferred<number>()
  vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, 9),
  )
  vi.mocked(reloadSite).mockReturnValueOnce(reload.promise)
  const first = renderCreator()
  await user.click(
    await screen.findByRole("button", {
      name: "tokenCreation.connection.reloadAndRetry",
    }),
  )
  await waitFor(() => expect(reloadSite).toHaveBeenCalledOnce())
  const staleSignal = vi.mocked(reloadSite).mock.lastCall?.[3]
  expect(staleSignal).toBeInstanceOf(AbortSignal)
  expect(staleSignal?.aborted).toBe(false)
  first.unmount()
  expect(staleSignal?.aborted).toBe(true)

  mockSession()
  renderCreator()
  await waitFor(() =>
    expect(openNewApiAccessTokenCreation).toHaveBeenCalledTimes(2),
  )
  const name = await screen.findByLabelText("tokenCreation.name")
  await user.clear(name)
  await user.type(name, "Reopened")

  await act(() => reload.resolve(9))
  await user.type(screen.getByLabelText("tokenCreation.name"), " draft")
  expect(screen.getByLabelText("tokenCreation.name")).toHaveValue(
    "Reopened draft",
  )
  expect(openNewApiAccessTokenCreation).toHaveBeenCalledTimes(2)
})

it("does not focus the site after leaving creation during the open action", async () => {
  vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.LOGIN_REQUIRED, 19),
  )
  const { unmount } = renderCreator()
  const open = await screen.findByRole("button", {
    name: "tokenCreation.connection.openSite",
  })
  // Leave synchronously before the lazy client import completes.
  fireEvent.click(open)
  unmount()
  await vi.dynamicImportSettled()
  expect(focusSite).not.toHaveBeenCalled()
})

it("cancels an Open Site lookup already in progress when leaving creation", async () => {
  vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.LOGIN_REQUIRED, 19),
  )
  const pending = createDeferred<void>()
  focusSite.mockReturnValueOnce(pending.promise)
  const { unmount } = renderCreator()
  await userEvent.click(
    await screen.findByRole("button", {
      name: "tokenCreation.connection.openSite",
    }),
  )
  await waitFor(() => expect(focusSite).toHaveBeenCalledOnce())
  const signal = focusSite.mock.lastCall?.[3]
  expect(signal?.aborted).toBe(false)
  unmount()
  expect(signal.aborted).toBe(true)
  await act(() => pending.resolve())
})

it("reconnects a creator without discarding the draft already entered", async () => {
  const flow = mockSession()
  flow.create.mockRejectedValueOnce(new ApiError("Session expired", 401))
  const candidate = mockSession()
  const user = userEvent.setup()
  renderCreator()
  const password = await screen.findByLabelText("tokenCreation.password")
  const name = screen.getByLabelText("tokenCreation.name")
  await user.clear(name)
  await user.type(name, "Keep this token name")
  await user.type(password, "secret")
  await user.click(screen.getByRole("button", { name: "tokenCreation.create" }))
  await user.click(
    await screen.findByRole("button", { name: "tokenCreation.reconnect" }),
  )
  await waitFor(() =>
    expect(flow.reconnect).toHaveBeenCalledExactlyOnceWith(candidate),
  )
  expect(openNewApiAccessTokenCreation).toHaveBeenLastCalledWith(
    selfHostedSite,
    "42",
    { preferredTabId: 19 },
    expect.any(Function),
    expect.any(AbortSignal),
  )
  expect(name).toHaveValue("Keep this token name")
  expect(openNewApiAccessTokenCreation).toHaveBeenCalledTimes(2)
})

it.each([
  [
    Object.assign(new ApiError("proxy", 401), { unattributedMessage: true }),
    "connection.unconfirmed",
  ],
  [
    new NewApiTokenSessionError(SESSION_ERRORS.UNAVAILABLE, 19),
    "connection.unconfirmed",
  ],
  [
    new NewApiTokenSessionError(SESSION_ERRORS.IDENTITY_MISMATCH, 19),
    "identity",
  ],
  [
    new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, 19),
    "connection.challenge",
  ],
  [
    new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, 19),
    "connection.disconnected",
  ],
] as const)(
  "keeps the draft and opens the original tab after verification reports %s",
  async (error, message) => {
    const flow = mockSession()
    flow.create.mockRejectedValueOnce(error)
    const user = userEvent.setup()
    renderCreator()
    await user.type(
      await screen.findByLabelText("tokenCreation.password"),
      "secret",
    )
    await user.click(
      screen.getByRole("button", { name: "tokenCreation.create" }),
    )
    expect(await screen.findByRole("alert")).toHaveFocus()
    await screen.findByText(`tokenCreation.${message}`)
    await user.click(
      screen.getByRole("button", { name: "tokenCreation.connection.openSite" }),
    )
    expectSiteFocus(19)
    expect(
      screen.getByRole("button", { name: "tokenCreation.reconnect" }),
    ).toBeEnabled()
    expect(screen.getByLabelText("tokenCreation.password")).toHaveValue(
      "secret",
    )
  },
)

it("offers the original site when an HTML 401 interrupts loading the creation options", async () => {
  const flow = mockSession()
  flow.load.mockRejectedValueOnce(
    Object.assign(new ApiError("proxy", 401), { unattributedMessage: true }),
  )
  const user = userEvent.setup()
  renderCreator()
  await screen.findByText("tokenCreation.connection.unconfirmed")
  await user.click(
    screen.getByRole("button", { name: "tokenCreation.connection.openSite" }),
  )
  expectSiteFocus(19)
  expect(
    screen.getByRole("button", { name: "tokenCreation.reconnect" }),
  ).toBeEnabled()
})

it.each(["options", "verification"])(
  "keeps a failed site-open warning outside the %s actions and prioritizes reconnect",
  async (stage) => {
    const flow = mockSession()
    const expired = new NewApiTokenSessionError(
      SESSION_ERRORS.LOGIN_REQUIRED,
      19,
    )
    if (stage === "options") flow.load.mockRejectedValueOnce(expired)
    else flow.create.mockRejectedValueOnce(expired)
    focusSite.mockRejectedValueOnce(new Error("Site closed"))
    const user = userEvent.setup()
    const { footer } = renderWithFooter()
    if (stage === "verification") {
      await user.type(
        await screen.findByLabelText("tokenCreation.password"),
        "secret",
      )
      await user.click(
        footer.getByRole("button", { name: "tokenCreation.create" }),
      )
    }
    const open = await screen.findByRole("button", {
      name: "tokenCreation.connection.openSite",
    })
    await user.click(open)
    const warning = await screen.findByText(
      "tokenCreation.connection.openSiteFailed",
    )
    expect(open.parentElement).not.toContainElement(warning)
    expect(
      footer.queryByText("tokenCreation.connection.openSiteFailed"),
    ).toBeNull()
    const reconnect = screen.getByRole("button", {
      name: "tokenCreation.reconnect",
    })
    expect(reconnect).toHaveAttribute("data-variant", "default")
    if (stage === "verification") {
      const submit = footer.getByRole("button", {
        name: "tokenCreation.create",
      })
      expect(submit).toBeEnabled()
      expect(submit).toHaveAttribute("data-variant", "outline")
    }
  },
)

it("restores the site-opening actions after focusing the source tab fails", async () => {
  vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
    new Error("Site closed"),
  )
  const focus = createDeferred<void>()
  focusSite.mockReturnValueOnce(focus.promise)
  const user = userEvent.setup()
  const { footer } = renderWithFooter()
  const openSite = await footer.findByRole("button", {
    name: "tokenCreation.connection.openSite",
  })
  const retry = footer.getByRole("button", { name: "tokenCreation.reconnect" })
  await user.click(openSite)
  expect(retry).toBeDisabled()
  await act(() => focus.reject(new Error("Closed")))
  expect(
    await screen.findByText("tokenCreation.connection.openSiteFailed"),
  ).toBeVisible()
  expect(retry).toBeEnabled()
})

it("keeps site fallback blocked while an earlier extension issuance is uncertain", async () => {
  vi.stubGlobal("navigator", {
    locks: {
      request: async (
        name: string,
        _options: LockOptions,
        work: (lock: object) => Promise<unknown>,
      ) => work({ name }),
    },
  })
  const journal = createTokenIssuanceJournal(selfHostedSite, "42")
  await journal.begin()
  await journal.uncertain()
  try {
    vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
      new NewApiTokenSessionError(SESSION_ERRORS.UNSUPPORTED, 9),
    )
    const { onReturnToAccount } = renderCreator()
    const site = await screen.findByRole("button", {
      name: "tokenCreation.createOnSite",
    })
    await userEvent.click(site)
    expect(
      (await screen.findByText("tokenCreation.uncertain")).closest(
        '[role="alert"]',
      ),
    ).toBeVisible()
    expect(site).toBeEnabled()
    expect(createTab).not.toHaveBeenCalled()
    expect(onReturnToAccount).not.toHaveBeenCalled()
  } finally {
    await journal.resolved()
    vi.unstubAllGlobals()
  }
})

it("keeps the token setup open when the deployment's website route cannot be resolved", async () => {
  vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.UNSUPPORTED, 9),
  )
  vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValueOnce(null)
  const { onReturnToAccount } = renderCreator()
  const site = await screen.findByRole("button", {
    name: "tokenCreation.createOnSite",
  })
  await userEvent.click(site)
  expect(
    await screen.findByText("accessTokenVerification.openSecurityFailed"),
  ).toBeVisible()
  expect(site).toBeEnabled()
  expect(createTab).not.toHaveBeenCalled()
  expect(onReturnToAccount).not.toHaveBeenCalled()
})

it.each([
  [SESSION_ERRORS.UNAVAILABLE, "unconfirmed"],
  [SESSION_ERRORS.LOGIN_REQUIRED, "sessionRequired"],
  [SESSION_ERRORS.CHALLENGE, "challenge"],
  [SESSION_ERRORS.IDENTITY_MISMATCH, "identityMismatch"],
] as const)(
  "shows %s guidance with site, retry, and fallback actions",
  async (code, message) => {
    vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
      new NewApiTokenSessionError(code, 9),
    )
    const user = userEvent.setup()
    const { footer } = renderWithFooter()
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveAttribute("data-slot", "inline-message")
    expect(alert).toHaveTextContent(`tokenCreation.connection.${message}`)
    const site = footer.getByRole("button", {
      name: "tokenCreation.connection.openSite",
    })
    const retry = footer.getByRole("button", {
      name:
        code === SESSION_ERRORS.IDENTITY_MISMATCH
          ? "common:actions.retry"
          : "tokenCreation.reconnect",
    })
    expect(site).toHaveAttribute("data-variant", "outline")
    expect(retry).toHaveAttribute("data-variant", "default")
    await user.click(site)
    expectSiteFocus(9)
    expect(
      screen.getByRole("button", { name: "tokenCreation.createOnSite" }),
    ).toHaveAccessibleDescription("tokenCreation.siteFallbackUnavailable")
    mockSession()
    await user.click(retry)
    expect(await screen.findByLabelText("tokenCreation.password")).toBeVisible()
  },
)

it("keeps the refresh action in the footer while reloading, then reconnects to that tab", async () => {
  vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, 9),
  )
  const reloading = createDeferred<number>()
  reloadSite.mockReturnValueOnce(reloading.promise)
  const user = userEvent.setup()
  const { footer } = renderWithFooter()
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "tokenCreation.connection.reloadRequired",
  )
  const refresh = footer.getByRole("button", {
    name: "tokenCreation.connection.reloadAndRetry",
  })
  await user.click(refresh)
  expect(refresh).toHaveAttribute("aria-busy", "true")
  expect(reloadSite).toHaveBeenCalledExactlyOnceWith(
    selfHostedSite,
    9,
    undefined,
    expect.any(AbortSignal),
  )
  expect(openNewApiAccessTokenCreation).toHaveBeenCalledOnce()
  mockSession()
  await act(() => reloading.resolve(11))
  expect(openNewApiAccessTokenCreation).toHaveBeenLastCalledWith(
    selfHostedSite,
    "42",
    { preferredTabId: 11 },
    expect.any(Function),
    expect.any(AbortSignal),
  )
  expect(await screen.findByLabelText("tokenCreation.password")).toBeVisible()
})

it("keeps a required setup refresh through a challenge until the selected tab reloads", async () => {
  const open = vi.mocked(openNewApiAccessTokenCreation)
  open.mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, 9),
  )
  reloadSite.mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, 23),
  )
  const user = userEvent.setup()
  const { footer } = renderWithFooter()
  const refresh = { name: "tokenCreation.connection.reloadAndRetry" }
  const reconnect = { name: "tokenCreation.reconnect" }
  await user.click(await footer.findByRole("button", refresh))
  await screen.findByText("tokenCreation.connection.challengeReload")
  expect(footer.queryByRole("button", reconnect)).not.toBeInTheDocument()
  await user.click(
    footer.getByRole("button", { name: "tokenCreation.connection.openSite" }),
  )
  expectSiteFocus(23)
  expect(reloadSite).toHaveBeenCalledExactlyOnceWith(
    selfHostedSite,
    9,
    undefined,
    expect.any(AbortSignal),
  )
  expect(open).toHaveBeenCalledOnce()

  reloadSite.mockResolvedValueOnce(23)
  open.mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, 23),
  )
  await user.click(footer.getByRole("button", refresh))
  await screen.findByText("tokenCreation.connection.challenge")
  expect(reloadSite).toHaveBeenLastCalledWith(
    selfHostedSite,
    23,
    undefined,
    expect.any(AbortSignal),
  )
  expect(open.mock.lastCall?.[2]?.preferredTabId).toBe(23)
  expect(footer.queryByRole("button", refresh)).not.toBeInTheDocument()
  mockSession()
  await user.click(footer.getByRole("button", reconnect))
  expect(await screen.findByLabelText("tokenCreation.password")).toBeVisible()
  expect(reloadSite).toHaveBeenCalledTimes(2)
})

it.each(["reload", "selection", "session error"] as const)(
  "keeps the latest tab for Open Site and Reconnect after a replacement during %s",
  async (stage) => {
    const open = vi.mocked(openNewApiAccessTokenCreation)
    open.mockRejectedValueOnce(
      new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, 9),
    )
    reloadSite.mockResolvedValueOnce(11)
    open.mockImplementationOnce(async (_site, _user, _retry, selected) => {
      if (stage !== "reload") selected?.(13)
      if (stage === "session error")
        throw new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, 15)
      throw new Error("Setup interrupted")
    })
    const user = userEvent.setup()
    const { footer } = renderWithFooter()
    await user.click(
      await footer.findByRole("button", {
        name: "tokenCreation.connection.reloadAndRetry",
      }),
    )
    const expected = stage === "reload" ? 11 : stage === "selection" ? 13 : 15
    await user.click(
      await footer.findByRole("button", {
        name: "tokenCreation.connection.openSite",
      }),
    )
    expectSiteFocus(expected)
    mockSession()
    await user.click(
      footer.getByRole("button", { name: "tokenCreation.reconnect" }),
    )
    expect(open.mock.lastCall?.[2]?.preferredTabId).toBe(expected)
    expect(await screen.findByLabelText("tokenCreation.password")).toBeVisible()
  },
)

it("keeps the original container for opening, reconnecting and reloading after a failed prepare", async () => {
  const open = vi.mocked(openNewApiAccessTokenCreation)
  const cookieStoreId = "firefox-container-1"
  open.mockImplementationOnce(async (_, _id, _options, selected) => {
    selected?.(19, cookieStoreId)
    throw new Error("Interrupted")
  })
  const user = userEvent.setup()
  const { footer } = renderWithFooter()
  await user.click(
    await footer.findByRole("button", {
      name: "tokenCreation.connection.openSite",
    }),
  )
  expectSiteFocus(19, cookieStoreId)
  open.mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, 19),
  )
  await user.click(
    footer.getByRole("button", { name: "tokenCreation.reconnect" }),
  )
  expect(open.mock.lastCall?.[2]).toMatchObject({
    preferredTabId: 19,
    cookieStoreId,
  })
  reloadSite.mockResolvedValueOnce(22)
  mockSession()
  await user.click(
    await footer.findByRole("button", {
      name: "tokenCreation.connection.reloadAndRetry",
    }),
  )
  expect(reloadSite).toHaveBeenCalledWith(
    selfHostedSite,
    19,
    cookieStoreId,
    expect.any(AbortSignal),
  )
  expect(open.mock.lastCall?.[2]).toMatchObject({
    preferredTabId: 22,
    cookieStoreId,
  })
})

it("promotes website token creation for unsupported deployments", async () => {
  vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.UNSUPPORTED, 9),
  )
  vi.mocked(resolveAccountSiteRouteUrl).mockResolvedValueOnce(
    `${selfHostedSite}/profile`,
  )
  const siteTab = {
    id: 23,
    url: `${selfHostedSite}/profile`,
    status: "complete",
  } as browser.tabs.Tab
  vi.mocked(createTab).mockResolvedValueOnce(siteTab)
  vi.mocked(getTab).mockResolvedValue(siteTab)
  const sendMessage = vi.spyOn(browser.tabs, "sendMessage")
  sendMessage.mockRejectedValueOnce(new Error("Missing host permission"))
  const { footer, onReturnToAccount } = renderWithFooter()
  const alert = await screen.findByRole("alert")
  expect(alert).toHaveTextContent("tokenCreation.connection.unsupported")
  expect(
    screen.queryByText("tokenCreation.siteFallbackUnavailable"),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByText("tokenCreation.connection.sessionRequired"),
  ).not.toBeInTheDocument()
  expect(
    footer.getByRole("button", { name: "common:actions.retry" }),
  ).toHaveAttribute("data-variant", "outline")
  const siteAction = footer.getByRole("button", {
    name: "tokenCreation.createOnSite",
  })
  expect(siteAction).toHaveAttribute("data-variant", "default")
  await userEvent.setup().click(siteAction)
  expect(createTab).toHaveBeenCalledWith(
    `${selfHostedSite}/profile`,
    true,
    expect.anything(),
  )
  expect(onReturnToAccount).toHaveBeenCalledOnce()
  await waitFor(() =>
    expect(sendMessage).toHaveBeenCalledWith(
      siteTab.id,
      { action: "highlightAccessTokenSection", openedSite: selfHostedSite },
      { frameId: 0 },
    ),
  )
  expect(
    screen.queryByText("accessTokenVerification.openSecurityFailed"),
  ).not.toBeInTheDocument()
  sendMessage.mockRestore()
  vi.mocked(getTab).mockReset()
})

it("offers the website immediately when creation options fail to load", async () => {
  const flow = mockSession()
  flow.load.mockRejectedValueOnce(new Error())
  const { footer } = renderWithFooter()
  expect(await screen.findByText("tokenCreation.unavailable")).toBeVisible()
  expect(
    footer.getByRole("button", { name: "common:actions.retry" }),
  ).toBeVisible()
  expect(
    screen.getByRole("button", { name: "tokenCreation.createOnSite" }),
  ).toHaveAccessibleDescription("tokenCreation.siteFallbackUnavailable")
})

it.each(["https://ai.facai.cloudns.org", "https://api.facai.cloudns.org"])(
  "omits the website fallback for the known unsupported deployment %s",
  async (siteUrl) => {
    const flow = mockSession()
    flow.load.mockRejectedValueOnce(new Error())
    renderCreator(siteUrl)
    expect(await screen.findByText("tokenCreation.unavailable")).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "tokenCreation.createOnSite" }),
    ).not.toBeInTheDocument()
  },
)

it("offers the website when the extension cannot present a verification method", async () => {
  mockSession([])
  renderCreator()
  expect(await screen.findByText("tokenCreation.noMethods")).toBeVisible()
  expect(
    screen.getByRole("button", { name: "tokenCreation.createOnSite" }),
  ).toBeVisible()
})

it("offers the website after a failed verification but prioritizes recovery after uncertain issuance", async () => {
  const flow = mockSession()
  flow.create
    .mockRejectedValueOnce(new Error())
    .mockRejectedValueOnce(new NewApiTokenCreationUncertainError())
  const user = userEvent.setup()
  renderCreator()
  const password = await screen.findByLabelText("tokenCreation.password")
  const create = screen.getByRole("button", { name: "tokenCreation.create" })
  expect(
    screen.queryByRole("button", { name: "tokenCreation.createOnSite" }),
  ).not.toBeInTheDocument()

  await user.type(password, "first attempt")
  await user.click(create)
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "tokenCreation.failed",
  )
  expect(
    screen.getByRole("button", { name: "tokenCreation.createOnSite" }),
  ).toBeVisible()

  await user.type(password, "second attempt")
  await user.click(create)
  const uncertainty = await screen.findByRole("alert")
  expect(uncertainty).toHaveTextContent("tokenCreation.uncertain")
  expect(uncertainty).toHaveFocus()
  expect(
    screen.getByRole("button", { name: "tokenCreation.reviewTokens" }),
  ).toBeVisible()
  expect(
    screen.queryByRole("button", { name: "tokenCreation.createOnSite" }),
  ).not.toBeInTheDocument()
})

it("keeps recovery available when the created token is still present and unverified", async () => {
  const session = mockSession()
  session.create.mockResolvedValueOnce({
    id: 7,
    token: "nap_issued",
    verified: false,
  })
  Object.assign(session, {
    loadRecovery: vi.fn().mockResolvedValue({
      items: [],
      verification: { methods: [], oauth_providers: [] },
    }),
    reviewRecovery: vi.fn().mockResolvedValue(false),
  })
  const user = userEvent.setup()
  renderCreator()
  await user.type(
    await screen.findByLabelText("tokenCreation.password"),
    "secret",
  )
  await user.click(screen.getByRole("button", { name: "tokenCreation.create" }))
  await user.click(
    await screen.findByRole("button", { name: "tokenCreation.reviewTokens" }),
  )
  const confirm = screen.getByRole("button", {
    name: "tokenCreation.reviewComplete",
  })
  await waitFor(() => expect(confirm).toBeEnabled())
  await user.click(confirm)
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "tokenCreation.validationFailed",
  )
  expect(
    screen.getByRole("button", { name: "tokenCreation.reviewTokens" }),
  ).toBeVisible()
  expect(
    screen.getByRole("button", { name: "tokenCreation.retryValidation" }),
  ).toBeEnabled()
})

it("blocks opening token review while reconnecting from the creation form", async () => {
  const session = mockSession()
  session.create.mockResolvedValueOnce({
    id: 7,
    token: "nap_issued",
    verified: false,
  })
  const reconnect =
    createDeferred<Awaited<ReturnType<typeof openNewApiAccessTokenCreation>>>()
  vi.mocked(openNewApiAccessTokenCreation).mockReturnValueOnce(
    reconnect.promise,
  )
  const user = userEvent.setup()
  renderCreator()
  await user.type(
    await screen.findByLabelText("tokenCreation.password"),
    "secret",
  )
  await user.click(screen.getByRole("button", { name: "tokenCreation.create" }))
  const review = screen.getByRole("button", {
    name: "tokenCreation.reviewTokens",
  })
  expect(review).toBeEnabled()
  await user.click(
    screen.getByRole("button", { name: "tokenCreation.reconnect" }),
  )
  try {
    expect(review).toBeDisabled()
    await user.click(review)
    expect(
      screen.queryByRole("region", { name: "tokenCreation.reviewTokens" }),
    ).not.toBeInTheDocument()
  } finally {
    await act(() =>
      reconnect.resolve({
        tabId: 19,
        flow: session as unknown as NewApiAccessTokenCreation,
        cancel: vi.fn(),
      }),
    )
  }
})

async function openFailedReview() {
  const session = mockSession()
  session.create.mockRejectedValueOnce(new NewApiTokenCreationUncertainError())
  const loadRecovery = vi
    .fn()
    .mockRejectedValue(new ApiError("Unavailable", 503))
  const reviewRecovery = vi.fn().mockRejectedValue(new Error("Review failed"))
  Object.assign(session, { loadRecovery, reviewRecovery })
  const user = userEvent.setup()
  renderCreator()
  await user.type(
    await screen.findByLabelText("tokenCreation.password"),
    "secret",
  )
  await user.click(screen.getByRole("button", { name: "tokenCreation.create" }))
  await user.click(
    await screen.findByRole("button", { name: "tokenCreation.reviewTokens" }),
  )
  const review = screen.getByRole("region", {
    name: "tokenCreation.reviewTokens",
  })
  await within(review).findByText("tokenCreation.recoveryFailed")
  const finish = screen.getByRole("button", {
    name: "tokenCreation.reviewAllowRetry",
  })
  const region = within(review)
  const button = (name: string) => region.getByRole("button", { name })
  const failReconnect = async (
    code: NewApiTokenSessionError["code"],
    pendingReload: boolean,
  ) => {
    const failure = new NewApiTokenSessionError(code, 23)
    vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
      pendingReload
        ? new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, 18)
        : failure,
    )
    await user.click(button("tokenCreation.reconnect"))
    if (pendingReload) {
      reloadSite.mockRejectedValueOnce(failure)
      await user.click(button("tokenCreation.connection.reloadAndRetry"))
    }
    focusSite.mockRejectedValueOnce(new Error("Unable to focus"))
    await user.click(button("tokenCreation.connection.openSite"))
    await region.findByText("tokenCreation.connection.openSiteFailed")
  }
  const expectListFailure = async (pendingReload: boolean) => {
    expect(region.getByRole("alert")).toHaveTextContent(
      "tokenCreation.recoveryFailed",
    )
    expect(
      region.queryByRole("button", {
        name: "tokenCreation.connection.openSite",
      }),
    ).not.toBeInTheDocument()
    expect(finish).toBeDisabled()
    if (pendingReload) {
      reloadSite.mockRejectedValueOnce(new Error("Tab unavailable"))
      await user.click(button("tokenCreation.connection.reloadAndRetry"))
      expect(reloadSite).toHaveBeenLastCalledWith(
        selfHostedSite,
        23,
        undefined,
        expect.any(AbortSignal),
      )
    } else {
      expect(button("tokenCreation.reconnect")).toBeEnabled()
    }
    expect(session.create).toHaveBeenCalledOnce()
  }
  return {
    session,
    user,
    review,
    finish,
    loadRecovery,
    reviewRecovery,
    button,
    failReconnect,
    expectListFailure,
  }
}

it.each([
  [SESSION_ERRORS.UNAVAILABLE, "unconfirmed"],
  [SESSION_ERRORS.LOGIN_REQUIRED, "sessionRequired"],
] as const)(
  "guides review reconnect after %s and opens the selected tab",
  async (code, message) => {
    const { session, user, review, finish } = await openFailedReview()
    vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
      new NewApiTokenSessionError(code, 23),
    )
    const reconnect = within(review).getByRole("button", {
      name: "tokenCreation.reconnect",
    })
    await user.click(reconnect)
    expect(within(review).getByRole("alert")).toHaveTextContent(
      "tokenCreation.connection." + message,
    )
    await user.click(
      within(review).getByRole("button", {
        name: "tokenCreation.connection.openSite",
      }),
    )
    expectSiteFocus(23)
    expect(reconnect).toBeEnabled()
    expect(finish).toBeDisabled()
    expect(session.create).toHaveBeenCalledOnce()
  },
)

it.each([
  [new ApiError("Session expired", 401), "sessionRequired"],
  [
    new ApiError("Challenge", 401, undefined, API_ERROR_CODES.ROBOT_CHALLENGE),
    "challenge",
  ],
  [
    Object.assign(new ApiError("Proxy", 401), { unattributedMessage: true }),
    undefined,
  ],
  [new ApiError("Unavailable", 503), undefined],
] as const)(
  "guides the user when the review list fails after a successful reconnect (%s)",
  async (error, message) => {
    const {
      user,
      finish,
      loadRecovery,
      button,
      review,
      expectListFailure,
      session,
    } = await openFailedReview()
    loadRecovery.mockRejectedValueOnce(error)
    const replacement = mockSession()
    await user.click(button("tokenCreation.reconnect"))
    await waitFor(() =>
      expect(session.reconnect).toHaveBeenCalledWith(replacement),
    )
    await waitFor(() => expect(loadRecovery).toHaveBeenCalledTimes(2))
    expect(finish).toBeDisabled()
    if (message) {
      expect(within(review).getByRole("alert")).toHaveTextContent(
        "tokenCreation.connection." + message,
      )
      await user.click(button("tokenCreation.connection.openSite"))
      expectSiteFocus(19)
      expect(finish).toBeDisabled()
      await user.click(button("common:actions.refresh"))
    }
    await expectListFailure(false)
    loadRecovery.mockResolvedValueOnce({
      items: [],
      verification: { methods: [], oauth_providers: [] },
    })
    await user.click(button("common:actions.refresh"))
    await waitFor(() => expect(finish).toBeEnabled())
    expect(within(review).queryByRole("alert")).not.toBeInTheDocument()
    expect(session.create).toHaveBeenCalledOnce()
  },
)

it.each(["list failure", "confirmation failure", "pending reload"] as const)(
  "retires the review challenge and site-open failure after a successful list refresh (%s)",
  async (scenario) => {
    const {
      user,
      finish,
      loadRecovery,
      reviewRecovery,
      button,
      failReconnect,
      expectListFailure,
    } = await openFailedReview()
    const pendingReload = scenario === "pending reload"
    await failReconnect(SESSION_ERRORS.CHALLENGE, pendingReload)
    loadRecovery.mockResolvedValueOnce({
      items: [],
      verification: { methods: [], oauth_providers: [] },
    })
    await user.click(button("common:actions.refresh"))
    await waitFor(() => expect(finish).toBeEnabled())
    await user.click(
      scenario === "confirmation failure"
        ? finish
        : button("common:actions.refresh"),
    )
    expect(reviewRecovery).toHaveBeenCalledTimes(
      scenario === "confirmation failure" ? 1 : 0,
    )
    await expectListFailure(pendingReload)
  },
)

it.each([
  [SESSION_ERRORS.LOGIN_REQUIRED, "immediate", false],
  [SESSION_ERRORS.UNAVAILABLE, "immediate", true],
  [SESSION_ERRORS.CHALLENGE, "immediate", false],
  [SESSION_ERRORS.CHALLENGE, "pending reload", false],
  [SESSION_ERRORS.CHALLENGE, "later refresh", false],
] as const)(
  "retires %s after confirmed revocation even when reading the list fails (%s)",
  async (code, scenario, revokedCreated) => {
    const {
      session,
      user,
      review,
      finish,
      loadRecovery,
      button,
      failReconnect,
      expectListFailure,
    } = await openFailedReview()
    const region = within(review)
    const verification = {
      methods: [{ method: "password", available: true }],
      oauth_providers: [],
    }
    loadRecovery.mockResolvedValueOnce({
      items: [
        {
          id: 7,
          name: "Old token",
          created_at: 100,
          expires_at: 0,
          scopes: [],
        },
      ],
      verification,
    })
    await user.click(button("common:actions.refresh"))
    await waitFor(() => expect(finish).toBeEnabled())
    await user.click(finish)
    const pendingReload = scenario === "pending reload"
    await failReconnect(code, pendingReload)
    const revokeToken = vi.fn().mockResolvedValue(revokedCreated)
    Object.assign(session, { revokeToken })
    if (scenario === "later refresh")
      loadRecovery.mockResolvedValueOnce({ items: [], verification })
    loadRecovery.mockRejectedValueOnce(new ApiError("List unavailable", 503))
    await user.click(region.getByRole("radio", { name: /Old token/ }))
    await user.type(region.getByLabelText("tokenCreation.password"), "secret")
    await user.click(button("tokenCreation.revokeSelected"))
    expect(revokeToken).toHaveBeenCalledOnce()
    expect(loadRecovery).toHaveBeenCalledTimes(3)
    if (scenario === "later refresh") {
      await region.findByText("tokenCreation.revoked")
      await user.click(button("common:actions.refresh"))
    }
    await expectListFailure(pendingReload)
  },
)

it("keeps the token review visible when reconnecting the website session fails", async () => {
  const { user, review } = await openFailedReview()
  vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.RELOAD_REQUIRED, 18),
  )
  await user.click(
    await screen.findByRole("button", { name: "tokenCreation.reconnect" }),
  )
  expect(await within(review).findByRole("alert")).toHaveTextContent(
    "tokenCreation.connection.reloadRequired",
  )
  const refresh = within(review).getByRole("button", {
    name: "tokenCreation.connection.reloadAndRetry",
  })
  expect(refresh).toBeEnabled()
  reloadSite.mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, 23),
  )
  await user.click(refresh)
  await waitFor(() => expect(refresh).toBeEnabled())
  expect(refresh).toHaveAccessibleName(
    "tokenCreation.connection.reloadAndRetry",
  )
  expect(within(review).getByRole("alert")).toHaveTextContent(
    "tokenCreation.connection.challengeReload",
  )
  await user.click(
    within(review).getByRole("button", {
      name: "tokenCreation.connection.openSite",
    }),
  )
  expectSiteFocus(23)
  expect(reloadSite).toHaveBeenCalledOnce()
  reloadSite.mockRejectedValueOnce(new Error("Tab unavailable"))
  await user.click(refresh)
  expect(reloadSite).toHaveBeenLastCalledWith(
    selfHostedSite,
    23,
    undefined,
    expect.any(AbortSignal),
  )
  await waitFor(() => expect(refresh).toBeEnabled())
  reloadSite.mockResolvedValueOnce(23)
  vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, 23),
  )
  await user.click(refresh)
  await within(review).findByText("tokenCreation.connection.challenge")
  expect(
    within(review).getByRole("button", { name: "tokenCreation.reconnect" }),
  ).toBeEnabled()
  expect(
    within(review).queryByRole("button", {
      name: "tokenCreation.connection.reloadAndRetry",
    }),
  ).not.toBeInTheDocument()
  vi.mocked(openNewApiAccessTokenCreation).mockRejectedValueOnce(
    new NewApiTokenSessionError(SESSION_ERRORS.IDENTITY_MISMATCH),
  )
  await user.click(
    within(review).getByRole("button", { name: "tokenCreation.reconnect" }),
  )
  await within(review).findByText("tokenCreation.connection.identityMismatch")
  expect(openNewApiAccessTokenCreation).toHaveBeenLastCalledWith(
    selfHostedSite,
    "42",
    { preferredTabId: 23 },
    expect.any(Function),
    expect.any(AbortSignal),
  )
  expect(
    screen.getByRole("button", { name: "tokenCreation.reviewAllowRetry" }),
  ).toBeDisabled()
})

it("leaves a newer issuance blocked when acknowledging an older review fails", async () => {
  const session = mockSession()
  session.create.mockRejectedValueOnce(new NewApiTokenCreationUncertainError())
  const acknowledge = vi
    .fn()
    .mockRejectedValueOnce(new Error("Another attempt started"))
    .mockResolvedValueOnce(undefined)
  Object.assign(session, {
    acknowledgeUncertain: acknowledge,
    loadRecovery: vi.fn().mockResolvedValue({
      items: [],
      verification: { methods: [], oauth_providers: [] },
    }),
    reviewRecovery: vi.fn().mockResolvedValue(false),
  })
  const user = userEvent.setup()
  renderCreator()
  const password = await screen.findByLabelText("tokenCreation.password")
  await user.type(password, "test password")
  await user.click(screen.getByRole("button", { name: "tokenCreation.create" }))
  await screen.findByText("tokenCreation.uncertain")
  expect(
    screen.queryByRole("button", { name: "tokenCreation.reviewAllowRetry" }),
  ).not.toBeInTheDocument()
  expect(acknowledge).not.toHaveBeenCalled()
  await user.click(
    screen.getByRole("button", { name: "tokenCreation.reviewTokens" }),
  )
  const retry = await screen.findByRole("button", {
    name: "tokenCreation.reviewAllowRetry",
  })
  await user.click(retry)
  expect(acknowledge).toHaveBeenCalledOnce()
  expect(screen.getByRole("alert")).toHaveTextContent(
    "tokenCreation.recoveryFailed",
  )
  expect(session.create).toHaveBeenCalledOnce()
  expect(retry).toBeDisabled()
  await user.click(
    screen.getByRole("button", { name: "common:actions.refresh" }),
  )
  await waitFor(() => expect(retry).toBeEnabled())
  await user.click(retry)
  await waitFor(() => expect(retry).not.toBeInTheDocument())
  expect(screen.getByLabelText("tokenCreation.password")).toBeEnabled()
})
