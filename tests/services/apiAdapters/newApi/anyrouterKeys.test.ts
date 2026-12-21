import { http, HttpResponse } from "msw"
import { expect, it, onTestFinished, vi } from "vitest"

import { resolveAccountKeyForUserCommand } from "~/services/accounts/keys/accountKeyCommands"
import {
  createDisplayAccountKeyReadContext,
  fetchDisplayAccountRuntimeKeys,
} from "~/services/accounts/utils/apiServiceRequest"
import { ANYROUTER_CONSOLE } from "~/services/accountSiteDefinitions/deployments"
import {
  RESOURCE_FAILURE_CODES,
  RESOURCE_FAILURE_RECOVERY_HINTS,
} from "~/services/apiAdapters/contracts/resourceNative"
import { NEW_API_TOKEN_SCOPE_DENIED } from "~/services/apiService/newApiFamily/accessTokens/protocol"
import { fetchTokenSecretKeyById } from "~/services/apiService/newApiFamily/default/tokenKeyResolver"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import {
  buildDisplaySiteData,
  buildNewApiToken,
} from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const { origin } = ANYROUTER_CONSOLE
const otherOrigin = "https://new-api.example.invalid"
const revealPath = "/api/token/7/key"
const account = buildDisplaySiteData({
  siteType: ANYROUTER_CONSOLE.siteType,
  authType: AuthTypeEnum.AccessToken,
  baseUrl: origin,
  userId: "17",
  token: "fixture",
})
const challengeHtml =
  '<html><script>const marker = "acw_sc__v2"</script></html>'
const challenge = () => HttpResponse.html(challengeHtml)

function spyOnPageRequests() {
  const page = vi.spyOn(browser.runtime, "sendMessage")
  onTestFinished(() => page.mockRestore())
  return page
}

it("resolves a masked AnyRouter key after script challenges without using the browser login", async () => {
  const row = buildNewApiToken({ id: 7, user_id: 17, key: "abc****xyz" })
  const reveal = vi.fn(challenge)
  server.use(
    http.get(origin + "/api/token/", challenge),
    http.get(origin + "/api/token/7", challenge),
    http.post(origin + revealPath, reveal),
  )
  const page = spyOnPageRequests()
  const respond = (data: unknown) =>
    page.mockResolvedValueOnce({
      success: true,
      status: 200,
      data: { success: true, data },
    })
  respond({ items: [row], total: 1, page: 1, page_size: 10 })
  respond(row)
  respond({ key: "abc-resolved-xyz" })
  const key = atIndex(await fetchDisplayAccountRuntimeKeys(account), 0)
  expect(key.secret).toBe("")
  expect(key.keyMask).toMatchObject({ suffix: "xyz" })
  expect(reveal).not.toHaveBeenCalled()
  const result = await resolveAccountKeyForUserCommand(account, key)
  expect(result.secret).toBe("sk-abc-resolved-xyz")
  expect(reveal).toHaveBeenCalledOnce()
  expect(page).toHaveBeenCalledTimes(3)
  const message = page.mock.calls.at(-1)?.[0]
  expect(message).toMatchObject({
    execution: { kind: "automatic" },
    task: {
      params: {
        fetchUrl: origin + revealPath,
        authType: AuthTypeEnum.AccessToken,
        fetchOptions: {
          method: "POST",
          credentials: "omit",
          headers: { Authorization: "Bearer fixture", "New-API-User": "17" },
        },
      },
    },
  })
  expect(message).not.toHaveProperty(
    "task.params.fetchOptions.useNativeSessionCookies",
  )
})

it("recovers the same read on a different HTTPS New API deployment", async () => {
  const { request } = createDisplayAccountKeyReadContext({
    ...account,
    baseUrl: otherOrigin,
  })
  const reveal = vi.fn(challenge)
  server.use(http.post(otherOrigin + revealPath, reveal))
  const page = spyOnPageRequests().mockResolvedValueOnce({
    success: true,
    status: 200,
    data: { success: true, data: { key: "resolved" } },
  })
  await expect(fetchTokenSecretKeyById(request, 7)).resolves.toBe("resolved")
  expect(reveal).toHaveBeenCalledOnce()
  expect(page).toHaveBeenCalledOnce()
})

