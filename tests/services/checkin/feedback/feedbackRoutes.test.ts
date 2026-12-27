import { afterEach, describe, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { getCheckInFeedbackStatusRoutes } from "~/services/checkin/autoCheckin/providers/feedbackRoutes"
import {
  AUTO_CHECKIN_METHOD_DEFINITIONS,
  type AutoCheckinMethodDefinition,
} from "~/services/checkin/autoCheckin/providers/registry"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

afterEach(() => vi.restoreAllMocks())

describe("registered check-in feedback status routes", () => {
  it("supports WorkBuddy provider readback without offering a POST to the GET scanner", () => {
    expect(
      AUTO_CHECKIN_METHOD_DEFINITIONS[
        AUTO_CHECKIN_METHOD_IDS.WorkBuddyDailyCheckIn
      ],
    ).toMatchObject({
      supportsStatusReadback: true,
      statusReadMethod: "POST",
    })
    expect(
      getCheckInFeedbackStatusRoutes(
        SITE_TYPES.WORKBUDDY,
        "https://www.workbuddy.cn",
      ),
    ).toEqual([])
  })

  it("prioritizes the Suixiang status route only on its consoles", () => {
    const routes = (url: string) =>
      getCheckInFeedbackStatusRoutes(SITE_TYPES.SUB2API, url).map(
        ({ path }) => path,
      )
    const status = "/api/v1/user/check-in/status"
    expect(routes("https://sui-xiang.com")[0]).toBe(status)
    expect(routes("https://www.sui-xiang.net")[0]).toBe(status)
    expect(routes("https://www.sui-xiang.vip")[0]).toBe(status)
    expect(routes("https://other.example")).not.toContain(status)
  })

  it("includes Xmiaom's monthly dashboard query only for its own New API origin", () => {
    const daily = (url: string) =>
      getCheckInFeedbackStatusRoutes(SITE_TYPES.NEW_API, url).filter(
        ({ path }) => path.includes("daily-reward"),
      )
    expect(daily("https://ai.xmiaom.com/")).toEqual([
      {
        requiresSession: true,
        path: expect.stringMatching(
          /^\/api\/user\/daily-reward\?month=\d{4}-\d{2}$/,
        ),
      },
    ])
    expect(daily("https://ai.xmiaom.com.example.org")).toEqual([])
    expect(daily("http://ai.xmiaom.com")).toEqual([])
  })

  it("limits OpenMinds feedback to the deployment's read-only claim status", () => {
    const claims = (origin: string) =>
      getCheckInFeedbackStatusRoutes(SITE_TYPES.SUB2API, origin).filter(
        ({ path }) => path.startsWith("/claim/"),
      )
    expect(claims("https://openminds.one")).toEqual([
      { path: "/claim/api/status" },
    ])
    expect(claims("https://other.example")).toEqual([])
  })

  it("prioritizes only the read-only web reward route on Kakou AI", () => {
    const routes = (url: string) =>
      getCheckInFeedbackStatusRoutes(SITE_TYPES.SUB2API, url).filter((route) =>
        route.path.includes("/client/checkin"),
      )
    expect(routes("https://kakouai.com")).toEqual([
      { path: "/api/v1/client/checkin/reward?versionId=web" },
    ])
    expect(routes("https://kakouai.top")).toEqual(routes("https://kakouai.com"))
    expect(routes("https://other.example")).toEqual([])
  })
  it.each([
    AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
  ])(
    "uses the native timezone query for user check-in status: %s",
    (methodId) => {
      vi.spyOn(
        Intl.DateTimeFormat.prototype,
        "resolvedOptions",
      ).mockReturnValue({
        timeZone: "Asia/Singapore",
      } as Intl.ResolvedDateTimeFormatOptions)
      const definition: AutoCheckinMethodDefinition =
        AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
      const declared = definition.feedbackStatusRoutes
      const routes =
        typeof declared === "function" ? declared(new Date()) : declared
      expect(routes).toEqual([
        { path: "/api/v1/user/checkin/status?timezone=Asia%2FSingapore" },
      ])
      expect(
        getCheckInFeedbackStatusRoutes(
          SITE_TYPES.SUB2API,
          "https://api.clawhud.com",
        ),
      ).toContainEqual({
        path: "/api/v1/user/checkin/status?timezone=Asia%2FSingapore",
      })
    },
  )

  it("keeps one user status route with UTC when timezone data is unavailable", () => {
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
      throw new Error("unavailable")
    })
    const routes = getCheckInFeedbackStatusRoutes(
      SITE_TYPES.SUB2API,
      "https://api.clawhud.com",
    )
    expect(
      routes.filter(({ path }) =>
        path.startsWith("/api/v1/user/checkin/status"),
      ),
    ).toEqual([{ path: "/api/v1/user/checkin/status?timezone=UTC" }])
  })

  it("offers the daily campaign GET only at the verified origin and keeps AI-ROUTER separate", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      timeZone: "Europe/Berlin",
    } as Intl.ResolvedDateTimeFormatOptions)
    const route = {
      path: "/api/v1/user/daily-checkin?timezone=Europe%2FBerlin",
    }
    for (const origin of [
      "https://api.wuxiankeneng.top",
      "https://ai-router.dev",
    ]) {
      expect(
        getCheckInFeedbackStatusRoutes(SITE_TYPES.SUB2API, origin),
      ).toContainEqual(route)
    }
    expect(
      getCheckInFeedbackStatusRoutes(
        SITE_TYPES.SUB2API,
        "https://other.example",
      ),
    ).not.toContainEqual(route)
  })

  it.each(["https://free.hiyo.top", "https://ybo50.cloud"])(
    "lists the shared read-only route once with browser timezone on %s",
    (origin) => {
      vi.spyOn(
        Intl.DateTimeFormat.prototype,
        "resolvedOptions",
      ).mockReturnValue({
        timeZone: "Asia/Singapore",
      } as Intl.ResolvedDateTimeFormatOptions)
      expect(
        getCheckInFeedbackStatusRoutes(SITE_TYPES.SUB2API, origin).filter(
          ({ path }) => path.startsWith("/api/v1/checkin?"),
        ),
      ).toEqual([{ path: "/api/v1/checkin?timezone=Asia%2FSingapore" }])
    },
  )

  it("offers only the timezone-aware status GET for Xishu activities", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      timeZone: "Asia/Singapore",
    } as Intl.ResolvedDateTimeFormatOptions)
    const routes = getCheckInFeedbackStatusRoutes(
      SITE_TYPES.SUB2API,
      "https://www.xishuapi.com",
    )
    expect(routes[0]).toEqual({
      path: "/api/v1/activities?timezone=Asia%2FSingapore",
    })
    expect(routes.map(({ path }) => path.split("?")[0])).not.toContain(
      "/api/v1/activities/check-in",
    )
  })
  it("ranks matching discovery origins behind account paths without filtering candidates", () => {
    const accountPath = "/api/own-checkin"
    const ranked = getCheckInFeedbackStatusRoutes(
      SITE_TYPES.SUB2API,
      "https://v2.aicode2api.cc/activities",
      [accountPath],
    )
    const generic = getCheckInFeedbackStatusRoutes(
      SITE_TYPES.SUB2API,
      "https://unrelated.example",
    )
    expect(ranked[0]).toEqual({ path: accountPath })
    expect(ranked[1]?.path).toMatch(
      /^\/api\/v1\/activities\/checkin\?timezone=/,
    )
    expect(
      ranked
        .slice(1)
        .map(({ path }) => path)
        .sort(),
    ).toEqual(generic.map(({ path }) => path).sort())
  })
  it("uses Gogogo's status route without a timezone query", () => {
    expect(
      getCheckInFeedbackStatusRoutes(
        SITE_TYPES.SUB2API,
        "https://gogogo.aiqingxiang.xyz",
      ),
    ).toContainEqual({ path: "/api/v1/check-in/status" })
  })
  it("uses DaiGua's distinct read-only status route", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      timeZone: "Asia/Singapore",
    } as Intl.ResolvedDateTimeFormatOptions)
    expect(
      getCheckInFeedbackStatusRoutes(
        SITE_TYPES.SUB2API,
        "https://api.daigua.icu",
      ),
    ).toContainEqual({
      path: "/api/v1/checkin/status?timezone=Asia%2FSingapore",
    })
  })
  it("uses the browser timezone for ToolCode growth-center status", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      timeZone: "Asia/Singapore",
    } as Intl.ResolvedDateTimeFormatOptions)
    expect(
      getCheckInFeedbackStatusRoutes(
        SITE_TYPES.SUB2API,
        "https://toolcode.top",
      ),
    ).toContainEqual({
      path: "/api/v1/engagement/checkin/status?timezone=Asia%2FSingapore",
    })
  })

  it("includes Xiaobai's read-only protocol on Sub2API deployments", () => {
    expect(
      getCheckInFeedbackStatusRoutes(
        SITE_TYPES.SUB2API,
        "https://true-sota.com",
      ),
    ).toContainEqual({ path: "/checkin/api/status" })
  })

  it("uses the browser timezone for AI Router's status contract", () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      timeZone: "Asia/Shanghai",
    } as Intl.ResolvedDateTimeFormatOptions)
    expect(
      getCheckInFeedbackStatusRoutes(
        SITE_TYPES.SUB2API,
        "https://ai-router.dev",
      ),
    ).toContainEqual({
      path: "/api/v1/user/daily-checkin?timezone=Asia%2FShanghai",
    })
  })

  it("retains every candidate protocol on AI Router without truncation", () => {
    const routes = getCheckInFeedbackStatusRoutes(
      SITE_TYPES.SUB2API,
      "https://ai-router.dev",
    )
    const paths = routes.map(({ path }) => path.split("?")[0])
    expect(paths).toEqual(
      expect.arrayContaining([
        "/api/v1/user/daily-checkin",
        "/api/v1/redeem/checkin/status",
        "/api/v1/user/checkin/status",
        "/api/v1/engagement/checkin/status",
        "/api/v1/tbe-sponsor-checkin/status",
        "/api/v1/checkin",
        "/checkin/api/status",
        "/api/v1/checkin/status",
        "/api/v1/welfare/profile",
        "/api/v1/user/checkin",
        "/api/v1/check-in",
        "/api/v1/activities/checkin",
        "/api/v1/activities",
        "/api/v1/daily-rewards/checkin/status",
        "/api/v1/redeem/checkin",
      ]),
    )
    expect(routes[0]?.path).toMatch(
      /^\/api\/v1\/user\/daily-checkin\?timezone=/,
    )
  })

  it("reads the account's own route before the declared defaults", () => {
    const routes = getCheckInFeedbackStatusRoutes(
      SITE_TYPES.NEW_API,
      "https://example.com",
      ["/api/user/daily-9f3k"],
    )

    expect(routes[0]).toEqual({ path: "/api/user/daily-9f3k" })
    expect(routes).toContainEqual({ path: "/api/status", public: true })
  })

  it("includes the xingya fork's read-only status on its console origin", () => {
    expect(
      getCheckInFeedbackStatusRoutes(SITE_TYPES.NEW_API, "https://xingya.site"),
    ).toContainEqual({ path: "/api/user/xingya-checkin" })
  })

  it("requires feedback coverage for GET readback and excludes POST-only queries", () => {
    for (const definition of Object.values(AUTO_CHECKIN_METHOD_DEFINITIONS)) {
      if (!definition.supportsStatusReadback) continue
      const routes = getCheckInFeedbackStatusRoutes(
        definition.siteTypes[0],
        "origins" in definition
          ? atIndex(definition.origins, 0)
          : "https://example.com",
      )
      const metadata: AutoCheckinMethodDefinition = definition
      const declared = metadata.feedbackStatusRoutes
      const methodRoutes =
        typeof declared === "function" ? declared(new Date()) : declared
      if (
        "statusReadMethod" in metadata &&
        metadata.statusReadMethod === "POST"
      ) {
        expect(methodRoutes, definition.id).toEqual([])
        continue
      }
      expect(methodRoutes.length, definition.id).toBeGreaterThan(0)
      expect(routes, definition.id).toEqual(
        expect.arrayContaining([...methodRoutes]),
      )
    }
  })
})
