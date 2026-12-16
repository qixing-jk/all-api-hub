import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import DevBridgeSettings from "~/features/BasicSettings/components/tabs/General/DevBridgeSettings"
import enSettings from "~/locales/en/settings.json"
import zhCnSettings from "~/locales/zh-CN/settings.json"
import {
  BRIDGE_ERROR,
  DEV_BRIDGE_ACCESS_KEY,
  DEV_BRIDGE_GRANT_KEY,
  DEV_BRIDGE_SESSION_KEY,
  GRANT_END_REASON,
  GRANT_KIND,
} from "~/services/devBridge/contracts"
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "~~/tests/test-utils/render"

const {
  onStorageChangedMock,
  sendRuntimeMessageMock,
  requestPermissionsMock,
  isUnlockedMock,
  clipboardWriteMock,
} = vi.hoisted(() => ({
  onStorageChangedMock: vi.fn(
    (_callback: (changes: Record<string, unknown>, area: string) => void) =>
      () => {},
  ),
  sendRuntimeMessageMock: vi.fn(),
  requestPermissionsMock: vi.fn(),
  isUnlockedMock: vi.fn(),
  clipboardWriteMock: vi.fn(),
}))

vi.mock("~/utils/browser/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/browser/storage")>()),
  onStorageChanged: onStorageChangedMock,
}))

vi.mock("~/utils/browser/runtimeMessages", () => ({
  sendRuntimeMessage: sendRuntimeMessageMock,
}))

vi.mock("~/utils/browser/permissions", () => ({
  requestPermissionsDetailed: requestPermissionsMock,
}))

vi.mock("~/utils/core/devMode", () => ({
  useDevUnlocked: isUnlockedMock,
}))

vi.mock("~/utils/browser/runtime", () => ({
  getRuntimeId: () => "dev-extension-id",
}))

function setBrowserEnvironment(userAgent: string) {
  Object.defineProperty(window.navigator, "userAgent", {
    configurable: true,
    value: userAgent,
  })
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: { writeText: clipboardWriteMock },
  })
}

function renderSettings() {
  return render(<DevBridgeSettings />, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })
}

