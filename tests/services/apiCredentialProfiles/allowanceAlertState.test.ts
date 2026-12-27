import { beforeEach, describe, expect, it, vi } from "vitest"

import { API_CREDENTIAL_ALLOWANCE_LEVELS } from "~/features/ApiCredentialProfiles/allowance/apiCredentialAllowance"
import {
  apiCredentialAllowanceAlertState,
  shouldNotifyAllowanceCrossing,
} from "~/services/apiCredentialProfiles/allowanceAlertState"

const storageMock = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
}))

vi.mock("@plasmohq/storage", () => ({
  Storage: class {
    get = storageMock.get
    set = storageMock.set
  },
}))

vi.mock("~/services/core/storageWriteLock", () => ({
  withExtensionStorageWriteLock: vi.fn(
    async (_lock: string, work: () => Promise<unknown>) => await work(),
  ),
}))

const STATE_KEY = "api_credential_allowance_alert_state_v1"

describe("shouldNotifyAllowanceCrossing", () => {
  it("notifies on a first observation of low or critical", () => {
    expect(
      shouldNotifyAllowanceCrossing(
        API_CREDENTIAL_ALLOWANCE_LEVELS.Low,
        undefined,
      ),
    ).toBe(true)
    expect(
      shouldNotifyAllowanceCrossing(
        API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
        undefined,
      ),
    ).toBe(true)
  })

  it("notifies only when the level is strictly worse", () => {
    expect(
      shouldNotifyAllowanceCrossing(
        API_CREDENTIAL_ALLOWANCE_LEVELS.Low,
        API_CREDENTIAL_ALLOWANCE_LEVELS.Low,
      ),
    ).toBe(false)
    expect(
      shouldNotifyAllowanceCrossing(
        API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
        API_CREDENTIAL_ALLOWANCE_LEVELS.Low,
      ),
    ).toBe(true)
    expect(
      shouldNotifyAllowanceCrossing(
        API_CREDENTIAL_ALLOWANCE_LEVELS.Low,
        API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
      ),
    ).toBe(false)
  })

  it("never fires for normal or unknown levels", () => {
    expect(
      shouldNotifyAllowanceCrossing(
        API_CREDENTIAL_ALLOWANCE_LEVELS.Normal,
        API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
      ),
    ).toBe(false)
    expect(
      shouldNotifyAllowanceCrossing(
        API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown,
        API_CREDENTIAL_ALLOWANCE_LEVELS.Normal,
      ),
    ).toBe(false)
  })

  it("treats a stored unknown level as not yet notified", () => {
    expect(
      shouldNotifyAllowanceCrossing(
        API_CREDENTIAL_ALLOWANCE_LEVELS.Low,
        API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown,
      ),
    ).toBe(true)
  })
})

describe("apiCredentialAllowanceAlertState", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    storageMock.get.mockResolvedValue(null)
  })

  it("returns undefined when nothing is stored", async () => {
    expect(await apiCredentialAllowanceAlertState.getLevel("p1", "s1")).toBe(
      undefined,
    )
  })

  it.each([undefined, API_CREDENTIAL_ALLOWANCE_LEVELS.Unknown])(
    "preserves delivered history for an unavailable level (%s)",
    async (nextLevel) => {
      await apiCredentialAllowanceAlertState.recordLevel({
        profileId: "p1",
        signalId: "s1",
        nextLevel,
      })
      expect(storageMock.set).not.toHaveBeenCalled()
    },
  )

  it("records and reloads a level", async () => {
    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        "p1:quota:fiveHour:0": {
          profileId: "p1",
          signalId: "quota:fiveHour:0",
          level: "low",
          notifiedAt: 123,
        },
      },
    })

    expect(
      await apiCredentialAllowanceAlertState.getLevel("p1", "quota:fiveHour:0"),
    ).toBe("low")
    expect(
      await apiCredentialAllowanceAlertState.getLevel("p1", "balance:0"),
    ).toBe(undefined)
  })

  it("persists a recorded level under the composite key", async () => {
    await apiCredentialAllowanceAlertState.recordLevel({
      profileId: "p1",
      signalId: "quota:fiveHour:0",
      nextLevel: API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
      now: 456,
    })

    expect(storageMock.set).toHaveBeenCalledWith(STATE_KEY, {
      version: 1,
      entries: {
        "p1:quota:fiveHour:0": {
          profileId: "p1",
          signalId: "quota:fiveHour:0",
          level: "critical",
          notifiedAt: 456,
        },
      },
    })
  })

  it("drops malformed stored entries instead of resurrecting them", async () => {
    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        "p1:null": null,
        "p1:missing-fields": { profileId: "p1" },
        "bad-key": {
          profileId: "p1",
          signalId: "s1",
          level: "low",
          notifiedAt: 1,
        },
        "p1:s1": {
          profileId: "p1",
          signalId: "s1",
          level: "not-a-level",
          notifiedAt: 1,
        },
      },
    })

    expect(await apiCredentialAllowanceAlertState.getLevel("p1", "s1")).toBe(
      undefined,
    )
  })

  it("prunes entries whose profiles no longer exist", async () => {
    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        "p1:s1": {
          profileId: "p1",
          signalId: "s1",
          level: "low",
          notifiedAt: 1,
        },
        "p2:s1": {
          profileId: "p2",
          signalId: "s1",
          level: "critical",
          notifiedAt: 2,
        },
      },
    })

    const result = await apiCredentialAllowanceAlertState.pruneDeletedProfiles(
      async () => ["p1"],
    )

    expect(result.removed).toBe(1)
    expect(storageMock.set).toHaveBeenCalledWith(STATE_KEY, {
      version: 1,
      entries: {
        "p1:s1": {
          profileId: "p1",
          signalId: "s1",
          level: "low",
          notifiedAt: 1,
        },
      },
    })
  })

  it("keeps everything when the profile store is unreadable", async () => {
    storageMock.get.mockResolvedValue({
      version: 1,
      entries: {
        "p1:s1": {
          profileId: "p1",
          signalId: "s1",
          level: "low",
          notifiedAt: 1,
        },
      },
    })

    const result = await apiCredentialAllowanceAlertState.pruneDeletedProfiles(
      async () => {
        throw new Error("unreadable")
      },
    )

    expect(result.removed).toBe(0)
    expect(storageMock.set).not.toHaveBeenCalled()
  })
  it("does not silence the replacement when the previous key had already expired", async () => {
    await apiCredentialAllowanceAlertState.recordLevel({
      profileId: "one",
      signalId: "expiry:token",
      nextLevel: API_CREDENTIAL_ALLOWANCE_LEVELS.Critical,
      context: "old",
    })
    storageMock.get.mockResolvedValue(storageMock.set.mock.lastCall![1])
    expect(
      await apiCredentialAllowanceAlertState.getLevel(
        "one",
        "expiry:token",
        "old",
      ),
    ).toBe("critical")
    expect(
      await apiCredentialAllowanceAlertState.getLevel(
        "one",
        "expiry:token",
        "replacement",
      ),
    ).toBeUndefined()
  })
})
