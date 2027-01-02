import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import {
  createEmptyAccountDialogDraft,
  type AccountDialogRecoveryState,
} from "~/features/AccountManagement/components/AccountDialog/models"
import {
  discardAccountDialogRecovery,
  getPendingAccountDialogRecovery,
  openAccountDialogRecovery,
  prepareAccountDialogRecovery,
  receiveAccountDialogRecovery,
} from "~/features/AccountManagement/dialogs/accountDialogRecovery"
import { AutoDetectErrorType } from "~/services/accounts/utils/autoDetectUtils"
import { CONSOLE_API_KEY_CREDENTIAL_MODES } from "~/services/apiService/consoleApiKeyCredentials"
import { ACCOUNT_DIALOG_RECOVERY_STORAGE_KEYS } from "~/services/core/storageKeys"
import { AuthTypeEnum } from "~/types"
import { setSessionStorageValues } from "~/utils/browser/storage"
import { getActiveTab } from "~/utils/browser/tabs"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const {
  sessionValues,
  activeTab,
  openSidePanel,
  createTab,
  supportsSidePanel,
  readSessionValues,
} = vi.hoisted(() => ({
  sessionValues: new Map<string, unknown>(),
  activeTab: { id: 11, windowId: 7 },
  openSidePanel: vi.fn(),
  createTab: vi.fn(),
  supportsSidePanel: vi.fn(() => true),
  readSessionValues: vi.fn(),
}))

vi.mock("~/utils/browser/tabs", () => ({
  getActiveTab: vi.fn(async () => activeTab),
  createTab,
}))
vi.mock("~/utils/browser/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/browser/runtime")>()),
  getExtensionURL: (path: string) => `chrome-extension://test/${path}`,
}))
vi.mock("~/utils/browser/sidePanel", () => ({
  getSidePanelSupport: () => ({ supported: supportsSidePanel() }),
  openSidePanel,
}))
vi.mock("~/utils/browser/storage", () => ({
  getSessionStorageValues: readSessionValues,
  setSessionStorageValues: vi.fn(async (values: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(values)) {
      sessionValues.set(key, structuredClone(value))
    }
    return true
  }),
  removeSessionStorageValues: vi.fn(async (key: string) => {
    sessionValues.delete(key)
    return true
  }),
  onStorageChanged: vi.fn(() => () => {}),
}))

const recoveryState = (siteType: AccountSiteType = SITE_TYPES.NEW_API) => ({
  url: "http://local.example.test/new-api",
  draft: {
    ...createEmptyAccountDialogDraft(siteType),
    siteName: "My New API",
    username: "retained-user",
    userId: "42",
    accessToken: "manually-entered-private-token",
    notes: "Keep these notes",
    tagIds: ["my-tag"],
    exchangeRate: "7.1",
  },
  checkInSelectionChanged: false,
  checkInDiscoveryBaseSelection: null,
})

