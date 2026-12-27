import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import * as limiter from "~/services/apiTransport/siteRequestLimiter"
import { zdxjlProvider as provider } from "~/services/checkin/autoCheckin/providers/zdxjl"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createAutoCheckinMutationLifecycle } from "~~/tests/test-utils/autoCheckin"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const origin = "https://zdxjl.com"
const account = buildSiteAccount({
  site_type: SITE_TYPES.SUB2API,
  site_url: origin,
})
const fetchMock = vi.fn<typeof fetch>()
const read = () => ({ account, observedAt: Date.now() })
const command = () => ({
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
  mutationLifecycle: createAutoCheckinMutationLifecycle(),
  statusProof: {
    outcome: "known",
    availability: "enabled",
    today: "not_checked",
    evidence: { source: "probe", observedAt: Date.now() },
  } as const,
})

describe("Zdxjl activity check-in", () => {
  beforeEach(() => {
    vi.spyOn(limiter, "withSiteApiRequestLease").mockImplementation(
      async (_key, start) => start().result,
    )
    vi.stubGlobal("fetch", fetchMock.mockReset())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each([true, false])(
    "reads checked_in_today=%s without depending on tickets or spend",
    async (checked) => {
      const state = {
        checked_in_today: checked,
        tickets: { available: 0 },
        today: { cap: 0, granted: 0 },
      }
      fetchMock.mockResolvedValue(
        Response.json(checked ? state : { code: 0, data: state }),
      )
      await expect(provider.detect!(read())).resolves.toMatchObject({
        detection: { outcome: "matched" },
        status: {
          availability: "enabled",
          today: checked ? "checked" : "not_checked",
        },
      })
      expect(fetchMock).toHaveBeenCalledOnce()
      const [url, init] = atIndex(fetchMock.mock.calls, 0)
      expect(String(url)).toBe(
        origin +
          "/api/v1/activity/state?timezone=" +
          encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone),
      )
      expect(init?.method).toBe("GET")
      expect(new Headers(init?.headers).get("Authorization")).toBe(
        "Bearer test-token",
      )
    },
  )

  it.each([
    [{ code: 0, data: { checked_in_today: 0 } }, 200, "invalid_response"],
    [{ code: 0, data: { checked_in_today: "false" } }, 200, "invalid_response"],
    [{ code: 0, data: {} }, 200, "invalid_response"],
    [{ code: 3, data: { checked_in_today: false } }, 200, "invalid_response"],
    [{ checked_today: false }, 200, "invalid_response"],
    [{}, 401, "authentication_required"],
  ] as const)(
    "leaves an unreadable status unknown (%j)",
    async (body, status, reason) => {
      fetchMock.mockResolvedValue(Response.json(body, { status }))
      await expect(provider.detect!(read())).resolves.toMatchObject({
        outcome: "unknown",
        reason,
      })
      expect(fetchMock).toHaveBeenCalledOnce()
    },
  )
  it("does not recover missing credentials or dispatch a cancelled read", async () => {
    const missing = buildSiteAccount({
      ...account,
      account_info: { ...account.account_info, access_token: "" },
    })
    await expect(
      provider.detect!({ ...read(), account: missing }),
    ).resolves.toMatchObject({ outcome: "unknown" })
    await expect(
      provider.detect!({ ...read(), signal: AbortSignal.abort() }),
    ).resolves.toMatchObject({ outcome: "unknown" })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it("rejects missing, stale or completed status before submission", async () => {
    const context = command()
    for (const statusProof of [
      undefined,
      { ...context.statusProof, today: "checked" as const },
      {
        ...context.statusProof,
        evidence: { source: "probe" as const, observedAt: 0 },
      },
    ]) {
      await expect(
        provider.checkIn(account, { ...context, statusProof }),
      ).resolves.toMatchObject({ status: "failed" })
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it("accepts a confirmed receipt without an optional mutation lifecycle", async () => {
    fetchMock.mockResolvedValue(Response.json({ amount: 1 }))
    const result = await provider.checkIn(account, {
      ...command(),
      mutationLifecycle: undefined,
    })
    expect(result.status).toBe("success")
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it("rechecks intent after reserving the day and stops before dispatch", async () => {
    const context = command()
    const reserveClaim = vi.fn().mockResolvedValue(undefined)
    context.mutationLifecycle.reserveClaim = reserveClaim
    await expect(
      provider.checkIn(account, {
        ...context,
        beforeRecoveredMutation: async () => false,
      }),
    ).resolves.toMatchObject({
      status: "failed",
      reasonCode: "account_unavailable",
    })
    expect(reserveClaim).toHaveBeenCalledOnce()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [403, "permission_denied"],
    [200, "upstream_error"],
  ] as const)(
    "keeps a refusal distinct from a successful receipt (HTTP %s)",
    async (status, reasonCode) => {
      fetchMock.mockResolvedValue(
        Response.json(
          { code: 403, message: "Denied", data: { amount: 1 } },
          { status },
        ),
      )
      await expect(provider.checkIn(account, command())).resolves.toMatchObject(
        { status: "failed", reasonCode },
      )
      expect(fetchMock).toHaveBeenCalledOnce()
    },
  )

  it.each([
    [{ already_checked_in: true, amount: 0.5 }, "already_checked"],
    [{ already_checked_in: false, amount: 0.37 }, "success"],
    [{ amount: "0.37" }, "success"],
    [{ already_checked_in: "false", amount: 1 }, "uncertain"],
    [{ already_checked_in: false }, "uncertain"],
    [{}, "uncertain"],
  ] as const)(
    "submits one ordinary check-in and handles receipt %j",
    async (data, status) => {
      fetchMock.mockResolvedValue(Response.json({ code: 0, data }))
      const result = await provider.checkIn(account, command())
      expect(result.status).toBe(status)
      expect(result.awards).toBeUndefined()
      expect(result.reward).toBeUndefined()
      expect(fetchMock).toHaveBeenCalledOnce()
      expect(fetchMock).toHaveBeenCalledWith(
        origin + "/api/v1/activity/checkin",
        expect.objectContaining({
          method: "POST",
          body: "{}",
          redirect: "error",
        }),
      )
    },
  )
})
