import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import DevBridgeSettings from "~/features/BasicSettings/components/tabs/General/DevBridgeSettings"

const {
  sendRuntimeMessageMock,
  requestPermissionsMock,
  isUnlockedMock,
  clipboardWriteMock,
} = vi.hoisted(() => ({
  sendRuntimeMessageMock: vi.fn(),
  requestPermissionsMock: vi.fn(),
  isUnlockedMock: vi.fn(),
  clipboardWriteMock: vi.fn(),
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

  it("shows the Native Messaging and host registration prerequisites before enabling", async () => {
    render(<DevBridgeSettings />)

    expect(
      await screen.findByText("settings:devBridge.prerequisites"),
    ).toBeInTheDocument()
  })

  it("shows feedback while the browser permission prompt is pending", async () => {
    requestPermissionsMock.mockReturnValue(new Promise(() => {}))

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)
    fireEvent.click(await screen.findByRole("switch"))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.permissionRequired",
    )
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["HOST_START_TIMEOUT", "settings:devBridge.hostStartTimeout", true],
    ["DEV_MODE_LOCKED", "settings:devBridge.devModeRequired", false],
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

      render(<DevBridgeSettings />)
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
      .mockResolvedValueOnce({ success: false, error: "HOST_NOT_FOUND" })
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

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)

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

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)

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

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)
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
        error: "HOST_DISCONNECTED",
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 2,
        },
      })

    render(<DevBridgeSettings />)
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
        error: "HOST_NOT_FOUND",
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 2,
        },
        hostConnected: false,
      })

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)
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
        .mockResolvedValueOnce({ success: false, error: "HOST_NOT_FOUND" })

      render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)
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
        error: "ACCESS_PASSWORD_LENGTH",
      })

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)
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

    render(<DevBridgeSettings />)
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