it.each([
  { scenario: "HTTP", baseUrl: "http://new-api.example.invalid" },
  { scenario: "an empty access token", token: "" },
  { scenario: "an anonymous request", authType: AuthTypeEnum.None },
  { scenario: "different ports", managementApiBaseUrl: origin + ":444" },
  {
    scenario: "only the console is AnyRouter",
    managementApiBaseUrl: otherOrigin,
  },
  {
    scenario: "only the management API is AnyRouter",
    baseUrl: otherOrigin,
    managementApiBaseUrl: origin,
  },
  {
    scenario: "a script challenge with HTTP 201",
    response: () => HttpResponse.html(challengeHtml, { status: 201 }),
  },
  {
    scenario: "a script challenge served as plain text",
    response: () => HttpResponse.text(challengeHtml),
  },
  { scenario: "cookie auth", authType: AuthTypeEnum.Cookie },
  {
    scenario: "a login page",
    response: () => HttpResponse.html("<html>Sign in</html>"),
    error: { code: API_ERROR_CODES.CONTENT_TYPE_MISMATCH },
  },
  {
    scenario: "missing reveal permission",
    response: () =>
      HttpResponse.json(
        {
          success: false,
          code: NEW_API_TOKEN_SCOPE_DENIED,
          message: "Missing api_key:reveal",
        },
        { status: 403 },
      ),
    error: { statusCode: 403, upstreamCode: "ACCESS_TOKEN_SCOPE_DENIED" },
  },
])("does not retry the reveal POST for $scenario", async (testCase) => {
  const {
    baseUrl = origin,
    managementApiBaseUrl = baseUrl,
    authType = account.authType,
    token = account.token,
    response = challenge,
    error = { code: API_ERROR_CODES.ROBOT_CHALLENGE },
  } = testCase
  const { request } = createDisplayAccountKeyReadContext({
    ...account,
    baseUrl,
  })
  const reveal = vi.fn(() => response())
  server.use(http.post(managementApiBaseUrl + revealPath, reveal))
  const page = spyOnPageRequests()
  await expect(
    fetchTokenSecretKeyById(
      {
        ...request,
        auth: { ...request.auth, authType, accessToken: token },
        managementApiBaseUrl,
      },
      7,
    ),
  ).rejects.toMatchObject(error)
  expect(reveal).toHaveBeenCalledOnce()
  expect(page).not.toHaveBeenCalled()
})

it.each([
  {
    source: "direct",
    expectedHint: RESOURCE_FAILURE_RECOVERY_HINTS.KeyRevealPermission,
  },
  {
    source: "page",
    viaPage: true,
    expectedHint: RESOURCE_FAILURE_RECOVERY_HINTS.KeyRevealPermission,
  },
  { source: "detail GET", denyDetail: true, expectedHint: undefined },
  {
    source: "other 403",
    code: "AUTH_INSUFFICIENT_PRIVILEGE",
    expectedHint: undefined,
  },
])(
  "distinguishes reveal permission failures from other denials ($source)",
  async ({
    viaPage,
    denyDetail,
    code = NEW_API_TOKEN_SCOPE_DENIED,
    expectedHint,
  }) => {
    const row = buildNewApiToken({ id: 7, user_id: 17, key: "den****ied" })
    const denied = {
      success: false,
      code,
      message: "Denied",
    }
    const reveal = vi.fn(() =>
      viaPage ? challenge() : HttpResponse.json(denied, { status: 403 }),
    )
    server.use(
      http.get(origin + "/api/token/", () =>
        HttpResponse.json({
          success: true,
          data: { items: [row], total: 1, page: 1, page_size: 10 },
        }),
      ),
      http.get(origin + "/api/token/7", () =>
        denyDetail
          ? HttpResponse.json(denied, { status: 403 })
          : HttpResponse.json({ success: true, data: row }),
      ),
      http.post(origin + revealPath, reveal),
    )
    const page = spyOnPageRequests().mockResolvedValueOnce({
      success: false,
      status: 403,
      data: denied,
    })
    const key = atIndex(await fetchDisplayAccountRuntimeKeys(account), 0)
    await expect(
      resolveAccountKeyForUserCommand(account, key),
    ).rejects.toMatchObject({
      reason: RESOURCE_FAILURE_CODES.PermissionDenied,
      recoveryHint: expectedHint,
    })
    expect(reveal).toHaveBeenCalledTimes(denyDetail ? 0 : 1)
    expect(page).toHaveBeenCalledTimes(viaPage ? 1 : 0)
  },
)
