import { beforeEach, describe, expect, it, vi } from "vitest"

import { CHECK_IN_SELECTION_MODES } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { redetectSavedAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/accountDiscovery"
import type { PersistedCheckInMethodId } from "~/types/checkIn"
import {
  buildCheckInConfig,
  buildSiteAccount,
} from "~~/tests/test-utils/factories"

const { mockGetAccount, mockCompleteDiscovery, mockDiscover, mockInspect } =
  vi.hoisted(() => ({
    mockGetAccount: vi.fn(),
    mockCompleteDiscovery: vi.fn(),
    mockDiscover: vi.fn(),
    mockInspect: vi.fn(),
  }))

vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAccountById: mockGetAccount },
}))
vi.mock("~/services/accounts/accountStorage/accountCheckInState", () => ({
  accountCheckInState: { completeUserCheckInDiscovery: mockCompleteDiscovery },
}))
vi.mock("~/services/checkin/autoCheckin/discovery/discovery", () => ({
  discoverCheckInMethods: mockDiscover,
}))
vi.mock("~/services/checkin/autoCheckin/discovery/inspection", () => ({
  inspectAccountCheckIn: mockInspect,
}))
vi.mock("~/services/checkin/autoCheckin/discovery/routeDiscovery", () => ({
  discoverCheckInRouteOverrides: vi.fn(async ({ config }) => config),
}))

const PREVIOUS_METHOD = "sub2api:pro-daily-checkin" as PersistedCheckInMethodId
const REPLACEMENT_METHOD = "genius-programmer:daily-checkin"

function createAccount(mode: "automatic" | "manual") {
  return buildSiteAccount({
    id: "saved-account",
    site_type: SITE_TYPES.SUB2API,
    checkIn: buildCheckInConfig({
      selection: { mode, methodId: PREVIOUS_METHOD },
    }),
  })
}

describe("redetectSavedAccountCheckIn selection changes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("reports a changed automatic selection without requesting confirmation", async () => {
    const account = createAccount(CHECK_IN_SELECTION_MODES.Automatic)
    const updated = {
      ...account,
      checkIn: {
        ...account.checkIn,
        selection: {
          mode: CHECK_IN_SELECTION_MODES.Automatic,
          methodId: REPLACEMENT_METHOD,
        },
      },
    }
    const discovery = {
      config: updated.checkIn,
      decision: { outcome: "resolved" },
    }
    mockGetAccount.mockResolvedValue(account)
    mockDiscover.mockResolvedValue(discovery)
    mockCompleteDiscovery.mockResolvedValue({ account: updated, applied: true })
    mockInspect.mockReturnValue({
      decision: { outcome: "resolved", methodId: REPLACEMENT_METHOD },
      selectionState: {
        status: "selected",
        mode: CHECK_IN_SELECTION_MODES.Automatic,
        methodId: REPLACEMENT_METHOD,
      },
    })

    const result = await redetectSavedAccountCheckIn(account.id, {})

    expect(result).toMatchObject({
      requiresSelection: false,
      selectionChange: {
        previousMethodId: PREVIOUS_METHOD,
        replacementMethodIds: [REPLACEMENT_METHOD],
        automatic: true,
      },
    })
    expect(mockCompleteDiscovery).toHaveBeenCalledWith(account, updated.checkIn)
  })

  it("asks the user to choose when a stale manual method has multiple replacements", async () => {
    const account = createAccount(CHECK_IN_SELECTION_MODES.Manual)
    const discovery = {
      config: account.checkIn,
      decision: { outcome: "ambiguous" },
    }
    mockGetAccount.mockResolvedValue(account)
    mockDiscover.mockResolvedValue(discovery)
    mockCompleteDiscovery.mockResolvedValue({ account, applied: true })
    mockInspect.mockReturnValue({
      decision: {
        outcome: "ambiguous",
        methodIds: [REPLACEMENT_METHOD, "new-api:daily-checkin"],
      },
      selectionState: {
        status: "stale",
        mode: CHECK_IN_SELECTION_MODES.Manual,
        methodId: PREVIOUS_METHOD,
      },
    })

    const result = await redetectSavedAccountCheckIn(account.id, {})

    expect(result).toMatchObject({
      requiresSelection: true,
      selectionChange: {
        previousMethodId: PREVIOUS_METHOD,
        replacementMethodIds: [REPLACEMENT_METHOD, "new-api:daily-checkin"],
        automatic: false,
      },
    })
  })

  it("offers the sole confirmed method when a manual selection becomes stale", async () => {
    const account = createAccount(CHECK_IN_SELECTION_MODES.Manual)
    const discovery = {
      config: account.checkIn,
      decision: { outcome: "resolved" },
    }
    mockGetAccount.mockResolvedValue(account)
    mockDiscover.mockResolvedValue(discovery)
    mockCompleteDiscovery.mockResolvedValue({ account, applied: true })
    mockInspect.mockReturnValue({
      decision: { outcome: "resolved", methodId: REPLACEMENT_METHOD },
      selectionState: {
        status: "stale",
        mode: CHECK_IN_SELECTION_MODES.Manual,
        methodId: PREVIOUS_METHOD,
      },
    })

    const result = await redetectSavedAccountCheckIn(account.id, {})

    expect(result).toMatchObject({
      requiresSelection: true,
      selectionChange: {
        previousMethodId: PREVIOUS_METHOD,
        replacementMethodIds: [REPLACEMENT_METHOD],
        automatic: false,
      },
    })
  })

  it("does not offer a replacement when the resolved method is the stale choice", async () => {
    const account = createAccount(CHECK_IN_SELECTION_MODES.Manual)
    mockGetAccount.mockResolvedValue(account)
    mockDiscover.mockResolvedValue({
      config: account.checkIn,
      decision: { outcome: "resolved", methodId: PREVIOUS_METHOD },
    })
    mockCompleteDiscovery.mockResolvedValue({ account, applied: true })
    mockInspect.mockReturnValue({
      decision: { outcome: "resolved", methodId: PREVIOUS_METHOD },
      selectionState: {
        status: "stale",
        mode: CHECK_IN_SELECTION_MODES.Manual,
        methodId: PREVIOUS_METHOD,
      },
    })

    const result = await redetectSavedAccountCheckIn(account.id, {})

    expect(result).toMatchObject({
      requiresSelection: false,
      account: expect.objectContaining({ id: account.id }),
    })
    expect(result).not.toHaveProperty("selectionChange")
  })
})
