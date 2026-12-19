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
import { SiteHealthStatus } from "~/types"
import { AuthTypeEnum } from "~/types/auth"
import { PERMISSION_OPERATION_FAILURE_REASONS } from "~/utils/browser/permissions"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { createMatchMediaController } from "~~/tests/test-utils/matchMedia"
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

const {
  onStorageChangedMock,
  sendRuntimeMessageMock,
  requestPermissionsMock,
  containsMock,
  addedMock,
  removedMock,
  isUnlockedMock,
  clipboardWriteMock,
  runtimeIdMock,
} = vi.hoisted(() => ({
  onStorageChangedMock: vi.fn(
    (_callback: (changes: Record<string, unknown>, area: string) => void) =>
      () => {},
  ),
  sendRuntimeMessageMock: vi.fn(),
  requestPermissionsMock: vi.fn(),
  containsMock: vi.fn(),
  addedMock: vi.fn(),
  removedMock: vi.fn(),
  isUnlockedMock: vi.fn(),
  clipboardWriteMock: vi.fn(),
  runtimeIdMock: vi.fn(),
}))

vi.mock("~/utils/browser/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/browser/storage")>()),
  onStorageChanged: onStorageChangedMock,
}))

vi.mock("~/utils/browser/runtimeMessages", () => ({
  sendRuntimeMessage: sendRuntimeMessageMock,
}))

vi.mock("~/utils/browser/permissions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/browser/permissions")>()),
  requestPermissionsDetailed: requestPermissionsMock,
  containsPermissions: containsMock,
  onPermissionsAdded: addedMock,
  onPermissionsRemoved: removedMock,
}))

vi.mock("~/utils/core/devMode", () => ({
  useDevUnlocked: isUnlockedMock,
}))

