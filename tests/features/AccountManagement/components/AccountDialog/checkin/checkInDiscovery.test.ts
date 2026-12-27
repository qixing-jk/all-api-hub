import { http, HttpResponse } from "msw"
import { expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { discoverAccountDialogCheckInMethods } from "~/features/AccountManagement/components/AccountDialog/checkin/checkInDiscovery"
import { createEmptyAccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/models"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { AuthTypeEnum } from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { server } from "~~/tests/msw/server"

it.each(["fixture", ""])(
  "uses only a fully configured draft login for passive Xmiaom discovery (password %s)",
  async (password) => {
    const url = "https://ai.xmiaom.com"
    const requests: string[] = []
    server.use(
      http.all(url + "/*", ({ request }) => {
        requests.push(request.method + " " + new URL(request.url).pathname)
        return HttpResponse.json({ success: false }, { status: 404 })
      }),
    )
    const draft = {
      ...createEmptyAccountDialogDraft(SITE_TYPES.NEW_API),
      authType: AuthTypeEnum.AccessToken,
      userId: "42",
      accessToken: "fixture-token",
      login: {
        methodId: "password" as const,
        credentials: { username: "fixture", password },
      },
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    }
    const { discovery } = await discoverAccountDialogCheckInMethods({
      draft,
      url,
      tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
    })
    expect(discovery.config.selection.methodId).toBe(
      password ? "xmiaom:daily-checkin" : undefined,
    )
    expect(
      discovery.config.methodKnowledge.methods["xmiaom:daily-checkin"]?.status,
    ).toBeUndefined()
    expect(requests).toEqual(["GET /api/user/xingya-checkin"])
  },
)
