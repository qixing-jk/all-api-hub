import { beforeEach, describe, expect, it, vi } from "vitest"

import { DIALOG_MODES } from "~/constants/dialogModes"
import { SITE_TYPES } from "~/constants/siteType"
import { createEmptyAccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/models"
import { useAccountDialog } from "~/features/AccountManagement/components/AccountDialog/workspace/useAccountDialog"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

const { detect } = vi.hoisted(() => ({ detect: vi.fn() }))
vi.mock("~/services/accounts/accountAutoDetection", () => ({
  autoDetectAccount: detect,
}))
vi.mock("~/utils/browser/tabs", async (original) => ({
  ...(await original<typeof import("~/utils/browser/tabs")>()),
  getActiveTabs: vi.fn(async () => []),
  onTabActivated: vi.fn(() => vi.fn()),
  onTabUpdated: vi.fn(() => vi.fn()),
}))

describe("TeamoRouter account draft credential ownership", () => {
  beforeEach(() => vi.clearAllMocks())
  it("prepares the successful console-only draft for a persistent credential handoff", async () => {
    detect.mockResolvedValueOnce({
      kind: "detected",
      success: true,
      data: {
        siteType: SITE_TYPES.TEAMO_ROUTER,
        userId: "u-owner",
        username: "owner@example.com",
        siteName: "TeamoRouter",
        exchangeRate: 7.2,
        accessToken: "teamorouter-console:session",
        checkIn: createEmptyAccountDialogDraft().checkIn,
      },
    })
    const { result } = renderHook(() =>
      useAccountDialog({
        mode: DIALOG_MODES.ADD,
        isOpen: true,
        onClose: vi.fn(),
      }),
    )
    await waitFor(() => expect(result.current).toBeTruthy())
    await act(async () =>
      result.current.handlers.handleUrlChange("https://teamorouter.com"),
    )
    await act(async () => result.current.handlers.handleAutoDetect())
    expect(result.current.state.detectionError).toBeNull()
    expect(result.current.state.tokenRecoveryState).toMatchObject({
      url: "https://teamorouter.com",
      draft: { userId: "u-owner", accessToken: "teamorouter-console:session" },
    })
  })
  it.each(["sk-teamo-replacement", ""])(
    "keeps an API key edit made during console acquisition (%s)",
    async (replacement) => {
      let resolve!: (value: unknown) => void
      detect.mockReturnValueOnce(
        new Promise((done) => {
          resolve = done
        }),
      )
      const { result } = renderHook(() =>
        useAccountDialog({
          mode: DIALOG_MODES.ADD,
          isOpen: true,
          onClose: vi.fn(),
        }),
      )
      await waitFor(() => expect(result.current).toBeTruthy())
      await act(async () =>
        result.current.handlers.handleUrlChange("https://teamorouter.com"),
      )
      await act(async () =>
        result.current.setters.setSiteType(SITE_TYPES.TEAMO_ROUTER),
      )
      await act(async () =>
        result.current.setters.setAccessToken("sk-teamo-original"),
      )
      let pending!: Promise<void>
      await act(async () => {
        pending = result.current.handlers.handleAutoDetect()
      })
      await waitFor(() => expect(detect).toHaveBeenCalledOnce())
      expect(detect.mock.calls[0]?.[4]?.existingAccount).toMatchObject({
        userId: "",
        accessToken: "sk-teamo-original",
      })
      await act(async () => result.current.setters.setAccessToken(replacement))
      await act(async () => {
        resolve({
          kind: "detected",
          success: true,
          data: {
            siteType: SITE_TYPES.TEAMO_ROUTER,
            userId: "u-owner",
            username: "owner@example.com",
            siteName: "TeamoRouter",
            exchangeRate: 7.2,
            accessToken:
              'teamorouter-credentials:{"apiKey":"sk-teamo-original","consoleToken":"new-session"}',
            checkIn: createEmptyAccountDialogDraft().checkIn,
          },
        })
        await pending
      })
      expect(result.current.state.accessToken).toBe(replacement)
      expect(result.current.state.userId).toBe("")
    },
  )
})
