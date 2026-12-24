import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  createAutomaticProtectionBypassExecution,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_FEATURES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { getAccountSiteType } from "~/services/siteDetection/detectSiteType"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import * as runtimeMessages from "~/utils/browser/runtimeMessages"
import { server } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"

const { siteStatusRequest } = vi.hoisted(() => ({
  siteStatusRequest: vi.fn(),
}))

vi.mock(
  "~/services/apiService/newApiFamily/request",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/apiService/newApiFamily/request")
      >()
    return {
      ...actual,
      newApiFamilyRequests: {
        ...actual.newApiFamilyRequests,
        envelope: siteStatusRequest,
      },
    }
  },
)

vi.mock("~/utils/browser/tempWindowFetch", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/tempWindowFetch")>()

  return {
    ...actual,
    canUseTempWindowFetch: vi.fn().mockResolvedValue(false),
    tempWindowFetch: vi.fn(),
  }
})

const RUN_BYPASS = createAutomaticProtectionBypassExecution(
  PROTECTION_BYPASS_FEATURES.Checkin,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.Scheduled,
  TEMP_WINDOW_REQUEST_SOURCES.Background,
)

describe("site type detection under a bypass context", () => {
  beforeEach(() => {
    server.resetHandlers()
    siteStatusRequest.mockReset()
    // The protected probes cannot claim this origin, so the public status name is
    // what identifies the site, and the shell title alone would say New API.
    server.use(
      http.get(
        "https://example.com/api/health",
        () => new HttpResponse(null, { status: 404 }),
      ),
      http.get(/\/api\/user\/info$/, () =>
        HttpResponse.json({ message: "not found" }, { status: 404 }),
      ),
      http.get(/\/api\/v1\/auth\/me$/, () =>
        HttpResponse.json({ message: "not found" }, { status: 404 }),
      ),
      http.get("https://example.com", () =>
        HttpResponse.html("<html><title>New API</title></html>"),
      ),
    )
  })

  it.each([true, false])(
    "recovers a specific identity hint through the authorized browser only for a current draft (current: %s)",
    async (stillCurrent) => {
      let current = true
      siteStatusRequest.mockResolvedValue({ success: true, data: {} })
      const url = "https://example.com"
      const identityUrl = `${url}/api/user/self`
      const execution = userCommandExecution(
        PROTECTION_BYPASS_USER_COMMANDS.DetectAccount,
      )
      server.use(
        http.get(url, () => HttpResponse.html("<title>White Label</title>")),
        http.get(identityUrl, () => {
          current = stillCurrent
          return HttpResponse.json({}, { status: 403 })
        }),
      )
      const send = vi
        .spyOn(runtimeMessages, "sendRuntimeMessage")
        .mockResolvedValueOnce({
          success: true,
          status: 200,
          data: {
            success: false,
            message: "Unauthorized, X-ModelFlare-User header not provided",
          },
        })
      try {
        const result = getAccountSiteType(url, execution, () => current)
        if (!stillCurrent) {
          await expect(result).rejects.toMatchObject({ name: "AbortError" })
          expect(send).not.toHaveBeenCalled()
          return
        }
        await expect(result).resolves.toBe(SITE_TYPES.MODELFLARE)
        expect(send).toHaveBeenCalledOnce()
        expect(send).toHaveBeenCalledWith(
          expect.objectContaining({
            execution,
            task: expect.objectContaining({
              params: expect.objectContaining({ fetchUrl: identityUrl }),
            }),
          }),
        )
      } finally {
        send.mockRestore()
      }
    },
  )

  it("reads the public status name under the caller's execution", async () => {
    siteStatusRequest.mockResolvedValue({
      success: true,
      data: { system_name: "Veloera" },
    })

    await expect(
      getAccountSiteType("https://example.com", RUN_BYPASS),
    ).resolves.toBe(SITE_TYPES.VELOERA)

    expect(siteStatusRequest).toHaveBeenCalledWith(
      expect.objectContaining({ protectionBypassExecution: RUN_BYPASS }),
      expect.anything(),
    )
  })

  it("reads the public status name without one when the caller has none", async () => {
    siteStatusRequest.mockResolvedValue({
      success: true,
      data: { system_name: "Veloera" },
    })

    await expect(getAccountSiteType("https://example.com")).resolves.toBe(
      SITE_TYPES.VELOERA,
    )

    expect(siteStatusRequest).toHaveBeenCalledWith(
      expect.not.objectContaining({
        protectionBypassExecution: expect.anything(),
      }),
      expect.anything(),
    )
  })
})
