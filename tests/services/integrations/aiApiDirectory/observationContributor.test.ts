import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import {
  previewDirectoryObservations,
  submitDirectoryObservations,
} from "~/services/integrations/aiApiDirectory/observationContributor"
import { updateDirectorySettings } from "~/services/integrations/aiApiDirectory/settings"
import { AuthTypeEnum, SiteHealthStatus, type SiteAccount } from "~/types"

import { directoryFlags } from "./fixtures"

const baseUrl = "https://directory.ai/deployment"
const origin = "https://public-provider.com"

const account: SiteAccount = {
  id: "account-private-id",
  site_url: `${origin}/profile/private-user-id?api_key=sk-private#bearer-secret`,
  site_name: "private@example.com",
  site_type: SITE_TYPES.NEW_API,
  health: { status: SiteHealthStatus.Healthy },
  exchange_rate: 1,
  last_sync_time: 0,
  updated_at: 0,
  user_updated_at: 0,
  created_at: 0,
  tagIds: [],
  disabled: false,
  excludeFromTotalBalance: false,
  excludeFromTodayIncome: false,
  authType: AuthTypeEnum.AccessToken,
  account_info: {
    id: "847233",
    username: "private-user",
    access_token: "sk-account-key",
    quota: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_quota_consumption: 0,
    today_requests_count: 0,
    today_income: 0,
  },
  notes: "Cookie: session=private",
  checkIn: {
    automaticExecutionEnabled: false,
    selection: { mode: "automatic" },
    methodKnowledge: {
      methods: {
        [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
          detection: {
            outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
            evidence: {
              source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
              observedAt: Date.parse("2026-05-26T00:00:00Z"),
            },
          },
        },
      },
    },
  },
}

beforeEach(async () => {
  await browser.storage.local.clear()
  vi.spyOn(browser.runtime, "getManifest").mockReturnValue({
    manifest_version: 3,
    name: "Test",
    version: "4.12.0",
  })
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            ...directoryFlags(),
            observationContributionEnabled: true,
          }),
        ),
    ),
  )
  await updateDirectorySettings({ baseUrl })
})

describe("directory observation submission", () => {
  async function preparePreview() {
    await updateDirectorySettings({ observationOptIn: true })
    vi.spyOn(accountQueries, "getAllAccountsOrThrow").mockResolvedValue([
      account,
    ])
    const result = await previewDirectoryObservations()
    if (result.status !== "ready") throw new Error("expected a preview")
    return result.preview
  }

  function respondToSubmit(status: number | "offline") {
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      if (init?.method !== "POST")
        return new Response(
          JSON.stringify({
            ...directoryFlags(),
            observationContributionEnabled: true,
          }),
        )
      if (status === "offline") throw new Error("sensitive upstream error")
      return new Response("sensitive upstream body", { status })
    })
  }

  it.each([
    [201, "accepted"],
    [200, "duplicate"],
    [400, "invalid"],
    [403, "forbidden"],
    [409, "conflict"],
    [413, "tooLarge"],
    [503, "unavailable"],
    ["offline", "network"],
  ] as const)(
    "sends the reviewed JSON without credentials and maps %s to %s",
    async (status, outcome) => {
      const preview = await preparePreview()
      respondToSubmit(status)
      expect(await submitDirectoryObservations(preview)).toBe(outcome)
      expect(fetch).toHaveBeenLastCalledWith(
        `${baseUrl}/api/observations`,
        expect.objectContaining({
          method: "POST",
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
          headers: { "Content-Type": "application/json" },
          body: preview.json,
        }),
      )
      expect(await submitDirectoryObservations(preview)).toBe(outcome)
      expect(fetch).toHaveBeenLastCalledWith(
        preview.endpoint,
        expect.objectContaining({ body: preview.json }),
      )
    },
  )

  it.each([
    "kill",
    "version",
    "missing flag",
    "truthy non-boolean flag",
    "revoked",
    "destination",
  ])(
    "blocks upload after the preview when admission changes: %s",
    async (reason) => {
      const preview = await preparePreview()
      vi.mocked(fetch).mockImplementation(
        async () =>
          new Response(
            JSON.stringify({
              ...directoryFlags(),
              observationContributionEnabled:
                reason === "missing flag"
                  ? undefined
                  : reason === "truthy non-boolean flag"
                    ? "true"
                    : reason !== "kill",
              minExtensionVersion: reason === "version" ? "5.0.0" : null,
            }),
          ),
      )
      if (reason === "revoked")
        await updateDirectorySettings({ observationOptIn: false })
      if (reason === "destination")
        await updateDirectorySettings({ baseUrl: "https://other-directory.ai" })
      expect(await submitDirectoryObservations(preview)).toBe("blocked")
      expect(
        vi
          .mocked(fetch)
          .mock.calls.every(([, init]) => init?.method !== "POST"),
      ).toBe(true)
    },
  )

  it.each([
    "sk-key",
    "Bearer abc",
    "Cookie: abc",
    "token=abc",
    "a@provider.com",
    "user_id=123",
    "%2573%256b%252dabc",
  ])("rejects a sensitive serialized value before POST: %s", async (marker) => {
    const preview = await preparePreview()
    const unsafe = {
      ...preview,
      json: preview.json.replace("public-provider.com", marker),
    }
    expect(await submitDirectoryObservations(unsafe)).toBe("invalid")
    expect(
      vi.mocked(fetch).mock.calls.every(([, init]) => init?.method !== "POST"),
    ).toBe(true)
  })
})

