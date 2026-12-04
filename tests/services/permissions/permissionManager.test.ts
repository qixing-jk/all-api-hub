import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  COOKIE_INTERCEPTOR_PERMISSIONS,
  ensurePermissionsDetailed,
  hasCookieInterceptorPermissions,
  hasPermission,
  hasPermissions,
  isPermissionDeclared,
  onOptionalPermissionsChanged,
  OPTIONAL_PERMISSION_IDS,
  OPTIONAL_PERMISSIONS,
  removePermissionDetailed,
  requestPermissionDetailed,
} from "~/services/permissions/permissionManager"
import { getManifest } from "~/utils/browser/runtime"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const {
  containsPermissionsMock,
  requestPermissionsDetailedMock,
  removePermissionsDetailedMock,
  permissionsAddedCallbacks,
  permissionsRemovedCallbacks,
  unsubscribeAddedMock,
  unsubscribeRemovedMock,
} = vi.hoisted(() => ({
  containsPermissionsMock: vi.fn(),
  requestPermissionsDetailedMock: vi.fn(),
  removePermissionsDetailedMock: vi.fn(),
  permissionsAddedCallbacks: [] as Array<(permissions: any) => void>,
  permissionsRemovedCallbacks: [] as Array<(permissions: any) => void>,
  unsubscribeAddedMock: vi.fn(),
  unsubscribeRemovedMock: vi.fn(),
}))

vi.mock("~/utils/browser/permissions", () => ({
  containsPermissions: containsPermissionsMock,
  onPermissionsAdded: vi.fn((callback: (permissions: any) => void) => {
    permissionsAddedCallbacks.push(callback)
    return unsubscribeAddedMock
  }),
  onPermissionsRemoved: vi.fn((callback: (permissions: any) => void) => {
    permissionsRemovedCallbacks.push(callback)
    return unsubscribeRemovedMock
  }),
  removePermissionsDetailed: removePermissionsDetailedMock,
  requestPermissionsDetailed: requestPermissionsDetailedMock,
}))
vi.mock("~/utils/browser/runtime", () => ({
  getManifest: vi.fn(() => ({
    optional_permissions: [
      "cookies",
      "webRequest",
      "clipboardRead",
      "notifications",
      "bookmarks",
      "nativeMessaging",
    ],
  })),
}))

