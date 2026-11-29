import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import React from "react"
import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest"

import { TempWindowFallbackReminderDialog } from "~/features/AccountManagement/components/TempWindowFallbackReminderDialog"
import type { TempWindowFallbackIssue } from "~/features/AccountManagement/utils/tempWindowFallbackReminder"
import { TEMP_WINDOW_HEALTH_STATUS_CODES } from "~/types"

const {
  getProtectionBypassUiVariantMock,
  openSettingsTabMock,
  openProtectionBypassHistoryMock,
  protectionBypassVariants,
} = vi.hoisted(() => ({
  getProtectionBypassUiVariantMock: vi.fn(),
  openSettingsTabMock: vi.fn().mockResolvedValue(undefined),
  openProtectionBypassHistoryMock: vi.fn().mockResolvedValue(undefined),
  protectionBypassVariants: {
    TempWindowOnly: "temp-window-only",
    TempWindowWithCookieInterceptor: "temp-window-cookie-interceptor",
  },
}))

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>()

  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, options?: Record<string, unknown>) =>
        JSON.stringify({
          key,
          options,
        }),
    }),
  }
})

vi.mock("~/components/ui", () => ({
  Button: ({
    children,
    onClick,
    variant,
  }: {
    children: React.ReactNode
    onClick?: () => void
    variant?: string
  }) => (
    <button type="button" data-variant={variant} onClick={onClick}>
      {children}
    </button>
  ),
  WorkflowTransitionButton: ({
    children,
    onClick,
    variant,
  }: {
    children: React.ReactNode
    onClick?: () => void
    variant?: string
  }) => (
    <button type="button" data-variant={variant} onClick={onClick}>
      {children}
    </button>
  ),
  Heading4: ({ children }: { children: React.ReactNode }) => (
    <h4>{children}</h4>
  ),
  Modal: ({
    children,
    footer,
    header,
    isOpen,
    onClose,
  }: {
    children: React.ReactNode
    footer?: React.ReactNode
    header?: React.ReactNode
    isOpen: boolean
    onClose?: () => void
  }) => (
    <section data-open={String(isOpen)}>
      <button type="button" onClick={onClose}>
        modal close
      </button>
      <div>{header}</div>
      <div>{children}</div>
      <div>{footer}</div>
    </section>
  ),
}))

vi.mock("~/utils/browser/protectionBypass", () => ({
  getProtectionBypassUiVariant: () => getProtectionBypassUiVariantMock(),
  ProtectionBypassUiVariants: protectionBypassVariants,
}))

vi.mock("~/utils/navigation", () => ({
  openSettingsTab: (...args: unknown[]) => openSettingsTabMock(...args),
  openProtectionBypassHistory: openProtectionBypassHistoryMock,
}))

describe("TempWindowFallbackReminderDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getProtectionBypassUiVariantMock.mockReturnValue(
      protectionBypassVariants.TempWindowOnly,
    )
  })

  it("keeps Settings actions scoped to disabled and permission issues", () => {
    expectTypeOf<TempWindowFallbackIssue["code"]>().toEqualTypeOf<
      | typeof TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED
      | typeof TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED
    >()
  })

  it("renders the permission-required copy for the cookie-interceptor variant and opens settings", async () => {
    const onClose = vi.fn()
    getProtectionBypassUiVariantMock.mockReturnValue(
      protectionBypassVariants.TempWindowWithCookieInterceptor,
    )

    render(
      <TempWindowFallbackReminderDialog
        isOpen
        issue={{
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED,
          accountId: "acc-1",
          accountName: "Relay",
          settingsTab: "permissions",
        }}
        onClose={onClose}
        onNeverRemind={vi.fn()}
      />,
    )

    expect(
      screen.getByText(
        JSON.stringify({
          key: "shieldBypass:tempWindowFallbackReminder.titleWithCookieInterceptor",
        }),
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        JSON.stringify({
          key: "shieldBypass:tempWindowFallbackReminder.descriptionPermissionWithCookieInterceptor",
          options: { accountName: "Relay" },
        }),
      ),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: JSON.stringify({
          key: "shieldBypass:tempWindowFallbackReminder.actions.openSettings",
        }),
      }),
    )

    await waitFor(() => {
      expect(openSettingsTabMock).toHaveBeenCalledWith("permissions", {
        preserveHistory: true,
      })
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole("button", { name: "modal close" }))

    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it("renders the disabled temp-window-only copy and closes after never-remind resolves", async () => {
    const onClose = vi.fn()
    const onNeverRemind = vi.fn().mockResolvedValue(undefined)

    render(
      <TempWindowFallbackReminderDialog
        isOpen
        issue={{
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
          accountId: "acc-2",
          accountName: "Blocked account",
          settingsTab: "refresh",
          settingsAnchor: "shield-settings",
        }}
        onClose={onClose}
        onNeverRemind={onNeverRemind}
      />,
    )

    expect(
      screen.getByText(
        JSON.stringify({
          key: "shieldBypass:tempWindowFallbackReminder.titleTempWindowOnly",
        }),
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        JSON.stringify({
          key: "shieldBypass:tempWindowFallbackReminder.descriptionDisabledTempWindowOnly",
          options: { accountName: "Blocked account" },
        }),
      ),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: JSON.stringify({
          key: "shieldBypass:tempWindowFallbackReminder.actions.notNow",
        }),
      }),
    )

    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(
      screen.getByRole("button", {
        name: JSON.stringify({
          key: "shieldBypass:tempWindowFallbackReminder.actions.neverRemind",
        }),
      }),
    )

    await waitFor(() => {
      expect(onNeverRemind).toHaveBeenCalledTimes(1)
    })
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(openSettingsTabMock).not.toHaveBeenCalled()
  })

  it("opens the shield settings anchor when temp-window fallback is disabled", async () => {
    const onClose = vi.fn()

    render(
      <TempWindowFallbackReminderDialog
        isOpen
        issue={{
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
          accountId: "acc-4",
          accountName: "Blocked account",
          settingsTab: "refresh",
          settingsAnchor: "shield-settings",
        }}
        onClose={onClose}
        onNeverRemind={vi.fn()}
      />,
    )

    fireEvent.click(
      screen.getByRole("button", {
        name: JSON.stringify({
          key: "shieldBypass:tempWindowFallbackReminder.actions.openSettings",
        }),
      }),
    )

    await waitFor(() => {
      expect(openSettingsTabMock).toHaveBeenCalledWith("refresh", {
        anchor: "shield-settings",
        preserveHistory: true,
      })
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("opens diagnostic history from the reminder without changing preferences", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const onNeverRemind = vi.fn()
    render(
      <TempWindowFallbackReminderDialog
        isOpen
        issue={{
          code: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
          accountId: "acc-1",
          accountName: "Relay",
          settingsTab: "refresh",
          settingsAnchor: "shield-settings",
        }}
        onClose={onClose}
        onNeverRemind={onNeverRemind}
      />,
    )

    await user.click(
      screen.getByRole("button", {
        name: JSON.stringify({ key: "shieldBypass:history.open" }),
      }),
    )

    expect(openProtectionBypassHistoryMock).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onNeverRemind).not.toHaveBeenCalled()
    expect(openSettingsTabMock).not.toHaveBeenCalled()
  })

  it.each([
    {
      issueCode: TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED,
      variant: protectionBypassVariants.TempWindowOnly,
      titleKey: "shieldBypass:tempWindowFallbackReminder.titleTempWindowOnly",
      descriptionKey:
        "shieldBypass:tempWindowFallbackReminder.descriptionPermissionTempWindowOnly",
    },
    {
      issueCode: TEMP_WINDOW_HEALTH_STATUS_CODES.DISABLED,
      variant: protectionBypassVariants.TempWindowWithCookieInterceptor,
      titleKey:
        "shieldBypass:tempWindowFallbackReminder.titleWithCookieInterceptor",
      descriptionKey:
        "shieldBypass:tempWindowFallbackReminder.descriptionDisabledWithCookieInterceptor",
    },
  ])(
    "renders the expected copy for $descriptionKey",
    ({ descriptionKey, issueCode, titleKey, variant }) => {
      getProtectionBypassUiVariantMock.mockReturnValue(variant)

      render(
        <TempWindowFallbackReminderDialog
          isOpen
          issue={{
            code: issueCode,
            accountId: "acc-3",
            accountName: "Variant account",
            settingsTab:
              issueCode === TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED
                ? "permissions"
                : "refresh",
            settingsAnchor:
              issueCode === TEMP_WINDOW_HEALTH_STATUS_CODES.PERMISSION_REQUIRED
                ? undefined
                : "shield-settings",
          }}
          onClose={vi.fn()}
          onNeverRemind={vi.fn()}
        />,
      )

      expect(
        screen.getByText(
          JSON.stringify({
            key: titleKey,
          }),
        ),
      ).toBeInTheDocument()
      expect(
        screen.getByText(
          JSON.stringify({
            key: descriptionKey,
            options: { accountName: "Variant account" },
          }),
        ),
      ).toBeInTheDocument()
    },
  )
})
