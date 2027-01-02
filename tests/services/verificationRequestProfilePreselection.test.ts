import { describe, expect, it } from "vitest"

import { getOpenCodeRequestProfilePreselection } from "~/services/verification/aiApiVerification/requestProfilePreselection"
import { API_VERIFICATION_REQUEST_PROFILES } from "~/services/verification/aiApiVerification/types"

describe("OpenCode request profile preselection", () => {
  it("requires an OpenCode base URL and a matching literal source address", () => {
    expect(getOpenCodeRequestProfilePreselection()).toBeUndefined()
    expect(
      getOpenCodeRequestProfilePreselection({ baseUrl: "not a URL" }),
    ).toBeUndefined()
    expect(
      getOpenCodeRequestProfilePreselection({
        baseUrl: "https://gateway.example.invalid/v1",
        literalUrls: ["https://gateway.example.invalid/v1"],
      }),
    ).toBeUndefined()
    expect(
      getOpenCodeRequestProfilePreselection({
        baseUrl: "https://opencode.ai/zen/v1",
      }),
    ).toBeUndefined()
  })

  it("skips empty, invalid and unrelated literals before matching OpenCode origin", () => {
    expect(
      getOpenCodeRequestProfilePreselection({
        baseUrl: "https://opencode.ai/zen/v1",
        literalUrls: [
          null,
          " ",
          "not a URL",
          "https://docs.opencode.ai/guide",
          "https://OPENCODE.AI:443/documented-route",
        ],
      }),
    ).toBe(API_VERIFICATION_REQUEST_PROFILES.OpenCode)
  })
})
