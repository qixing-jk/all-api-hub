import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { useRuntimeKeyDisclosure } from "~/features/KeyManagement/components/RuntimeKeyActions/useRuntimeKeyDisclosure"
import {
  AccountRuntimeKeySecretUnavailableError,
  buildAccountKeyResourceRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { buildKeyRevealPermissionError } from "~~/tests/test-utils/accountKeyFixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { createAccount } from "~~/tests/utils/keyManagementFactories"

const { resolveSecret, writeText, success, error, complete, readObservation } =
  vi.hoisted(() => ({
    resolveSecret: vi.fn(),
    writeText: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    complete: vi.fn(),
    readObservation: vi.fn(),
  }))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock("~/services/accounts/utils/apiServiceRequest", () => ({
  resolveDisplayAccountRuntimeKeySecret: resolveSecret,
}))
// Only storage access is stubbed: the module's pure helpers stay real, so the
// suite keeps exercising them instead of failing on a missing mock export.
vi.mock(
  "~/services/siteDetection/siteTypeObservations",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/siteDetection/siteTypeObservations")
      >()
    return {
      ...actual,
      siteTypeObservations: { readForAccount: readObservation },
    }
  },
)
vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: () => ({ complete }),
}))
vi.mock("~/lib/notify", () => ({ default: { success, error } }))

const account = createAccount({ id: "source" })
const key = buildAccountKeyResourceRuntimeKey(account, {
  ref: {
    accountId: account.id,
    siteType: account.siteType,
    scopeKey: "account",
    resourceId: "opaque-id",
  },
  label: "Key",
  secret: "",
})
const renderDisclosure = () =>
  renderHook(({ account }) => useRuntimeKeyDisclosure(account, key), {
    initialProps: { account },
  })

