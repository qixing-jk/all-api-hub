import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import { NATIVE_RESOURCE_MUTATION_CERTAINTIES } from "~/services/apiAdapters/contracts/resourceNative"
import { SUB2API_AUTH_PERSISTENCE_STATUSES } from "~/services/apiService/sub2api/auth/authSession"
import { fetchBaiApiCheckInStatus } from "~/services/apiService/sub2api/checkin/baiApiCheckIn"
import { fetchClawhudDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/clawhudCheckIn"
import { fetchDaiguaDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/daiguaCheckIn"
import {
  DENXIO_DAILY_CHECK_IN_ERROR_CODES,
  fetchDenxioDailyCheckInStatus,
  performDenxioDailyCheckIn,
} from "~/services/apiService/sub2api/checkin/denxioCheckIn"
import { fetchFreeApiDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/freeApiCheckIn"
import { fetchGeniusProgrammerDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/geniusProgrammerCheckIn"
import { fetchSub2ApiProDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/proCheckInExecution"
import { fetchToolcodeDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/toolcodeCheckIn"
import {
  probeXiaobaiCodeCheckInStatus,
  XIAOBAI_CODE_STATUS_OUTCOMES,
} from "~/services/apiService/sub2api/checkin/xiaobaiCodeCheckIn"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { denxioProvider } from "~/services/checkin/autoCheckin/providers/denxio"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { CHECKIN_RESULT_STATUS } from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createAutoCheckinMutationLifecycle } from "~~/tests/test-utils/autoCheckin"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

import { mockSub2ApiSiblingProbes } from "./sub2apiSiblingProbes"

vi.mock(
  "~/services/apiService/sub2api/checkin/denxioCheckIn",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/apiService/sub2api/checkin/denxioCheckIn")
      >()
    return {
      ...actual,
      fetchDenxioDailyCheckInStatus: vi.fn(),
      performDenxioDailyCheckIn: vi.fn(),
    }
  },
)

vi.mock(
  "~/services/apiService/sub2api/checkin/xiaobaiCodeCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/xiaobaiCodeCheckIn")
    >()),
    probeXiaobaiCodeCheckInStatus: vi.fn(),
  }),
)
vi.mock(
  "~/services/apiService/sub2api/checkin/baiApiCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/baiApiCheckIn")
    >()),
    fetchBaiApiCheckInStatus: vi.fn(),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/proCheckInExecution",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/proCheckInExecution")
    >()),
    fetchSub2ApiProDailyCheckInStatus: vi.fn(),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/geniusProgrammerCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/geniusProgrammerCheckIn")
    >()),
    fetchGeniusProgrammerDailyCheckInStatus: vi.fn(),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/toolcodeCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/toolcodeCheckIn")
    >()),
    fetchToolcodeDailyCheckInStatus: vi.fn(),
  }),
)

vi.mock("~/services/apiService/sub2api/checkin/standaloneStatus", () => ({
  createStandaloneStatusReader: () =>
    vi
      .fn()
      .mockRejectedValue(new ApiError("unsupported standalone status", 404)),
}))

vi.mock(
  "~/services/apiService/sub2api/checkin/chatflowsCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/chatflowsCheckIn")
    >()),
    fetchChatflowsCheckInStatus: vi
      .fn()
      .mockRejectedValue(new ApiError("unsupported ChatflowsAI protocol", 404)),
    performChatflowsCheckIn: vi.fn(),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/hiyoCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/hiyoCheckIn")
    >()),
    fetchHiyoDailyCheckInStatus: vi
      .fn()
      .mockRejectedValue(new ApiError("unsupported Hiyo protocol", 404)),
  }),
)

vi.mock("~/services/apiService/sub2api/checkin/bizdecipherCheckIn", () => ({
  fetchBizDecipherDailyCheckInStatus: vi
    .fn()
    .mockRejectedValue(new ApiError("unsupported BizDecipher protocol", 404)),
  performBizDecipherDailyCheckIn: vi.fn(),
}))

