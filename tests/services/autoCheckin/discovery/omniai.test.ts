import { createInstance } from "i18next"
import { afterEach, beforeAll, expect, it, vi } from "vitest"

import {
  CHECK_IN_SELECTION_MODES,
  CHECK_IN_SELECTION_STATUSES,
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES as decisions,
  AUTO_CHECKIN_METHOD_IDS as ids,
  CHECK_IN_METHOD_DETECTION_OUTCOMES as outcomes,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import {
  createCheckInRedetectionFeedback,
  getCheckInMethodPresentation,
  getCheckInRedetectionFeedbackPresentation,
} from "~/features/AccountManagement/components/AccountDialog/checkin/checkInPresentation"
import {
  getAutoCheckinSnapshotReadinessCategory,
  getAutoCheckinSnapshotStatusReason,
} from "~/features/AutoCheckin/readiness/snapshotFilters"
import accountDialog from "~/locales/zh-CN/accountDialog.json"
import autoCheckin from "~/locales/zh-CN/autoCheckin.json"
import { buildAutoCheckinAccountSnapshot } from "~/services/checkin/autoCheckin/accountSnapshot"
import { discoverAccountCheckInMethods } from "~/services/checkin/autoCheckin/discovery/accountDiscovery"
import { inspectCheckInMethods } from "~/services/checkin/autoCheckin/domain"
import {
  getAutoCheckinCandidateMethodIds,
  getCheckInMethodNativePagePath,
} from "~/services/checkin/autoCheckin/providers/registry"
import { AuthTypeEnum } from "~/types"
import type { CheckInMethodSelection } from "~/types/checkIn"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { availableHqbWidget as widget } from "~~/tests/test-utils/hqbWidget"

const route = "/api/checkin/status"
const noon = ids.ChatflowsDailyCheckIn
const origin = "https://sub.omniai.cc"
const afternoon = "2026-12-31T14:00:00+08:00"
const morning = "2026-12-31T09:00:00+08:00"
// Synthetic examples inferred from the public OmniAi calendar. No live status capture.
const midnight = {
  enabled: true,
  checked_in: false,
  can_checkin: true,
  period_key: "2026-12-31",
  next_reset_at: "2027-01-01T00:00:00+08:00",
  month: "2026-12",
  history: [],
  streak: 0,
  amount: 42,
  tomorrow_amount: 52,
}
const paused = { ...midnight, enabled: false, can_checkin: false }
const chatflows = {
  can_checkin: true,
  period_key: "2026-12-31",
  next_reset_at: "2027-01-01T12:00:00+08:00",
}
const i18n = createInstance()
beforeAll(async () => {
  await i18n.init({
    lng: "zh-CN",
    resources: { "zh-CN": { accountDialog, autoCheckin } },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// Exercise the full registered discovery round. Other endpoints are absent.
async function probe(
  data: unknown,
  {
    at = afternoon,
    receivedAt,
    status = 200,
    path = route,
    site = origin,
    enabled = true,
    selection = { mode: CHECK_IN_SELECTION_MODES.Automatic },
    body = { code: 0, data },
    peer = false,
    siblingStatus,
  }: {
    at?: string
    receivedAt?: string
    status?: number
    path?: string
    site?: string
    enabled?: boolean
    selection?: CheckInMethodSelection
    body?: unknown
    peer?: boolean
    siblingStatus?: number
  } = {},
) {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(at))
  const account = buildSiteAccount({
    site_url: site,
    site_type: SITE_TYPES.SUB2API,
    authType: AuthTypeEnum.AccessToken,
    checkIn: {
      automaticExecutionEnabled: enabled,
      selection,
      methodKnowledge: { methods: {} },
    },
  })
  const calls: string[] = []
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(url, init)
    const target = new URL(req.url)
    calls.push(req.method + " " + target.origin + target.pathname)
    if (
      peer &&
      target.origin === site &&
      target.pathname === "/checkin/api/status"
    )
      return Response.json({
        ok: true,
        data: { config: { enabled: true }, signedToday: false },
      })
    if (
      target.origin !== site ||
      target.pathname !== path ||
      req.method !== "GET"
    )
      return siblingStatus === undefined
        ? Response.json({ code: 404, message: "Absent" }, { status: 404 })
        : Response.json({}, { status: siblingStatus })
    if (receivedAt) vi.setSystemTime(new Date(receivedAt))
    return Response.json(
      status === 200 ? body : { code: status, message: "Denied" },
      { status },
    )
  })
  const result = await discoverAccountCheckInMethods(account, {})
  const candidateMethodIds = getAutoCheckinCandidateMethodIds(
    account.site_type,
    site,
    account.authType,
  )
  const inspect = (now = Date.now()) =>
    inspectCheckInMethods({
      config: result.config,
      candidateMethodIds,
      now,
      timeZone: "America/Los_Angeles",
    })
  const state = inspect()
  const snapshot = buildAutoCheckinAccountSnapshot(
    { ...account, checkIn: result.config },
    "Example",
  )
  const t = i18n.getFixedT("zh-CN", "accountDialog")
  const feedback = createCheckInRedetectionFeedback({
    ...result,
    state,
    saveRequired: true,
  })
  const notice = getCheckInRedetectionFeedbackPresentation(t, feedback)
  const selected =
    state.selectionState.status === CHECK_IN_SELECTION_STATUSES.Selected
      ? state.selectionState.methodId
      : undefined
  const label = selected
    ? getCheckInMethodPresentation(t, selected).label
    : undefined
  const category = getAutoCheckinSnapshotReadinessCategory(snapshot)
  const reason = getAutoCheckinSnapshotStatusReason(
    snapshot,
    i18n.getFixedT("zh-CN"),
  )
  expect(calls.filter((call) => call === "GET " + site + path)).toHaveLength(1)
  expect(calls.every((call) => call.startsWith("GET " + site + "/"))).toBe(true)
  expect(result.timedOutMethodIds).toEqual([])
  return {
    ...result,
    category,
    reason,
    state,
    inspect,
    notice,
    snapshot,
    label,
    selected,
  }
}

it("does not carry yesterday's widget status across device midnight on a shared GET", async () => {
  const { detections, selected } = await probe(
    { ...widget, checked: true },
    { at: "2026-12-26T23:59:59", receivedAt: "2026-12-27T00:00:01" },
  )
  expect(detections[ids.HqbDailyCheckIn]?.outcome).toBe(outcomes.Unknown)
  expect(selected).toBeUndefined()
})

it.each([
  [404, midnight, ids.OmniAiDailyCheckIn, noon],
  [405, paused, ids.OmniAiDailyCheckIn, noon],
  [405, chatflows, noon, ids.OmniAiDailyCheckIn],
] as const)(
  "selects only the matching shared calendar with empty JSON HTTP %s siblings (#%#)",
  async (siblingStatus, data, methodId, other) => {
    const { selected, detections } = await probe(data, { siblingStatus })
    expect(detections[other]?.outcome).toBe(outcomes.Unsupported)
    expect(selected).toBe(methodId)
  },
)

it.each([
  [noon, midnight, ids.OmniAiDailyCheckIn],
  [ids.OmniAiDailyCheckIn, chatflows, noon],
  [noon, widget, ids.HqbDailyCheckIn],
  [ids.OmniAiDailyCheckIn, widget, ids.HqbDailyCheckIn],
  [ids.HqbDailyCheckIn, chatflows, noon],
  [ids.HqbDailyCheckIn, midnight, ids.OmniAiDailyCheckIn],
] as const)(
  "replaces %s only in automatic mode when the shared route changes (case %#)",
  async (previous, data, replacement) => {
    for (const mode of Object.values(CHECK_IN_SELECTION_MODES)) {
      const { config, detections } = await probe(data, {
        selection: { mode, methodId: previous },
        siblingStatus: 404,
      })
      expect(detections[previous]?.outcome).toBe(outcomes.Unsupported)
      expect(detections[replacement]?.outcome).toBe(outcomes.Matched)
      expect(config.selection).toEqual({
        mode,
        methodId:
          mode === CHECK_IN_SELECTION_MODES.Manual ? previous : replacement,
      })
      expect(config.automaticExecutionEnabled).toBe(true)
    }
  },
)

it("keeps a matched OmniAi calendar pending with malformed HTTP 200 siblings", async () => {
  const { selected, detections } = await probe(midnight, { siblingStatus: 200 })
  expect(detections[ids.OmniAiDailyCheckIn]?.outcome).toBe(outcomes.Matched)
  expect(selected).toBeUndefined()
})

it("identifies paused OmniAi and warns without marking today complete", async () => {
  const { detections, label, notice, snapshot, category, reason } =
    await probe(paused)
  expect(category).toBe("disabled")
  expect(reason).toBe(autoCheckin.skipReasons.method_disabled)
  expect(notice).toMatchObject({
    tone: "warning",
    title: accountDialog.messages.checkInRedetectDisabled,
  })
  expect(detections[noon]?.outcome).toBe(outcomes.Unsupported)
  expect(label).toMatch(/OmniAi/i)
  expect(snapshot).toMatchObject({
    detectionEnabled: true,
    autoCheckinEnabled: true,
    isCheckedInToday: false,
    skipReason: "method_disabled",
  })
})

it.each([morning, afternoon])(
  "selects only OmniAi at %s, with its native page",
  async (at) => {
    const { detections, label, state, selected, snapshot } = await probe(
      midnight,
      { at },
    )
    expect(detections[noon]?.outcome).toBe(outcomes.Unsupported)
    expect(label).toMatch(/OmniAi/i)
    expect(state.executionEligibility).toEqual({
      eligible: true,
      methodId: selected,
    })
    expect(snapshot.isCheckedInToday).toBe(false)
    expect(selected && getCheckInMethodNativePagePath(selected)).toBe(
      "/checkin/",
    )
  },
)

it("does not turn on automatic intent during successful detection", async () => {
  const { label, snapshot, config } = await probe(midnight, { enabled: false })
  expect(config.automaticExecutionEnabled).toBe(false)
  expect(snapshot.autoCheckinEnabled).toBe(false)
  expect(label).toMatch(/OmniAi/i)
})

it("expires a confirmed day at Beijing New Year even when the browser is in California", async () => {
  const { snapshot, inspect, label } = await probe(
    {
      ...midnight,
      checked_in: true,
      can_checkin: false,
      history: [
        { date: "2026-12-31", at: "2026-12-31T08:00:00+08:00", amount: 42 },
      ],
    },
    { at: morning },
  )
  expect(snapshot).toMatchObject({
    isCheckedInToday: true,
    skipReason: "already_checked_today",
  })
  expect(label).toMatch(/OmniAi/i)
  expect(
    inspect(Date.parse("2026-12-31T15:59:59Z")).executionEligibility,
  ).toMatchObject({ eligible: false, skipReason: "already_checked" })
  expect(
    inspect(Date.parse("2026-12-31T16:00:00Z")).executionEligibility.eligible,
  ).toBe(true)
})

it.each([
  [
    "contradictory noon reset and paused calendar",
    { ...paused, next_reset_at: chatflows.next_reset_at },
  ],
  [
    "contradictory noon reset and claimable calendar",
    { ...midnight, next_reset_at: chatflows.next_reset_at },
  ],
  [
    "expired day",
    {
      ...midnight,
      period_key: "2026-12-30",
      next_reset_at: "2026-12-31T00:00:00+08:00",
    },
  ],
  ["missing enablement", { ...midnight, enabled: undefined }],
  [
    "midnight reset without a timezone",
    { ...midnight, next_reset_at: "2027-01-01T00:00:00" },
  ],
  ["non-boolean completion", { ...midnight, checked_in: "false" }],
  ["inconsistent flags", { ...midnight, checked_in: true }],
  [
    "insufficient midnight contract",
    { ...chatflows, next_reset_at: midnight.next_reset_at },
  ],
] as const)("keeps %s unresolved", async (_case, data) => {
  const { decision, selected, snapshot } = await probe(data)
  expect(decision.outcome).toBe(decisions.Unknown)
  expect(selected).toBeUndefined()
  expect(snapshot.isCheckedInToday).toBeUndefined()
})

it("does not equate a blocked claim with completion or permission to submit", async () => {
  const { state, snapshot } = await probe({ ...midnight, can_checkin: false })
  expect(state.executionEligibility.eligible).toBe(false)
  expect(snapshot.isCheckedInToday).not.toBe(true)
})

it.each([
  [401, "authentication_required"],
  [403, "permission_denied"],
] as const)(
  "keeps HTTP %i distinct from a disabled deployment",
  async (status, reason) => {
    const { decision, notice, snapshot } = await probe(null, { status })
    expect(decision.outcome).toBe(decisions.Unknown)
    expect(notice?.description).toContain(
      accountDialog.messages.checkInRedetectUnknownReasons[reason],
    )
    expect(snapshot.skipReason).toBe("no_selected_method")
  },
)

it("retains the prior ChatflowsAI period until Beijing noon", async () => {
  const { decision, inspect } = await probe(
    {
      can_checkin: false,
      period_key: "2026-12-30",
      next_reset_at: "2026-12-31T12:00:00+08:00",
    },
    { at: morning },
  )
  expect(decision).toEqual({ outcome: decisions.Resolved, methodId: noon })
  expect(
    inspect(Date.parse("2026-12-31T03:59:59Z")).executionEligibility,
  ).toMatchObject({ eligible: false, skipReason: "already_checked" })
  expect(
    inspect(Date.parse("2026-12-31T04:00:00Z")).executionEligibility.eligible,
  ).toBe(true)
})

it.each([true, false])(
  "keeps the existing ChatflowsAI noon protocol when can_checkin=%s",
  async (can_checkin) => {
    const { decision, snapshot, label, detections } = await probe({
      ...chatflows,
      can_checkin,
    })
    expect(decision).toEqual({ outcome: decisions.Resolved, methodId: noon })
    expect(
      Object.entries(detections)
        .filter(([key]) => key !== noon)
        .every(([, d]) => d?.outcome !== outcomes.Matched),
    ).toBe(true)
    expect(label).toMatch(/ChatflowsAI/)
    expect(snapshot.isCheckedInToday).toBe(!can_checkin)
  },
)

it.each([
  ["ChatflowsAI", chatflows, noon, ids.OmniAiDailyCheckIn, true],
  ["OmniAi", midnight, ids.OmniAiDailyCheckIn, noon, true],
  ["paused OmniAi", paused, ids.OmniAiDailyCheckIn, noon, false],
] as const)(
  "selects only %s when the shared status has a null success message",
  async (_name, data, methodId, sibling, eligible) => {
    const { decision, detections, selected, snapshot, state } = await probe(
      data,
      { body: { code: 0, message: null, data } },
    )
    expect(decision).toEqual({ outcome: decisions.Resolved, methodId })
    expect(detections[sibling]?.outcome).toBe(outcomes.Unsupported)
    expect(selected).toBe(methodId)
    expect(snapshot.isCheckedInToday).toBe(false)
    expect(state.executionEligibility.eligible).toBe(eligible)
  },
)

it("keeps a boolean message on the shared status inconclusive", async () => {
  const { decision, selected } = await probe(chatflows, {
    body: { code: 0, message: false, data: chatflows },
  })
  expect(decision.outcome).toBe(decisions.Unknown)
  expect(selected).toBeUndefined()
})

it("keeps an unrelated match unresolved when the shared path is malformed", async () => {
  const { decision, selected, detections } = await probe(
    { can_checkin: true },
    { peer: true },
  )
  expect(detections[ids.XiaobaiCodeDailyCheckIn]?.outcome).toBe(
    outcomes.Matched,
  )
  expect(detections[noon]?.outcome).toBe(outcomes.Unknown)
  expect(decision.outcome).toBe(decisions.Unknown)
  expect(selected).toBeUndefined()
})

it("presents a known disabled site with the existing disabled notice and reason", async () => {
  const { notice, category, reason, snapshot } = await probe(null, {
    site: "https://token.dialoguedui.com",
    path: "/checkin/api/status",
    body: {
      ok: true,
      data: { config: { enabled: false }, signedToday: false },
    },
  })
  expect(category).toBe("disabled")
  expect(reason).toBe(autoCheckin.skipReasons.method_disabled)
  expect(notice).toMatchObject({
    tone: "warning",
    title: accountDialog.messages.checkInRedetectDisabled,
  })
  expect(snapshot).toMatchObject({
    autoCheckinEnabled: true,
    detectionEnabled: true,
    isCheckedInToday: false,
  })
})

it("keeps Xiaobai Code on the reverse path and ok envelope", async () => {
  const { decision, detections } = await probe(null, {
    site: "https://token.dialoguedui.com",
    path: "/checkin/api/status",
    body: { ok: true, data: { config: { enabled: true }, signedToday: false } },
  })
  expect(decision).toEqual({
    outcome: decisions.Resolved,
    methodId: ids.XiaobaiCodeDailyCheckIn,
  })
  expect(detections[noon]?.outcome).toBe(outcomes.Unsupported)
})

it("detects the Huaqiangbei widget without assigning a calendar or a second GET", async () => {
  const { decision, selected, detections, state, label } = await probe(widget, {
    site: "https://a.12300.top",
  })
  expect(decision).toEqual({
    outcome: decisions.Resolved,
    methodId: ids.HqbDailyCheckIn,
  })
  expect(label).toContain("华强北AI")
  expect(detections[noon]?.outcome).toBe(outcomes.Unsupported)
  expect(detections[ids.OmniAiDailyCheckIn]?.outcome).toBe(outcomes.Unsupported)
  expect(state.executionEligibility.eligible).toBe(true)
  expect(selected && getCheckInMethodNativePagePath(selected)).toBe("/profile")
})

it.each([404, 405])(
  "selects only the widget with empty JSON HTTP %s siblings",
  async (siblingStatus) => {
    const { selected, detections } = await probe(widget, { siblingStatus })
    expect(selected).toBe(ids.HqbDailyCheckIn)
    expect(detections[noon]?.outcome).toBe(outcomes.Unsupported)
    expect(detections[ids.OmniAiDailyCheckIn]?.outcome).toBe(
      outcomes.Unsupported,
    )
  },
)

it.each([
  { ...widget, checked: "false" },
  { ...widget, config: { enabled: true } },
  { ...widget, today_amount: null },
  { ...widget, ...midnight },
  { ...widget, ...chatflows },
])("rejects mixed or partial widget proof %j", async (data) => {
  const { decision, selected } = await probe(data)
  expect(decision.outcome).toBe(decisions.Unknown)
  expect(selected).toBeUndefined()
})

it("distinguishes a disabled widget from an already completed claim on another deployment", async () => {
  const paused = await probe({ ...widget, enabled: false })
  expect(paused.snapshot.skipReason).toBe("method_disabled")
  expect(paused.snapshot.isCheckedInToday).toBe(false)
  const completed = await probe({ ...widget, checked: true })
  expect(completed.snapshot.skipReason).toBe("already_checked_today")
  expect(completed.snapshot.isCheckedInToday).toBe(true)
})