describe("account dialog recovery handoff", () => {
  it("rejects an API key continuation if the site's key page is unavailable", async () => {
    await expect(
      prepareAccountDialogRecovery({
        ...recoveryState(SITE_TYPES.CUBENCE),
        url: "https://cubence.com",
        recoveryAction: "access-token-site",
      }),
    ).rejects.toThrow("Invalid account recovery draft")
  })

  it("rejects a Sub2API login handoff for an unsupported account type", async () => {
    await expect(
      prepareAccountDialogRecovery({
        ...recoveryState(SITE_TYPES.UNKNOWN),
        recoveryAction: "sub2api-login",
      }),
    ).rejects.toThrow("Invalid account recovery draft")
  })
  it.each([
    { accountId: undefined, siteType: SITE_TYPES.SUB2API, refreshToken: "old" },
    { accountId: "edited", siteType: SITE_TYPES.NEW_API, refreshToken: "old" },
    { accountId: "edited", siteType: SITE_TYPES.SUB2API, refreshToken: 123 },
  ])(
    "rejects misplaced or malformed Sub2API edit evidence (%#)",
    async ({ accountId, siteType, refreshToken }) => {
      const state = recoveryState(siteType)
      await expect(
        prepareAccountDialogRecovery({
          ...state,
          accountId,
          loadedSub2ApiAuth: {
            siteUrl: state.url,
            userId: state.draft.userId,
            accessToken: "original",
            refreshToken,
          },
        } as AccountDialogRecoveryState),
      ).rejects.toThrow("Invalid account recovery draft")
      expect(sessionValues.size).toBe(0)
    },
  )
  it.each([AuthTypeEnum.Cookie, AuthTypeEnum.None])(
    "rejects Sub2API login handoff with incompatible auth %s",
    async (authType) => {
      const state = {
        ...recoveryState(SITE_TYPES.SUB2API),
        recoveryAction: "sub2api-login" as const,
      }
      state.draft.authType = authType
      await expect(prepareAccountDialogRecovery(state)).rejects.toThrow(
        "Invalid account recovery draft",
      )
    },
  )
  it("rejects an edited invalid URL before opening either recovery surface", async () => {
    const state = recoveryState()
    const prepared = await prepareAccountDialogRecovery(state)
    await expect(
      openAccountDialogRecovery(prepared, {
        state: { ...state, url: "https://" },
      }),
    ).rejects.toThrow("Invalid account recovery draft")
    expect(openSidePanel).not.toHaveBeenCalled()
    expect(createTab).not.toHaveBeenCalled()
  })
  it("retains configured Sub2API acquisition when a popup hands its draft to a persistent view", async () => {
    const state = {
      ...recoveryState(SITE_TYPES.SUB2API),
      recoveryAction: "sub2api-login" as const,
    }
    state.draft.login = {
      methodId: "password",
      credentials: { username: "member@example.com", password: "secret" },
    }
    const prepared = await prepareAccountDialogRecovery(state)
    await openAccountDialogRecovery(prepared)
    const accept = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(prepared.id, accept),
    ).resolves.toBe(true)
    expect(accept).toHaveBeenCalledWith(
      expect.objectContaining({
        recoveryAction: "sub2api-login",
        draft: expect.objectContaining({
          login: state.draft.login,
          accessToken: state.draft.accessToken,
          userId: "42",
        }),
      }),
    )
  })
  it.each([
    null,
    { type: "invalid", message: "failure" },
    { type: AutoDetectErrorType.UNKNOWN, message: 42 },
  ])("rejects malformed carried failure %j", async (detectionError) => {
    await expect(
      prepareAccountDialogRecovery({
        ...recoveryState(),
        detectionError,
      } as AccountDialogRecoveryState),
    ).rejects.toThrow("Invalid account recovery draft")
    expect(sessionValues.size).toBe(0)
  })
  it("carries the original detection failure through the handoff", async () => {
    const state = {
      ...recoveryState(),
      detectionError: {
        type: AutoDetectErrorType.SERVER_ERROR,
        message: "Server error. Please try again later",
      },
    }
    const prepared = await prepareAccountDialogRecovery(state)
    const accept = vi.fn(() => true)
    await receiveAccountDialogRecovery(prepared.id, accept)
    expect(accept).toHaveBeenCalledWith(state)
  })
  it("rejects a Cookie recovery handoff for a provider that has not adopted recovery", async () => {
    const original = recoveryState(SITE_TYPES.NEW_API)
    await expect(
      prepareAccountDialogRecovery({
        ...original,
        recoveryAction: "cookie",
        draft: { ...original.draft, authType: AuthTypeEnum.Cookie },
      }),
    ).rejects.toThrow("Invalid account recovery draft")
    expect(sessionValues.size).toBe(0)
  })
  it("retains a Cookie recovery intent and unsaved login credentials across the persistent handoff", async () => {
    const initial = recoveryState(SITE_TYPES.ANYROUTER)
    const state = {
      ...initial,
      recoveryAction: "cookie" as const,
      draft: {
        ...initial.draft,
        authType: AuthTypeEnum.Cookie,
        cookieAuthSessionCookie: "session=expired",
        login: {
          methodId: "password",
          credentials: { username: "member", password: "unsaved-password" },
          automaticRecovery: false,
        },
        loginChanged: true,
      },
    }
    const prepared = await prepareAccountDialogRecovery(state)
    const accept = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(prepared.id, accept),
    ).resolves.toBe(true)
    expect(accept).toHaveBeenCalledWith(state)
  })
  it.each(["new-api-token-create", "new-api-token-site"] as const)(
    "applies %s recovery intent during open while preserving synchronous side-panel activation",
    async (recoveryAction) => {
      const original = recoveryState(SITE_TYPES.NEW_API)
      const prepared = await prepareAccountDialogRecovery(original)

      const opening = openAccountDialogRecovery(prepared, { recoveryAction })
      // Native open must still run before yielding user activation to async storage.
      expect(openSidePanel).toHaveBeenCalledWith(activeTab)
      await expect(opening).resolves.toBe("sidepanel")

      const accept = vi.fn(() => true)
      await expect(
        receiveAccountDialogRecovery(prepared.id, accept, activeTab.windowId),
      ).resolves.toBe(true)
      expect(accept).toHaveBeenCalledWith({
        ...original,
        recoveryAction,
      })
    },
  )
  it("applies a New API token recovery intent before opening the full-page fallback", async () => {
    supportsSidePanel.mockReturnValue(false)
    const original = recoveryState(SITE_TYPES.NEW_API)
    const prepared = await prepareAccountDialogRecovery(original)

    await expect(
      openAccountDialogRecovery(prepared, {
        recoveryAction: "new-api-token-site",
      }),
    ).resolves.toBe("tab")

    const accept = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(prepared.id, accept),
    ).resolves.toBe(true)
    expect(accept).toHaveBeenCalledWith({
      ...original,
      recoveryAction: "new-api-token-site",
    })
  })
  it("rejects a New API token recovery intent for unsupported sites", async () => {
    const original = recoveryState(SITE_TYPES.APIYI)
    await expect(
      prepareAccountDialogRecovery({
        ...original,
        recoveryAction: "new-api-token-create",
      }),
    ).rejects.toThrow("Invalid account recovery draft")
    expect(sessionValues.size).toBe(0)
  })
  it.each([true, false])(
    "preserves both TeamoRouter credentials when opening its key page through a persistent view (sidebar: %s)",
    async (sidebar) => {
      supportsSidePanel.mockReturnValue(sidebar)
      const original = recoveryState(SITE_TYPES.TEAMO_ROUTER)
      original.url = "https://teamorouter.com"
      original.draft.accessToken =
        'teamorouter-credentials:{"apiKey":"sk-teamo-draft","consoleToken":"console-session"}'
      const prepared = await prepareAccountDialogRecovery(original)
      await expect(
        openAccountDialogRecovery(prepared, {
          recoveryAction: "access-token-site",
          state: original,
        }),
      ).resolves.toBe(sidebar ? "sidepanel" : "tab")
      const accept = vi.fn(() => true)
      await expect(
        receiveAccountDialogRecovery(
          prepared.id,
          accept,
          sidebar ? activeTab.windowId : undefined,
        ),
      ).resolves.toBe(true)
      expect(accept).toHaveBeenCalledWith({
        ...original,
        recoveryAction: "access-token-site",
      })
    },
  )
  it("does not grant New API token creation to TeamoRouter when handing off its draft", async () => {
    await expect(
      prepareAccountDialogRecovery({
        ...recoveryState(SITE_TYPES.TEAMO_ROUTER),
        recoveryAction: "new-api-token-create",
      }),
    ).rejects.toThrow("Invalid account recovery draft")
  })
  it("retains an explicit API-key method before any credential is pasted", async () => {
    const original = recoveryState(SITE_TYPES.NOVITA)
    const state = {
      ...original,
      url: "https://novita.ai",
      draft: {
        ...original.draft,
        accessToken: "",
        novitaCredentialMode: CONSOLE_API_KEY_CREDENTIAL_MODES.ApiKey,
      },
    }
    const prepared = await prepareAccountDialogRecovery(state)
    const accept = vi.fn(() => true)
    await receiveAccountDialogRecovery(prepared.id, accept)
    expect(accept).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({
          novitaCredentialMode: CONSOLE_API_KEY_CREDENTIAL_MODES.ApiKey,
          accessToken: "",
        }),
      }),
    )
  })
  it.each([false, true])(
    "retains name and rate ownership across handoff: %s",
    async (edited) => {
      const original = recoveryState()
      const state = {
        ...original,
        draft: {
          ...original.draft,
          siteNameEdited: edited,
          exchangeRateAutomatic: !edited,
        },
      }
      const prepared = await prepareAccountDialogRecovery(state)
      const accept = vi.fn(() => true)
      await expect(
        receiveAccountDialogRecovery(prepared.id, accept),
      ).resolves.toBe(true)
      expect(accept).toHaveBeenCalledWith(state)
    },
  )
  it("rejects invalid recovery state before staging a draft", async () => {
    await expect(
      prepareAccountDialogRecovery({
        ...recoveryState(),
        url: "javascript:invalid",
      }),
    ).rejects.toThrow("Invalid account recovery draft")
    expect(sessionValues.size).toBe(0)
  })

  beforeEach(() => {
    vi.clearAllMocks()
    sessionValues.clear()
    supportsSidePanel.mockReturnValue(true)
    openSidePanel.mockResolvedValue(undefined)
    createTab.mockResolvedValue({ id: 12 })
    readSessionValues.mockImplementation(async (key: string) => ({
      [key]: structuredClone(sessionValues.get(key)),
    }))
    const queues = new Map<string, Promise<unknown>>()
    vi.stubGlobal("navigator", {
      locks: {
        request: (
          name: string,
          _options: LockOptions,
          callback: (lock: Lock | null) => Promise<unknown>,
        ) => {
          const result = (queues.get(name) ?? Promise.resolve()).then(() =>
            callback(null),
          )
          queues.set(
            name,
            result.catch(() => undefined),
          )
          return result
        },
      },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.APIYI])(
    "preserves the complete %s draft across popup loss and opens the side panel in the click turn",
    async (siteType) => {
      const original = recoveryState(siteType)
      const prepared = await prepareAccountDialogRecovery(original)

      const opening = openAccountDialogRecovery(prepared)
      // Native open must run before yielding user activation to async storage.
      expect(openSidePanel).toHaveBeenCalledWith(activeTab)
      await expect(opening).resolves.toBe("sidepanel")
      expect(createTab).not.toHaveBeenCalled()

      const accept = vi.fn(() => true)
      await expect(
        receiveAccountDialogRecovery(prepared.id, accept),
      ).resolves.toBe(true)
      expect(accept).toHaveBeenCalledWith(original)
      await expect(
        receiveAccountDialogRecovery(prepared.id, accept),
      ).resolves.toBe(false)
      expect(accept).toHaveBeenCalledTimes(1)
    },
  )

  it("falls back to an account page carrying only an opaque draft reference", async () => {
    const original = recoveryState()
    const prepared = await prepareAccountDialogRecovery(original)
    openSidePanel.mockRejectedValueOnce(
      new Error("Native side panel unavailable"),
    )

    await expect(openAccountDialogRecovery(prepared)).resolves.toBe("tab")

    const url = new URL(atIndex(createTab.mock.calls, 0)[0])
    expect(url.pathname).toBe("/options.html")
    expect(url.hash).toBe("#account")
    expect(url.searchParams.get("accountDialogRecovery")).toBe(prepared.id)
    expect(url.toString()).not.toContain(original.draft.accessToken)
    expect(url.toString()).not.toContain(original.url)
    expect(url.toString()).not.toContain(original.draft.username)

    const accept = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(prepared.id, accept),
    ).resolves.toBe(true)
    expect(accept).toHaveBeenCalledWith(original)
  })

  it("uses a full page when native side panels are unsupported", async () => {
    supportsSidePanel.mockReturnValue(false)
    const prepared = await prepareAccountDialogRecovery(recoveryState())
    await expect(openAccountDialogRecovery(prepared)).resolves.toBe("tab")
    expect(openSidePanel).not.toHaveBeenCalled()
    expect(createTab).toHaveBeenCalledTimes(1)
  })

  it("uses a full page when cross-context Web Locks are unavailable", async () => {
    vi.stubGlobal("navigator", {})
    const prepared = await prepareAccountDialogRecovery(recoveryState())

    await expect(openAccountDialogRecovery(prepared)).resolves.toBe("tab")

    expect(openSidePanel).not.toHaveBeenCalled()
    await expect(
      getPendingAccountDialogRecovery(activeTab.windowId),
    ).resolves.toBeNull()
    await expect(
      receiveAccountDialogRecovery(prepared.id, () => true),
    ).resolves.toBe(true)
  })

  it("preserves an unclaimed side-panel draft while another form continues in a full page", async () => {
    const first = await prepareAccountDialogRecovery(recoveryState())
    const secondState = {
      ...recoveryState(),
      draft: { ...recoveryState().draft, notes: "Second form" },
    }
    const second = await prepareAccountDialogRecovery(secondState)
    await openAccountDialogRecovery(first)

    await expect(openAccountDialogRecovery(second)).resolves.toBe("tab")
    await expect(
      getPendingAccountDialogRecovery(activeTab.windowId),
    ).resolves.toBe(first.id)
    const acceptSecond = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(second.id, acceptSecond),
    ).resolves.toBe(true)
    expect(acceptSecond).toHaveBeenCalledWith(secondState)
    await expect(
      receiveAccountDialogRecovery(first.id, () => true, activeTab.windowId),
    ).resolves.toBe(true)
  })

  it("keeps a newer context's pending request when an older cleanup has already read its ownership", async () => {
    const first = await prepareAccountDialogRecovery(recoveryState())
    await openAccountDialogRecovery(first)
    vi.resetModules()
    const otherContext =
      await import("~/features/AccountManagement/dialogs/accountDialogRecovery")
    const second =
      await otherContext.prepareAccountDialogRecovery(recoveryState())
    const cleanupRead = createDeferred<void>()
    const continueCleanup = createDeferred<void>()
    const pendingStorageKey = `${ACCOUNT_DIALOG_RECOVERY_STORAGE_KEYS.PENDING_PREFIX}${activeTab.windowId}`
    let pauseCleanupRead = false
    readSessionValues.mockImplementation(async (key: string) => {
      const snapshot = { [key]: structuredClone(sessionValues.get(key)) }
      if (key === pendingStorageKey && pauseCleanupRead) {
        pauseCleanupRead = false
        cleanupRead.resolve()
        await continueCleanup.promise
      }
      return snapshot
    })
    const receivingFirst = receiveAccountDialogRecovery(
      first.id,
      () => {
        pauseCleanupRead = true
        return true
      },
      activeTab.windowId,
    )

    try {
      await cleanupRead.promise
      const openingSecond = otherContext.openAccountDialogRecovery(second)
      expect(openSidePanel).toHaveBeenCalledTimes(2)
      continueCleanup.resolve()

      await expect(receivingFirst).resolves.toBe(true)
      await expect(openingSecond).resolves.toBe("sidepanel")
      await expect(
        getPendingAccountDialogRecovery(activeTab.windowId),
      ).resolves.toBe(second.id)
    } finally {
      continueCleanup.resolve()
      await receivingFirst
    }
  })

  it("keeps the fallback draft for its full page when a stale side-panel notification arrives", async () => {
    const prepared = await prepareAccountDialogRecovery(recoveryState())
    openSidePanel.mockRejectedValueOnce(new Error("Side panel unavailable"))
    await expect(openAccountDialogRecovery(prepared)).resolves.toBe("tab")
    const accept = vi.fn(() => true)

    await expect(
      receiveAccountDialogRecovery(prepared.id, accept, activeTab.windowId),
    ).resolves.toBe(false)
    expect(accept).not.toHaveBeenCalled()
    await expect(
      receiveAccountDialogRecovery(prepared.id, accept),
    ).resolves.toBe(true)
  })

  it("keeps the newest edits and excludes transient authentication from the handoff", async () => {
    const original = recoveryState()
    const prepared = await prepareAccountDialogRecovery(original)
    const edited = {
      ...original,
      draft: { ...original.draft, notes: "Latest notes", userId: "99" },
      transientAuth: { token: "private-dashboard-auth" },
    }
    const opening = openAccountDialogRecovery(prepared, { state: edited })
    expect(openSidePanel).toHaveBeenCalledWith(activeTab)
    await expect(opening).resolves.toBe("sidepanel")
    const accept = vi.fn(() => true)
    await receiveAccountDialogRecovery(prepared.id, accept, activeTab.windowId)
    expect(accept).toHaveBeenCalledWith({
      ...original,
      draft: { ...original.draft, notes: "Latest notes", userId: "99" },
    })
    expect(JSON.stringify(accept.mock.calls)).not.toContain(
      "private-dashboard-auth",
    )
  })

  it("leaves the draft intact when another window or an unfinished form cannot accept it", async () => {
    const original = recoveryState()
    const prepared = await prepareAccountDialogRecovery(original)
    await openAccountDialogRecovery(prepared)
    const wrongWindow = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(prepared.id, wrongWindow, 99),
    ).resolves.toBe(false)
    expect(wrongWindow).not.toHaveBeenCalled()
    await expect(
      receiveAccountDialogRecovery(prepared.id, () => false, 7),
    ).resolves.toBe(false)
    const accept = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(prepared.id, accept, 7),
    ).resolves.toBe(true)
    expect(accept).toHaveBeenCalledWith(original)
  })

  it("does not reopen a stale draft after its recovery window expires", async () => {
    const now = Date.now()
    const clock = vi.spyOn(Date, "now").mockReturnValue(now)
    const prepared = await prepareAccountDialogRecovery(recoveryState())
    await openAccountDialogRecovery(prepared)
    clock.mockReturnValue(now + 16 * 60 * 1000)
    const accept = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(prepared.id, accept, activeTab.windowId),
    ).resolves.toBe(false)
    expect(accept).not.toHaveBeenCalled()
    await expect(
      getPendingAccountDialogRecovery(activeTab.windowId),
    ).resolves.toBeNull()
  })

  it("keeps navigation closed when the form cannot be staged in session storage", async () => {
    vi.mocked(setSessionStorageValues).mockResolvedValueOnce(false)
    await expect(prepareAccountDialogRecovery(recoveryState())).rejects.toThrow(
      "session storage unavailable",
    )
    expect(openSidePanel).not.toHaveBeenCalled()
    expect(createTab).not.toHaveBeenCalled()
  })

  it("does not stage a draft without a browser window to receive it", async () => {
    vi.mocked(getActiveTab).mockResolvedValueOnce(null)

    await expect(prepareAccountDialogRecovery(recoveryState())).rejects.toThrow(
      "Recovery window unavailable",
    )

    expect(sessionValues.size).toBe(0)
    expect(openSidePanel).not.toHaveBeenCalled()
    expect(createTab).not.toHaveBeenCalled()
  })

  it("keeps a staged draft retryable when the pending handoff cannot be written", async () => {
    const original = recoveryState()
    const prepared = await prepareAccountDialogRecovery(original)
    vi.mocked(setSessionStorageValues).mockResolvedValueOnce(false)

    await expect(openAccountDialogRecovery(prepared)).rejects.toThrow(
      "Account recovery handoff unavailable",
    )

    await expect(openAccountDialogRecovery(prepared)).resolves.toBe("sidepanel")
    const accept = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(prepared.id, accept, activeTab.windowId),
    ).resolves.toBe(true)
    expect(accept).toHaveBeenCalledWith(original)
  })

  it("retains the draft if the fallback page cannot be created", async () => {
    supportsSidePanel.mockReturnValue(false)
    createTab.mockResolvedValueOnce(undefined)
    const original = recoveryState()
    const prepared = await prepareAccountDialogRecovery(original)

    await expect(openAccountDialogRecovery(prepared)).rejects.toThrow(
      "Account recovery tab unavailable",
    )

    await expect(openAccountDialogRecovery(prepared)).resolves.toBe("tab")
    const accept = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(prepared.id, accept),
    ).resolves.toBe(true)
    expect(accept).toHaveBeenCalledWith(original)
  })

  it("drops a failed token action when the same draft is opened generically", async () => {
    supportsSidePanel.mockReturnValue(false)
    createTab.mockResolvedValueOnce(undefined)
    const original = recoveryState()
    const prepared = await prepareAccountDialogRecovery(original)
    await expect(
      openAccountDialogRecovery(prepared, {
        recoveryAction: "new-api-token-create",
      }),
    ).rejects.toThrow("Account recovery tab unavailable")
    await expect(openAccountDialogRecovery(prepared)).resolves.toBe("tab")
    const accept = vi.fn(() => true)
    await receiveAccountDialogRecovery(prepared.id, accept)
    expect(accept).toHaveBeenCalledExactlyOnceWith(original)
  })

  it("restores the edited account identity and the user's check-in selection", async () => {
    const original: AccountDialogRecoveryState = {
      ...recoveryState(),
      accountId: "existing-account",
      checkInSelectionChanged: true,
      checkInDiscoveryBaseSelection: { mode: "automatic" },
    }
    const prepared = await prepareAccountDialogRecovery(original)
    const accept = vi.fn(() => true)

    await expect(
      receiveAccountDialogRecovery(prepared.id, accept),
    ).resolves.toBe(true)

    expect(accept).toHaveBeenCalledWith(original)
  })

  it.each<{
    name: string
    state?: Record<string, unknown>
    draft?: Record<string, unknown>
  }>([
    { name: "invalid site URL", state: { url: "javascript:alert(1)" } },
    { name: "unregistered site type", draft: { siteType: "unregistered" } },
    { name: "managed-only site type", draft: { siteType: SITE_TYPES.OCTOPUS } },
    { name: "empty account reference", state: { accountId: " " } },
    {
      name: "invalid discovery selection",
      state: { checkInDiscoveryBaseSelection: "invalid" },
    },
    { name: "invalid check-in settings", draft: { checkIn: null } },
    { name: "non-string tag IDs", draft: { tagIds: [42] } },
    {
      name: "non-finite token expiration",
      draft: { sub2apiTokenExpiresAt: Infinity },
    },
    { name: "incorrect text field type", draft: { notes: null } },
  ])(
    "rejects and removes a stored draft with $name",
    async ({ state, draft }) => {
      const original = recoveryState()
      const prepared = await prepareAccountDialogRecovery(original)
      const key = `${ACCOUNT_DIALOG_RECOVERY_STORAGE_KEYS.DRAFT_PREFIX}${prepared.id}`
      const envelope = sessionValues.get(key) as Record<string, unknown>
      sessionValues.set(key, {
        ...envelope,
        state: {
          ...original,
          ...state,
          draft: { ...original.draft, ...draft },
        },
      })
      const accept = vi.fn(() => true)

      await expect(
        receiveAccountDialogRecovery(prepared.id, accept),
      ).resolves.toBe(false)

      expect(accept).not.toHaveBeenCalled()
      expect(sessionValues.has(key)).toBe(false)
    },
  )

  it("discards only the abandoned form while leaving another recovery available", async () => {
    const abandoned = await prepareAccountDialogRecovery(recoveryState())
    const retained = await prepareAccountDialogRecovery(recoveryState())

    await discardAccountDialogRecovery(abandoned.id)

    const accept = vi.fn(() => true)
    await expect(
      receiveAccountDialogRecovery(abandoned.id, accept),
    ).resolves.toBe(false)
    expect(accept).not.toHaveBeenCalled()
    await expect(
      receiveAccountDialogRecovery(retained.id, accept),
    ).resolves.toBe(true)
    expect(accept).toHaveBeenCalledTimes(1)
  })
})
