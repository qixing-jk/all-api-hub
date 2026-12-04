import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import { fetchNexaVlinksDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/nexavlinksCheckIn"
import { ApiError } from "~/services/apiTransport/errors"
import { API_TRANSPORT_FETCH_CONTEXT_KINDS } from "~/services/apiTransport/type"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { nexavlinksProvider } from "~/services/checkin/autoCheckin/providers/nexavlinks"
import { supportsCheckInStatusReadback } from "~/services/checkin/autoCheckin/providers/registry"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { TURNSTILE_PRE_TRIGGER_KINDS } from "~/types/turnstile"
import { tempWindowTriggerCheckinPageAction } from "~/utils/browser/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

vi.mock(
  "~/services/apiService/sub2api/checkin/nexavlinksCheckIn",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/apiService/sub2api/checkin/nexavlinksCheckIn")
      >()
    return { ...actual, fetchNexaVlinksDailyCheckInStatus: vi.fn() }
  },
)

vi.mock("~/utils/browser/tempWindowFetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/utils/browser/tempWindowFetch")>()),
  tempWindowTriggerCheckinPageAction: vi.fn(),
}))

type Status = Awaited<ReturnType<typeof fetchNexaVlinksDailyCheckInStatus>>

const METHOD_ID = AUTO_CHECKIN_METHOD_IDS.NexaVlinksDailyCheckIn
const CONSOLE_ORIGIN = "https://asia.nexavlinks.com"
const CHECK_IN_URL = `${CONSOLE_ORIGIN}/check-in`

const notCheckedStatus: Status = {
  enabled: true,
  checkedInToday: false,
}

const clickedAction = (verification?: {
  status: string
  provider?: string
}) => ({
  success: true,
  reason: "clicked",
  identity: { userId: "6262", user: { id: "6262" } },
  trigger: {
    status: "clicked",
    clicked: true,
    reason: "clicked",
    detection: {
      hasTurnstile: false,
      score: 0,
      reasons: [],
      title: "",
      url: null,
    },
    ...(verification ? { verification } : {}),
  },
})

const createAccount = (automaticExecutionEnabled = true) =>
  buildSiteAccount({
    id: "nexavlinks-account",
    site_url: CONSOLE_ORIGIN,
    site_type: SITE_TYPES.SUB2API,
    authType: AuthTypeEnum.AccessToken,
    account_info: {
      id: "6262",
      username: "qihang1217",
      access_token: "example-access-token",
      quota: 0,
      today_quota_consumption: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_requests_count: 0,
      today_income: 0,
    },
    checkIn: {
      automaticExecutionEnabled,
      continueWhenVerificationRequired: true,
      methodKnowledge: {
        methods: {
          [METHOD_ID]: {
            detection: {
              outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
              evidence: {
                source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
                observedAt: 100,
              },
            },
          },
        },
      },
      selection: {
        mode: CHECK_IN_SELECTION_MODES.Automatic,
        methodId: METHOD_ID,
      },
    },
  })

const executionContext = () => ({
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
})

const notCheckedStatusProof = {
  outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
  availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
  today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
  evidence: {
    source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
    observedAt: 200,
  },
}

const candidateIds = (siteType: AccountSiteType, origin?: string) =>
  autoCheckinMethodRegistry
    .getCandidates(siteType, origin)
    .map((registration) => registration.id)

const checkInWithStatusProof = () =>
  nexavlinksProvider.checkIn(createAccount(), {
    ...executionContext(),
    statusProof: notCheckedStatusProof,
  })

