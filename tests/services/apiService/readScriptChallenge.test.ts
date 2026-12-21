import { http, HttpResponse } from "msw"
import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { fetchBananaRouterKeySecret } from "~/services/apiService/bananarouter/keys"
import { fetchBananaRouterData } from "~/services/apiService/bananarouter/transport"
import {
  POINTS_KEY_ACTIONS,
  pointsKeyAction,
} from "~/services/apiService/newApiFamily/variants/qulinkKeys"
import { postSub2ApiCheckIn } from "~/services/apiService/sub2api/checkin/mutationRequest"
import { probeXiaobaiCodeCheckInStatus } from "~/services/apiService/sub2api/checkin/xiaobaiCodeCheckIn"
import { resolveVoApiV2KeySecretById } from "~/services/apiService/voapiV2/keys"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { HTTP_METHODS } from "~/services/apiTransport/httpMethods"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { xiaobaiCodeProvider } from "~/services/checkin/autoCheckin/providers/xiaobaiCode"
import { createUserCommandProtectionBypassExecution } from "~/services/protectionBypass/client"
import {
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  TEMP_WINDOW_REQUEST_SOURCES,
  TEMP_WINDOW_RESPONSE_TYPES,
} from "~/types/tempWindowFetch"
import { server } from "~~/tests/msw/server"

const auth = { authType: AuthTypeEnum.AccessToken, accessToken: "fixture" }
const challenge = () =>
  HttpResponse.html('<html><script>let marker="acw_sc__v2"</script></html>')

afterEach(() => vi.restoreAllMocks())

const keyExecution = createUserCommandProtectionBypassExecution(
  PROTECTION_BYPASS_USER_COMMANDS.ManageApiKeys,
  PROTECTION_BYPASS_SURFACES.Options,
)

it("recovers the BananaRouter secret GET as text with the original Bearer", async () => {
  const baseUrl = "https://bananarouter.com"
  const url = baseUrl + "/api/tokens/6386/secret"
  const direct = vi.fn(challenge)
  server.use(http.get(url, direct))
  const page = vi.spyOn(browser.runtime, "sendMessage").mockResolvedValueOnce({
    success: true,
    status: 200,
    data: '{"key":"sk-resolved"}',
  })
  await expect(
    fetchBananaRouterKeySecret(
      {
        baseUrl,
        auth,
        siteType: SITE_TYPES.BANANAROUTER,
        protectionBypassExecution: keyExecution,
      },
      "6386",
    ),
  ).resolves.toBe("sk-resolved")
  expect(direct).toHaveBeenCalledOnce()
  expect(page).toHaveBeenCalledOnce()
  expect(page.mock.calls[0]?.[0]).toMatchObject({
    task: {
      params: {
        fetchUrl: url,
        responseType: "text",
        fetchOptions: {
          method: "GET",
          credentials: "omit",
          headers: { Authorization: "Bearer fixture" },
        },
      },
    },
  })
})

it("leaves raw VoAPI v2 and preview-bound Qulink reveals on their own protocols", async () => {
  const voapi = "https://demo.voapi.top"
  const qulink = "https://qulink.cyou"
  const raw = vi.fn(challenge)
  const preview = vi.fn(challenge)
  server.use(
    http.post(voapi + "/api/keys/7/token", raw),
    http.get(qulink + "/api/points/wallets", () =>
      HttpResponse.json({ token: "preview" }),
    ),
    http.post(qulink + "/api/points/key-secret", preview),
  )
  const page = vi.spyOn(browser.runtime, "sendMessage")
  const request = { auth, protectionBypassExecution: keyExecution }
  await expect(
    resolveVoApiV2KeySecretById(
      { ...request, baseUrl: voapi, siteType: SITE_TYPES.VO_API_V2 },
      7,
    ),
  ).rejects.toMatchObject({ code: API_ERROR_CODES.ROBOT_CHALLENGE })
  await expect(
    pointsKeyAction(
      { ...request, baseUrl: qulink, siteType: SITE_TYPES.QULINK },
      POINTS_KEY_ACTIONS.Reveal,
      { keyId: "free:7" },
    ),
  ).rejects.toMatchObject({ code: API_ERROR_CODES.ROBOT_CHALLENGE })
  expect(raw).toHaveBeenCalledOnce()
  expect(preview).toHaveBeenCalledOnce()
  expect(page).not.toHaveBeenCalled()
})

