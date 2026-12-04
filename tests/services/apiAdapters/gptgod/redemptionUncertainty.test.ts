import { describe, expect, it, vi } from "vitest"

import { gptGodRedemption } from "~/services/apiAdapters/gptgod/redemption"
import { redeemGptGodCode } from "~/services/apiService/gptgod/redemption"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { RedemptionOutcomeUncertainError } from "~/services/redemption/errors"
import { AuthTypeEnum } from "~/types"

vi.mock("~/services/apiService/gptgod/redemption", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/services/apiService/gptgod/redemption")
    >()
  return { ...actual, redeemGptGodCode: vi.fn() }
})

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
  baseUrl: "https://gptgod.online",
  auth: { authType: AuthTypeEnum.Cookie, userId: "66348" },
}

describe("GPT-GOD redemption mutation certainty", () => {
  it("marks a dispatched request with a lost response as uncertain", async () => {
    vi.mocked(redeemGptGodCode).mockImplementation(async (request) => {
      request.observer?.onDispatch?.()
      throw new Error("connection lost after dispatch")
    })

    await expect(
      gptGodRedemption.redeem({ request, code: "DROP-CODE" }),
    ).rejects.toBeInstanceOf(RedemptionOutcomeUncertainError)
  })

  it("keeps a confirmed server rejection as a retryable failure", async () => {
    const rejection = new ApiError(
      "无效的cdkey",
      400,
      "/api/user/cdkey/use",
      API_ERROR_CODES.HTTP_OTHER,
    )
    vi.mocked(redeemGptGodCode).mockRejectedValue(rejection)

    await expect(
      gptGodRedemption.redeem({ request, code: "DROP-CODE" }),
    ).rejects.toBe(rejection)
  })

  it("keeps a failure before dispatch as a retryable failure", async () => {
    const failure = new Error("cookie session unavailable")
    vi.mocked(redeemGptGodCode).mockRejectedValue(failure)

    await expect(
      gptGodRedemption.redeem({ request, code: "DROP-CODE" }),
    ).rejects.toBe(failure)
  })

  it("maps an applied mutation to the native credit award", async () => {
    vi.mocked(redeemGptGodCode).mockResolvedValue({
      creditsGranted: 2_000,
      source: "reported",
      message: undefined,
    })

    await expect(
      gptGodRedemption.redeem({ request, code: "DROP-CODE" }),
    ).resolves.toMatchObject({
      awards: [
        {
          amount: { status: "known", value: "2000" },
          asset: { id: "https://gptgod.online/credits" },
        },
      ],
    })
  })
})
