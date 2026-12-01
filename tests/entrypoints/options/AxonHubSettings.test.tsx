import userEvent from "@testing-library/user-event"
import { useState, type ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import AxonHubSettings from "~/features/BasicSettings/components/tabs/ManagedSite/providers/AxonHubSettings"
import toast from "~/lib/notify"
import settings from "~/locales/en/settings.json"
import { signIn } from "~/services/apiService/axonHub/authSession"
import type { PreferenceWriteResult } from "~/services/preferences/preferencesStore"
import { showUpdateToast } from "~/utils/feedback/preferenceFeedback"
import { testI18n } from "~~/tests/test-utils/i18n"
import { fireEvent, render, screen, waitFor } from "~~/tests/test-utils/render"

testI18n.addResourceBundle(
  "en",
  "settings",
  {
    managedSiteConnection: {
      failed: settings.managedSiteConnection.failed,
    },
  },
  true,
  true,
)

const {
  mockResetAxonHubConfig,
  mockUpdateAxonHubBaseUrl,
  mockUpdateAxonHubConfig,
  mockUpdateAxonHubEmail,
  mockUpdateAxonHubPassword,
  mockedUseUserPreferencesContext,
  showUpdateToastMock,
} = vi.hoisted(() => ({
  mockResetAxonHubConfig: vi.fn(),
  mockUpdateAxonHubBaseUrl: vi.fn(),
  mockUpdateAxonHubConfig: vi.fn(),
  mockUpdateAxonHubEmail: vi.fn(),
  mockUpdateAxonHubPassword: vi.fn(),
  mockedUseUserPreferencesContext: vi.fn(),
  showUpdateToastMock: vi.fn(),
}))

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    (await importOriginal()) as typeof import("~/contexts/UserPreferencesContext")

  return {
    ...actual,
    UserPreferencesProvider: ({ children }: { children: ReactNode }) =>
      children,
    useUserPreferencesContext: () => mockedUseUserPreferencesContext(),
  }
})

vi.mock("~/services/apiService/axonHub/authSession", () => ({
  signIn: vi.fn(),
}))

vi.mock("~/utils/feedback/preferenceFeedback", () => ({
  runPreferenceUpdateWithToast: async ({
    expectedLastUpdated,
    setting,
    update,
  }: {
    expectedLastUpdated: number
    setting: string
    update: (options: { expectedLastUpdated: number }) => Promise<any>
  }) => {
    const result = await update({ expectedLastUpdated })
    showUpdateToastMock(result, setting)
    return result
  },
  getPreferenceWriteFailureMessage: (
    failure: { type: string },
    options?: { fallback?: string },
  ) =>
    failure.type === "stale"
      ? "settings:messages.preferencesChangedExternally"
      : (options?.fallback ?? "settings:messages.updateFailed"),
  showUpdateToast: showUpdateToastMock,
}))

vi.mock("~/lib/notify", () => ({
  default: {
    loading: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
  },
}))

vi.mock("~/components/SettingSection", () => ({
  SettingSection: ({
    children,
    description,
    onReset,
    title,
  }: {
    children: ReactNode
    description: string
    onReset?: () => Promise<PreferenceWriteResult>
    title: string
  }) => (
    <section>
      <h2>{title}</h2>
      <p>{description}</p>
      <button onClick={() => void onReset?.()}>common:actions.reset</button>
      {children}
    </section>
  ),
}))