describe("native runtime key disclosure", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resolveSecret
      .mockReset()
      .mockResolvedValue({ ...key, secret: "resolved-private-key" })
    writeText.mockReset().mockResolvedValue(undefined)
    readObservation.mockReset().mockResolvedValue(null)
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })
  })

  it("resolves only after user intent and keeps copied plaintext out of rendered state", async () => {
    const view = renderDisclosure()
    expect(resolveSecret).not.toHaveBeenCalled()
    await act(async () => view.result.current.copy())
    expect(writeText).toHaveBeenCalledWith("resolved-private-key")
    expect(view.result.current.secret).toBeNull()
    expect(success).toHaveBeenCalledTimes(1)
    expect(complete).toHaveBeenCalledWith("success")
    expect(JSON.stringify(complete.mock.calls)).not.toContain(
      "resolved-private-key",
    )
  })

  it.each(["copy", "toggle"] as const)(
    "reuses plaintext after an initial %s for subsequent reveal and copy actions",
    async (firstAction) => {
      const view = renderDisclosure()
      await act(async () => view.result.current[firstAction]())
      if (firstAction === "toggle")
        await act(async () => view.result.current.toggle())
      expect(view.result.current.secret).toBeNull()
      await act(async () => view.result.current.copy())
      await act(async () => view.result.current.toggle())
      expect(view.result.current.secret).toBe("resolved-private-key")
      expect(writeText).toHaveBeenLastCalledWith("resolved-private-key")
      expect(resolveSecret).toHaveBeenCalledOnce()
    },
  )

  it("reveals, hides and reopens a current secret, but clears it after authentication changes", async () => {
    const view = renderDisclosure()
    await act(async () => view.result.current.toggle())
    expect(view.result.current.secret).toBe("resolved-private-key")
    await act(async () => view.result.current.toggle())
    expect(view.result.current.secret).toBeNull()
    await act(async () => view.result.current.toggle())
    expect(resolveSecret).toHaveBeenCalledTimes(1)
    view.rerender({ account: { ...account, token: "replacement-auth" } })
    expect(view.result.current.secret).toBeNull()
    expect(view.result.current.visible).toBe(false)
    resolveSecret.mockResolvedValueOnce({ ...key, secret: "replacement-key" })
    await act(async () => view.result.current.copy())
    expect(writeText).toHaveBeenLastCalledWith("replacement-key")
    expect(resolveSecret).toHaveBeenCalledTimes(2)
  })

  it.each(["change", "unmount"])(
    "ignores pending plaintext after source %s and prevents duplicate reads",
    async (event) => {
      const pending = createDeferred<typeof key>()
      resolveSecret.mockReturnValueOnce(pending.promise)
      const view = renderDisclosure()
      let action: Promise<void>
      act(() => {
        action = view.result.current.copy()
      })
      await act(async () => view.result.current.copy())
      expect(resolveSecret).toHaveBeenCalledTimes(1)
      const signal = atIndex(resolveSecret.mock.calls, 0)[2]
        .abortSignal as AbortSignal
      if (event === "unmount") view.unmount()
      else
        view.rerender({
          account: { ...account, baseUrl: "https://replacement.example" },
        })
      expect(signal.aborted).toBe(true)
      await act(async () => {
        pending.resolve({ ...key, secret: "stale-private-key" })
        await action
      })
      expect(writeText).not.toHaveBeenCalled()
      expect(success).not.toHaveBeenCalled()
      expect(error).not.toHaveBeenCalled()
      expect(complete).toHaveBeenCalledWith("cancelled")
    },
  )

  it.each(["change", "unmount"])(
    "completes cancellation after pending clipboard write and source %s",
    async (event) => {
      const pending = createDeferred<void>()
      writeText.mockReturnValueOnce(pending.promise)
      const view = renderDisclosure()
      let action!: Promise<void>
      await act(async () => {
        action = view.result.current.copy()
      })
      expect(writeText).toHaveBeenCalledOnce()
      if (event === "unmount") view.unmount()
      else view.rerender({ account: { ...account, token: "changed" } })
      await act(async () => {
        pending.resolve()
        await action
      })
      expect(complete).toHaveBeenCalledExactlyOnceWith("cancelled")
      expect(success).not.toHaveBeenCalled()
    },
  )

  it("reports reveal failure without calling it a copy", async () => {
    resolveSecret.mockRejectedValueOnce(new Error("denied"))
    const view = renderDisclosure()
    await act(async () => view.result.current.toggle())
    expect(error).toHaveBeenCalledWith("messages.revealFailed")
    expect(writeText).not.toHaveBeenCalled()
  })

  it("discards resolved plaintext when a refreshed inventory replaces the runtime key snapshot", async () => {
    const view = renderHook(
      ({ runtimeKey }) => useRuntimeKeyDisclosure(account, runtimeKey),
      {
        initialProps: { runtimeKey: key },
      },
    )
    await act(async () => view.result.current.toggle())
    view.rerender({ runtimeKey: { ...key } })
    expect(view.result.current.secret).toBeNull()
    resolveSecret.mockResolvedValueOnce({ ...key, secret: "refreshed-key" })
    await act(async () => view.result.current.copy())
    expect(writeText).toHaveBeenLastCalledWith("refreshed-key")
    expect(resolveSecret).toHaveBeenCalledTimes(2)
  })

  it("treats a rejected resolve as cancellation once the disclosure was aborted", async () => {
    const pending = createDeferred<typeof key>()
    resolveSecret.mockReturnValueOnce(pending.promise)
    const view = renderDisclosure()
    let action!: Promise<void>
    act(() => {
      action = view.result.current.toggle()
    })
    view.unmount()
    await act(async () => {
      pending.reject(
        new DOMException("The operation was aborted", "AbortError"),
      )
      await action
    })
    expect(error).not.toHaveBeenCalled()
    expect(success).not.toHaveBeenCalled()
    expect(complete).toHaveBeenCalledWith("cancelled")
  })

  it("names a mismatched site type when revealing fails", async () => {
    resolveSecret.mockRejectedValueOnce(new Error("denied"))
    readObservation.mockResolvedValueOnce({
      storedSiteType: SITE_TYPES.NEW_API,
      suggestedSiteType: SITE_TYPES.VELOERA,
    })
    const view = renderDisclosure()

    await act(async () => view.result.current.toggle())

    expect(readObservation).toHaveBeenCalledWith(account.id, account.siteType)
    expect(error).toHaveBeenCalledWith(
      "messages.revealFailed messages.keySiteTypeMismatch",
    )
  })

  it.each(["toggle", "copy"] as const)(
    "explains a missing reveal permission on %s",
    async (action) => {
      resolveSecret.mockRejectedValueOnce(buildKeyRevealPermissionError())
      const view = renderDisclosure()
      await act(async () => view.result.current[action]())
      expect(error).toHaveBeenCalledWith(
        "keyManagement:messages.keyRevealPermission",
      )
      expect(writeText).not.toHaveBeenCalled()
      expect(view.result.current.secret).toBeNull()
    },
  )

  it("reports an unavailable secret before copying without suggesting a permission change", async () => {
    resolveSecret.mockRejectedValueOnce(
      new AccountRuntimeKeySecretUnavailableError("unavailable"),
    )
    const view = renderDisclosure()
    await act(async () => view.result.current.copy())
    expect(error).toHaveBeenCalledWith("keyManagement:messages.revealFailed")
    expect(writeText).not.toHaveBeenCalled()
    expect(view.result.current.secret).toBeNull()
  })

  it("places narrow-screen permission guidance above the key controls", async () => {
    vi.stubGlobal("innerWidth", 390)
    try {
      resolveSecret.mockRejectedValueOnce(buildKeyRevealPermissionError())
      const view = renderDisclosure()
      await act(async () => view.result.current.copy())
      expect(error).toHaveBeenCalledWith(
        "keyManagement:messages.keyRevealPermission",
        { position: "top-center" },
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("keeps the plain failure when no site type advice applies", async () => {
    resolveSecret.mockRejectedValueOnce(new Error("denied"))
    readObservation.mockResolvedValueOnce(null)
    const view = renderDisclosure()

    await act(async () => view.result.current.toggle())

    expect(error).toHaveBeenCalledWith("messages.revealFailed")
  })

  it("keeps a clipboard failure unrelated to the site type", async () => {
    writeText.mockRejectedValueOnce(new Error("denied"))
    readObservation.mockResolvedValueOnce({
      storedSiteType: SITE_TYPES.NEW_API,
      suggestedSiteType: SITE_TYPES.VELOERA,
      at: 1,
    })
    const view = renderDisclosure()

    await act(async () => view.result.current.copy())

    expect(error).toHaveBeenCalledWith("common:feedback.copyFailed")
    expect(readObservation).not.toHaveBeenCalled()
  })

  it("reports a failed clipboard operation without exposing the resolved secret", async () => {
    writeText.mockRejectedValueOnce(new Error("denied"))
    const view = renderDisclosure()
    await act(async () => view.result.current.copy())
    expect(error).toHaveBeenCalledWith("common:feedback.copyFailed")
    expect(success).not.toHaveBeenCalled()
    expect(view.result.current.secret).toBeNull()
  })
})