describe("directory observation preview", () => {
  it("does not read accounts before both gates authorize construction", async () => {
    const read = vi.spyOn(accountQueries, "getAllAccountsOrThrow")
    expect(await previewDirectoryObservations()).toEqual({ status: "blocked" })
    await updateDirectorySettings({ observationOptIn: true })
    vi.mocked(fetch).mockImplementation(
      async () => new Response(JSON.stringify(directoryFlags())),
    )
    expect(await previewDirectoryObservations()).toEqual({ status: "blocked" })
    expect(read).not.toHaveBeenCalled()
  })

  it("builds a consented batch from deduplicated public origins and probe-confirmed support", async () => {
    await updateDirectorySettings({ observationOptIn: true })
    vi.spyOn(accountQueries, "getAllAccountsOrThrow").mockResolvedValue([
      account,
      { ...account, site_url: `${origin}/another-path` },
      { ...account, site_url: "https://127.0.0.1:8080" },
      { ...account, site_url: "https://team.internal" },
      { ...account, site_url: "https://sk-credential.provider.com" },
      { ...account, site_url: "https://user-id-999.provider.com" },
      { ...account, site_url: "https://login:password@provider.com" },
    ])
    const result = await previewDirectoryObservations()
    expect(result.status).toBe("ready")
    if (result.status !== "ready") throw new Error("expected a preview")
    expect(result.preview.endpoint).toBe(`${baseUrl}/api/observations`)
    const batch = JSON.parse(result.preview.json)
    expect(batch).toMatchObject({
      schemaVersion: "2026-05-26",
      source: "all_api_hub_extension",
      producer: {
        productName: "All API Hub",
        extensionVersion: "4.12.0",
        contractVersion: "2026-05-26",
      },
      consent: {
        state: "explicit",
        version: "2026-05-26",
        acceptedAt: expect.any(String),
      },
      observations: [
        {
          kind: "site",
          origin,
          displayName: "public-provider.com",
          siteType: "relay",
          category: "unknown",
        },
        {
          kind: "capability",
          capability: "check_in",
          status: "supported",
          observedAt: batch.generatedAt,
        },
      ],
    })
    expect(batch.observations[0].siteKey).toBe(batch.observations[1].siteKey)
    expect(result.preview.json).not.toContain("2026-05-26T00:00:00.000Z")
    expect(result.preview.json).not.toMatch(
      /private|cookie|sk-|847233|profile|api_key|another-path/i,
    )
    expect(
      vi.mocked(fetch).mock.calls.every(([, init]) => init?.method !== "POST"),
    ).toBe(true)
  })

  it("discards the preview when consent is revoked during the account read", async () => {
    await updateDirectorySettings({ observationOptIn: true })
    vi.spyOn(accountQueries, "getAllAccountsOrThrow").mockImplementation(
      async () => {
        await updateDirectorySettings({ observationOptIn: false })
        return []
      },
    )
    expect(await previewDirectoryObservations()).toEqual({ status: "blocked" })
  })

  it.each([
    { limit: "observation count", count: 251, longOrigin: false },
    { limit: "JSON size", count: 500, longOrigin: true },
  ])(
    "refuses a batch over the directory's $limit limit",
    async ({ count, longOrigin }) => {
      await updateDirectorySettings({ observationOptIn: true })
      const prefix = longOrigin
        ? `${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(43)}.`
        : ""
      vi.spyOn(accountQueries, "getAllAccountsOrThrow").mockResolvedValue(
        Array.from({ length: count }, (_, index) => ({
          ...account,
          site_url: `https://${prefix}site${index}.provider.com`,
          checkIn: longOrigin
            ? { ...account.checkIn, methodKnowledge: { methods: {} } }
            : account.checkIn,
        })),
      )
      expect(await previewDirectoryObservations()).toEqual({
        status: "tooLarge",
      })
    },
  )
})
