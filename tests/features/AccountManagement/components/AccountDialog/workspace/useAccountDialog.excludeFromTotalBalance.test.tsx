import { http, HttpResponse } from "msw"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DIALOG_MODES } from "~/constants/dialogModes"
import { useAccountDialog } from "~/features/AccountManagement/components/AccountDialog/workspace/useAccountDialog"
import { PROTECTION_BYPASS_EXECUTION_VERSION } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { server } from "~~/tests/msw/server"
import { accountStorageTestSurface as accountStorage } from "~~/tests/test-utils/accountStorageTestSurface"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

const { mockOpenWithAccount, mockOpenDefaultTokenQuickCreateDialogForAccount } =
  vi.hoisted(() => ({
    mockOpenWithAccount: vi.fn(),
    mockOpenDefaultTokenQuickCreateDialogForAccount: vi.fn(),
  }))

vi.mock("~/lib/notify", () => ({
  default: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(),
  },
}))

vi.mock("~/features/ManagedSiteChannels/editor/ChannelDialog", () => ({
  ChannelDialogProvider: ({ children }: { children: ReactNode }) => children,
  useChannelDialog: () => ({
    openWithAccount: mockOpenWithAccount,
    openDefaultTokenQuickCreateDialogForAccount:
      mockOpenDefaultTokenQuickCreateDialogForAccount,
  }),
}))

vi.mock("~/services/protectionBypass/client", () => ({
  withProtectionBypassUserCommand: async (
    command: unknown,
    surface: unknown,
    work: (execution: unknown) => Promise<unknown>,
  ) =>
    work({
      version: PROTECTION_BYPASS_EXECUTION_VERSION,
      kind: "user_command",
      command,
      surface,
    }),
}))

vi.mock("~/utils/browser/tabs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser/tabs")>()
  return {
    ...actual,
    getActiveTabs: vi.fn(async () => []),
    onTabActivated: vi.fn(() => () => {}),
    onTabUpdated: vi.fn(() => () => {}),
  }
})
vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()
  return { ...actual, sendRuntimeMessage: vi.fn() }
})

describe("useAccountDialog aggregate exclusion flags", () => {
  beforeEach(async () => {
    server.resetHandlers()
    // An unknown site type re-runs site detection, which probes these endpoints
    // before falling back to the page title. Answer them locally so the suite
    // never depends on the network for a detection result.
    server.use(
      http.get(
        "https://api.example.com/api/health",
        () => new HttpResponse(null, { status: 404 }),
      ),
      http.get(/\/api\/user\/info$/, () =>
        HttpResponse.json({ message: "not found" }, { status: 404 }),
      ),
      http.get(/\/api\/v1\/auth\/me$/, () =>
        HttpResponse.json({ message: "not found" }, { status: 404 }),
      ),
      http.get(/\/api\/status$/, () =>
        HttpResponse.json({ message: "not found" }, { status: 404 }),
      ),
      http.get("https://api.example.com", () =>
        HttpResponse.html("<html><title>Unbranded Console</title></html>"),
      ),
      http.get("https://api.example.com/api/log/self/stat", () =>
        HttpResponse.json(
          { success: false, message: "fetch failed" },
          { status: 500 },
        ),
      ),
    )
    await accountStorage.clearAllData()
  })

  it("persists the balance exclusion flag on update", async () => {
    server.use(
      http.get("https://api.example.com/api/log/self", () =>
        HttpResponse.json(
          { success: false, message: "fetch failed" },
          { status: 500 },
        ),
      ),
      http.get("https://api.example.com/api/user/self", () =>
        HttpResponse.json(
          { success: false, message: "fetch failed" },
          { status: 500 },
        ),
      ),
    )

    const accountId = await accountStorage.addAccount({
      site_name: "Test",
      site_url: "https://api.example.com",
      health: { status: SiteHealthStatus.Healthy },
      site_type: "unknown",
      exchange_rate: 7,
      account_info: {
        id: "1",
        access_token: "token",
        username: "user",
        quota: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
      last_sync_time: 0,
      notes: "",
      tagIds: [],
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig(),
      excludeFromTotalBalance: false,
      excludeFromTodayIncome: false,
    } as any)

    const onClose = vi.fn()
    const onSuccess = vi.fn()
    const account = { id: accountId } as any

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.EDIT,
        account,
        isOpen: true,
        onClose,
        onSuccess,
      }),
    )

    await waitFor(() => {
      expect(result.current.state.siteName).toBe("Test")
    })

    await act(async () => {
      result.current.setters.setExcludeFromTotalBalance(true)
    })

    await act(async () => {
      await result.current.handlers.handleSaveAccount()
    })

    const updated = await accountStorage.getAccountById(accountId)
    expect(updated?.excludeFromTotalBalance).toBe(true)
  })

  it("persists the today income exclusion flag on update", async () => {
    server.use(
      http.get("https://api.example.com/api/log/self", () =>
        HttpResponse.json(
          { success: false, message: "fetch failed" },
          { status: 500 },
        ),
      ),
      http.get("https://api.example.com/api/user/self", () =>
        HttpResponse.json(
          { success: false, message: "fetch failed" },
          { status: 500 },
        ),
      ),
    )

    const accountId = await accountStorage.addAccount({
      site_name: "Test",
      site_url: "https://api.example.com",
      health: { status: SiteHealthStatus.Healthy },
      site_type: "unknown",
      exchange_rate: 7,
      account_info: {
        id: "1",
        access_token: "token",
        username: "user",
        quota: 0,
        today_prompt_tokens: 0,
        today_completion_tokens: 0,
        today_quota_consumption: 0,
        today_requests_count: 0,
        today_income: 0,
      },
      last_sync_time: 0,
      notes: "",
      tagIds: [],
      authType: AuthTypeEnum.AccessToken,
      checkIn: buildCheckInConfig(),
      excludeFromTotalBalance: false,
      excludeFromTodayIncome: false,
    } as any)

    const account = { id: accountId } as any

    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.EDIT,
        account,
        isOpen: true,
        onClose: vi.fn(),
        onSuccess: vi.fn(),
      }),
    )

    await waitFor(() => {
      expect(result.current.state.siteName).toBe("Test")
    })

    await act(async () => {
      result.current.setters.setExcludeFromTodayIncome(true)
    })

    await act(async () => {
      await result.current.handlers.handleSaveAccount()
    })

    const updated = await accountStorage.getAccountById(accountId)
    expect(updated?.excludeFromTodayIncome).toBe(true)
  })
})
