import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { FEEDBACK_EXECUTION_SOURCES } from "~/services/checkin/feedback/executionTypes"
import {
  buildCheckInFeedbackDetails,
  buildCheckInFeedbackIssue,
  composeCheckInFeedback,
  getFeedbackOrigin,
} from "~/services/checkin/feedback/report"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import type { CheckInConfig } from "~/types/checkIn"

describe("check-in feedback report", () => {
  it("includes browser version in diagnostics and the optional GitHub form field", () => {
    const body = buildCheckInFeedbackDetails(
      { siteType: SITE_TYPES.NEW_API, baseUrl: "https://example.com", checkIn },
      {
        version: "4.10.1",
        platform: "firefox",
        browserInfo: "Firefox 132.0.2",
      },
    )
    expect(body).toContain("browser: Firefox 132.0.2")
    const url = new URL(
      buildCheckInFeedbackIssue(body, "[Check-in]", {
        origin: null,
        version: "4.10.1",
        notes: "",
        browserInfo: "Firefox 132.0.2",
      }).url,
    )
    expect(url.searchParams.get("browser-info")).toBe("Firefox 132.0.2")
  })
  it.each([
    ["https://api.abc.top", "api.abc.top"],
    ["https://api.abc.co.uk", "api.abc.co.uk"],
  ])(
    "uses the full shared hostname and first line of the summary for %s",
    (origin, hostname) => {
      const notes = "Website works\nAutomatic check-in is unavailable"
      const issue = buildCheckInFeedbackIssue(
        `## What happened\n\n${notes}\n\n## Site\n\n${origin}\n\nDetails`,
        "[Check-in]",
        {
          origin,
          version: "4.10.1",
          notes,
          titleSummary: "Last check-in (Timed out)",
          feedbackBody: "Details",
        },
      )
      const url = new URL(issue.url)
      expect(url.searchParams.get("title")).toBe(
        `[Check-in] ${hostname} · Website works`,
      )
      expect(url.searchParams.get("site-url")).toBe(origin)
      expect(url.searchParams.get("summary")).toBe(notes)
      expect(url.searchParams.get("feedback")).toBe("Details")
      expect(issue.needsCopy).toBe(false)
    },
  )

  it("keeps the preview identical to the encoded, length-limited title", () => {
    const prefix = "[Check-in]"
    const notes = "x".repeat(200 - prefix.length - 2) + "🚀"
    const issue = buildCheckInFeedbackIssue("Details", prefix, {
      origin: null,
      version: "4.11.0",
      notes,
    })

    expect(issue.title).toHaveLength(200)
    expect(issue.title).toMatch(/�$/)
    expect(new URL(issue.url).searchParams.get("title")).toBe(issue.title)
  })

  it("keeps the description in the required feedback field when diagnostics were removed", () => {
    const body = "## What happened\n\nWebsite works"
    const issue = buildCheckInFeedbackIssue(body, "[Check-in]", {
      origin: null,
      version: "4.10.1",
      notes: "Website works",
      feedbackBody: "",
    })
    const url = new URL(issue.url)
    expect(url.searchParams.get("feedback")).toBe(body)
    expect(url.searchParams.has("summary")).toBe(false)
    expect(issue.needsCopy).toBe(false)
  })

  it.each(["description", "diagnostics"] as const)(
    "retains short fields when the URL cannot fit the full report for a long %s",
    (section) => {
      const notes =
        section === "description"
          ? "Full description ".repeat(30)
          : "Website works"
      const details =
        section === "diagnostics" ? "Evidence ".repeat(1000) : "Details"
      const fullReport = `## What happened\n\n${notes}\n\n## Site\n\nhttps://example.com\n\n${details}`
      const issue = buildCheckInFeedbackIssue(fullReport, "[Check-in]", {
        origin: "https://example.com",
        version: "4.10.1",
        notes,
        feedbackBody: details,
      })
      const url = new URL(issue.url)
      expect(url.searchParams.get("site-url")).toBe(
        section === "diagnostics" ? "https://example.com" : null,
      )
      expect(url.searchParams.get("summary")).toBe(
        section === "diagnostics" ? notes : null,
      )
      expect(url.searchParams.get("feedback")).toBe(
        section === "diagnostics" ? null : fullReport,
      )
      expect(issue.needsCopy).toBe(section === "diagnostics")
      expect(issue.assistedFeedback).toBe(
        section === "diagnostics" ? details : undefined,
      )
    },
  )

  const labels = {
    site: "Site",
    problem: "What happened",
    details: "Diagnostics",
    clues: "Clues",
  }
  const checkIn: CheckInConfig = {
    automaticExecutionEnabled: true,
    selection: { mode: "automatic" },
    methodKnowledge: { methods: {} },
  }

  it("collects saved execution facts without adding quick-checkin command diagnostics", () => {
    const input = {
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://example.com",
      checkIn,
      executionSource: FEEDBACK_EXECUTION_SOURCES.SavedHistory,
      execution: { status: "success" as const, timestamp: 1 },
      commandAttempt: {
        startedAt: 2,
        finishedAt: 3,
        stage: "request",
        outcome: "unconfirmed",
        reason: "no_response",
      },
    }
    const report = buildCheckInFeedbackDetails(input, {
      version: "1",
      platform: "chromium",
    })
    expect(report).toContain("executionRecord: available")
    expect(report).toContain("execution: success")
    expect(report).not.toContain("commandOutcome:")
    expect(report).not.toContain("commandStage:")
    expect(report).not.toContain("commandReason:")
    expect(report).not.toContain("commandStartedAt:")
  })

  it.each([404, 405] as const)(
    "includes only safe endpoint facts for HTTP %s in provided and saved results",
    (httpStatus) => {
      for (const executionSource of [
        FEEDBACK_EXECUTION_SOURCES.ProvidedResult,
        FEEDBACK_EXECUTION_SOURCES.SavedHistory,
      ]) {
        const execution = {
          status: "failed" as const,
          reasonCode: "endpoint_unavailable" as const,
          requestFailure: {
            httpStatus,
            stage: "auth_preflight" as const,
            url: "https://secret.invalid/private",
            headers: { Authorization: "secret" },
            body: "private payload",
          },
        }
        const report = buildCheckInFeedbackDetails(
          {
            siteType: SITE_TYPES.ANYROUTER,
            baseUrl: "https://example.com",
            checkIn,
            executionSource,
            execution,
          },
          { version: "1", platform: "chromium" },
        )
        expect(report).toContain(`executionHttpStatus: ${httpStatus}`)
        expect(report).toContain("executionRequestStage: auth_preflight")
        expect(report).toContain(`executionSource: ${executionSource}`)
        expect(report).not.toMatch(/secret|private|Authorization/)
      }
    },
  )

  it("retains safe endpoint facts from a legacy message key", () => {
    const report = buildCheckInFeedbackDetails(
      {
        siteType: SITE_TYPES.ANYROUTER,
        baseUrl: "https://example.com",
        checkIn,
        execution: {
          status: "failed",
          messageKey: "autoCheckin:providerFallback.endpointNotSupported",
          requestFailure: { httpStatus: 404, stage: "claim" },
        },
      },
      { version: "1", platform: "chromium" },
    )

    expect(report).toContain("executionHttpStatus: 404")
    expect(report).toContain("executionRequestStage: claim")
  })

  it("preserves legacy reports without deriving missing request facts from copy", () => {
    const report = buildCheckInFeedbackDetails(
      {
        siteType: SITE_TYPES.ANYROUTER,
        baseUrl: "https://example.com",
        checkIn,
        execution: {
          status: "failed",
          reasonCode: "no_provider",
          messageKey: "autoCheckin:providerFallback.endpointNotSupported",
        },
      },
      { version: "1", platform: "chromium" },
    )
    expect(report).not.toContain("executionHttpStatus:")
    expect(report).not.toContain("executionRequestStage:")
  })

  it("rejects invalid persisted status and arbitrary stage text", () => {
    const report = buildCheckInFeedbackDetails(
      {
        siteType: SITE_TYPES.ANYROUTER,
        baseUrl: "https://example.com",
        checkIn,
        execution: {
          status: "failed",
          reasonCode: "endpoint_unavailable",
          requestFailure: {
            httpStatus: "404 secret",
            stage: "https://secret.invalid/path",
          } as never,
        },
      },
      { version: "1", platform: "chromium" },
    )
    expect(report).toContain("executionHttpStatus: unknown")
    expect(report).toContain("executionRequestStage: unknown")
    expect(report).not.toContain("secret")
  })

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.UNKNOWN])(
    "groups diagnosis before execution, refresh and environment for %s",
    (siteType) => {
      const report = buildCheckInFeedbackDetails(
        {
          siteType,
          baseUrl: "https://example.com",
          checkIn,
        },
        { version: "1", platform: "chromium" },
      )
      const groups = [
        "checkInAssessment:",
        "recentExecution:",
        "accountRefresh:",
        "environment:",
      ]
      const positions = groups.map((group) => report.indexOf(group))
      expect(positions.every((position) => position >= 0)).toBe(true)
      expect(positions).toEqual([...positions].sort((a, b) => a - b))
    },
  )

  it("reports saved refresh health with its attempt time and age, without claiming other APIs work", () => {
    const report = buildCheckInFeedbackDetails(
      {
        siteType: SITE_TYPES.NEW_API,
        baseUrl: "https://example.com",
        checkIn,
        refresh: {
          health: { status: SiteHealthStatus.Error },
          last_sync_time: 1000,
        },
      },
      { version: "1", platform: "chromium", now: 61000 },
    )
    expect(report).toContain("accountRefreshSource: saved_account")
    expect(report).toContain("accountRefreshHealth: error")
    expect(report).toContain(
      "accountRefreshRecordedAt: 1970-01-01T00:00:01.000Z",
    )
    expect(report).toContain("accountRefreshAgeSeconds: 60")
    expect(report).toContain("otherApiCapabilities: not_inspected")
    expect(report).not.toContain("lastSuccessful")
  })

  it("reports the selected Agent Router login method using the account origin", () => {
    const report = buildCheckInFeedbackDetails(
      {
        siteType: SITE_TYPES.NEW_API,
        baseUrl: "https://agentrouter.org",
        checkIn: {
          ...checkIn,
          selection: {
            mode: "automatic",
            methodId: "agentrouter:login-checkin",
          },
          methodKnowledge: {
            methods: {
              "agentrouter:login-checkin": {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: 1 },
                },
              },
            },
          },
        },
      },
      { version: "1", platform: "chromium" },
    )
    expect(report).toContain("agentrouter:login-checkin")
    expect(report).toContain("selected")
    expect(report).not.toContain("stale")
  })

  it("includes controlled authentication and execution facts without raw account data", () => {
    const report = buildCheckInFeedbackDetails(
      {
        siteType: SITE_TYPES.NEW_API,
        baseUrl: "https://example.com",
        checkIn,
        authType: AuthTypeEnum.AccessToken,
        execution: {
          status: "failed",
          reasonCode: "permission_denied",
          timestamp: 1,
        },
      },
      { version: "1", platform: "chromium" },
    )
    expect(report).toContain(`authentication: ${AuthTypeEnum.AccessToken}`)
    expect(report).toContain("automaticExecutionEnabled: true")
    expect(report).toContain("executionRecordedAt: 1970-01-01T00:00:00.001Z")
  })

  it.each([
    [1, "matched"],
    [2, "unknown (timeout)"],
    [3, "unknown (timeout)"],
  ] as const)(
    "reports only current detection failures for an attempt at %i",
    (attemptedAt, expected) => {
      const report = buildCheckInFeedbackDetails(
        {
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          checkIn: {
            ...checkIn,
            methodKnowledge: {
              methods: {
                "new-api:daily-checkin": {
                  detection: {
                    outcome: "matched",
                    evidence: { source: "probe", observedAt: 2 },
                    lastUnknownAttempt: { reason: "timeout", attemptedAt },
                  },
                },
              },
            },
          },
        },
        { version: "1", platform: "chromium" },
      )
      expect(report).toContain("new-api:daily-checkin: " + expected + "\n")
    },
  )

  it("retains unknown detection and status reasons without inventing an execution timestamp", () => {
    const report = buildCheckInFeedbackDetails(
      {
        siteType: SITE_TYPES.NEW_API,
        baseUrl: "https://example.com",
        execution: { status: "failed" },
        checkIn: {
          ...checkIn,
          methodKnowledge: {
            methods: {
              "new-api:daily-checkin": {
                detection: {
                  outcome: "unknown",
                  reason: "permission_denied",
                  attemptedAt: 2,
                },
                status: {
                  outcome: "unknown",
                  reason: "permission_denied",
                  attemptedAt: 3,
                },
              },
            },
          },
        },
      },
      { version: "1", platform: "chromium" },
    )
    expect(report).toContain("unknown (permission_denied)")
    expect(report).toContain("savedStatus: unknown")
    expect(report).toContain("1970-01-01T00:00:00.003Z")
    expect(report).not.toContain("executionRecordedAt")
  })

  it("omits credentials and distinguishes uninspected, retained and failed evidence", () => {
    const report = buildCheckInFeedbackDetails(
      {
        siteType: SITE_TYPES.NEW_API,
        baseUrl: "https://private.example",
        checkIn: {
          ...checkIn,
          methodKnowledge: {
            methods: {
              "new-api:daily-checkin": {
                status: {
                  outcome: "known",
                  availability: "enabled",
                  today: "checked",
                  evidence: { source: "execution", observedAt: 3 },
                },
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: 1 },
                  lastUnknownAttempt: {
                    reason: "permission_denied",
                    attemptedAt: 2,
                  },
                },
              },
            },
          },
        },
        account_info: { access_token: "secret-token" },
      } as Parameters<typeof buildCheckInFeedbackDetails>[0],
      { version: "1", platform: "chromium" },
    )
    expect(report).toContain(
      "new-api:daily-checkin: unknown (permission_denied)",
    )
    expect(report).not.toContain("secret-token")
    expect(report).toContain(
      "savedStatus: known; availability: enabled; today: checked; recordedAt: 1970-01-01T00:00:00.003Z",
    )
    expect(report).toContain("executionRecord: not_linked")
    expect(report).not.toContain("execution: unavailable")
    expect(report).not.toContain("private.example")
    expect(
      buildCheckInFeedbackDetails(
        { siteType: SITE_TYPES.NEW_API, baseUrl: "", checkIn },
        { version: "1", platform: "firefox" },
      ),
    ).toContain("not_inspected")
    expect(
      buildCheckInFeedbackDetails(
        { siteType: SITE_TYPES.UNKNOWN, baseUrl: "", checkIn },
        { version: "1", platform: "firefox" },
      ),
    ).toContain("no_registered_candidates")
  })

  it("distinguishes a stale selection from matched evidence without a failed retry", () => {
    const report = buildCheckInFeedbackDetails(
      {
        siteType: SITE_TYPES.NEW_API,
        baseUrl: "https://example.com",
        checkIn: {
          ...checkIn,
          selection: { mode: "manual", methodId: "agentrouter:login-checkin" },
          methodKnowledge: {
            methods: {
              "new-api:daily-checkin": {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: 1 },
                },
              },
            },
          },
        },
      },
      { version: "1", platform: "chromium" },
    )
    expect(report).toContain("selectionStatus: stale")
    expect(report).toContain("new-api:daily-checkin: matched")
    expect(report).not.toContain("permission_denied")
  })

  it.each([{ availability: "disabled", today: "not_checked" }, {}] as const)(
    "preserves incomplete known status facts: %j",
    (facts) => {
      const report = buildCheckInFeedbackDetails(
        {
          siteType: SITE_TYPES.NEW_API,
          baseUrl: "https://example.com",
          checkIn: {
            ...checkIn,
            methodKnowledge: {
              methods: {
                "new-api:daily-checkin": {
                  detection: {
                    outcome: "matched",
                    evidence: { source: "probe", observedAt: 1 },
                  },
                  status: {
                    outcome: "known",
                    ...facts,
                    evidence: { source: "probe", observedAt: 1 },
                  },
                },
              },
            },
          },
        },
        { version: "1", platform: "chromium" },
      )
      expect(report).toContain(
        "availability: " +
          ("availability" in facts ? facts.availability : "unknown"),
      )
      expect(report).toContain(
        "today: " + ("today" in facts ? facts.today : "unknown"),
      )
    },
  )

  it("normalizes the optional address and preserves edited content exactly through GitHub encoding", () => {
    const origin = getFeedbackOrigin(
      "https://name:password@example.com:8443/path?token=secret#fragment",
    )
    expect(origin).toBe("https://example.com:8443")
    expect(getFeedbackOrigin("javascript:alert(1)")).toBeNull()
    expect(getFeedbackOrigin("not a URL")).toBeNull()
    expect(getFeedbackOrigin("\u00a0https://example.com\u00a0")).toBeNull()
    const body = composeCheckInFeedback({
      labels,
      origin,
      notes: "签到失败 & + #\nkeep my edits",
      details: "edited details",
      clues: "",
    })
    expect(body).toContain("## What happened\n\n签到失败 & + #\nkeep my edits")
    expect(body).toContain("```text\nedited details\n```")
    const issue = buildCheckInFeedbackIssue(body, "请求 & help")
    const url = new URL(issue.url)
    expect(url.searchParams.get("feedback")).toBe(body)
    expect(url.searchParams.get("template")).toBe("checkin_adaptation.yml")
    expect(url.searchParams.get("title")).toBe("请求 & help")
    expect(issue.needsCopy).toBe(false)
    expect(
      composeCheckInFeedback({
        labels,
        origin: null,
        notes: "notes",
        details: "details",
        clues: "clues",
      }),
    ).not.toContain("deployment:")
  })

  it("keeps edited diagnostics literal when they contain Markdown fences", () => {
    const body = composeCheckInFeedback({
      labels,
      origin: null,
      notes: "",
      details: "```\n</details>\nkeep this",
      clues: "route_hint: /checkin",
    })
    expect(body).toContain("````text\n```\n</details>\nkeep this\n````")
    expect(body).not.toContain("## Site")
    expect(body).toContain("<summary>Clues</summary>")
  })

  it("does not truncate an oversized report into a misleading prefilled issue", () => {
    const issue = buildCheckInFeedbackIssue("签到".repeat(4000), "request", {
      origin: "https://example.com",
      version: "4.8.0",
      notes: "Website works",
    })
    expect(issue.needsCopy).toBe(true)
    const url = new URL(issue.url)
    expect(url.searchParams.has("feedback")).toBe(false)
    expect(url.searchParams.get("site-url")).toBe("https://example.com")
    expect(url.searchParams.get("extension-version")).toBe("4.8.0")
    expect(url.searchParams.get("summary")).toBe("Website works")
    expect(issue.url.length).toBeLessThanOrEqual(6000)
    expect(new URL(issue.url).searchParams.get("template")).toBe(
      "checkin_adaptation.yml",
    )
  })

  it("omits private addresses and keeps encoded links within the length budget", () => {
    const hidden = new URL(
      buildCheckInFeedbackIssue("x".repeat(7000), "request", {
        origin: null,
        version: "4.8.0",
        notes: "",
      }).url,
    )
    expect(hidden.searchParams.has("site-url")).toBe(false)
    const oversized = buildCheckInFeedbackIssue(
      "签到".repeat(4000),
      "请求".repeat(1000),
      {
        origin: `https://${"a".repeat(6500)}.example.com`,
        version: "版".repeat(1000),
        notes: "摘要".repeat(1000),
      },
    )
    expect(oversized.needsCopy).toBe(true)
    expect(oversized.url.length).toBeLessThanOrEqual(6000)
    expect(new URL(oversized.url).searchParams.has("feedback")).toBe(false)
  })

  it("switches only above 6000 encoded characters and still prefills every short field", () => {
    const context = {
      origin: "https://example.com",
      version: "4.16.0",
      notes: "上次签到需要登录",
      browserInfo: "Chrome 156",
    }
    const build = (details: string) =>
      buildCheckInFeedbackIssue(`${context.notes}\n${details}`, "签到", {
        ...context,
        feedbackBody: details,
      })
    const details = "x".repeat(6000 - build("x").url.length + 1)
    const exact = build(details)
    expect(exact.url).toHaveLength(6000)
    expect(exact.needsCopy).toBe(false)
    const expected = new URL(exact.url).searchParams
    expect(expected.get("feedback")).toBe(details)
    expected.delete("feedback")
    const overflow = build(details + "x")
    expect(overflow.needsCopy).toBe(true)
    expect(overflow.assistedFeedback).toBe(details + "x")
    expect(new URL(overflow.url).searchParams.toString()).toBe(
      expected.toString(),
    )
  })

  it("skips an oversized address without dropping other short fields", () => {
    const issue = buildCheckInFeedbackIssue("full report", "Check-in", {
      origin: "https://" + "a".repeat(6500) + ".example.com",
      notes: "test",
      version: "4.16.0",
      browserInfo: "Chrome 156",
      feedbackBody: "details",
    })
    const params = new URL(issue.url).searchParams
    expect(params.has("site-url")).toBe(false)
    expect(params.get("summary")).toBe("test")
    expect(params.get("browser-info")).toBe("Chrome 156")
    expect(issue.assistedFeedback).toBe("full report")
  })
  it("fits a multi-method report in the URL with every literal line intact", () => {
    const methods = Array.from(
      { length: 20 },
      (_, i) =>
        `  - service-${i}:daily-checkin: matched\n    savedStatus: known; today: checked`,
    )
    const details = [
      "app: 1 (chromium)",
      "methods:",
      ...methods,
      "executionMessage: <img src=x> & **literal** | value",
      "accountRefreshMessage: 请重新登录",
    ].join("\n")
    const clues =
      "scan: partial\nGET /api/checkin: 200; shape: unknown\nresources: 1/1\nroute_hint: /custom/checkin"
    const body = composeCheckInFeedback({
      labels,
      origin: null,
      notes: "",
      details,
      clues,
    })
    const issue = buildCheckInFeedbackIssue(body, "[Check-in]")
    expect(issue.needsCopy).toBe(false)
    expect(new URL(issue.url).searchParams.get("feedback")).toBe(body)
    expect(body).toContain("```text\n" + details + "\n```")
    expect(body).toContain("```text\n" + clues + "\n```")
  })
})
