import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import DevBridgeSettings from "~/features/BasicSettings/components/tabs/General/DevBridgeSettings"

const { sendRuntimeMessageMock, requestPermissionsMock, isUnlockedMock } =
  vi.hoisted(() => ({
    sendRuntimeMessageMock: vi.fn(),
    requestPermissionsMock: vi.fn(),
    isUnlockedMock: vi.fn(),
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

describe("DevBridgeSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isUnlockedMock.mockReturnValue(true)
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 Chrome/130.0" })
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

    fireEvent.click(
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

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.connectionFailed",
    )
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
})