describe("DevBridgeSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sendRuntimeMessageMock.mockReset()
    requestPermissionsMock.mockReset()
    clipboardWriteMock.mockReset()
    isUnlockedMock.mockReset()
    isUnlockedMock.mockReturnValue(true)
    setBrowserEnvironment("Mozilla/5.0 Chrome/130.0")
    clipboardWriteMock.mockResolvedValue(undefined)
    requestPermissionsMock.mockResolvedValue({ success: true })
    sendRuntimeMessageMock.mockResolvedValue({
      success: true,
      state: {
        enabled: false,
        scopes: [],
        redaction: "redacted",
        generation: 0,
      },
    })
  })

  it("refreshes after a password change in another tab and listens to both grant stores", async () => {
    const state = {
      enabled: true,
      scopes: ["runtime"],
      redaction: "redacted",
      generation: 1,
    }
    const initial = { state, success: true, hasAccessPassword: false }
    sendRuntimeMessageMock.mockResolvedValue(initial)
    renderSettings()
    await screen.findByText("settings:devBridge.sessionOnly")
    const notify = onStorageChangedMock.mock.calls.at(-1)![0]
    const change = async (key: string, area: string) =>
      act(async () => notify({ [key]: { newValue: true } }, area))
    await change("other", "local")
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
    sendRuntimeMessageMock.mockResolvedValueOnce({
      ...initial,
      hasAccessPassword: true,
    })
    await change(DEV_BRIDGE_ACCESS_KEY, "local")
    expect(
      screen.getByRole("combobox", { name: "settings:devBridge.rawAccount" }),
    ).toBeInTheDocument()
    sendRuntimeMessageMock.mockResolvedValueOnce({
      ...initial,
      state: { ...state, persistent: { expiresAt: Date.now() + 60000 } },
      accounts: [{ ref: 1, accountId: "a", siteType: "test" }],
      rawAccess: { accountId: "a", expiresAt: null },
      hasAccessPassword: true,
    })
    await change(DEV_BRIDGE_GRANT_KEY, "local")
    expect(
      screen.getByText("settings:devBridge.finiteActive"),
    ).toBeInTheDocument()
    expect(screen.getByText("1. test")).toBeInTheDocument()
    sendRuntimeMessageMock.mockResolvedValueOnce({ success: false })
    await change(DEV_BRIDGE_SESSION_KEY, "session")
    expect(screen.getByText("1. test")).toBeInTheDocument()
    await change(DEV_BRIDGE_SESSION_KEY, "session")
    expect(screen.queryByText("1. test")).not.toBeInTheDocument()
  })

  it("keeps active domains visible and allows retry after a temporary identity read failure", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: ["runtime"],
          generation: 1,
          redaction: "redacted",
        },
        hasAccessPassword: true,
      })
      .mockResolvedValueOnce({
        success: false,
        error: "GRANT_IDENTITY_UNAVAILABLE",
      })
    renderSettings()
    const apply = await screen.findByRole("button", {
      name: "settings:devBridge.applyDuration",
    })
    fireEvent.click(apply)
    expect(
      await screen.findByText("settings:messages.runtimeRequestFailed"),
    ).toBeInTheDocument()
    expect(apply).toBeEnabled()
    expect(
      screen.queryByRole("button", { name: "settings:devBridge.retry" }),
    ).not.toBeInTheDocument()
  })

  it("shows invalidation instead of host failure when a domain change is rejected", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: ["runtime"],
          generation: 1,
          redaction: "redacted",
        },
        hasAccessPassword: true,
      })
      .mockResolvedValueOnce({
        success: false,
        error: BRIDGE_ERROR.ConsentChanged,
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 2,
          grantEndReason: GRANT_END_REASON.Invalidated,
        },
      })
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.applyDuration",
      }),
    )
    expect(
      await screen.findByText("settings:devBridge.grantInvalidated"),
    ).toBeInTheDocument()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("does not grant an account from a list missing its selection identity", async () => {
    const user = userEvent.setup()
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: [],
          redaction: "redacted",
          generation: 1,
        },
        hasAccessPassword: true,
      })
      .mockResolvedValueOnce({
        success: true,
        accounts: [{ ref: 1, accountId: "a", siteType: "test" }],
        selectionIdentity: null,
      })
    renderSettings()
    await user.click(
      await screen.findByRole("combobox", {
        name: "settings:devBridge.rawAccount",
      }),
    )
    await user.click(await screen.findByRole("option", { name: "1. test" }))
    const grant = screen.getByRole("button", {
      name: "settings:devBridge.unlockRaw",
    })
    expect(grant).toBeDisabled()
    await user.click(grant)
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(2)
  })

  it("keeps raw access disabled when options cannot be loaded", async () => {
    const user = userEvent.setup()
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: [],
          redaction: "redacted",
          generation: 1,
        },
        hasAccessPassword: true,
      })
      .mockResolvedValueOnce({ success: false })
    renderSettings()
    await user.click(
      await screen.findByRole("combobox", {
        name: "settings:devBridge.rawAccount",
      }),
    )
    await user.keyboard("{Escape}")
    expect(
      screen.getByRole("button", { name: "settings:devBridge.unlockRaw" }),
    ).toBeDisabled()
    expect(screen.getByRole("alert")).toBeInTheDocument()
  })

  it("shows the Native Messaging and host registration prerequisites before enabling", async () => {
    renderSettings()

    expect(
      await screen.findByText("settings:devBridge.prerequisites"),
    ).toBeInTheDocument()
  })

  it("shows feedback while the browser permission prompt is pending", async () => {
    requestPermissionsMock.mockReturnValue(new Promise(() => {}))

    renderSettings()
    const bridgeSwitch = await screen.findByRole("switch")
    fireEvent.click(bridgeSwitch)

    expect(requestPermissionsMock).toHaveBeenCalledWith({
      permissions: ["nativeMessaging"],
    })
    const pendingMessage = await screen.findByText(
      "settings:devBridge.permissionRequired",
    )
    expect(pendingMessage.closest('[role="status"]')).toBeInTheDocument()
    expect(bridgeSwitch).toBeDisabled()
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
  })

  it("shows feedback when the browser denies Native Messaging permission", async () => {
    requestPermissionsMock.mockResolvedValue({ success: false })

    renderSettings()
    fireEvent.click(await screen.findByRole("switch"))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.permissionRequired",
    )
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    [
      BRIDGE_ERROR.HostStartTimeout,
      "settings:devBridge.hostStartTimeout",
      true,
    ],
    [BRIDGE_ERROR.DevModeLocked, "settings:devBridge.devModeRequired", false],
  ])(
    "shows recovery appropriate to %s from the host",
    async (error, message, retryAvailable) => {
      sendRuntimeMessageMock
        .mockResolvedValueOnce({
          success: true,
          state: {
            enabled: false,
            scopes: [],
            redaction: "redacted",
            generation: 0,
          },
        })
        .mockResolvedValueOnce({ success: false, error })

      renderSettings()
      const user = userEvent.setup()
      await user.click(await screen.findByRole("switch"))

      expect(await screen.findByRole("alert")).toHaveTextContent(message)
      if (retryAvailable) {
        expect(
          screen.getByRole("button", { name: "settings:devBridge.retry" }),
        ).toBeInTheDocument()
      } else {
        expect(
          screen.queryByRole("button", { name: "settings:devBridge.retry" }),
        ).not.toBeInTheDocument()
      }
    },
  )

  it("shows the host registration command and retries connection", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 0,
        },
      })
      .mockResolvedValueOnce({
        success: false,
        error: BRIDGE_ERROR.HostNotFound,
      })
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: [],
          redaction: "redacted",
          generation: 1,
        },
        hostConnected: true,
        installationId: "install-id",
        directory: "C:/bridge/install-id/live",
      })

    renderSettings()
    fireEvent.click(await screen.findByRole("switch"))

    expect(
      await screen.findByText(/pnpm dev:bridge:register/),
    ).toHaveTextContent("--browser chrome --extension-id dev-extension-id")
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.copyCommand" }),
    )
    expect(clipboardWriteMock).toHaveBeenCalledWith(
      expect.stringContaining(
        "--browser chrome --extension-id dev-extension-id",
      ),
    )
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.retry" }),
    )

    await waitFor(() => {
      expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
        action: "devBridge",
        operation: "enable",
        enabled: true,
      })
    })
  })

  it("shows the real snapshot directory while the host is connected", async () => {
    sendRuntimeMessageMock.mockResolvedValue({
      success: true,
      state: {
        enabled: true,
        scopes: ["accounts"],
        redaction: "redacted",
        generation: 1,
      },
      hostConnected: true,
      installationId: "install-id",
      directory: "C:/bridge/install-id/live",
    })

    renderSettings()

    expect(
      await screen.findByText("C:/bridge/install-id/live"),
    ).toBeInTheDocument()
  })

  it("loads raw-access account choices through the shared Select control", async () => {
    sendRuntimeMessageMock.mockResolvedValue({
      success: true,
      state: {
        enabled: true,
        scopes: ["accounts"],
        redaction: "redacted",
        generation: 1,
      },
      hasAccessPassword: true,
    })

    renderSettings()
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole("combobox", {
        name: "settings:devBridge.rawAccount",
      }),
    )

    await waitFor(() => {
      expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
        action: "devBridge",
        operation: "rawAccounts",
        explicit: true,
      })
    })
  })

  it("keeps the connected host and snapshot directory after changing a domain", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: ["accounts"],
          redaction: "redacted",
          generation: 1,
        },
        hostConnected: true,
        directory: "C:/bridge/install-id/live",
      })
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: [],
          redaction: "redacted",
          generation: 2,
        },
      })

    renderSettings()
    await waitFor(() => expect(screen.getAllByRole("switch")).toHaveLength(6))
    fireEvent.click(screen.getAllByRole("switch")[1]!)

    expect(
      await screen.findByText("settings:devBridge.connectedNoDomains"),
    ).toBeInTheDocument()
    expect(screen.getByText("C:/bridge/install-id/live")).toBeInTheDocument()
  })

  it("shows a single status icon without breaking the host message into a new line", async () => {
    sendRuntimeMessageMock.mockResolvedValue({
      success: true,
      state: {
        enabled: true,
        scopes: ["accounts"],
        redaction: "redacted",
        generation: 1,
      },
      hostConnected: true,
      directory: "C:/bridge/install-id/live",
    })

    renderSettings()

    const status = await screen.findByText("settings:devBridge.connected")
    expect(
      status.closest('[data-slot="inline-message"]')?.querySelectorAll("svg"),
    ).toHaveLength(1)
  })

  it("keeps the raw grant visible when revocation fails", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: ["accounts"],
          redaction: "redacted",
          generation: 1,
        },
        hasAccessPassword: true,
        rawAccess: { accountId: "account-1", expiresAt: Date.now() + 60_000 },
      })
      .mockResolvedValueOnce({ success: false, error: "SESSION_REMOVE_FAILED" })

    renderSettings()
    const revokeButton = await screen.findByRole("button", {
      name: "settings:devBridge.revokeRaw",
    })
    fireEvent.click(revokeButton)

    expect(
      await screen.findByText("settings:devBridge.connectionFailed"),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "settings:devBridge.revokeRaw" }),
    ).toBeInTheDocument()
    expect(
      screen
        .getAllByRole("status")
        .some((status) =>
          status.textContent?.includes("settings:devBridge.rawAccessActive"),
        ),
    ).toBe(true)
  })

  it("resets the active bridge before clearing its stored password", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: [],
          redaction: "redacted",
          generation: 1,
        },
        hasAccessPassword: true,
      })
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 2,
        },
      })
      .mockResolvedValueOnce({ success: true, hasAccessPassword: false })

    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", { name: "common:actions.reset" }),
    )
    const confirmButtons = await screen.findAllByRole("button", {
      name: "common:actions.reset",
    })
    fireEvent.click(confirmButtons.at(-1)!)

    await waitFor(() => {
      expect(sendRuntimeMessageMock).toHaveBeenNthCalledWith(2, {
        action: "devBridge",
        operation: "enable",
        enabled: false,
      })
      expect(sendRuntimeMessageMock).toHaveBeenNthCalledWith(3, {
        action: "devBridge",
        operation: "clearAccessPassword",
      })
    })
  })

  it("does not clear the stored password when bridge reset fails", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: [],
          redaction: "redacted",
          generation: 1,
        },
        hasAccessPassword: true,
      })
      .mockResolvedValueOnce({
        success: false,
        error: BRIDGE_ERROR.HostDisconnected,
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 2,
        },
      })

    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", { name: "common:actions.reset" }),
    )
    const confirmButtons = await screen.findAllByRole("button", {
      name: "common:actions.reset",
    })
    fireEvent.click(confirmButtons.at(-1)!)

    await waitFor(() => {
      expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(2)
    })
    expect(sendRuntimeMessageMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ operation: "clearAccessPassword" }),
    )
  })

  it("reconciles failed scope changes with the closed host state and shows recovery beside the controls", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: ["accounts"],
          redaction: "redacted",
          generation: 1,
        },
        hostConnected: true,
        directory: "C:/bridge/install-id/live",
      })
      .mockResolvedValueOnce({
        success: false,
        error: BRIDGE_ERROR.HostNotFound,
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 2,
        },
        hostConnected: false,
      })

    renderSettings()
    await waitFor(() => expect(screen.getAllByRole("switch")).toHaveLength(6))
    const switches = screen.getAllByRole("switch")
    fireEvent.click(switches[1]!)

    expect(
      await screen.findByText("settings:devBridge.hostMissing"),
    ).toBeInTheDocument()
    expect(
      await screen.findByText(/pnpm dev:bridge:register/),
    ).toHaveTextContent("--extension-id dev-extension-id")
    await waitFor(() => {
      expect(screen.getAllByRole("switch")).toHaveLength(1)
      expect(screen.getAllByRole("switch")[0]).toHaveAttribute(
        "aria-checked",
        "false",
      )
    })
    expect(
      screen.queryByText("C:/bridge/install-id/live"),
    ).not.toBeInTheDocument()
    expect(
      screen
        .getByRole("alert")
        .compareDocumentPosition(
          screen.getByText("settings:devBridge.prerequisites"),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it("reports an unavailable browser when Native Messaging is unsupported", async () => {
    setBrowserEnvironment("Unsupported browser")

    renderSettings()
    await userEvent.setup().click(await screen.findByRole("switch"))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.nativeUnavailable",
    )
    expect(requestPermissionsMock).not.toHaveBeenCalled()
  })

  it.each([
    ["Mozilla/5.0 Firefox/130.0", "firefox"],
    ["Mozilla/5.0 Edg/130.0", "edge"],
  ])(
    "uses the %s browser in the host registration command",
    async (userAgent, browser) => {
      setBrowserEnvironment(userAgent)
      sendRuntimeMessageMock
        .mockResolvedValueOnce({
          success: true,
          state: {
            enabled: false,
            scopes: [],
            redaction: "redacted",
            generation: 0,
          },
        })
        .mockResolvedValueOnce({
          success: false,
          error: BRIDGE_ERROR.HostNotFound,
        })

      renderSettings()
      await userEvent.setup().click(await screen.findByRole("switch"))

      expect(
        await screen.findByText(/pnpm dev:bridge:register/),
      ).toHaveTextContent(
        `--browser ${browser} --extension-id dev-extension-id`,
      )
    },
  )

  it("maps browser permission API exceptions to the Native Messaging error", async () => {
    requestPermissionsMock.mockResolvedValue({
      success: false,
      failureReason: "api_exception",
    })

    renderSettings()
    await userEvent.setup().click(await screen.findByRole("switch"))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.nativeUnavailable",
    )
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
  })

  it("recovers connected state after a runtime request rejects", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 0,
        },
      })
      .mockRejectedValueOnce(new Error("runtime unavailable"))
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: ["accounts"],
          redaction: "redacted",
          generation: 1,
        },
        hostConnected: true,
        directory: "C:/bridge/install-id/live",
      })

    renderSettings()
    await userEvent.setup().click(await screen.findByRole("switch"))

    expect(
      await screen.findByText("settings:devBridge.connectionFailed"),
    ).toBeInTheDocument()
    expect(
      await screen.findByText("C:/bridge/install-id/live"),
    ).toBeInTheDocument()
    expect(
      await screen.findByText("settings:devBridge.connected"),
    ).toBeInTheDocument()
  })

  it("sets and clears an access password after a successful update", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: [],
          redaction: "redacted",
          generation: 1,
        },
      })
      .mockResolvedValueOnce({ success: true, hasAccessPassword: true })

    renderSettings()
    const user = userEvent.setup()
    const password = await screen.findByLabelText(
      "settings:devBridge.accessPassword",
    )
    await user.type(password, "correct horse battery staple")
    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.setPassword" }),
    )

    expect(
      await screen.findByText("settings:devBridge.passwordThreatModel"),
    ).toBeInTheDocument()
    expect(password).toHaveValue("")
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
      action: "devBridge",
      operation: "setAccessPassword",
      password: "correct horse battery staple",
    })
  })

  it("retains the password when the host rejects the password update", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: [],
          redaction: "redacted",
          generation: 1,
        },
        hasAccessPassword: false,
      })
      .mockResolvedValueOnce({
        success: false,
        error: BRIDGE_ERROR.AccessPasswordLength,
      })

    renderSettings()
    const user = userEvent.setup()
    const password = await screen.findByLabelText(
      "settings:devBridge.accessPassword",
    )
    await user.type(password, "a sufficiently long password")
    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.setPassword" }),
    )

    expect(
      (await screen.findByText("settings:devBridge.passwordLength")).closest(
        '[role="alert"]',
      ),
    ).toBeInTheDocument()
    expect(password).toHaveValue("a sufficiently long password")
  })

  it.each(Object.values(GRANT_END_REASON))(
    "explains why the bridge closed when access is %s",
    async (reason) => {
      sendRuntimeMessageMock.mockResolvedValueOnce({
        success: true,
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 2,
          grantEndReason: reason,
        },
      })
      renderSettings()
      expect(await screen.findByRole("status")).toHaveTextContent(
        reason === GRANT_END_REASON.Expired
          ? "settings:devBridge.grantExpired"
          : "settings:devBridge.grantInvalidated",
      )
    },
  )

  it.each(Object.values(GRANT_KIND))(
    "identifies expired %s without claiming the bridge closed",
    async (expiredAccess) => {
      const rawEnabled = expiredAccess === GRANT_KIND.Domains
      sendRuntimeMessageMock.mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: rawEnabled ? [] : ["runtime"],
          rawEnabled,
          expiredAccess,
          redaction: "redacted",
          generation: 2,
        },
        hasAccessPassword: true,
        hostConnected: true,
        rawAccess: rawEnabled
          ? { allAccounts: true, expiresAt: null, session: false }
          : undefined,
      })
      renderSettings()
      expect(
        (
          await screen.findByText(
            "settings:devBridge." + expiredAccess + "Expired",
          )
        ).closest('[role="status"]'),
      ).toBeInTheDocument()
      expect(
        screen.queryByText("settings:devBridge.grantExpired"),
      ).not.toBeInTheDocument()
      expect(
        screen.getByText(
          rawEnabled
            ? "settings:devBridge.connectedRaw"
            : "settings:devBridge.connected",
        ),
      ).toBeInTheDocument()
    },
  )

  it("explains session raw revocation on password change without hiding session domains", async () => {
    const state = {
      enabled: true,
      scopes: ["runtime"],
      redaction: "redacted",
      generation: 1,
    }
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: { ...state, rawEnabled: true },
        hasAccessPassword: true,
        rawAccess: { allAccounts: true, expiresAt: null, session: true },
      })
      .mockResolvedValueOnce({
        success: true,
        state,
        hasAccessPassword: true,
      })
    renderSettings()
    fireEvent.change(
      await screen.findByLabelText("settings:devBridge.accessPassword"),
      { target: { value: "changed-synthetic-password" } },
    )
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.changePassword" }),
    )
    expect(
      await screen.findByText("settings:devBridge.passwordChangedRawRevoked"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("settings:devBridge.passwordChanged"),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("switch", { name: "settings:devBridge.scopes.runtime" }),
    ).toBeChecked()
    expect(
      screen.queryByRole("button", { name: "settings:devBridge.revokeRaw" }),
    ).not.toBeInTheDocument()
  })

  it("confirms a password change and clears the domain status", async () => {
    const state = {
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 1,
    }
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: { ...state, persistent: { expiresAt: null } },
        hasAccessPassword: true,
      })
      .mockResolvedValueOnce({
        success: true,
        state: { ...state, enabled: false, scopes: [] },
        hasAccessPassword: true,
      })
    renderSettings()
    expect(
      await screen.findByText("settings:devBridge.permanentActive"),
    ).toBeInTheDocument()
    fireEvent.change(
      screen.getByLabelText("settings:devBridge.accessPassword"),
      { target: { value: "changed-synthetic-password" } },
    )
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.changePassword" }),
    )
    expect(
      await screen.findByText("settings:devBridge.passwordChanged"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("settings:devBridge.permanentActive"),
    ).not.toBeInTheDocument()
  })

  it("confirms clearing all snapshot domains while raw access stays active", async () => {
    const state = {
      enabled: true,
      scopes: ["runtime"],
      rawEnabled: true,
      redaction: "redacted",
      generation: 1,
    }
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state,
        hasAccessPassword: true,
        rawAccess: { allAccounts: true, expiresAt: null, session: true },
      })
      .mockResolvedValueOnce({
        success: true,
        state: { ...state, scopes: [] },
      })
    renderSettings()
    fireEvent.click(
      await screen.findByRole("switch", {
        name: "settings:devBridge.scopes.runtime",
      }),
    )
    expect(
      await screen.findByText("settings:devBridge.domainsRevoked"),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "settings:devBridge.revokeRaw" }),
    ).toBeEnabled()
  })

  it("applies a duration only to selected domains and leaves raw duration at five minutes", async () => {
    const state = {
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 1,
    }
    sendRuntimeMessageMock
      .mockResolvedValueOnce({ success: true, state, hasAccessPassword: true })
      .mockResolvedValueOnce({
        success: true,
        state: { ...state, persistent: { expiresAt: null } },
      })
      .mockResolvedValueOnce({
        success: true,
        state: { ...state, enabled: false, scopes: [] },
      })
    const user = userEvent.setup()
    renderSettings()
    const duration = await screen.findByRole("combobox", {
      name: "settings:devBridge.duration",
    })
    expect(duration).toHaveTextContent("settings:devBridge.session")
    expect(
      screen.getByRole("combobox", { name: "settings:devBridge.rawDuration" }),
    ).toHaveTextContent("settings:devBridge.fiveMinutes")
    await user.click(duration)
    await user.click(
      await screen.findByRole("option", {
        name: "settings:devBridge.permanent",
      }),
    )
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.applyDuration" }),
    )
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
      action: "devBridge",
      operation: "grantDomains",
      scopes: ["accounts"],
      duration: "permanent",
    })
    expect(
      await screen.findByText("settings:devBridge.permanentActive"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("settings:devBridge.sessionOnly"),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "settings:devBridge.unlockRaw" }),
    ).toBeDisabled()
    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.revoke" }),
    )
    expect(
      await screen.findByText("settings:devBridge.revoked"),
    ).toBeInTheDocument()
  })

  it("selects all domains without raw access, then explicitly grants all accounts for this session", async () => {
    const state = {
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    }
    sendRuntimeMessageMock
      .mockResolvedValueOnce({ success: true, state, hasAccessPassword: true })
      .mockResolvedValueOnce({
        success: true,
        state: {
          ...state,
          scopes: [
            "accounts",
            "runtime",
            "preferences",
            "configs",
            "diagnostics",
          ],
        },
      })
      .mockResolvedValueOnce({
        success: true,
        accounts: [],
        selectionIdentity: "current",
      })
      .mockResolvedValueOnce({
        success: true,
        rawAccess: { allAccounts: true, expiresAt: null, session: true },
      })
    const user = userEvent.setup()
    renderSettings()
    const domainDuration = await screen.findByRole("combobox", {
      name: "settings:devBridge.duration",
    })
    expect(domainDuration).toBeDisabled()
    expect(
      screen.getByRole("button", { name: "settings:devBridge.applyDuration" }),
    ).toBeDisabled()
    expect(
      screen.getByRole("combobox", { name: "settings:devBridge.rawDuration" }),
    ).toBeEnabled()
    await user.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.allDomains",
      }),
    )
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
      action: "devBridge",
      operation: "scope",
      all: true,
      allowed: true,
    })
    expect(domainDuration).toBeEnabled()
    await user.click(
      screen.getByRole("combobox", { name: "settings:devBridge.rawAccount" }),
    )
    await user.click(
      await screen.findByRole("option", {
        name: "settings:devBridge.allAccounts",
      }),
    )
    await user.click(
      screen.getByRole("combobox", { name: "settings:devBridge.rawDuration" }),
    )
    expect(screen.getAllByRole("option")).toHaveLength(5)
    await user.click(
      screen.getByRole("option", { name: "settings:devBridge.session" }),
    )
    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.unlockRaw" }),
    )
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
      action: "devBridge",
      operation: "unlockRaw",
      selectionIdentity: "current",
      allAccounts: true,
      duration: "session",
    })
    expect(
      await screen.findByText("settings:devBridge.allAccounts"),
    ).toBeInTheDocument()
  })

  it("asks for reselection without blaming the account when only the password changed", () => {
    expect(zhCnSettings.devBridge.rawSelectionChanged).toBe(
      "授权条件已变化，请重新选择。",
    )
    expect(enSettings.devBridge.rawSelectionChanged).toBe(
      "Authorization conditions changed. Please choose again.",
    )
  })

  it("requires a new selection after an account is replaced at the same local ID", async () => {
    const state = {
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    }
    const options = (id: string) => ({
      success: true,
      selectionIdentity: id,
      accounts: [
        {
          ref: 1,
          accountId: "same",
          siteType: "New API",
          origin: "https://" + id + ".test",
        },
      ],
    })
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state,
        hasAccessPassword: true,
        hostConnected: true,
      })
      .mockResolvedValueOnce(options("original"))
      .mockResolvedValueOnce({
        success: false,
        error: BRIDGE_ERROR.RawSelectionChanged,
        state,
      })
      .mockResolvedValueOnce(options("replacement"))
      .mockResolvedValueOnce(options("replacement"))
      .mockResolvedValueOnce({
        success: true,
        rawAccess: { accountId: "same", expiresAt: null, session: false },
      })
    const user = userEvent.setup()
    renderSettings()
    const selector = await screen.findByRole("combobox", {
      name: "settings:devBridge.rawAccount",
    })
    const unlock = screen.getByRole("button", {
      name: "settings:devBridge.unlockRaw",
    })
    await user.click(selector)
    await user.click(
      await screen.findByRole("option", { name: /original.test/ }),
    )
    await user.click(
      screen.getByRole("combobox", { name: "settings:devBridge.rawDuration" }),
    )
    await user.click(
      screen.getByRole("option", { name: "settings:devBridge.permanent" }),
    )
    await user.click(unlock)
    expect(sendRuntimeMessageMock).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        operation: "unlockRaw",
        accountId: "same",
        duration: "permanent",
        selectionIdentity: "original",
      }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.rawSelectionChanged",
    )
    expect(
      screen.queryByText("settings:devBridge.retry"),
    ).not.toBeInTheDocument()
    expect(sendRuntimeMessageMock).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({ operation: "rawAccounts" }),
    )
    expect(unlock).toBeDisabled()
    expect(selector).toHaveTextContent("settings:devBridge.chooseAccount")
    await user.click(selector)
    await user.click(
      await screen.findByRole("option", { name: /replacement.test/ }),
    )
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    await user.click(unlock)
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        operation: "unlockRaw",
        accountId: "same",
        duration: "permanent",
        selectionIdentity: "replacement",
      }),
    )
    expect(await screen.findByText(/replacement.test/)).toBeInTheDocument()
  })

  it("does not carry a selection across a menu refresh with identical account labels", async () => {
    const accounts = [{ ref: 1, accountId: "same", siteType: "New API" }]
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: [],
          redaction: "redacted",
          generation: 1,
        },
        hasAccessPassword: true,
      })
      .mockResolvedValueOnce({
        success: true,
        accounts,
        selectionIdentity: "original",
      })
      .mockResolvedValueOnce({
        success: true,
        accounts,
        selectionIdentity: "replacement",
      })
    const user = userEvent.setup()
    renderSettings()
    const selector = await screen.findByRole("combobox", {
      name: "settings:devBridge.rawAccount",
    })
    await user.click(selector)
    await user.click(await screen.findByRole("option", { name: /New API/ }))
    await user.click(selector)
    await user.keyboard("{Escape}")
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.rawSelectionChanged",
    )
    expect(
      screen.getByRole("button", { name: "settings:devBridge.unlockRaw" }),
    ).toBeDisabled()
  })

  it("lists account details, grants and revokes raw access, and changes redaction", async () => {
    const expiresAt = Date.now() + 60_000
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: ["accounts"],
          redaction: "redacted",
          generation: 1,
        },
        hasAccessPassword: true,
      })
      .mockResolvedValueOnce({
        success: true,
        selectionIdentity: "current",
        accounts: [
          {
            ref: 1,
            accountId: "account-1",
            siteType: "New API",
            origin: "https://api.example.test",
          },
          { ref: 2, accountId: "account-2" },
        ],
      })
      .mockResolvedValueOnce({
        success: true,
        rawAccess: { accountId: "account-1", expiresAt },
      })
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: ["accounts"],
          redaction: "masked",
          generation: 2,
        },
      })

    renderSettings()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole("combobox", {
        name: "settings:devBridge.rawAccount",
      }),
    )
    const accountOption = await screen.findByRole("option", {
      name: "1. New API · https://api.example.test",
    })
    expect(
      screen.getByRole("option", { name: "2. Account" }),
    ).toBeInTheDocument()
    await user.click(accountOption)
    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.unlockRaw" }),
    )

    expect(
      screen
        .getAllByRole("status")
        .some((status) =>
          status.textContent?.includes("settings:devBridge.rawAccessActive"),
        ),
    ).toBe(true)
    expect(screen.getByText(/New API/)).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.revokeRaw" }),
    )
    expect(
      await screen.findByText("settings:devBridge.rawRevoked"),
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(
        screen.queryByText("settings:devBridge.rawAccessActive"),
      ).not.toBeInTheDocument(),
    )

    await user.click(
      screen.getByRole("combobox", { name: "settings:devBridge.redaction" }),
    )
    await user.click(
      await screen.findByRole("option", { name: "settings:devBridge.masked" }),
    )
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
      action: "devBridge",
      operation: "redaction",
      redaction: "masked",
    })
  })

  it("reports successful and failed snapshot-path clipboard writes", async () => {
    sendRuntimeMessageMock.mockResolvedValue({
      success: true,
      state: {
        enabled: true,
        scopes: [],
        redaction: "redacted",
        generation: 1,
      },
      directory: "C:/bridge/install-id/live",
    })

    renderSettings()
    const copyPathButton = await screen.findByRole("button", {
      name: "settings:devBridge.copyPath",
    })
    fireEvent.click(copyPathButton)
    expect(clipboardWriteMock).toHaveBeenCalledWith("C:/bridge/install-id/live")
    expect(
      await screen.findByText("settings:devBridge.copied"),
    ).toBeInTheDocument()

    clipboardWriteMock.mockRejectedValueOnce(new Error("clipboard unavailable"))
    fireEvent.click(copyPathButton)
    await waitFor(() =>
      expect(
        screen.queryByText("settings:devBridge.copied"),
      ).not.toBeInTheDocument(),
    )
  })

  it("revokes the connected bridge and clears its snapshot path", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: ["accounts"],
          redaction: "redacted",
          generation: 1,
        },
        hostConnected: true,
        directory: "C:/bridge/install-id/live",
      })
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 2,
        },
        hostConnected: false,
      })

    renderSettings()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole("button", { name: "settings:devBridge.revoke" }),
    )

    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
      action: "devBridge",
      operation: "revoke",
    })
    expect(
      await screen.findByText("settings:devBridge.revoked"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("C:/bridge/install-id/live"),
    ).not.toBeInTheDocument()
  })
})
