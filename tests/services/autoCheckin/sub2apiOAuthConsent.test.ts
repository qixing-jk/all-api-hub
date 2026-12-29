import { describe, expect, it, vi } from "vitest"

import { createSub2ApiOAuthFlow } from "~/services/apiAdapters/sub2api/auth/browserOAuth"
import { handleApproveLinuxDoOAuth } from "~/services/apiService/newApiFamily/oauth/agentRouterContent"

describe("Sub2API LinuxDO consent wiring", () => {
  const requested = new URL(
    "https://connect.linux.do/oauth2/authorize?response_type=code&client_id=public-client&state=example-state",
  )
  for (const provider of ["linuxdo", "github", "google"] as const) {
    it(`${provider}: exposes existing consent handler only for LinuxDO exact origin and params`, () => {
      const flow = createSub2ApiOAuthFlow({
        provider,
        origin: "https://loxo.cc",
        requestId: "request-1",
        loginPath: "/login",
      })
      if (provider !== "linuxdo") {
        expect(flow.authorizationInteraction).toBeUndefined()
        return
      }
      expect(flow.authorizationInteraction?.action).toBe("approveLinuxDoOAuth")
      if (provider !== "linuxdo") return
      const start = new URL(
        "https://loxo.cc/api/v1/auth/oauth/linuxdo/start?redirect=%2Fdashboard%3Fall_api_hub_login%3Drequest-1&intent=login",
      )
      const actual = new URL(
        "https://connect.linux.do/oauth2/authorize?response_type=code&client_id=server-chosen&redirect_uri=https%3A%2F%2Floxo.cc%2Fapi%2Fv1%2Fauth%2Foauth%2Flinuxdo%2Fcallback&state=server-state&scope=user",
      )
      expect(
        flow.authorizationInteraction?.isInteractionUrl(actual, start),
      ).toBe(true)
      for (const candidate of [
        "https://connect.linux.do/oauth2/authorize?response_type=token&client_id=server-chosen&redirect_uri=https%3A%2F%2Floxo.cc%2Fapi%2Fv1%2Fauth%2Foauth%2Flinuxdo%2Fcallback&state=server-state",
        "https://connect.linux.do/oauth2/authorize?response_type=code&client_id=server-chosen&redirect_uri=https%3A%2F%2Fevil.example%2Fcallback&state=server-state",
        "https://connect.linux.do/oauth2/approve/example",
        "https://connect.linux.do.evil.example/oauth2/authorize?response_type=code&client_id=server-chosen&redirect_uri=https%3A%2F%2Floxo.cc%2Fapi%2Fv1%2Fauth%2Foauth%2Flinuxdo%2Fcallback&state=server-state",
        "https://linux.do/oauth2/authorize?response_type=code&client_id=server-chosen&redirect_uri=https%3A%2F%2Floxo.cc%2Fapi%2Fv1%2Fauth%2Foauth%2Flinuxdo%2Fcallback&state=server-state",
      ]) {
        expect(
          flow.authorizationInteraction?.isInteractionUrl(
            new URL(candidate),
            start,
          ),
        ).toBe(false)
      }
      expect(
        flow.authorizationInteraction?.isInteractionUrl(
          actual,
          new URL(
            "https://loxo.cc/api/v1/auth/oauth/github/start?intent=login",
          ),
        ),
      ).toBe(false)
    })
  }

  it("does not approve a page whose current location is not the exact prepared consent URL", () => {
    const responses: unknown[] = []
    vi.stubGlobal("location", { href: "https://connect.linux.do/login" })
    try {
      expect(
        handleApproveLinuxDoOAuth(
          { authorizationUrl: requested.href },
          (response) => responses.push(response),
        ),
      ).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
    return vi.waitFor(() => {
      expect(responses).toEqual([{ success: false, reason: "unexpected_page" }])
    })
  })
})