describe("permissionManager", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    permissionsAddedCallbacks.length = 0
    permissionsRemovedCallbacks.length = 0
  })

  it("distinguishes declared permissions from unsupported build capabilities", () => {
    expect(isPermissionDeclared("bookmarks")).toBe(true)
    expect(containsPermissionsMock).not.toHaveBeenCalled()
    vi.mocked(getManifest).mockReturnValueOnce({
      manifest_version: 2,
      name: "Safari",
      version: "1.0.0",
      permissions: ["cookies"],
      optional_permissions: [],
    })
    expect(isPermissionDeclared("notifications")).toBe(false)
    vi.mocked(getManifest).mockReturnValueOnce({
      manifest_version: 3,
      name: "Required permissions variant",
      version: "1.0.0",
      permissions: ["bookmarks"],
    })
    expect(isPermissionDeclared("bookmarks")).toBe(true)
  })

  it("reads optional permissions from the manifest and builds cookie interceptor defaults", () => {
    expect(OPTIONAL_PERMISSIONS).toEqual([
      "cookies",
      "webRequest",
      "clipboardRead",
      "notifications",
      "bookmarks",
    ])
    expect(OPTIONAL_PERMISSION_IDS.Bookmarks).toBe("bookmarks")
    expect(COOKIE_INTERCEPTOR_PERMISSIONS).toEqual([
      OPTIONAL_PERMISSION_IDS.Cookies,
      OPTIONAL_PERMISSION_IDS.WebRequest,
      OPTIONAL_PERMISSION_IDS.WebRequestBlocking,
    ])
  })

  it("handles manifests without an optional permissions list", async () => {
    vi.mocked(getManifest).mockReturnValueOnce({
      manifest_version: 3,
      name: "Minimal manifest",
      version: "1.0.0",
      permissions: [],
    })
    vi.resetModules()

    const { OPTIONAL_PERMISSIONS: optionalPermissions } =
      await import("~/services/permissions/permissionManager")

    expect(optionalPermissions).toEqual([])
  })

  it("wraps single-permission checks, requests, and removals", async () => {
    containsPermissionsMock.mockResolvedValueOnce(true)
    requestPermissionsDetailedMock.mockResolvedValueOnce({
      success: true,
    })
    removePermissionsDetailedMock.mockResolvedValueOnce({
      success: false,
      failureReason: "api_exception",
    })

    await expect(hasPermission("cookies")).resolves.toBe(true)
    await expect(requestPermissionDetailed("clipboardRead")).resolves.toEqual({
      success: true,
    })
    await expect(removePermissionDetailed("webRequest")).resolves.toEqual({
      success: false,
      failureReason: "api_exception",
    })

    expect(containsPermissionsMock).toHaveBeenCalledWith({
      permissions: ["cookies"],
    })
    expect(requestPermissionsDetailedMock).toHaveBeenCalledWith({
      permissions: ["clipboardRead"],
    })
    expect(removePermissionsDetailedMock).toHaveBeenCalledWith({
      permissions: ["webRequest"],
    })
  })

  it.each(["check", "request"] as const)(
    "skips the browser %s for undeclared permissions",
    async (operation) => {
      const manifest: ReturnType<typeof getManifest> = {
        manifest_version: 2,
        name: "Safari",
        version: "1.0.0",
        permissions: ["cookies"],
      }
      vi.mocked(getManifest).mockReturnValueOnce(manifest)
      if (operation === "check") {
        await expect(hasPermission("notifications")).resolves.toBe(false)
      } else {
        await expect(
          requestPermissionDetailed("notifications"),
        ).resolves.toEqual({
          success: false,
        })
      }
      expect(containsPermissionsMock).not.toHaveBeenCalled()
      expect(requestPermissionsDetailedMock).not.toHaveBeenCalled()
    },
  )

  it("preserves declared required permission calls and the request user gesture", async () => {
    const manifest: ReturnType<typeof getManifest> = {
      manifest_version: 3,
      name: "Required permissions variant",
      version: "1.0.0",
      permissions: ["notifications"],
    }
    containsPermissionsMock.mockResolvedValueOnce(true)
    requestPermissionsDetailedMock.mockResolvedValueOnce({ success: true })
    vi.mocked(getManifest).mockReturnValueOnce(manifest)
    await expect(hasPermission("notifications")).resolves.toBe(true)
    vi.mocked(getManifest).mockReturnValueOnce(manifest)
    const result = requestPermissionDetailed("notifications")
    expect(requestPermissionsDetailedMock).toHaveBeenCalledWith({
      permissions: ["notifications"],
    })
    await expect(result).resolves.toEqual({ success: true })
  })

  it("short-circuits empty permission arrays and reuses the cookie-interceptor helper", async () => {
    containsPermissionsMock.mockResolvedValueOnce(true)

    await expect(hasPermissions([])).resolves.toBe(true)
    await expect(hasCookieInterceptorPermissions()).resolves.toBe(true)
    await expect(ensurePermissionsDetailed([])).resolves.toEqual({
      success: true,
      results: [],
      requestedResults: [],
    })

    expect(containsPermissionsMock).toHaveBeenCalledTimes(1)
    expect(containsPermissionsMock).toHaveBeenCalledWith({
      permissions: COOKIE_INTERCEPTOR_PERMISSIONS,
    })
    expect(requestPermissionsDetailedMock).not.toHaveBeenCalled()
  })

  it("starts the permission request before yielding the user gesture", async () => {
    containsPermissionsMock.mockResolvedValue(false)
    requestPermissionsDetailedMock.mockResolvedValueOnce({ success: false })

    const result = ensurePermissionsDetailed(["cookies", "clipboardRead"])

    expect(requestPermissionsDetailedMock).toHaveBeenCalledWith({
      permissions: ["cookies", "clipboardRead"],
    })
    await expect(result).resolves.toMatchObject({ success: false })
  })

  it("requests permissions together without awaiting the before-state checks", async () => {
    containsPermissionsMock
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
    requestPermissionsDetailedMock.mockResolvedValueOnce({ success: true })

    await expect(
      ensurePermissionsDetailed(["cookies", "webRequest", "clipboardRead"]),
    ).resolves.toMatchObject({ success: true })

    expect(requestPermissionsDetailedMock).toHaveBeenCalledWith({
      permissions: ["cookies", "webRequest", "clipboardRead"],
    })
  })

  it("returns per-permission details for only the missing permissions request", async () => {
    containsPermissionsMock
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
    requestPermissionsDetailedMock.mockResolvedValueOnce({ success: true })

    await expect(
      ensurePermissionsDetailed(["cookies", "webRequest", "clipboardRead"]),
    ).resolves.toEqual({
      success: true,
      results: [
        {
          id: "cookies",
          requested: false,
          success: true,
          wasGrantedBefore: true,
          wasGrantedAfter: true,
        },
        {
          id: "webRequest",
          requested: true,
          success: true,
          wasGrantedBefore: false,
          wasGrantedAfter: true,
        },
        {
          id: "clipboardRead",
          requested: true,
          success: true,
          wasGrantedBefore: false,
          wasGrantedAfter: true,
        },
      ],
      requestedResults: [
        {
          id: "webRequest",
          requested: true,
          success: true,
          wasGrantedBefore: false,
          wasGrantedAfter: true,
        },
        {
          id: "clipboardRead",
          requested: true,
          success: true,
          wasGrantedBefore: false,
          wasGrantedAfter: true,
        },
      ],
    })

    expect(requestPermissionsDetailedMock).toHaveBeenCalledWith({
      permissions: ["cookies", "webRequest", "clipboardRead"],
    })
  })

  it("preserves API exception details for each requested permission", async () => {
    containsPermissionsMock
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
    requestPermissionsDetailedMock.mockResolvedValueOnce({
      success: false,
      failureReason: "api_exception",
    })

    await expect(
      ensurePermissionsDetailed(["webRequest", "clipboardRead"]),
    ).resolves.toEqual({
      success: false,
      results: [
        {
          id: "webRequest",
          requested: true,
          success: false,
          failureReason: "api_exception",
          wasGrantedBefore: false,
          wasGrantedAfter: false,
        },
        {
          id: "clipboardRead",
          requested: true,
          success: false,
          failureReason: "api_exception",
          wasGrantedBefore: false,
          wasGrantedAfter: false,
        },
      ],
      requestedResults: [
        {
          id: "webRequest",
          requested: true,
          success: false,
          failureReason: "api_exception",
          wasGrantedBefore: false,
          wasGrantedAfter: false,
        },
        {
          id: "clipboardRead",
          requested: true,
          success: false,
          failureReason: "api_exception",
          wasGrantedBefore: false,
          wasGrantedAfter: false,
        },
      ],
    })
  })

  it("fails the ensure result when a successful request is not granted after recheck", async () => {
    containsPermissionsMock
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error("post-probe failed"))
    requestPermissionsDetailedMock.mockResolvedValueOnce({ success: true })

    await expect(
      ensurePermissionsDetailed(["clipboardRead"]),
    ).resolves.toMatchObject({ success: false })

    vi.clearAllMocks()

    containsPermissionsMock
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error("post-probe failed"))
    requestPermissionsDetailedMock.mockResolvedValueOnce({ success: true })

    await expect(ensurePermissionsDetailed(["clipboardRead"])).resolves.toEqual(
      {
        success: false,
        results: [
          {
            id: "clipboardRead",
            requested: true,
            success: false,
            wasGrantedBefore: false,
            wasGrantedAfter: false,
          },
        ],
        requestedResults: [
          {
            id: "clipboardRead",
            requested: true,
            success: false,
            wasGrantedBefore: false,
            wasGrantedAfter: false,
          },
        ],
      },
    )
  })

  it("uses the post-request grant state when the request API reports denial", async () => {
    containsPermissionsMock
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
    requestPermissionsDetailedMock.mockResolvedValueOnce({ success: false })

    await expect(ensurePermissionsDetailed(["clipboardRead"])).resolves.toEqual(
      {
        success: true,
        results: [
          {
            id: "clipboardRead",
            requested: true,
            success: true,
            wasGrantedBefore: false,
            wasGrantedAfter: true,
          },
        ],
        requestedResults: [
          {
            id: "clipboardRead",
            requested: true,
            success: true,
            wasGrantedBefore: false,
            wasGrantedAfter: true,
          },
        ],
      },
    )
  })

  it("reports success from ensurePermissionsDetailed when nothing is missing", async () => {
    containsPermissionsMock.mockResolvedValue(true)

    await expect(
      ensurePermissionsDetailed(["cookies", "webRequest", "clipboardRead"]),
    ).resolves.toMatchObject({ success: true })
    expect(requestPermissionsDetailedMock).toHaveBeenCalledWith({
      permissions: ["cookies", "webRequest", "clipboardRead"],
    })
  })

  it("only notifies listeners for declared optional permissions and unsubscribes both handlers", () => {
    const callback = vi.fn()

    const unsubscribe = onOptionalPermissionsChanged(callback)

    expect(permissionsAddedCallbacks).toHaveLength(1)
    expect(permissionsRemovedCallbacks).toHaveLength(1)

    atIndex(permissionsAddedCallbacks, 0)({ permissions: ["tabs"] })
    atIndex(permissionsRemovedCallbacks, 0)({ permissions: [] })
    expect(callback).not.toHaveBeenCalled()

    atIndex(permissionsAddedCallbacks, 0)({ permissions: ["clipboardRead"] })
    atIndex(permissionsRemovedCallbacks, 0)({ permissions: ["cookies"] })
    expect(callback).toHaveBeenCalledTimes(2)

    unsubscribe()
    expect(unsubscribeAddedMock).toHaveBeenCalledTimes(1)
    expect(unsubscribeRemovedMock).toHaveBeenCalledTimes(1)
  })
})