vi.mock("~/components/ui", async (importOriginal) => {
  const original = await importOriginal<typeof import("~/components/ui")>()

  return {
    ...original,
    Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    CardItem: ({
      description,
      rightContent,
      title,
    }: {
      description?: ReactNode
      rightContent?: ReactNode
      title?: ReactNode
    }) => (
      <div>
        {title ? <div>{title}</div> : null}
        {description ? <div>{description}</div> : null}
        {rightContent}
      </div>
    ),
    CardList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    IconButton: ({
      children,
      onClick,
      "aria-label": ariaLabel,
    }: {
      children: ReactNode
      onClick?: () => void
      disabled?: boolean
      "aria-label"?: string
    }) => (
      <button aria-label={ariaLabel} onClick={() => onClick?.()}>
        {children}
      </button>
    ),
    Input: ({
      disabled,
      "aria-label": ariaLabel,
      id,
      onBlur,
      onChange,
      rightIcon,
      revealable,
      revealLabels,
      type,
      value,
    }: {
      disabled?: boolean
      "aria-label"?: string
      id?: string
      onBlur?: (event: { target: { value: string } }) => void
      onChange?: (event: { target: { value: string } }) => void
      rightIcon?: ReactNode
      revealable?: boolean
      revealLabels?: { show: string; hide: string }
      type?: string
      value?: string
    }) => {
      const [isRevealed, setIsRevealed] = useState(false)
      const inputType =
        revealable && type === "password" && isRevealed ? "text" : type

      return (
        <div>
          <input
            disabled={disabled}
            id={id}
            aria-label={ariaLabel}
            type={inputType}
            value={value}
            onBlur={(event) =>
              onBlur?.({ target: { value: event.currentTarget.value } })
            }
            onChange={(event) =>
              onChange?.({ target: { value: event.currentTarget.value } })
            }
          />
          {revealable && type === "password" ? (
            <button
              type="button"
              aria-label={isRevealed ? revealLabels?.hide : revealLabels?.show}
              onClick={() => setIsRevealed((current) => !current)}
            />
          ) : null}
          {rightIcon}
        </div>
      )
    },
  }
})

const mockedSignIn = signIn as ReturnType<typeof vi.fn>
const mockedShowUpdateToast = showUpdateToast as ReturnType<typeof vi.fn>

const createContextValue = (overrides: Record<string, unknown> = {}) => ({
  preferences: { lastUpdated: 1 },
  axonHubBaseUrl: "https://axonhub.example",
  axonHubEmail: "admin@example.com",
  axonHubPassword: "password",
  updateAxonHubBaseUrl: mockUpdateAxonHubBaseUrl,
  updateAxonHubConfig: mockUpdateAxonHubConfig,
  updateAxonHubEmail: mockUpdateAxonHubEmail,
  updateAxonHubPassword: mockUpdateAxonHubPassword,
  resetAxonHubConfig: mockResetAxonHubConfig,
  ...overrides,
})

const createDeferred = <T,>() => {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return { promise, resolve, reject }
}