it("does not replay BananaRouter creation or Sub2API claims through the text read path", async () => {
  const baseUrl = "https://relay.example"
  const create = vi.fn(challenge)
  const claim = vi.fn(challenge)
  server.use(
    http.post(baseUrl + "/api/tokens", create),
    http.post(baseUrl + "/checkin/api/checkin", claim),
  )
  const page = vi.spyOn(browser.runtime, "sendMessage")
  await expect(
    fetchBananaRouterData(
      {
        baseUrl,
        auth,
        siteType: SITE_TYPES.BANANAROUTER,
        protectionBypassExecution: keyExecution,
      },
      "/api/tokens",
      { method: HTTP_METHODS.Post, body: "{}" },
    ),
  ).rejects.toMatchObject({ code: API_ERROR_CODES.JSON_PARSE_ERROR })
  await expect(
    postSub2ApiCheckIn(
      {
        baseUrl,
        auth,
        siteType: SITE_TYPES.SUB2API,
        protectionBypassExecution: createUserCommandProtectionBypassExecution(
          PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
          PROTECTION_BYPASS_SURFACES.Options,
        ),
      },
      "/checkin/api/checkin",
      { responseType: TEMP_WINDOW_RESPONSE_TYPES.Text, body: "{}" },
    ),
  ).resolves.toMatchObject({ body: expect.stringContaining("acw_sc__v2") })
  expect(create).toHaveBeenCalledOnce()
  expect(claim).toHaveBeenCalledOnce()
  expect(page).not.toHaveBeenCalled()
})

it("recovers the same-origin Sub2API status GET without claiming a reward", async () => {
  const baseUrl = "https://relay.example"
  const direct = vi.fn(challenge)
  server.use(http.get(baseUrl + "/checkin/api/status", direct))
  const page = vi.spyOn(browser.runtime, "sendMessage").mockResolvedValueOnce({
    success: true,
    status: 200,
    data: '{"ok":true,"data":{"config":{"enabled":true},"signedToday":true}}',
  })
  await expect(
    probeXiaobaiCodeCheckInStatus({
      baseUrl,
      auth,
      siteType: SITE_TYPES.SUB2API,
      protectionBypassExecution: createUserCommandProtectionBypassExecution(
        PROTECTION_BYPASS_USER_COMMANDS.VerifyCheckinStatus,
        PROTECTION_BYPASS_SURFACES.Options,
      ),
    }),
  ).resolves.toEqual({
    outcome: "matched",
    status: { enabled: true, checkedInToday: true },
  })
  expect(direct).toHaveBeenCalledOnce()
  expect(page).toHaveBeenCalledOnce()
  expect(page.mock.calls[0]?.[0]).toMatchObject({
    task: {
      params: {
        fetchUrl: baseUrl + "/checkin/api/status",
        fetchOptions: { method: "GET" },
      },
    },
  })
})

it.each(["getAuthenticatedStatus", "detect"] as const)(
  "recovers XiaoBaiCode %s during manual admission and keeps passive reads direct",
  async (operation) => {
    const baseUrl = "https://relay.example"
    const url = baseUrl + "/checkin/api/status"
    const direct = vi.fn(challenge)
    server.use(http.get(url, direct))
    const page = vi
      .spyOn(browser.runtime, "sendMessage")
      .mockResolvedValueOnce({
        success: true,
        status: 200,
        data: '{"ok":true,"data":{"config":{"enabled":true},"signedToday":true}}',
      })
    const execution = xiaobaiCodeProvider.forExecution!({
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
      protectionBypassExecution: createUserCommandProtectionBypassExecution(
        PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
        PROTECTION_BYPASS_SURFACES.Options,
      ),
    })
    const context = {
      request: {
        baseUrl,
        auth,
        siteType: SITE_TYPES.SUB2API,
        directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
      },
      observedAt: 100,
    }
    const status = { outcome: "known", today: "checked" }
    await expect(execution[operation]!(context)).resolves.toMatchObject(
      operation === "detect"
        ? { detection: { outcome: "matched" }, status }
        : status,
    )
    expect(page.mock.calls[0]?.[0]).toMatchObject({
      task: {
        params: {
          fetchUrl: url,
          scriptChallengeRead: true,
          fetchOptions: { method: "GET", credentials: "omit" },
        },
      },
    })
    await execution.getStatus(context)
    await xiaobaiCodeProvider.detect!(context)
    expect(direct).toHaveBeenCalledTimes(3)
    expect(page).toHaveBeenCalledOnce()
  },
)