describe("NexaVlinks check-in integration", () => {
  it.each([
    {
      kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.CURRENT_TAB,
      origin: CONSOLE_ORIGIN,
      tabId: 7,
    },
    {
      kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
      incognito: true,
    },
    {
      kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
      cookieStoreId: "firefox-container-2",
    },
  ] as const)(
    "leaves the claim to its signed-in page when the native action cannot open %j",
    async (fetchContext) => {
      const status = vi
        .mocked(fetchNexaVlinksDailyCheckInStatus)
        .mockImplementationOnce(async (_, auth) => {
          expect(auth?.allowAuthenticationRecovery).toBe(true)
          auth?.onAuthenticatedTransport?.({ fetchContext })
          return notCheckedStatus
        })
      const outcome = await executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
      })
      expect(outcome).toMatchObject({
        kind: "executed",
        result: {
          status: "failed",
          reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
          messageParams: { checkInUrl: CHECK_IN_URL },
        },
      })
      expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
      expect(status.mock.calls.at(-1)?.[0]).toMatchObject({ fetchContext })
    },
  )

  it("verifies the expected user on a default temporary page and polls through the admitted transport", async () => {
    const fetchContext = {
      kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
    }
    const status = vi
      .mocked(fetchNexaVlinksDailyCheckInStatus)
      .mockImplementationOnce(async (_, auth) => {
        auth?.onAuthenticatedTransport?.({
          forceTempWindow: true,
          fetchContext,
        })
        return notCheckedStatus
      })
      .mockResolvedValueOnce({ enabled: true, checkedInToday: true })
    await expect(
      executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
      }),
    ).resolves.toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        expectedUserId: "6262",
        pageUrl: CHECK_IN_URL,
      }),
    )
    expect(status.mock.calls.at(-1)?.[0]).toMatchObject({
      forceTempWindow: true,
      fetchContext,
      observer: undefined,
    })
  })

  it("keeps a native click unconfirmed when both final reads cross a day boundary", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 0, 31, 23, 59, 59))
    try {
      vi.mocked(fetchNexaVlinksDailyCheckInStatus).mockImplementation(
        async () => {
          vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1_000)
          return { enabled: true, checkedInToday: true }
        },
      )
      const result = await checkInWithStatusProof()
      expect(result).toMatchObject({
        status: "failed",
        reasonCode: "checkin_unconfirmed",
      })
      expect(result).not.toHaveProperty("confirmation")
      expect(fetchNexaVlinksDailyCheckInStatus).toHaveBeenCalledTimes(2)
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("rereads native completion delivered across month-end without clicking again", async () => {
    const startedAt = new Date(2026, 0, 31, 23, 59, 59).getTime()
    vi.useFakeTimers()
    vi.setSystemTime(startedAt)
    try {
      vi.mocked(fetchNexaVlinksDailyCheckInStatus)
        .mockImplementationOnce(async () => {
          await Promise.resolve()
          vi.setSystemTime(startedAt + 2_000)
          return { enabled: true, checkedInToday: true }
        })
        .mockResolvedValueOnce({ enabled: true, checkedInToday: true })
      await expect(checkInWithStatusProof()).resolves.toMatchObject({
        status: "success",
        confirmation: { kind: "observed", observedAt: startedAt + 2_000 },
      })
      expect(fetchNexaVlinksDailyCheckInStatus).toHaveBeenCalledTimes(2)
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(fetchNexaVlinksDailyCheckInStatus).mockResolvedValue(
      notCheckedStatus,
    )
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue(
      clickedAction() as never,
    )
  })
  afterEach(() => vi.restoreAllMocks())

  it.each([
    "https://asia.nexavlinks.com",
    "https://asia.nexavlinks.com/check-in",
    "https://freeapi.site",
    "https://toolcode.top",
    "https://www.nexavlinks.com",
    undefined,
  ])("offers read-only discovery across Sub2API origins: %s", (origin) => {
    // The protocol lives on the account's own origin, so it is probed like the
    // sibling Sub2API plugins instead of being gated to one console.
    expect(candidateIds(SITE_TYPES.SUB2API, origin)).toContain(METHOD_ID)
  })

  it("limits the candidate to Sub2API accounts", () => {
    expect(candidateIds(SITE_TYPES.NEW_API, CONSOLE_ORIGIN)).not.toContain(
      METHOD_ID,
    )
  })

  it("requires account credentials", () => {
    const account = createAccount()
    account.account_info.access_token = ""
    expect(nexavlinksProvider.getReadiness?.(account)).toMatchObject({
      ready: false,
    })
  })

  it("discovers the confirmed status without submitting", async () => {
    await expect(
      nexavlinksProvider.detect?.({
        account: createAccount(),
        observedAt: 200,
      }),
    ).resolves.toMatchObject({
      detection: { outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched },
    })
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
  })

  it("reports the observed status facts", async () => {
    await expect(
      nexavlinksProvider.getStatus?.({
        account: createAccount(),
        observedAt: 200,
      }),
    ).resolves.toEqual({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: 200,
      },
    })
  })

  it("reports an ineligible deployment as disabled", async () => {
    vi.mocked(fetchNexaVlinksDailyCheckInStatus).mockResolvedValue({
      enabled: false,
      checkedInToday: false,
    })
    await expect(
      nexavlinksProvider.getStatus?.({
        account: createAccount(),
        observedAt: 200,
      }),
    ).resolves.toMatchObject({
      availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
    })
  })

  it.each([
    [401, CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown],
    [404, CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported],
    [405, CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported],
    [500, CHECK_IN_METHOD_DETECTION_OUTCOMES.Unknown],
  ])("classifies discovery HTTP %s as %s", async (status, outcome) => {
    vi.mocked(fetchNexaVlinksDailyCheckInStatus).mockRejectedValue(
      new ApiError("unavailable", status),
    )
    await expect(
      nexavlinksProvider.detect?.({
        account: createAccount(),
        observedAt: 200,
      }),
    ).resolves.toMatchObject({ outcome })
  })

  it("blocks the page action without authoritative status proof", async () => {
    await expect(
      nexavlinksProvider.checkIn(createAccount(), executionContext()),
    ).resolves.toMatchObject({
      reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    })
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
  })

  it("stops before opening its native page when web assistance is disabled", async () => {
    const account = createAccount()
    account.checkIn.continueWhenVerificationRequired = false

    await expect(
      nexavlinksProvider.checkIn(account, {
        ...executionContext(),
        statusProof: notCheckedStatusProof,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
      messageKey: "autoCheckin:providerFallback.nativePageVerificationRequired",
      messageParams: { checkInUrl: CHECK_IN_URL },
    })
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
  })

  it("uses the global preference when the account inherits it", async () => {
    const account = createAccount()
    delete account.checkIn.continueWhenVerificationRequired
    vi.spyOn(userPreferences, "getPreferences").mockResolvedValue({
      ...DEFAULT_PREFERENCES,
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        continueWhenVerificationRequired: false,
      },
    })

    await expect(
      nexavlinksProvider.checkIn(account, {
        ...executionContext(),
        statusProof: notCheckedStatusProof,
      }),
    ).resolves.toMatchObject({
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    })
    expect(userPreferences.getPreferences).toHaveBeenCalledOnce()
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
  })

  it("rejects an invalid site URL before opening the page or reading status", async () => {
    const account = createAccount()
    account.site_url = "not a valid URL"

    await expect(
      nexavlinksProvider.checkIn(account, {
        ...executionContext(),
        statusProof: notCheckedStatusProof,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE,
    })
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
    expect(fetchNexaVlinksDailyCheckInStatus).not.toHaveBeenCalled()
  })

  it.each([undefined, "/rewards?tab=daily#/claim"])(
    "opens the native page override %s with a scoped button trigger",
    async (nativePagePath) => {
      vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue(
        clickedAction({
          status: "completed",
          provider: "interactive",
        }) as never,
      )
      vi.mocked(fetchNexaVlinksDailyCheckInStatus).mockResolvedValue({
        enabled: true,
        checkedInToday: true,
      })

      const account = createAccount()
      account.checkIn.nativePagePath = nativePagePath
      await nexavlinksProvider.checkIn(account, {
        ...executionContext(),
        statusProof: notCheckedStatusProof,
      })

      // The site's sidebar also links "Check In", and the generic text trigger
      // prefers the shortest label, so the trigger is scoped to the page body.
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledWith(
        expect.objectContaining({
          originUrl: CONSOLE_ORIGIN,
          pageUrl: nativePagePath
            ? `${CONSOLE_ORIGIN}${nativePagePath}`
            : CHECK_IN_URL,
          siteType: SITE_TYPES.SUB2API,
          expectedUserId: "6262",
          accountId: "nexavlinks-account",
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickText,
            candidateSelector: "main button",
            positivePattern: "check\\s*in|签到",
          },
        }),
      )
    },
  )

  it("confirms a check-in the page completed and reports it as done today", async () => {
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue(
      clickedAction({ status: "completed", provider: "interactive" }) as never,
    )
    vi.mocked(fetchNexaVlinksDailyCheckInStatus).mockResolvedValue({
      enabled: true,
      checkedInToday: true,
    })

    const result = await checkInWithStatusProof()
    expect(result).toMatchObject({
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      messageKey: "autoCheckin:providerFallback.checkinSuccessful",
      // The award is credit-denominated, so no quota reward is claimed.
    })
    expect(result.reward).toBeUndefined()
  })

  it("accepts final checked status after the page's own readback was unavailable", async () => {
    vi.mocked(fetchNexaVlinksDailyCheckInStatus)
      .mockResolvedValueOnce(notCheckedStatus)
      .mockRejectedValueOnce(new Error("status temporarily unavailable"))
      .mockResolvedValueOnce({ enabled: true, checkedInToday: true })

    const outcome = await executeSelectedCheckIn({
      account: createAccount(),
      globalAutomaticExecutionEnabled: true,
      context: executionContext(),
    })

    expect(outcome).toMatchObject({
      kind: "executed",
      methodId: METHOD_ID,
      retryable: false,
      result: {
        status: "already_checked",
        messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
        reconciliation: "checked",
      },
    })
    if (outcome.kind === "executed") {
      expect(outcome.result.reasonCode).toBeUndefined()
      expect(outcome.result.rawMessage).toBeUndefined()
    }
    expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledTimes(1)
    expect(fetchNexaVlinksDailyCheckInStatus).toHaveBeenCalledTimes(3)
  })

  it.each(["not_checked", "unavailable"])(
    "keeps the page action unconfirmed when final status is %s",
    async (finalStatus) => {
      const read = vi
        .mocked(fetchNexaVlinksDailyCheckInStatus)
        .mockResolvedValueOnce(notCheckedStatus)
        .mockRejectedValueOnce(new Error("status temporarily unavailable"))
      if (finalStatus === "unavailable") {
        read.mockRejectedValueOnce(new Error("final status unavailable"))
      } else {
        read.mockResolvedValueOnce(notCheckedStatus)
      }

      const outcome = await executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
      })

      expect(outcome).toMatchObject({
        kind: "executed",
        methodId: METHOD_ID,
        result: {
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
          messageKey:
            "autoCheckin:providerFallback.nativePageStatusUnconfirmed",
          messageParams: { checkInUrl: CHECK_IN_URL },
        },
      })
      expect(tempWindowTriggerCheckinPageAction).toHaveBeenCalledTimes(1)
      expect(read).toHaveBeenCalledTimes(3)
    },
  )

  it("hands an unfinished verification back to the person on the page", async () => {
    const pageUrl = `${CONSOLE_ORIGIN}/rewards?tab=daily`
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue({
      ...clickedAction({ status: "required", provider: "interactive" }),
      pageUrl,
    } as never)

    vi.useFakeTimers()
    try {
      const pending = checkInWithStatusProof()
      await vi.advanceTimersByTimeAsync(9_000)
      await expect(pending).resolves.toMatchObject({
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
        messageKey:
          "autoCheckin:providerFallback.nativePageVerificationRequired",
        messageParams: { checkInUrl: pageUrl },
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps an unconfirmed click as unconfirmed instead of declaring success", async () => {
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue(
      clickedAction() as never,
    )

    vi.useFakeTimers()
    try {
      const pending = checkInWithStatusProof()
      await vi.advanceTimersByTimeAsync(9_000)
      await expect(pending).resolves.toMatchObject({
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
        messageKey: "autoCheckin:providerFallback.nativePageStatusUnconfirmed",
        messageParams: { checkInUrl: CHECK_IN_URL },
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("reports an unreadable status after the page action as unconfirmed", async () => {
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue(
      clickedAction({ status: "completed", provider: "interactive" }) as never,
    )
    vi.mocked(fetchNexaVlinksDailyCheckInStatus).mockRejectedValue(
      new TypeError("Failed to fetch"),
    )

    vi.useFakeTimers()
    try {
      const pending = checkInWithStatusProof()
      await vi.advanceTimersByTimeAsync(9_000)
      await expect(pending).resolves.toMatchObject({
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("refuses to drive a page whose account identity is unknown", async () => {
    const account = createAccount()
    account.account_info.id = ""

    await expect(
      nexavlinksProvider.checkIn(account, {
        ...executionContext(),
        statusProof: notCheckedStatusProof,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
      messageKey: "autoCheckin:providerFallback.nativePageIdentityMissing",
    })
    expect(tempWindowTriggerCheckinPageAction).not.toHaveBeenCalled()
  })

  it.each([
    ["identity_missing", AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED],
    ["identity_mismatch", AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED],
    ["target_not_found", AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE],
    ["throttled", AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE],
    ["trigger_failed", AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE],
    ["invalid_request", AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE],
  ] as const)("maps a %s page action to %s", async (reason, expectedReason) => {
    vi.mocked(tempWindowTriggerCheckinPageAction).mockResolvedValue({
      success: false,
      reason,
    } as never)

    await expect(checkInWithStatusProof()).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: expectedReason,
      messageParams: { checkInUrl: CHECK_IN_URL },
    })
  })

  it("keeps a thrown page action as a page-unavailable failure", async () => {
    vi.mocked(tempWindowTriggerCheckinPageAction).mockRejectedValue(
      new Error("temp window unavailable"),
    )

    await expect(checkInWithStatusProof()).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_PAGE_UNAVAILABLE,
      messageParams: { checkInUrl: CHECK_IN_URL },
    })
  })

  it("declares a status readback route for feedback", () => {
    expect(supportsCheckInStatusReadback(METHOD_ID)).toBe(true)
    expect(autoCheckinMethodRegistry.resolveById(METHOD_ID)).toMatchObject({
      siteTypes: [SITE_TYPES.SUB2API],
    })
  })
})