describe("AxonHubSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()

    mockResetAxonHubConfig.mockResolvedValue({ ok: true, preferences: {} })
    mockUpdateAxonHubBaseUrl.mockResolvedValue({ ok: true, preferences: {} })
    mockUpdateAxonHubConfig.mockResolvedValue({ ok: true, preferences: {} })
    mockUpdateAxonHubEmail.mockResolvedValue({ ok: true, preferences: {} })
    mockUpdateAxonHubPassword.mockResolvedValue({ ok: true, preferences: {} })
    mockedSignIn.mockResolvedValue({ accessToken: "token" })
    mockedUseUserPreferencesContext.mockReturnValue(createContextValue())
  })

  it("gives every connection field its visible setting name", () => {
    render(<AxonHubSettings />)

    expect(
      screen.getByRole("textbox", {
        name: "settings:managedSiteConnection.fields.baseUrl",
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("textbox", {
        name: "settings:axonHub.fields.emailLabel",
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByLabelText("settings:axonHub.fields.passwordLabel"),
    ).toHaveAttribute("type", "password")
  })

  it("trims persisted field updates, skips unchanged values, and resets", async () => {
    render(<AxonHubSettings />)

    expect(screen.getByText("settings:axonHub.cors.title")).toBeInTheDocument()
    expect(
      screen.getByText("settings:axonHub.cors.description"),
    ).toBeInTheDocument()

    const baseUrlInput = screen.getByLabelText(
      "settings:managedSiteConnection.fields.baseUrl",
    )
    fireEvent.change(baseUrlInput, {
      target: { value: "  https://new-axonhub.example  " },
    })
    fireEvent.blur(baseUrlInput)

    await waitFor(() => {
      expect(mockUpdateAxonHubBaseUrl).toHaveBeenCalledWith(
        "https://new-axonhub.example",
        {
          expectedLastUpdated: 1,
        },
      )
    })
    expect(mockedShowUpdateToast).toHaveBeenCalledWith(
      expect.objectContaining({ ok: true }),
      "settings:managedSiteConnection.fields.baseUrl",
    )

    const emailInput = screen.getByLabelText(
      "settings:axonHub.fields.emailLabel",
    )
    fireEvent.change(emailInput, { target: { value: "  admin@example.com  " } })
    fireEvent.blur(emailInput)
    expect(mockUpdateAxonHubEmail).not.toHaveBeenCalled()

    const passwordInput = screen.getByLabelText(
      "settings:axonHub.fields.passwordLabel",
    )
    fireEvent.change(passwordInput, { target: { value: "next-password" } })
    fireEvent.blur(passwordInput)

    await waitFor(() => {
      expect(mockUpdateAxonHubPassword).toHaveBeenCalledWith("next-password", {
        expectedLastUpdated: 1,
      })
    })

    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.reset" }),
    )

    await waitFor(() => {
      expect(mockResetAxonHubConfig).toHaveBeenCalledTimes(1)
    })
  })

  it("toggles password visibility and refreshes clean local values from context", async () => {
    let contextValue = createContextValue()
    mockedUseUserPreferencesContext.mockImplementation(() => contextValue)

    const { rerender } = render(<AxonHubSettings />)

    const passwordInput = screen.getByLabelText(
      "settings:axonHub.fields.passwordLabel",
    )
    expect(passwordInput).toHaveAttribute("type", "password")

    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:axonHub.fields.showPassword",
      }),
    )
    expect(passwordInput).toHaveAttribute("type", "text")

    contextValue = createContextValue({
      preferences: { lastUpdated: 2 },
      axonHubBaseUrl: "https://updated.example",
      axonHubEmail: "updated@example.com",
      axonHubPassword: "updated-password",
    })

    rerender(<AxonHubSettings />)

    await waitFor(() => {
      expect(
        screen.getByLabelText("settings:managedSiteConnection.fields.baseUrl"),
      ).toHaveValue("https://updated.example")
      expect(
        screen.getByLabelText("settings:axonHub.fields.emailLabel"),
      ).toHaveValue("updated@example.com")
      expect(
        screen.getByLabelText("settings:axonHub.fields.passwordLabel"),
      ).toHaveValue("updated-password")
    })
  })

  it("persists a changed email value on blur", async () => {
    render(<AxonHubSettings />)

    const emailInput = screen.getByLabelText(
      "settings:axonHub.fields.emailLabel",
    )
    fireEvent.change(emailInput, {
      target: { value: "  updated-admin@example.com  " },
    })
    fireEvent.blur(emailInput)

    await waitFor(() => {
      expect(mockUpdateAxonHubEmail).toHaveBeenCalledWith(
        "updated-admin@example.com",
        {
          expectedLastUpdated: 1,
        },
      )
    })
    expect(mockedShowUpdateToast).toHaveBeenCalledWith(
      expect.objectContaining({ ok: true }),
      "settings:axonHub.fields.emailLabel",
    )
  })

  it("shows a missing-fields error without signing in", () => {
    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({
        axonHubBaseUrl: "",
        axonHubEmail: "admin@example.com",
        axonHubPassword: "",
      }),
    )

    render(<AxonHubSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:managedSiteConnection.check",
      }),
    )

    expect(toast.error).toHaveBeenCalledWith(
      "settings:axonHub.validation.missingFields",
    )
    expect(mockedSignIn).not.toHaveBeenCalled()
    expect(mockUpdateAxonHubConfig).not.toHaveBeenCalled()
  })

  it("disables edits during checking, suppresses duplicate clicks, and restores on success", async () => {
    const deferredSignIn = createDeferred<{ accessToken: string }>()
    mockedSignIn.mockReturnValue(deferredSignIn.promise)

    render(<AxonHubSettings />)

    fireEvent.change(
      screen.getByLabelText("settings:managedSiteConnection.fields.baseUrl"),
      {
        target: { value: "  https://validated.example  " },
      },
    )
    fireEvent.change(
      screen.getByLabelText("settings:axonHub.fields.emailLabel"),
      {
        target: { value: "  validated@example.com  " },
      },
    )
    fireEvent.change(
      screen.getByLabelText("settings:axonHub.fields.passwordLabel"),
      {
        target: { value: "validated-password" },
      },
    )

    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:managedSiteConnection.check",
      }),
    )

    await waitFor(() => {
      expect(mockedSignIn).toHaveBeenCalledWith({
        baseUrl: "https://validated.example",
        email: "validated@example.com",
        password: "validated-password",
      })
    })
    const validatingButton = screen.getByRole("button", {
      name: "settings:managedSiteConnection.checking",
    })
    expect(validatingButton).toBeDisabled()
    expect(validatingButton).toHaveAttribute("aria-busy", "true")
    expect(
      screen.getByRole("button", { name: "common:actions.reset" }),
    ).not.toHaveAttribute("aria-busy")

    fireEvent.click(validatingButton)
    expect(mockedSignIn).toHaveBeenCalledTimes(1)

    expect(
      screen.getByLabelText("settings:axonHub.fields.emailLabel"),
    ).toBeDisabled()
    deferredSignIn.resolve({ accessToken: "token" })

    await waitFor(() => {
      expect(mockUpdateAxonHubConfig).not.toHaveBeenCalled()
      expect(toast.success).toHaveBeenCalledWith(
        "settings:managedSiteConnection.success",
        expect.objectContaining({ id: expect.any(String) }),
      )
    })

    const restoredButton = screen.getByRole("button", {
      name: "settings:managedSiteConnection.check",
    })
    expect(
      screen.getByLabelText("settings:axonHub.fields.emailLabel"),
    ).toHaveValue("validated@example.com")
    expect(restoredButton).toBeEnabled()
    expect(restoredButton).not.toHaveAttribute("aria-busy")
  })

  it("saves edited credentials before a failed connection check without saving again", async () => {
    const user = userEvent.setup()
    mockedSignIn.mockRejectedValue(new Error("invalid credentials"))
    render(<AxonHubSettings />)

    const password = screen.getByLabelText(
      "settings:axonHub.fields.passwordLabel",
    )
    await user.clear(password)
    await user.type(password, "  new password  ")
    await user.click(
      screen.getByRole("button", {
        name: "settings:managedSiteConnection.check",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("settings:axonHub.validation.failed"),
        expect.objectContaining({ id: expect.any(String) }),
      )
    })
    expect(mockUpdateAxonHubPassword).toHaveBeenCalledWith("  new password  ", {
      expectedLastUpdated: 1,
    })
    expect(mockedSignIn).toHaveBeenCalledWith(
      expect.objectContaining({
        password: "  new password  ",
      }),
    )
    expect(password).toHaveValue("  new password  ")
    expect(mockUpdateAxonHubConfig).not.toHaveBeenCalled()
  })

  it("surfaces sign-in failures without overwriting saved config", async () => {
    mockedSignIn.mockRejectedValue(new Error("invalid credentials"))

    render(<AxonHubSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:managedSiteConnection.check",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("settings:axonHub.validation.failed"),
        expect.objectContaining({ id: expect.any(String) }),
      )
    })
    expect(mockUpdateAxonHubConfig).not.toHaveBeenCalled()
  })

  it("uses a CORS setup toast for browser-origin AxonHub validation failures", async () => {
    mockedSignIn.mockRejectedValue(
      new Error("AxonHub sign-in failed (HTTP 403)"),
    )

    render(<AxonHubSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "settings:managedSiteConnection.check",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("settings:axonHub.validation.corsFailed"),
        expect.objectContaining({ id: expect.any(String) }),
      )
    })
    expect(mockUpdateAxonHubConfig).not.toHaveBeenCalled()
  })
})