vi.mock(
  "~/services/apiService/sub2api/checkin/clawhudCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/clawhudCheckIn")
    >()),
    fetchClawhudDailyCheckInStatus: vi.fn(),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/sidruneCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/sidruneCheckIn")
    >()),
    fetchSidruneDailyCheckInStatus: vi
      .fn()
      .mockRejectedValue(new ApiError("unsupported Sidrune protocol", 404)),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/daiguaCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/daiguaCheckIn")
    >()),
    fetchDaiguaDailyCheckInStatus: vi.fn(),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/freeApiCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/freeApiCheckIn")
    >()),
    fetchFreeApiDailyCheckInStatus: vi.fn(),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/xingchiCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/xingchiCheckIn")
    >()),
    fetchXingchiDailyCheckInStatus: vi
      .fn()
      .mockRejectedValue(new ApiError("unsupported Xingchi protocol", 404)),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/linxiCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/linxiCheckIn")
    >()),
    fetchLinxiStatus: vi
      .fn()
      .mockRejectedValue(new ApiError("unsupported Linxi protocol", 404)),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/nexavlinksCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/nexavlinksCheckIn")
    >()),
    fetchNexaVlinksDailyCheckInStatus: vi
      .fn()
      .mockRejectedValue(new ApiError("unsupported NexaVlinks protocol", 404)),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/loxoCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/loxoCheckIn")
    >()),
    fetchLoxoCheckInStatus: vi
      .fn()
      .mockRejectedValue(new ApiError("unsupported Loxo protocol", 404)),
    performLoxoCheckIn: vi.fn(),
  }),
)

vi.mock(
  "~/services/apiService/sub2api/checkin/apiKeyCasaCheckIn",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("~/services/apiService/sub2api/checkin/apiKeyCasaCheckIn")
    >()),
    fetchApiKeyCasaDailyCheckInStatus: vi
      .fn()
      .mockRejectedValue(new ApiError("unsupported ApiKey Casa protocol", 404)),
    performApiKeyCasaDailyCheckIn: vi.fn(),
  }),
)

const createAccount = () =>
  buildSiteAccount({
    id: "sub2api-account",
    site_url: "https://checkin.example.invalid",
    site_type: SITE_TYPES.SUB2API,
    authType: AuthTypeEnum.AccessToken,
    account_info: {
      id: "42",
      username: "Example User",
      access_token: "example-access-token",
      quota: 0,
      today_quota_consumption: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_requests_count: 0,
      today_income: 0,
    },
  })

const executionContext = () => ({
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
})

const notCheckedStatus = {
  outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
  availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
  today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
  evidence: { source: "probe" as const, observedAt: 200 },
}