vi.mock("~/utils/browser/runtime", () => ({
  getRuntimeId: runtimeIdMock,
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

/** The terminal check mark must describe the latest copy in this dialog. */
async function copyCommandThen(
  target: HTMLElement,
  expectedFeedback = "common:secret.copied",
) {
  const command = screen.getByRole("button", {
    name: "settings:devBridge.copyCommand",
  })
  fireEvent.click(command)
  await screen.findByText("common:secret.copied")
  expect(command.querySelector(".lucide-check")).toBeInTheDocument()
  fireEvent.click(target)
  expect(command.querySelector(".lucide-check")).not.toBeInTheDocument()
  await screen.findByText(expectedFeedback)
}

describe("DevBridgeSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sendRuntimeMessageMock.mockReset()
    requestPermissionsMock.mockReset()
    containsMock.mockResolvedValue(false)
    addedMock.mockReturnValue(vi.fn())
    removedMock.mockReturnValue(vi.fn())
    clipboardWriteMock.mockReset()
    isUnlockedMock.mockReset()
    runtimeIdMock.mockReturnValue("dev-extension-id")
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

  it("opens the generator only in the password dialog and discards a cancelled draft", async () => {
    sendRuntimeMessageMock.mockResolvedValue({
      success: true,
      state: {
        enabled: true,
        scopes: [],
        redaction: "redacted",
        generation: 1,
      },
    })
    renderSettings()
    const open = await screen.findByRole("button", {
      name: "settings:devBridge.setPassword",
    })
    expect(
      screen.queryByRole("button", { name: "common:secret.generate" }),
    ).toBeNull()
    fireEvent.click(open)
    expect(
      await screen.findByRole("dialog", {
        name: "settings:devBridge.accessPassword",
      }),
    ).toBeVisible()
    expect(
      screen.getByLabelText("settings:devBridge.accessPassword", {
        selector: "input",
      }),
    ).toHaveAccessibleDescription("settings:devBridge.passwordLength")
    fireEvent.click(
      screen.getByRole("button", { name: "common:secret.generate" }),
    )
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.cancel" }),
    )
    fireEvent.click(open)
    expect(
      screen.getByLabelText("settings:devBridge.accessPassword", {
        selector: "input",
      }),
    ).toHaveValue("")
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
  })

  async function openGroupedPasswordDraft() {
    sendRuntimeMessageMock.mockResolvedValueOnce({
      success: true,
      state: {
        enabled: true,
        scopes: [],
        redaction: "redacted",
        generation: 1,
      },
    })
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.setPassword",
      }),
    )
    fireEvent.click(
      screen.getByRole("button", { name: "common:secret.random" }),
    )
    fireEvent.click(
      await screen.findByRole("button", { name: /common:secret.grouped/ }),
    )
    return screen.getByLabelText<HTMLInputElement>(
      "settings:devBridge.accessPassword",
      { selector: "input" },
    )
  }

  it("masks a generated grouped draft automatically but keeps it available to copy", async () => {
    const input = await openGroupedPasswordDraft()
    vi.useFakeTimers()
    try {
      fireEvent.click(
        screen.getByRole("button", { name: "common:secret.generate" }),
      )
      const value = input.value
      expect(value).toMatch(/^(?:[a-z0-9]{4}-){4}[a-z0-9]{4}$/)
      expect(screen.getByText(value)).toBeInTheDocument()
      expect(input.type).toBe("text")
      act(() => {
        vi.advanceTimersByTime(12_000)
      })
      expect(input.type).toBe("password")
      expect(screen.queryByText(value)).toBeNull()
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "common:secret.copy" }),
        )
      })
      expect(clipboardWriteMock).toHaveBeenCalledWith(value)
      expect(screen.getByText("common:secret.copied")).toBeVisible()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(["success", "failure"])(
    "ignores stale clipboard %s after a newer copy",
    async (outcome) => {
      sendRuntimeMessageMock.mockResolvedValueOnce({
        success: true,
        state: {
          enabled: true,
          scopes: [],
          redaction: "redacted",
          generation: 1,
        },
      })
      renderSettings()
      fireEvent.click(
        await screen.findByRole("button", {
          name: "settings:devBridge.setPassword",
        }),
      )
      const input = screen.getByLabelText("settings:devBridge.accessPassword", {
        selector: "input",
      })
      fireEvent.change(input, { target: { value: "first-draft" } })
      const first = createDeferred<void>()
      clipboardWriteMock.mockReturnValueOnce(first.promise)
      const copy = screen.getByRole("button", { name: "common:secret.copy" })
      fireEvent.click(copy)
      fireEvent.change(input, { target: { value: "second-draft" } })
      if (outcome === "success")
        clipboardWriteMock.mockRejectedValueOnce(new Error("denied"))
      fireEvent.click(copy)
      const latest =
        outcome === "success"
          ? "common:secret.copyError"
          : "common:secret.copied"
      await screen.findByText(latest)
      await act(async () => {
        if (outcome === "success") first.resolve()
        else first.reject(new Error("denied"))
      })
      expect(screen.getByText(latest)).toBeVisible()
      expect(clipboardWriteMock).toHaveBeenLastCalledWith("second-draft")
    },
  )

  it("keeps snapshot controls inside the dialog and applies switches immediately", async () => {
    const state = {
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    }
    sendRuntimeMessageMock.mockResolvedValue({ success: true, state })
    renderSettings()
    const open = await screen.findByRole("button", {
      name: "settings:devBridge.configure",
    })
    expect(
      screen.queryByRole("switch", {
        name: "settings:devBridge.scopes.runtime",
      }),
    ).toBeNull()
    fireEvent.click(open)
    expect(
      await screen.findByRole("dialog", {
        name: "settings:devBridge.configure",
      }),
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.redacted" }),
    )
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
    await userEvent.setup().click(
      screen.getByRole("switch", {
        name: "settings:devBridge.scopes.runtime",
      }),
    )
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: "runtime", allowed: true }),
    )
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
    await screen.findByText("settings:devBridge.session")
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
      screen.getByRole("button", { name: "settings:devBridge.rawAccount" }),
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
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.commands",
      }),
    )
    expect(screen.getByText("test")).toBeInTheDocument()
    sendRuntimeMessageMock.mockResolvedValueOnce({ success: false })
    await change(DEV_BRIDGE_SESSION_KEY, "session")
    expect(screen.getByText("test")).toBeInTheDocument()
    await change(DEV_BRIDGE_SESSION_KEY, "session")
    expect(screen.queryByText("test")).not.toBeInTheDocument()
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
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.configure",
      }),
    )
    const apply = await screen.findByRole("button", {
      name: "settings:devBridge.applyDuration",
    })
    fireEvent.click(apply)
    expect(
      await within(screen.getByRole("dialog")).findByText(
        "settings:messages.runtimeRequestFailed",
      ),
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
        name: "settings:devBridge.configure",
      }),
    )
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
        hostConnected: true,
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
      await screen.findByRole("button", {
        name: "settings:devBridge.rawAccount",
      }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.bindingUnavailable",
    )
    expect(
      screen.queryByRole("checkbox", { name: /test/ }),
    ).not.toBeInTheDocument()
    const grant = screen.getByRole("button", {
      name: /settings:devBridge.unlock(Raw|All)/,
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
        hostConnected: true,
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
      await screen.findByRole("button", {
        name: "settings:devBridge.rawAccount",
      }),
    )
    expect(
      screen.getByRole("button", {
        name: /settings:devBridge.unlock(Raw|All)/,
      }),
    ).toBeDisabled()
    expect(screen.getByRole("alert")).toHaveTextContent(
      "settings:devBridge.listFailed",
    )
    expect(
      screen.queryByText("settings:devBridge.retry"),
    ).not.toBeInTheDocument()
    const options = { success: true, accounts: [], selectionIdentity: "first" }
    sendRuntimeMessageMock
      .mockResolvedValueOnce(options)
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({ success: false })
      .mockResolvedValueOnce({
        ...options,
        accounts: [{ ref: 1, accountId: "a", siteName: "Lab" }],
      })
    await user.click(
      screen.getByRole("button", { name: "common:actions.retry" }),
    )
    expect(await screen.findByText("settings:devBridge.empty")).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "common:actions.refresh" }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.listFailed",
    )
    expect(
      screen.queryByText("settings:devBridge.empty"),
    ).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", { name: "common:actions.retry" }),
    )
    expect(await screen.findByRole("checkbox", { name: /Lab/ })).toBeEnabled()
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
      action: "devBridge",
      operation: "rawAccounts",
      explicit: true,
    })
    expect(requestPermissionsMock).not.toHaveBeenCalled()
  })

  it("announces denied registration copies and clears each error on retry", async () => {
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", { name: "common:secret.guide" }),
    )
    for (const name of [
      "settings:devBridge.copyId",
      "settings:devBridge.copyCommand",
    ]) {
      const button = screen.getByRole("button", { name })
      clipboardWriteMock.mockRejectedValueOnce(new Error("denied"))
      fireEvent.click(button)
      expect(await screen.findByText("common:secret.copyError")).toBeVisible()
      fireEvent.click(button)
      await waitFor(() =>
        expect(screen.queryByText("common:secret.copyError")).toBeNull(),
      )
    }
    expect(screen.getAllByText("settings:devBridge.copied")).toHaveLength(2)
  })

  it("offers local registration before requesting permission and connects directly from the guide", async () => {
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.setupSteps",
      }),
    )
    const guide = within(
      screen.getByRole("dialog", { name: "settings:devBridge.setupTitle" }),
    )
    expect(
      guide.getByRole("group", {
        name: "settings:devBridge.registrationCommand",
      }),
    ).toBeVisible()
    expect(guide.getAllByRole("listitem")).toHaveLength(3)
    expect(guide.getByText(/pnpm dev:bridge:register/)).toHaveTextContent(
      "--browser chrome --extension-id dev-extension-id",
    )
    fireEvent.click(
      guide.getByRole("button", { name: "settings:devBridge.nodeOnly" }),
    )
    fireEvent.click(
      guide.getByRole("button", { name: "settings:devBridge.copyCommand" }),
    )
    expect(clipboardWriteMock).toHaveBeenCalledWith(
      "node scripts/dev-bridge/register.mjs --browser chrome --extension-id dev-extension-id",
    )
    fireEvent.click(
      guide.getByRole("button", { name: "settings:devBridge.copyId" }),
    )
    expect(clipboardWriteMock).toHaveBeenCalledWith("dev-extension-id")
    expect(requestPermissionsMock).not.toHaveBeenCalled()
    fireEvent.click(
      guide.getByRole("button", { name: "settings:devBridge.enableNow" }),
    )
    expect(requestPermissionsMock).toHaveBeenCalledTimes(1)
    await waitFor(() =>
      expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
        action: "devBridge",
        operation: "enable",
        enabled: true,
      }),
    )
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("quotes a braced Firefox ID so PowerShell passes the literal extension ID", async () => {
    setBrowserEnvironment("Mozilla/5.0 Firefox/130.0")
    runtimeIdMock.mockReturnValue("{bc73541a-133d-4b50-b261-36ea20df0d24}")
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.setupSteps",
      }),
    )
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.copyCommand" }),
    )
    expect(clipboardWriteMock).toHaveBeenCalledWith(
      'pnpm dev:bridge:register -- --browser firefox --extension-id "{bc73541a-133d-4b50-b261-36ea20df0d24}"',
    )
    expect(await screen.findByRole("status")).toHaveTextContent(
      "settings:devBridge.copied",
    )
  })

  it("locks the switch during startup and allows closing once connected", async () => {
    renderSettings()
    const toggle = await screen.findByRole("switch")
    let complete!: (response: unknown) => void
    sendRuntimeMessageMock.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve
      }),
    )
    fireEvent.click(toggle)
    await screen.findByText("settings:devBridge.connecting")
    expect(toggle).toBeChecked()
    expect(toggle).toBeDisabled()
    await act(async () =>
      complete({
        success: true,
        state: { enabled: true, scopes: [] },
        hostConnected: true,
      }),
    )
    expect(toggle).toBeEnabled()
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).not.toBeChecked())
    expect(requestPermissionsMock).toHaveBeenCalledTimes(1)
  })

  it("can turn off or reconnect an enabled bridge after the host exits", async () => {
    containsMock.mockResolvedValue(true)
    const connected = {
      success: true,
      state: { enabled: true, scopes: [] },
      hostConnected: true,
    }
    const disconnected = { ...connected, hostConnected: false }
    sendRuntimeMessageMock.mockResolvedValueOnce(connected)
    const first = renderSettings()
    await screen.findByText("settings:devBridge.connectedNoDomains")
    first.unmount()

    sendRuntimeMessageMock.mockResolvedValueOnce(disconnected)
    renderSettings()
    const toggle = await screen.findByRole("switch", { checked: true })
    expect(toggle).toBeEnabled()
    expect(screen.getByText("settings:devBridge.interrupted")).toBeVisible()
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.setupSteps" }),
    )
    const guide = within(screen.getByRole("dialog"))
    expect(guide.getByText("settings:devBridge.retryHelp")).toBeVisible()
    expect(guide.queryByText("settings:devBridge.ready")).toBeNull()
    expect(guide.queryByText("settings:devBridge.enableNow")).toBeNull()
    await userEvent.keyboard("{Escape}")
    expect(toggle).toBeChecked()

    sendRuntimeMessageMock.mockResolvedValueOnce(connected)
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.retry" }),
    )
    await screen.findByText("settings:devBridge.connectedNoDomains")

    sendRuntimeMessageMock.mockResolvedValueOnce(disconnected)
    const notify = onStorageChangedMock.mock.calls.at(-1)![0]
    act(() => notify({ [DEV_BRIDGE_SESSION_KEY]: {} }, "session"))
    await screen.findByText("settings:devBridge.interrupted")
    fireEvent.click(toggle)
    await waitFor(() => expect(toggle).not.toBeChecked())
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
      action: "devBridge",
      operation: "enable",
      enabled: false,
    })
  })

  it("rechecks native access after unlocking and honors newer permission events", async () => {
    containsMock.mockResolvedValueOnce(true)
    const view = renderSettings()
    await screen.findByText("settings:devBridge.permissionGranted")
    isUnlockedMock.mockReturnValue(false)
    view.rerender(<DevBridgeSettings />)
    expect(removedMock.mock.results.at(-1)!.value).toHaveBeenCalled()
    isUnlockedMock.mockReturnValue(true)
    view.rerender(<DevBridgeSettings />)
    await screen.findByText(/settings:devBridge.permissionTodo/)

    isUnlockedMock.mockReturnValue(false)
    view.rerender(<DevBridgeSettings />)
    const pending = createDeferred<boolean>()
    containsMock.mockReturnValueOnce(pending.promise)
    isUnlockedMock.mockReturnValue(true)
    view.rerender(<DevBridgeSettings />)
    await act(async () => {
      addedMock.mock.calls.at(-1)![0]({ permissions: ["nativeMessaging"] })
      removedMock.mock.calls.at(-1)![0]({ permissions: ["tabs"] })
      pending.resolve(false)
    })
    expect(
      screen.getByText("settings:devBridge.permissionGranted"),
    ).toBeVisible()
  })

  it("points connected users to the next setup step and restores guide focus", async () => {
    containsMock.mockResolvedValue(true)
    sendRuntimeMessageMock.mockResolvedValueOnce({
      success: true,
      hostConnected: true,
      state: {
        enabled: true,
        scopes: [],
        generation: 1,
        redaction: "redacted",
      },
    })
    renderSettings()
    await screen.findByText("settings:devBridge.connectedNoDomains")
    const user = userEvent.setup()
    const open = screen.getByRole("button", { name: "common:secret.guide" })
    await user.click(open)
    expect(screen.getByText("settings:devBridge.connectedHelp")).toBeVisible()
    expect(screen.queryByText("settings:devBridge.ready")).toBeNull()
    await user.keyboard("{Escape}")
    await waitFor(() => expect(open).toHaveFocus())
  })

  it("tracks native permission changes without prompting or treating them as registration", async () => {
    containsMock.mockResolvedValue(true)
    const { unmount } = renderSettings()
    await screen.findByText("settings:devBridge.permissionGranted")
    expect(containsMock).toHaveBeenCalledWith({
      permissions: ["nativeMessaging"],
    })
    fireEvent.click(screen.getByRole("button", { name: "common:secret.guide" }))
    const guide = within(screen.getByRole("dialog"))
    act(() =>
      removedMock.mock.calls.at(-1)![0]({ permissions: ["nativeMessaging"] }),
    )
    expect(guide.getByText("settings:devBridge.permissionTodo")).toBeVisible()
    act(() =>
      addedMock.mock.calls.at(-1)![0]({ permissions: ["nativeMessaging"] }),
    )
    expect(
      guide.getByText("settings:devBridge.permissionGranted"),
    ).toBeVisible()
    expect(requestPermissionsMock).not.toHaveBeenCalled()
    unmount()
    expect(addedMock.mock.results.at(-1)!.value).toHaveBeenCalled()
    expect(removedMock.mock.results.at(-1)!.value).toHaveBeenCalled()
  })

  it.each([
    "Mozilla/5.0 Android Chrome/130.0",
    "Mobile Firefox/120",
    "Safari/605.1",
  ])("offers store commands without enabling on %s", async (ua) => {
    setBrowserEnvironment(ua)
    renderSettings()
    expect(await screen.findByRole("switch")).toBeDisabled()
    expect(screen.queryByText("settings:devBridge.retry")).toBeNull()
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.setupSteps" }),
    )
    const guide = within(screen.getByRole("dialog"))
    fireEvent.click(guide.getByRole("button", { name: "Firefox" }))
    expect(guide.getByText(/pnpm dev:bridge:register/).textContent).toMatch(
      /--browser firefox$/,
    )
    expect(guide.queryByText("settings:devBridge.enableNow")).toBeNull()
    expect(guide.getByText("settings:devBridge.desktopConnect")).toBeVisible()
    expect(guide.queryByText("settings:devBridge.nativeUnavailable")).toBeNull()
    expect(requestPermissionsMock).not.toHaveBeenCalled()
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
      "settings:devBridge.permissionPrompt",
    )
    expect(pendingMessage.closest('[role="status"]')).toBeInTheDocument()
    expect(bridgeSwitch).toBeDisabled()
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
  })

  it("offers registration checks when native access fails after permission was granted", async () => {
    renderSettings()
    const toggle = await screen.findByRole("switch")
    sendRuntimeMessageMock.mockResolvedValueOnce({
      success: false,
      error: BRIDGE_ERROR.NativePermissionRequired,
    })
    fireEvent.click(toggle)
    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("settings:devBridge.checkId")
    expect(alert).toHaveTextContent("settings:devBridge.reregister")
    expect(alert).not.toHaveTextContent("settings:devBridge.requestPermission")
    expect(alert).toHaveTextContent("--extension-id dev-extension-id")
    act(() =>
      addedMock.mock.calls.at(-1)![0]({ permissions: ["nativeMessaging"] }),
    )
    sendRuntimeMessageMock.mockResolvedValueOnce({
      success: true,
      state: { enabled: true, scopes: [] },
      hostConnected: true,
    })
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.reconnect" }),
    )
    await screen.findByText("settings:devBridge.connectedNoDomains")
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("shows feedback when the browser denies Native Messaging permission", async () => {
    requestPermissionsMock.mockResolvedValue({ success: false })

    renderSettings()
    fireEvent.click(await screen.findByRole("switch"))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.permissionRequired",
    )
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
    requestPermissionsMock.mockResolvedValue({ success: true })
    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:devBridge.requestPermission",
      }),
    )
    await waitFor(() => expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(2))
  })

  it.each([
    [
      BRIDGE_ERROR.HostDisconnected,
      "settings:devBridge.hostDisconnected",
      true,
    ],
    [
      BRIDGE_ERROR.HostConnectFailed,
      "settings:devBridge.connectionFailed",
      true,
    ],
    [
      BRIDGE_ERROR.HostStartTimeout,
      "settings:devBridge.hostStartTimeout",
      true,
    ],
    [
      BRIDGE_ERROR.AccessPasswordLength,
      "settings:devBridge.passwordLength",
      false,
    ],
    [undefined, "settings:devBridge.connectionFailed", true],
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
        fireEvent.click(
          screen.getByText("settings:devBridge.registrationCommand"),
        )
        expect(screen.getByText(/pnpm dev:bridge:register/)).toBeVisible()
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

  it("clears stale registration recovery when another tab connects", async () => {
    renderSettings()
    const toggle = await screen.findByRole("switch")
    sendRuntimeMessageMock.mockResolvedValueOnce({
      success: false,
      error: BRIDGE_ERROR.HostNotFound,
    })
    fireEvent.click(toggle)
    await screen.findByText("settings:devBridge.reconnect")
    const notify = onStorageChangedMock.mock.calls.at(-1)![0]
    sendRuntimeMessageMock.mockResolvedValueOnce({
      success: true,
      state: { enabled: true, scopes: [] },
      hostConnected: true,
    })
    act(() => notify({ [DEV_BRIDGE_SESSION_KEY]: {} }, "session"))
    await screen.findByText("settings:devBridge.connectedNoDomains")
    expect(screen.queryByText("settings:devBridge.reconnect")).toBeNull()
    expect(screen.queryByText("settings:devBridge.hostMissing")).toBeNull()
    expect(toggle).toBeEnabled()
  })

  it("clears a stale directory when a failed operation reports a disconnected host", async () => {
    const state = {
      enabled: true,
      scopes: [],
      generation: 1,
      redaction: "redacted",
    }
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state,
        hostConnected: true,
        directory: "C:/old",
      })
      .mockResolvedValueOnce({
        success: false,
        state,
        hostConnected: false,
        directory: undefined,
        error: BRIDGE_ERROR.HostDisconnected,
      })
    renderSettings()
    await screen.findByText("C:/old")
    fireEvent.click(screen.getByRole("switch"))
    await screen.findByText("settings:devBridge.hostDisconnected")
    expect(screen.queryByText("C:/old")).toBeNull()
    expect(
      screen.queryByRole("button", { name: "settings:devBridge.copyPath" }),
    ).toBeNull()
  })

  it("keeps a failed switch-off visible when a refresh confirms the bridge is still connected", async () => {
    sendRuntimeMessageMock.mockResolvedValue({
      success: true,
      state: { enabled: true, scopes: [] },
      hostConnected: true,
    })
    renderSettings()
    const toggle = await screen.findByRole("switch", { checked: true })
    sendRuntimeMessageMock.mockRejectedValueOnce(
      new Error("runtime unavailable"),
    )
    fireEvent.click(toggle)
    await waitFor(() => expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(3))
    expect(toggle).toBeChecked()
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.connectionFailed",
    )
  })

  it("offers store defaults when registration fails without an extension ID", async () => {
    runtimeIdMock.mockReturnValue(undefined)
    renderSettings()
    const toggle = await screen.findByRole("switch")
    sendRuntimeMessageMock.mockResolvedValueOnce({
      success: false,
      error: BRIDGE_ERROR.HostNotFound,
    })
    fireEvent.click(toggle)
    expect(
      await screen.findByText("settings:devBridge.storeDefaults"),
    ).toBeVisible()
    expect(screen.getByText(/pnpm dev:bridge:register/)).not.toHaveTextContent(
      "--extension-id",
    )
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
      screen.getByRole("button", { name: "settings:devBridge.reconnect" }),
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
    expect(
      screen.getByRole("heading", {
        name: "settings:devBridge.snapshotPathLabel",
      }),
    ).toBeVisible()
    expect(screen.getByText(/1\/5 · settings:devBridge.active/)).toBeVisible()
  })

  it.each(["sheet", "desktop"])(
    "reviews and clears hidden selections by keyboard in the %s picker",
    async (layout) => {
      vi.stubGlobal(
        "matchMedia",
        (query: string) =>
          createMatchMediaController(
            layout === "sheet"
              ? query.includes("max-width")
              : query.includes("min-width"),
          ).queryList,
      )
      try {
        sendRuntimeMessageMock
          .mockResolvedValueOnce({
            success: true,
            state: {
              enabled: true,
              scopes: [],
              redaction: "redacted",
              generation: 1,
            },
            hostConnected: true,
            hasAccessPassword: true,
          })
          .mockResolvedValueOnce({
            success: true,
            selectionIdentity: "same",
            accounts: [
              {
                ref: 1,
                accountId: "a",
                siteUserId: "17",
                tags: ["red", "blue", "green"],
              },
              { ref: 2, accountId: "b", username: "bob" },
            ],
          })
        renderSettings()
        fireEvent.click(
          await screen.findByRole("button", {
            name: "settings:devBridge.rawAccount",
          }),
        )
        const search = await screen.findByRole("searchbox")
        const all = screen.getByRole("checkbox", {
          name: /settings:devBridge.allAccounts/,
        })
        const first = screen.getByRole("checkbox", { name: /ID 17/ })
        expect(first).toHaveAccessibleName(/red · blue · \+1/)
        fireEvent.keyDown(search, { key: "Enter" })
        fireEvent.keyDown(search, { key: "ArrowUp" })
        fireEvent.keyDown(search, { key: "Enter", isComposing: true })
        expect(all).not.toBeChecked()
        fireEvent.keyDown(search, { key: "ArrowUp" })
        fireEvent.keyDown(search, { key: "Enter" })
        expect(first).toBeChecked()
        fireEvent.change(search, { target: { value: "missing" } })
        fireEvent.keyDown(search, { key: "ArrowDown" })
        fireEvent.click(
          screen.getByRole("button", { name: "common:actions.remove" }),
        )
        expect(all).not.toBePartiallyChecked()
        fireEvent.click(
          screen.getByRole("button", {
            name: "settings:devBridge.resetSearch",
          }),
        )
        expect(search).toHaveValue("")
        fireEvent.click(all)
        expect(screen.getByText("settings:devBridge.allWarning")).toBeVisible()
        fireEvent.click(all)
        expect(screen.queryByText("settings:devBridge.allWarning")).toBeNull()
        fireEvent.click(screen.getByRole("checkbox", { name: /bob/ }))
        fireEvent.click(
          screen.getByRole("button", { name: "settings:devBridge.clear" }),
        )
        expect(
          screen.getByRole("button", { name: /settings:devBridge.unlockRaw/ }),
        ).toBeDisabled()
        expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(2)
        const reload = createDeferred<unknown>()
        sendRuntimeMessageMock.mockReturnValueOnce(reload.promise)
        fireEvent.click(
          screen.getByRole("button", { name: "common:actions.refresh" }),
        )
        fireEvent.keyDown(search, { key: "ArrowDown" })
        fireEvent.keyDown(search, { key: "Enter" })
        expect(
          screen.queryByRole("button", { name: "common:actions.remove" }),
        ).toBeNull()
        await act(async () => reload.resolve({ success: false }))
        expect(screen.getByRole("alert")).toHaveTextContent(
          "settings:devBridge.listFailed",
        )
      } finally {
        vi.unstubAllGlobals()
      }
    },
  )

  it("keeps selections across searches and limits handoff to the authorized subset", async () => {
    const accounts = [
      {
        ref: 1,
        accountId: "a",
        siteName: "Lab",
        username: "alice",
        authType: AuthTypeEnum.Cookie,
        healthStatus: SiteHealthStatus.Warning,
        tags: ["team"],
      },
      {
        ref: 2,
        accountId: "b",
        siteName: "Lab",
        username: "bob",
        authType: AuthTypeEnum.AccessToken,
        healthStatus: SiteHealthStatus.Error,
        missingCredential: true,
        disabled: true,
      },
      {
        ref: 3,
        accountId: "c",
        siteName: "Lab",
        username: "carol",
        siteType: "new-api",
      },
    ]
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
        installationId: "example-install",
      })
      .mockResolvedValueOnce({
        success: true,
        accounts,
        selectionIdentity: "same",
      })
      .mockResolvedValueOnce({
        success: true,
        rawAccess: {
          accountIds: ["a", "c"],
          rawGrantId: "8d37f671-040b-4a42-8a90-871447a4454e",
          session: true,
          expiresAt: 1234,
        },
      })
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.rawAccount",
      }),
    )
    expect(
      await screen.findByRole("dialog", {
        name: "settings:devBridge.rawAccess",
      }),
    ).toBeVisible()
    const search = await screen.findByRole("searchbox")
    fireEvent.click(screen.getByRole("button", { name: "Token" }))
    expect(screen.queryByRole("checkbox", { name: /alice/ })).toBeNull()
    expect(screen.getByRole("checkbox", { name: /bob/ })).toHaveAccessibleName(
      /common:status.error/,
    )
    fireEvent.click(screen.getByRole("button", { name: "Cookie" }))
    expect(screen.queryByRole("checkbox", { name: /bob/ })).toBeNull()
    expect(
      screen.getByRole("checkbox", { name: /alice/ }),
    ).toHaveAccessibleName(/settings:devBridge.warning/)
    fireEvent.click(
      screen.getByRole("button", { name: "common:status.enabled" }),
    )
    expect(screen.queryByRole("checkbox", { name: /bob/ })).toBeNull()
    expect(screen.getByRole("checkbox", { name: /carol/ })).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.all" }),
    )
    fireEvent.change(search, { target: { value: "team" } })
    fireEvent.keyDown(search, { key: "ArrowDown" })
    fireEvent.keyDown(search, { key: "Enter" })
    const all = screen.getByRole("checkbox", {
      name: /settings:devBridge.allAccounts/,
    })
    expect(all).toBePartiallyChecked()
    fireEvent.click(all)
    expect(all).toBeChecked()
    fireEvent.change(search, { target: { value: "ref:2" } })
    const missing = screen.getByRole("checkbox", { name: /bob/ })
    expect(missing).toHaveAccessibleName(/settings:devBridge.missingCredential/)
    expect(missing).not.toHaveAccessibleName(/· Token/)
    fireEvent.click(missing)
    fireEvent.change(search, { target: { value: "missing" } })
    expect(screen.getByText("settings:devBridge.noMatches")).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole("button", { name: /settings:devBridge.unlockRaw/ }),
    )
    await waitFor(() =>
      expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
        action: "devBridge",
        operation: "unlockRaw",
        accountIds: ["a", "c"],
        duration: "fiveMinutes",
        selectionIdentity: "same",
      }),
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.commands",
      }),
    )
    const chooser = await screen.findByRole("combobox", {
      name: "settings:devBridge.readAccount",
    })
    expect(chooser).not.toHaveTextContent("bob")
    expect(
      screen.getByText(/settings:devBridge.rawAccessActive/),
    ).not.toHaveTextContent("settings:devBridge.allAccounts")
    const reader = userEvent.setup()
    setBrowserEnvironment(navigator.userAgent)
    await reader.click(chooser)
    expect(screen.queryByRole("option", { name: /bob/ })).toBeNull()
    await reader.click(screen.getByRole("option", { name: /#3/ }))
    await copyCommandThen(
      screen.getByRole("button", { name: "settings:devBridge.copyRef" }),
    )
    expect(clipboardWriteMock).toHaveBeenLastCalledWith("3")
    await copyCommandThen(
      screen.getByRole("button", {
        name: "settings:devBridge.copyInstallationId",
      }),
    )
    expect(clipboardWriteMock).toHaveBeenLastCalledWith("example-install")
    const invocation =
      "node scripts/dev-bridge/verify-account.mjs --installation-id example-install --account-ref 3 --grant-id 8d37f671-040b-4a42-8a90-871447a4454e"
    expect(screen.getByText(/--account-ref 3/).textContent).toBe(
      '$env:AAH_DEV_BRIDGE_TOKEN = Read-Host "Bridge password" -MaskInput\n' +
        `try { ${invocation} } finally { Remove-Item Env:AAH_DEV_BRIDGE_TOKEN }`,
    )
    fireEvent.click(screen.getByRole("button", { name: "Bash" }))
    expect(screen.getByText(/--account-ref 3/).textContent).toBe(
      'IFS= read -rs -p "Bridge password: " AAH_DEV_BRIDGE_TOKEN\nexport AAH_DEV_BRIDGE_TOKEN\n' +
        `${invocation}\nunset AAH_DEV_BRIDGE_TOKEN`,
    )
    fireEvent.click(screen.getByRole("button", { name: "Agent JSON" }))
    expect(screen.getByText(/"accountRef"/)).not.toHaveTextContent("alice")
    await copyCommandThen(
      screen.getByRole("button", { name: "settings:devBridge.summary" }),
    )
    const summary = {
      installationId: "example-install",
      accountRef: 3,
      grantId: "8d37f671-040b-4a42-8a90-871447a4454e",
      expiresAt: 1234,
      siteType: "new-api",
    }
    expect(clipboardWriteMock.mock.calls.at(-2)![0]).toBe(
      JSON.stringify(summary, null, 2),
    )
    expect(clipboardWriteMock).toHaveBeenLastCalledWith(JSON.stringify(summary))
  })

  it("keeps a pending session refresh when the account picker is denied", async () => {
    const state = {
      enabled: true,
      scopes: [],
      generation: 1,
      redaction: "redacted",
    }
    const refresh = createDeferred<unknown>()
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state,
        hasAccessPassword: true,
        hostConnected: true,
      })
      .mockReturnValueOnce(refresh.promise)
      .mockResolvedValueOnce({
        success: false,
        error: BRIDGE_ERROR.ScopeNotAuthorized,
      })
    renderSettings()
    const toggle = await screen.findByRole("switch", { checked: true })
    const picker = screen.getByRole("button", {
      name: "settings:devBridge.rawAccount",
    })
    const notify = onStorageChangedMock.mock.calls.at(-1)![0]
    act(() => notify({ [DEV_BRIDGE_SESSION_KEY]: {} }, "session"))
    fireEvent.click(picker)
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ operation: "rawAccounts" }),
    )
    await act(async () =>
      refresh.resolve({ success: true, state: { ...state, enabled: false } }),
    )
    expect(toggle).not.toBeChecked()
    expect(picker).not.toBeInTheDocument()
  })

  it("loads raw account choices on opening the picker", async () => {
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
      await screen.findByRole("button", {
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
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.configure",
      }),
    )
    await waitFor(() => expect(screen.getAllByRole("switch")).toHaveLength(5))
    fireEvent.click(screen.getAllByRole("switch")[0]!)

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
      status.closest('[data-slot="badge"]')?.querySelectorAll("svg"),
    ).toHaveLength(1)
  })

  it("offers a state refresh when a restored grant has no handoff and distinguishes subset from full coverage", async () => {
    const accounts = [{ accountId: "a", ref: 5, siteName: "Lab" }]
    const saved = {
      success: true,
      hostConnected: true,
      hasAccessPassword: true,
      state: {
        enabled: true,
        scopes: [],
        redaction: "redacted",
        generation: 1,
        rawEnabled: true,
      },
      rawAccess: { accountIds: ["a"], session: true, expiresAt: null },
    }
    sendRuntimeMessageMock
      .mockResolvedValueOnce(saved)
      .mockResolvedValueOnce({ ...saved, accounts, totalAccounts: 2 })
    renderSettings()
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.handoffFailed",
    )
    expect(screen.getByText("settings:devBridge.revokeRaw")).toBeEnabled()
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.retry" }),
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.commands",
      }),
    )
    await screen.findByText(/#5/)
    fireEvent.click(
      screen.getAllByRole("button", { name: "common:actions.close" })[0]!,
    )
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
      action: "devBridge",
      operation: "state",
    })
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    const active = () => screen.getByText(/settings:devBridge.rawAccessActive/)
    expect(active()).toHaveTextContent("settings:devBridge.accountCount")
    expect(active()).not.toHaveTextContent("settings:devBridge.allAccounts")
    sendRuntimeMessageMock.mockResolvedValueOnce({
      ...saved,
      accounts: [{ ...accounts[0], ref: 1 }],
      totalAccounts: 1,
    })
    const notify = onStorageChangedMock.mock.calls.at(-1)![0]
    await act(async () =>
      notify({ [DEV_BRIDGE_SESSION_KEY]: { newValue: {} } }, "session"),
    )
    expect(active()).toHaveTextContent("settings:devBridge.allAccounts")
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
      .mockResolvedValueOnce({
        success: true,
        state: { enabled: true, scopes: ["accounts"] },
        hostConnected: true,
        hasAccessPassword: true,
        rawAccess: { accountId: "account-1", expiresAt: Date.now() + 60_000 },
      })

    renderSettings()
    const revokeButton = await screen.findByRole("button", {
      name: "settings:devBridge.revokeRaw",
    })
    fireEvent.click(revokeButton)

    await screen.findByText("settings:devBridge.connectionFailed")
    const notify = onStorageChangedMock.mock.calls.at(-1)![0]
    act(() => notify({ [DEV_BRIDGE_SESSION_KEY]: {} }, "session"))
    await screen.findByText("settings:devBridge.connected")
    expect(
      screen.getByText("settings:devBridge.connectionFailed"),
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

  it("resets an enabled bridge without clearing a password that was never set", async () => {
    sendRuntimeMessageMock.mockResolvedValueOnce({
      success: true,
      state: {
        enabled: true,
        scopes: [],
        redaction: "redacted",
        generation: 1,
      },
      hostConnected: true,
      hasAccessPassword: false,
    })
    renderSettings()
    const toggle = await screen.findByRole("switch", { checked: true })
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.reset" }),
    )
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "common:actions.reset",
      }),
    )
    await waitFor(() => expect(toggle).not.toBeChecked())
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(2)
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ operation: "enable", enabled: false }),
    )
  })

  it("retains the saved password for retry when reset fails on a disabled bridge", async () => {
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        state: {
          enabled: false,
          scopes: [],
          redaction: "redacted",
          generation: 1,
        },
        hasAccessPassword: true,
      })
      .mockResolvedValueOnce({
        success: false,
        error: BRIDGE_ERROR.DevModeLocked,
      })
    renderSettings()
    const reset = await screen.findByRole("button", {
      name: "common:actions.reset",
    })
    await waitFor(() => expect(reset).toBeEnabled())
    fireEvent.click(reset)
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "common:actions.reset",
      }),
    )
    await screen.findByText("settings:devBridge.devModeRequired")
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(2)
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ operation: "clearAccessPassword" }),
    )
    expect(reset).toBeEnabled()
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
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.configure",
      }),
    )
    await waitFor(() => expect(screen.getAllByRole("switch")).toHaveLength(5))
    const switches = screen.getAllByRole("switch")
    fireEvent.click(switches[0]!)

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
    expect(screen.queryByText("settings:devBridge.prerequisites")).toBeNull()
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

  it("keeps the latest permission request when the startup read finishes late", async () => {
    const read = createDeferred<boolean>()
    containsMock.mockReturnValueOnce(read.promise)
    sendRuntimeMessageMock.mockRejectedValueOnce(new Error("worker restarting"))
    renderSettings()
    fireEvent.click(await screen.findByRole("switch"))
    await screen.findByText("settings:devBridge.permissionGranted")
    await act(async () => read.resolve(false))
    expect(
      screen.getByText("settings:devBridge.permissionGranted"),
    ).toBeVisible()
  })

  it("clears a permission denial only for a matching external grant", async () => {
    requestPermissionsMock.mockResolvedValue({ success: false })
    renderSettings()
    fireEvent.click(await screen.findByRole("switch"))
    await screen.findByText("settings:devBridge.permissionRequired")
    const added = addedMock.mock.calls.at(-1)![0]
    act(() => added({ permissions: ["tabs"] }))
    expect(
      screen.getByText("settings:devBridge.permissionRequired"),
    ).toBeVisible()
    act(() => added({ permissions: ["nativeMessaging"] }))
    expect(
      screen.queryByText("settings:devBridge.permissionRequired"),
    ).toBeNull()
    expect(
      screen.getByText("settings:devBridge.permissionGranted"),
    ).toBeVisible()
  })

  it("maps browser permission API exceptions to the Native Messaging error", async () => {
    requestPermissionsMock.mockResolvedValue({
      success: false,
      failureReason: PERMISSION_OPERATION_FAILURE_REASONS.ApiException,
    })

    renderSettings()
    await userEvent.setup().click(await screen.findByRole("switch"))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.nativeUnavailable",
    )
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
    requestPermissionsMock.mockResolvedValueOnce({ success: true })
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.checkAgain" }),
    )
    await waitFor(() => expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole("alert")).toBeNull()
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
      await screen.findByText("C:/bridge/install-id/live"),
    ).toBeInTheDocument()

    expect(screen.queryByText("settings:devBridge.connectionFailed")).toBeNull()
    expect(
      await screen.findByText("settings:devBridge.connected"),
    ).toBeInTheDocument()
  })

  it.each(["before", "after"])(
    "keeps its own password event %s the reply but drops a replaced handoff",
    async (order) => {
      const state = {
        enabled: true,
        scopes: [],
        redaction: "redacted",
        generation: 1,
      }
      const saved = { success: true, hasAccessPassword: true, state }
      sendRuntimeMessageMock
        .mockResolvedValueOnce({ success: true, state })
        .mockResolvedValue(saved)
      renderSettings()
      fireEvent.click(
        await screen.findByRole("button", {
          name: "settings:devBridge.setPassword",
        }),
      )
      fireEvent.click(
        await screen.findByRole("button", { name: "common:secret.generate" }),
      )
      const notify = onStorageChangedMock.mock.calls.at(-1)![0]
      const changed = (salt: string) =>
        notify({ [DEV_BRIDGE_ACCESS_KEY]: { newValue: { salt } } }, "local")
      sendRuntimeMessageMock.mockImplementationOnce(async () => {
        if (order === "before") changed("first")
        return { ...saved, passwordRevision: "first" }
      })
      fireEvent.click(
        screen.getByRole("button", { name: "settings:devBridge.saveOnly" }),
      )
      const copy = await screen.findByRole("button", {
        name: "settings:devBridge.copyAgain",
      })
      await act(async () => {
        if (order === "after") changed("first")
        notify({ [DEV_BRIDGE_GRANT_KEY]: { newValue: {} } }, "local")
      })
      expect(copy).toBeInTheDocument()
      await act(async () => changed("second"))
      expect(copy).not.toBeInTheDocument()
      expect(
        screen.getByText("settings:devBridge.configured"),
      ).toBeInTheDocument()
    },
  )

  it("removes the in-memory handoff when another tab clears the password", async () => {
    const state = {
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    }
    sendRuntimeMessageMock
      .mockResolvedValueOnce({ success: true, state })
      .mockResolvedValueOnce({ success: true, hasAccessPassword: true })
      .mockResolvedValueOnce({ success: true, state, hasAccessPassword: false })
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.setPassword",
      }),
    )
    fireEvent.click(
      await screen.findByRole("button", { name: "common:secret.generate" }),
    )
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.saveOnly" }),
    )
    const copy = await screen.findByRole("button", {
      name: "settings:devBridge.copyAgain",
    })
    const notify = onStorageChangedMock.mock.calls.at(-1)![0]
    await act(async () =>
      notify({ [DEV_BRIDGE_ACCESS_KEY]: { oldValue: {} } }, "local"),
    )
    expect(copy).not.toBeInTheDocument()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.setPassword",
      }),
    )
    expect(
      screen.getByLabelText("settings:devBridge.accessPassword", {
        selector: "input",
      }),
    ).toHaveValue("")
  })

  it("keeps a grouped draft open while copy and save are pending", async () => {
    const draft = await openGroupedPasswordDraft()
    fireEvent.click(
      screen.getByRole("button", { name: "common:secret.generate" }),
    )
    const copy = createDeferred<void>()
    clipboardWriteMock.mockReturnValueOnce(copy.promise)
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.copySave" }),
    )
    fireEvent.keyDown(document, { key: "Escape" })
    expect(draft).toBeDisabled()
    expect(screen.getByText(draft.value)).toBeInTheDocument()
    await act(async () => copy.reject(new Error("denied")))
    expect(draft).toBeEnabled()
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
  })

  it("replaces failed copy-and-save feedback when the field copy succeeds", async () => {
    sendRuntimeMessageMock.mockResolvedValue({
      success: true,
      state: {
        enabled: true,
        scopes: [],
        redaction: "redacted",
        generation: 1,
      },
    })
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.setPassword",
      }),
    )
    fireEvent.click(
      await screen.findByRole("button", { name: "common:secret.generate" }),
    )
    clipboardWriteMock.mockRejectedValueOnce(new Error("denied"))
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.copySave" }),
    )
    await screen.findByText("common:secret.copyError")
    fireEvent.click(screen.getByRole("button", { name: "common:secret.copy" }))
    await screen.findByText("common:secret.copied")
    expect(
      screen.queryByText("common:secret.copyError"),
    ).not.toBeInTheDocument()
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
  })

  it("copies a generated password before saving, keeps failed drafts and clears the handoff on dismissal", async () => {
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
      .mockResolvedValueOnce({ success: false, error: "save" })
      .mockResolvedValueOnce({ success: true, hasAccessPassword: true })
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.setPassword",
      }),
    )
    fireEvent.click(
      await screen.findByRole("button", { name: "common:secret.generate" }),
    )
    const input = screen.getByLabelText("settings:devBridge.accessPassword", {
      selector: "input",
    }) as HTMLInputElement
    const password = input.value
    expect(password).toMatch(/^[a-zA-Z0-9]{32}$/)
    clipboardWriteMock.mockRejectedValueOnce(new Error("denied"))
    const save = screen.getByRole("button", {
      name: "settings:devBridge.copySave",
    })
    fireEvent.click(save)
    await screen.findByText("common:secret.copyError")
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
    fireEvent.click(save)
    await screen.findByText("settings:devBridge.saveError")
    expect(input).toHaveValue(password)
    fireEvent.click(save)
    const copy = await screen.findByRole("button", {
      name: "settings:devBridge.copyAgain",
    })
    expect(clipboardWriteMock).toHaveBeenCalledWith(password)
    expect(screen.getByText(/Read-Host/)).not.toHaveTextContent(password)
    await copyCommandThen(copy)
    expect(clipboardWriteMock).toHaveBeenLastCalledWith(password)
    clipboardWriteMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("denied"))
    await copyCommandThen(copy, "common:secret.copyError")
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )
    expect(copy).not.toBeInTheDocument()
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
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.setPassword",
      }),
    )
    const user = userEvent.setup()
    const password = await screen.findByLabelText(
      "settings:devBridge.accessPassword",
      { selector: "input" },
    )
    await user.type(password, "correct horse battery staple")
    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.setPassword" }),
    )

    expect(
      await screen.findByText("settings:devBridge.handoff"),
    ).toBeInTheDocument()
    expect(
      screen.queryByLabelText("settings:devBridge.accessPassword", {
        selector: "input",
      }),
    ).not.toBeInTheDocument()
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
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.setPassword",
      }),
    )
    const user = userEvent.setup()
    const password = await screen.findByLabelText(
      "settings:devBridge.accessPassword",
      { selector: "input" },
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
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.changePassword",
      }),
    )
    fireEvent.change(
      await screen.findByLabelText("settings:devBridge.accessPassword", {
        selector: "input",
      }),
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
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.configure",
      }),
    )
    expect(
      screen.getByRole("switch", { name: "settings:devBridge.scopes.runtime" }),
    ).toBeChecked()
    expect(
      screen.queryByRole("button", { name: "settings:devBridge.revokeRaw" }),
    ).not.toBeInTheDocument()
  })

  it.each(["before", "after"])(
    "keeps the draft recoverable when persistent access ends %s a failed save",
    async (order) => {
      const state = {
        enabled: false,
        scopes: [],
        redaction: "redacted",
        generation: 2,
      }
      const closed = { success: true, hasAccessPassword: true, state }
      sendRuntimeMessageMock
        .mockResolvedValueOnce({
          ...closed,
          hostConnected: true,
          state: {
            ...state,
            enabled: true,
            scopes: ["accounts"],
            persistent: { expiresAt: null },
          },
        })
        .mockResolvedValue(closed)
      renderSettings()
      fireEvent.click(
        await screen.findByRole("button", {
          name: "settings:devBridge.changePassword",
        }),
      )
      fireEvent.click(
        screen.getByRole("button", { name: "common:secret.generate" }),
      )
      const draft = (
        screen.getByLabelText("settings:devBridge.accessPassword", {
          selector: "input",
        }) as HTMLInputElement
      ).value
      const notify = onStorageChangedMock.mock.calls.at(-1)![0]
      const close = () =>
        notify({ [DEV_BRIDGE_SESSION_KEY]: { oldValue: {} } }, "session")
      sendRuntimeMessageMock.mockImplementationOnce(async () => {
        if (order === "before") close()
        return { success: false }
      })
      fireEvent.click(
        screen.getByRole("button", { name: "settings:devBridge.copySave" }),
      )
      if (order === "after") {
        await screen.findByRole("alert")
        await act(async () => close())
      }
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "settings:devBridge.saveClosed",
      )
      expect(
        screen.getByLabelText("settings:devBridge.accessPassword", {
          selector: "input",
        }),
      ).toHaveValue(draft)
      fireEvent.click(
        screen.getByRole("button", { name: "settings:devBridge.saveOnly" }),
      )
      await screen.findByText("settings:devBridge.copyAgain")
      expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          operation: "setAccessPassword",
          password: draft,
        }),
      )
      expect(requestPermissionsMock).not.toHaveBeenCalled()
      fireEvent.click(
        screen.getByRole("button", { name: "common:actions.close" }),
      )
      expect(screen.getByRole("switch")).not.toBeChecked()
    },
  )

  it("returns focus to the guide after a persistent password change clears domains", async () => {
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
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.changePassword",
      }),
    )
    fireEvent.change(
      screen.getByLabelText("settings:devBridge.accessPassword", {
        selector: "input",
      }),
      { target: { value: "changed-synthetic-password" } },
    )
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.changePassword" }),
    )
    expect(
      await within(screen.getByRole("dialog")).findByText(
        "settings:devBridge.passwordChanged",
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("settings:devBridge.permanentActive"),
    ).not.toBeInTheDocument()
    fireEvent.click(
      screen.getByRole("button", { name: "settings:devBridge.done" }),
    )
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "common:secret.guide" }),
      ).toHaveFocus(),
    )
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
      await screen.findByRole("button", {
        name: "settings:devBridge.configure",
      }),
    )
    fireEvent.click(
      await screen.findByRole("switch", {
        name: "settings:devBridge.scopes.runtime",
      }),
    )
    expect(
      await screen.findByText("settings:devBridge.domainsRevoked"),
    ).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )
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
        accounts: [],
        selectionIdentity: "same",
      })
      .mockResolvedValueOnce({
        success: true,
        state: { ...state, enabled: false, scopes: [] },
      })
    const user = userEvent.setup()
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.configure",
      }),
    )
    const duration = await screen.findByRole("combobox", {
      name: "settings:devBridge.duration",
    })
    expect(duration).toHaveAccessibleDescription(
      "settings:devBridge.sessionOnly",
    )
    expect(duration).toHaveTextContent("settings:devBridge.session")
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
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.rawAccount",
      }),
    )
    expect(
      screen.getByRole("combobox", { name: "settings:devBridge.rawDuration" }),
    ).toHaveTextContent("settings:devBridge.fiveMinutes")
    expect(
      screen.getByRole("button", {
        name: /settings:devBridge.unlock(Raw|All)/,
      }),
    ).toBeDisabled()
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )
    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.revoke" }),
    )
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "settings:devBridge.confirmRevoke",
    )
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "settings:devBridge.revoke",
      }),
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
        accounts: [{ ref: 1, accountId: "one" }],
        selectionIdentity: "current",
      })
      .mockResolvedValueOnce({
        success: true,
        rawAccess: { allAccounts: true, expiresAt: null, session: true },
      })
    const user = userEvent.setup()
    renderSettings()
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.configure",
      }),
    )
    const domainDuration = await screen.findByRole("combobox", {
      name: "settings:devBridge.duration",
    })
    expect(domainDuration).toBeDisabled()
    expect(
      screen.getByRole("button", { name: "settings:devBridge.applyDuration" }),
    ).toBeDisabled()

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
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )
    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.rawAccount" }),
    )
    await user.click(
      await screen.findByRole("checkbox", {
        name: /settings:devBridge.allAccounts/,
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
      screen.getByRole("button", {
        name: /settings:devBridge.unlock(Raw|All)/,
      }),
    )
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith({
      action: "devBridge",
      operation: "unlockRaw",
      selectionIdentity: "current",
      accountIds: ["one"],
      duration: "session",
    })
    expect(
      await screen.findByText(/settings:devBridge.allAccounts/),
    ).toBeInTheDocument()
  })

  it("summarizes a dismissed permanent draft without granting until confirmed", async () => {
    const options = {
      success: true,
      selectionIdentity: "current",
      accounts: [{ ref: 1, accountId: "one", username: "Alice" }],
    }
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
      .mockResolvedValueOnce(options)
      .mockResolvedValueOnce(options)
      .mockResolvedValueOnce({
        success: true,
        rawAccess: { accountIds: ["one"], expiresAt: null, session: false },
      })
    const user = userEvent.setup()
    renderSettings()
    const choose = await screen.findByRole("button", {
      name: "settings:devBridge.rawAccount",
    })
    await user.click(choose)
    await user.click(await screen.findByRole("checkbox", { name: /Alice/ }))
    await user.click(screen.getByRole("combobox"))
    await user.click(
      screen.getByRole("option", { name: "settings:devBridge.permanent" }),
    )
    await user.keyboard("{Escape}")
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(2)
    expect(screen.getByText(/settings:devBridge.selected 1/)).toHaveTextContent(
      "settings:devBridge.notGranted",
    )
    expect(screen.getByText(/settings:devBridge.permanent/)).toBeVisible()
    expect(
      screen.queryByText(/settings:devBridge.fiveMinutes/),
    ).not.toBeInTheDocument()
    await user.click(choose)
    expect(await screen.findByRole("checkbox", { name: /Alice/ })).toBeChecked()
    expect(screen.getByRole("combobox")).toHaveTextContent(
      "settings:devBridge.permanent",
    )
    await user.click(
      screen.getByRole("button", { name: /settings:devBridge.unlockAll/ }),
    )
    expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        operation: "unlockRaw",
        duration: "permanent",
        accountIds: ["one"],
      }),
    )
  })

  it("asks for reselection without blaming the account when only the password changed", () => {
    expect(zhCnSettings.devBridge.rawSelectionChanged).toBe(
      "授权条件已变化，请重新选择。",
    )
    expect(enSettings.devBridge.rawSelectionChanged).toBe(
      "Authorization conditions changed. Please choose again.",
    )
  })

  it.each([BRIDGE_ERROR.RawSelectionChanged, BRIDGE_ERROR.ConsentChanged])(
    "requires a new selection after %s at the same local ID",
    async (error) => {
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
          error,
          state,
        })
        .mockResolvedValueOnce(options("replacement"))
        .mockResolvedValueOnce({
          success: true,
          rawAccess: { accountId: "same", expiresAt: null, session: false },
        })
      const user = userEvent.setup()
      renderSettings()
      const selector = await screen.findByRole("button", {
        name: "settings:devBridge.rawAccount",
      })
      await user.click(selector)
      const unlock = screen.getByRole("button", {
        name: /settings:devBridge.unlock(Raw|All)/,
      })
      await user.click(
        await screen.findByRole("checkbox", { name: /original.test/ }),
      )
      await user.click(
        screen.getByRole("combobox", {
          name: "settings:devBridge.rawDuration",
        }),
      )
      await user.click(
        screen.getByRole("option", { name: "settings:devBridge.permanent" }),
      )
      await user.click(unlock)
      expect(sendRuntimeMessageMock).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({
          operation: "unlockRaw",
          accountIds: ["same"],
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
      expect(selector).toHaveAttribute("aria-expanded", "true")
      await user.click(
        await screen.findByRole("checkbox", { name: /replacement.test/ }),
      )
      expect(screen.queryByRole("alert")).not.toBeInTheDocument()
      await user.click(unlock)
      expect(sendRuntimeMessageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          operation: "unlockRaw",
          accountIds: ["same"],
          duration: "permanent",
          selectionIdentity: "replacement",
        }),
      )
      fireEvent.click(
        await screen.findByRole("button", {
          name: "settings:devBridge.commands",
        }),
      )
      expect(await screen.findByText(/replacement.test/)).toBeInTheDocument()
    },
  )

  it("does not carry a selection across a menu refresh with identical account labels", async () => {
    const accounts = [{ ref: 1, accountId: "same", siteType: "New API" }]
    sendRuntimeMessageMock
      .mockResolvedValueOnce({
        success: true,
        hostConnected: true,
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
    const selector = await screen.findByRole("button", {
      name: "settings:devBridge.rawAccount",
    })
    await user.click(selector)
    await user.click(await screen.findByRole("checkbox", { name: /New API/ }))
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )
    await user.click(selector)
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "settings:devBridge.rawSelectionChanged",
    )
    expect(
      screen.getByRole("button", {
        name: /settings:devBridge.unlock(Raw|All)/,
      }),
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
      await screen.findByRole("button", {
        name: "settings:devBridge.rawAccount",
      }),
    )
    const accountOption = await screen.findByRole("checkbox", {
      name: /New API/,
    })
    expect(
      screen.getByRole("checkbox", {
        name: /settings:devBridge.scopes.accounts/,
      }),
    ).toBeInTheDocument()
    await user.click(accountOption)
    await user.click(
      screen.getByRole("button", {
        name: /settings:devBridge.unlock(Raw|All)/,
      }),
    )

    expect(
      screen
        .getAllByRole("status")
        .some((status) =>
          status.textContent?.includes("settings:devBridge.rawAccessActive"),
        ),
    ).toBe(true)
    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.commands",
      }),
    )
    expect(screen.getByText(/New API/)).toBeInTheDocument()
    fireEvent.click(
      screen.getAllByRole("button", { name: "common:actions.close" })[0]!,
    )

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

    fireEvent.click(
      await screen.findByRole("button", {
        name: "settings:devBridge.configure",
      }),
    )
    await user.click(
      await screen.findByRole("button", { name: "settings:devBridge.masked" }),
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
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "settings:devBridge.confirmRevoke",
    )
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(1)
    await user.click(
      screen.getByRole("button", { name: "settings:devBridge.revoke" }),
    )
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "settings:devBridge.revoke",
      }),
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