describe("Denxio daily check-in method Adapter", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // This fixture's host does not serve the daily rewards module.
    vi.mocked(fetchBaiApiCheckInStatus).mockRejectedValue(
      new ApiError("unsupported", 404),
    )
    vi.mocked(fetchToolcodeDailyCheckInStatus).mockRejectedValue(
      new ApiError("unsupported", 404),
    )
    // A host that does not serve the app answers its SPA shell, not the app.
    vi.mocked(probeXiaobaiCodeCheckInStatus).mockResolvedValue({
      outcome: XIAOBAI_CODE_STATUS_OUTCOMES.Absent,
    })
    vi.mocked(fetchGeniusProgrammerDailyCheckInStatus).mockRejectedValue(
      new ApiError("unsupported", 404),
    )
    vi.mocked(fetchDenxioDailyCheckInStatus).mockResolvedValue({
      enabled: true,
      checkedInToday: false,
    })
    vi.mocked(performDenxioDailyCheckIn).mockResolvedValue({
      kind: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
      rewardAmount: 0.5,
    })
    vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockRejectedValue(
      new ApiError("unsupported", 404),
    )
    vi.mocked(fetchClawhudDailyCheckInStatus).mockRejectedValue(
      new ApiError("unsupported", 404),
    )
    vi.mocked(fetchDaiguaDailyCheckInStatus).mockRejectedValue(
      new ApiError("unsupported", 404),
    )
    vi.mocked(fetchFreeApiDailyCheckInStatus).mockRejectedValue(
      new ApiError("unsupported", 404),
    )
  })

  it("requires a persisted Sub2API access token", () => {
    const account = createAccount()
    expect(denxioProvider.getReadiness(account)).toEqual({ ready: true })
    account.account_info.access_token = ""

    expect(denxioProvider.getReadiness(account)).toEqual({
      ready: false,
      reason: "credentials_missing",
    })
  })

  it.each(["id", "site_url", "account_info.id"] as const)(
    "requires persisted account data: %s",
    (field) => {
      const account = createAccount()
      if (field === "account_info.id") account.account_info.id = ""
      else account[field] = ""

      expect(denxioProvider.getReadiness(account)).toEqual({
        ready: false,
        reason: "account_data_missing",
      })
    },
  )

  it("rejects a status read without account or request data", async () => {
    await expect(
      denxioProvider.getStatus?.({ observedAt: 300 }),
    ).rejects.toThrow("Sub2API account data is unavailable")
  })

  it("maps the deployment status to canonical discovery evidence", async () => {
    await expect(
      denxioProvider.detect?.({ account: createAccount(), observedAt: 300 }),
    ).resolves.toEqual({
      detection: {
        outcome: "matched",
        evidence: { source: "probe", observedAt: 300 },
      },
      status: {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
        availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
        today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
        evidence: { source: "probe", observedAt: 300 },
      },
    })
  })

  it.each([
    [false, false, "disabled", "not_checked"],
    [true, true, "enabled", "checked"],
  ] as const)(
    "maps enabled=%s and checked=%s status evidence",
    async (enabled, checkedInToday, availability, today) => {
      vi.mocked(fetchDenxioDailyCheckInStatus).mockResolvedValue({
        enabled,
        checkedInToday,
      })

      await expect(
        denxioProvider.getStatus?.({
          account: createAccount(),
          observedAt: 300,
        }),
      ).resolves.toMatchObject({ availability, today })
    },
  )

  it("wins Sub2API discovery only when its read-only deployment probe matches", async () => {
    const account = createAccount()
    mockSub2ApiSiblingProbes(account.site_url)
    account.checkIn = {
      automaticExecutionEnabled: false,
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" },
    }

    const result = await discoverCheckInMethods({
      account,
      config: account.checkIn,
      observedAt: 300,
    })

    expect(
      result.detections[AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn],
    ).toMatchObject({
      outcome: "unknown",
      reason: "invalid_response",
    })
    expect(
      result.detections[AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn]
        ?.outcome,
    ).toBe("unsupported")
    expect(result.decision).toEqual({
      outcome: "resolved",
      methodId: "denxio:daily-checkin",
    })
    expect(result.config.selection).toEqual({
      mode: "automatic",
      methodId: "denxio:daily-checkin",
    })
  })

  it("requires same-cycle not-checked status before starting the challenge", async () => {
    await expect(
      denxioProvider.checkIn(createAccount(), executionContext()),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: "status_unavailable",
    })
    expect(performDenxioDailyCheckIn).not.toHaveBeenCalled()
  })

  it("forwards execution context and reports an applied claim", async () => {
    const account = createAccount()
    const context = {
      ...executionContext(),
      statusProof: notCheckedStatus,
      beforeRecoveredMutation: vi.fn(async () => true),
    }

    await expect(
      denxioProvider.checkIn(account, context),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      data: { rewardAmount: 0.5 },
      awards: [
        {
          asset: { kind: "currency", code: "USD" },
          amount: {
            status: "known",
            value: "0.5",
            source: {
              operation: "/api/v1/tbe-sponsor-checkin/normal/claim",
              inputs: ["record.amount"],
            },
          },
        },
      ],
    })
    expect(performDenxioDailyCheckIn).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://checkin.example.invalid",
        accountId: "sub2api-account",
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
        protectionBypassExecution: context.protectionBypassExecution,
      }),
      { beforeRecoveredMutation: context.beforeRecoveredMutation },
    )
  })

  it.each([
    [{ kind: "already_checked" as const }, "already_checked", undefined],
    [{ kind: "disabled" as const }, "failed", "method_disabled"],
    [
      { kind: "recovery_status_unavailable" as const },
      "failed",
      "status_unavailable",
    ],
    [
      { kind: "recovery_precondition_failed" as const },
      "failed",
      "account_unavailable",
    ],
  ])(
    "maps protocol result $0.kind",
    async (protocolResult, status, reasonCode) => {
      vi.mocked(performDenxioDailyCheckIn).mockResolvedValue(protocolResult)

      await expect(
        denxioProvider.checkIn(createAccount(), {
          ...executionContext(),
          statusProof: notCheckedStatus,
        }),
      ).resolves.toMatchObject({
        status,
        ...(reasonCode ? { reasonCode } : {}),
      })
    },
  )

  it.each([
    [
      SUB2API_AUTH_PERSISTENCE_STATUSES.IDENTITY_MISMATCH,
      "authentication_required",
    ],
    [SUB2API_AUTH_PERSISTENCE_STATUSES.ACCOUNT_MISSING, "account_unavailable"],
    [
      SUB2API_AUTH_PERSISTENCE_STATUSES.WRITE_FAILED,
      "account_state_write_failed",
    ],
  ] as const)(
    "stops after auth persistence result %s",
    async (persistenceStatus, reasonCode) => {
      vi.mocked(performDenxioDailyCheckIn).mockRejectedValue(
        Object.assign(new Error("controlled persistence failure"), {
          result: { status: persistenceStatus },
        }),
      )

      await expect(
        denxioProvider.checkIn(createAccount(), {
          ...executionContext(),
          statusProof: notCheckedStatus,
        }),
      ).resolves.toMatchObject({
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode,
        ...(persistenceStatus === SUB2API_AUTH_PERSISTENCE_STATUSES.WRITE_FAILED
          ? {
              messageKey: "autoCheckin:skipReasons.account_state_write_failed",
            }
          : {}),
      })
    },
  )

  it.each([
    [DENXIO_DAILY_CHECK_IN_ERROR_CODES.AlreadyChecked, "already_checked"],
    [DENXIO_DAILY_CHECK_IN_ERROR_CODES.Disabled, "failed"],
  ])("maps stable business code %s", async (upstreamCode, status) => {
    vi.mocked(performDenxioDailyCheckIn).mockRejectedValue(
      new ApiError(
        "controlled deployment error",
        409,
        "/example",
        API_ERROR_CODES.BUSINESS_ERROR,
        upstreamCode,
      ),
    )

    await expect(
      denxioProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({ status })
  })

  it("redacts secrets from a preserved deployment error", async () => {
    vi.mocked(performDenxioDailyCheckIn).mockRejectedValue(
      new ApiError(
        "Bearer example-secret-token was rejected",
        409,
        "/example",
        API_ERROR_CODES.BUSINESS_ERROR,
        DENXIO_DAILY_CHECK_IN_ERROR_CODES.SessionInvalid,
      ),
    )

    await expect(
      denxioProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      rawMessage: "Bearer [REDACTED] was rejected",
    })
  })

  it.each([
    [new ApiError("unauthorized", 401), "authentication_required"],
    [
      Object.assign(new Error("unauthorized"), { statusCode: 401 }),
      "authentication_required",
    ],
    [new ApiError("missing", 404), "method_unsupported"],
    [new ApiError("not allowed", 405), "method_unsupported"],
    [new ApiError("forbidden", 403), "permission_denied"],
    [new TypeError("Failed to fetch"), "network_error"],
    [
      Object.assign(new Error("timed out"), { name: "TimeoutError" }),
      "timeout",
    ],
    [new ApiError("unavailable", 503), "source_unavailable"],
    [new Error("unexpected"), "status_unavailable"],
  ] as const)("maps mutation failure to %s", async (error, reasonCode) => {
    vi.mocked(performDenxioDailyCheckIn).mockRejectedValue(error)

    await expect(
      denxioProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode,
    })
  })

  it.each([
    DENXIO_DAILY_CHECK_IN_ERROR_CODES.NoSponsor,
    DENXIO_DAILY_CHECK_IN_ERROR_CODES.SessionPending,
  ])("maps unavailable session code %s", async (upstreamCode) => {
    vi.mocked(performDenxioDailyCheckIn).mockRejectedValue(
      new ApiError(
        "controlled session error",
        409,
        "/example",
        API_ERROR_CODES.BUSINESS_ERROR,
        upstreamCode,
      ),
    )

    await expect(
      denxioProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: "status_unavailable",
      rawMessage: "controlled session error",
    })
  })

  it("classifies a lost post-dispatch claim response as uncertain", async () => {
    vi.mocked(performDenxioDailyCheckIn).mockRejectedValue(
      new TypeError("Failed to fetch"),
    )
    const mutationLifecycle = createAutoCheckinMutationLifecycle()
    mutationLifecycle.onDispatch()

    await expect(
      denxioProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
        mutationLifecycle,
      }),
    ).resolves.toMatchObject({ status: CHECKIN_RESULT_STATUS.UNCERTAIN })
  })
})
