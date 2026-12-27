import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { NATIVE_RESOURCE_MUTATION_CERTAINTIES } from "~/services/apiAdapters/contracts/resourceNative"
import { SUB2API_AUTH_PERSISTENCE_STATUSES } from "~/services/apiService/sub2api/auth/authSession"
import { fetchBaiApiCheckInStatus } from "~/services/apiService/sub2api/checkin/baiApiCheckIn"
import { fetchClawhudDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/clawhudCheckIn"
import { fetchDaiguaDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/daiguaCheckIn"
import { fetchDenxioDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/denxioCheckIn"
import { fetchFreeApiDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/freeApiCheckIn"
import { fetchGeniusProgrammerDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/geniusProgrammerCheckIn"
import {
  fetchSub2ApiProDailyCheckInStatus,
  performSub2ApiProDailyCheckIn,
} from "~/services/apiService/sub2api/checkin/proCheckInExecution"
import { fetchToolcodeDailyCheckInStatus } from "~/services/apiService/sub2api/checkin/toolcodeCheckIn"
import { Sub2ApiCheckInRecoveryBlockedError } from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import {
  probeXiaobaiCodeCheckInStatus,
  XIAOBAI_CODE_STATUS_OUTCOMES,
} from "~/services/apiService/sub2api/checkin/xiaobaiCodeCheckIn"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { autoCheckinMethodRegistry } from "~/services/checkin/autoCheckin/providers"
import { sub2apiProProvider } from "~/services/checkin/autoCheckin/providers/sub2apiPro"
import { mergeRefreshedCheckInStatus } from "~/services/checkin/autoCheckin/state"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createAutoCheckinMutationLifecycle } from "~~/tests/test-utils/autoCheckin"
import { buildSiteAccount } from "~~/tests/test-utils/factories"

import { mockSub2ApiSiblingProbes } from "./sub2apiSiblingProbes"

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
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/apiService/sub2api/checkin/proCheckInExecution")
      >()
    return {
      ...actual,
      fetchSub2ApiProDailyCheckInStatus: vi.fn(),
      performSub2ApiProDailyCheckIn: vi.fn(),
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
  "~/services/apiService/sub2api/checkin/denxioCheckIn",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/apiService/sub2api/checkin/denxioCheckIn")
      >()
    return {
      ...actual,
      fetchDenxioDailyCheckInStatus: vi.fn(),
    }
  },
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

const METHOD_ID = AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn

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

const createAccount = (automaticExecutionEnabled = true) =>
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
    checkIn: {
      automaticExecutionEnabled,
      methodKnowledge: {
        methods: {
          [METHOD_ID]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: 100 },
            },
          },
        },
      },
      selection: { mode: "automatic", methodId: METHOD_ID },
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

describe("Sub2API Pro daily check-in method Adapter", () => {
  it("retains the identity and time of a recovered already-checked observation", async () => {
    const account = createAccount()
    const observedAt = Date.now()
    vi.mocked(performSub2ApiProDailyCheckIn).mockRejectedValueOnce(
      new Sub2ApiCheckInRecoveryBlockedError("already_checked", {
        siteUrl: account.site_url,
        userId: String(account.account_info.id),
        observedAt,
        observation: { enabled: true, checkedInToday: true },
      }),
    )
    await expect(
      sub2apiProProvider.checkIn(account, {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({
      status: "already_checked",
      confirmation: {
        kind: "observed",
        siteUrl: account.site_url,
        userId: String(account.account_info.id),
        observedAt,
        status: { today: "checked", evidence: { observedAt } },
      },
    })
    expect(performSub2ApiProDailyCheckIn).toHaveBeenCalledTimes(1)
  })

  it("does not accept recovered already-checked without the observation that established it", async () => {
    vi.mocked(performSub2ApiProDailyCheckIn).mockRejectedValueOnce(
      new Sub2ApiCheckInRecoveryBlockedError("already_checked"),
    )
    await expect(
      sub2apiProProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({
      status: "uncertain",
      reasonCode: "status_unavailable",
      confirmation: { kind: "unavailable" },
    })
    expect(performSub2ApiProDailyCheckIn).toHaveBeenCalledTimes(1)
    expect(fetchSub2ApiProDailyCheckInStatus).not.toHaveBeenCalled()
  })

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
    vi.mocked(fetchDenxioDailyCheckInStatus).mockRejectedValue(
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
    vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockResolvedValue({
      enabled: true,
      checkedInToday: false,
    })
    vi.mocked(performSub2ApiProDailyCheckIn).mockResolvedValue({
      kind: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
      data: {
        rewardAmount: 2,
        newBalance: 10,
        checkedInAt: "2026-08-24T00:00:00Z",
      },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    [
      "account ID",
      (account: ReturnType<typeof createAccount>) => (account.id = ""),
    ],
    [
      "site URL",
      (account: ReturnType<typeof createAccount>) => (account.site_url = ""),
    ],
    [
      "user ID",
      (account: ReturnType<typeof createAccount>) => {
        if (account.account_info) account.account_info.id = ""
      },
    ],
  ])("requires %s before reading status", (_field, removeField) => {
    const account = createAccount()
    removeField(account)

    expect(sub2apiProProvider.getReadiness(account)).toEqual({
      ready: false,
      reason: "account_data_missing",
    })
  })

  it("requires an access token before reading status", () => {
    const account = createAccount()
    if (account.account_info) account.account_info.access_token = ""

    expect(sub2apiProProvider.getReadiness(account)).toEqual({
      ready: false,
      reason: "credentials_missing",
    })
  })

  it("rejects status reads without account data or an explicit request", async () => {
    await expect(
      sub2apiProProvider.getStatus?.({ observedAt: 300 }),
    ).rejects.toThrow("Sub2API account data is unavailable")
  })

  it("discovers only with status GET and selects the unique disabled match", async () => {
    vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockResolvedValue({
      enabled: false,
      checkedInToday: false,
    })
    const account = createAccount(false)
    mockSub2ApiSiblingProbes(account.site_url)
    account.checkIn = {
      automaticExecutionEnabled: false,
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" },
    }

    const result = await discoverCheckInMethods({
      account,
      config: account.checkIn,
      observedAt: 200,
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
      methodId: METHOD_ID,
    })
    expect(result.config.selection).toEqual({
      mode: "automatic",
      methodId: METHOD_ID,
    })
    expect(result.config.automaticExecutionEnabled).toBe(false)
    expect(
      result.config.methodKnowledge.methods[METHOD_ID]?.status,
    ).toMatchObject({
      availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
    })
    expect(fetchSub2ApiProDailyCheckInStatus).toHaveBeenCalledOnce()
    expect(performSub2ApiProDailyCheckIn).not.toHaveBeenCalled()
  })

  it.each([404, 405] as const)(
    "maps authoritative HTTP %s detection to unsupported",
    async (statusCode) => {
      vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockRejectedValue(
        new ApiError("unsupported", statusCode),
      )

      await expect(
        sub2apiProProvider.detect?.({
          account: createAccount(),
          observedAt: 300,
        }),
      ).resolves.toMatchObject({ outcome: "unsupported" })
      expect(performSub2ApiProDailyCheckIn).not.toHaveBeenCalled()
    },
  )

  it.each([
    [new ApiError("login required", 401), "authentication_required"],
    [new ApiError("forbidden", 403), "permission_denied"],
    [new TypeError("Failed to fetch"), "network"],
    [Object.assign(new Error("timed out"), { statusCode: 408 }), "timeout"],
    [
      new ApiError(
        "invalid response",
        undefined,
        undefined,
        API_ERROR_CODES.JSON_PARSE_ERROR,
      ),
      "invalid_response",
    ],
  ] as const)(
    "keeps non-authoritative detection failure controlled as %s",
    async (error, reason) => {
      vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockRejectedValue(error)

      await expect(
        sub2apiProProvider.detect?.({
          account: createAccount(),
          observedAt: 300,
        }),
      ).resolves.toEqual({ outcome: "unknown", reason, attemptedAt: 300 })
      expect(performSub2ApiProDailyCheckIn).not.toHaveBeenCalled()
    },
  )

  it("keeps a failed post-401 status recheck as a confirmed non-mutation failure", async () => {
    vi.mocked(performSub2ApiProDailyCheckIn).mockResolvedValue({
      kind: "recovery_status_unavailable",
    })

    await expect(
      sub2apiProProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: "status_unavailable",
    })
  })

  it("maps strict status fields into canonical status", async () => {
    await expect(
      sub2apiProProvider.getStatus?.({
        account: createAccount(),
        observedAt: 300,
      }),
    ).resolves.toEqual({
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: { source: "probe", observedAt: 300 },
    })
  })

  it("keeps a healthy Pro status request direct and authorizes transport recovery on demand", async () => {
    vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockResolvedValue({
      enabled: true,
      checkedInToday: true,
    })
    const result = await executeSelectedCheckIn({
      account: createAccount(),
      globalAutomaticExecutionEnabled: true,
      context: executionContext(),
    })
    expect(result).toMatchObject({ kind: "skipped", reason: "already_checked" })
    const request = vi.mocked(fetchSub2ApiProDailyCheckInStatus).mock
      .calls[0]?.[0]
    expect(request).toBeDefined()
    expect(request?.protectionBypassExecution).toBeUndefined()
    const auth = vi.mocked(fetchSub2ApiProDailyCheckInStatus).mock.calls[0]?.[1]
    expect(auth?.allowAuthenticationRecovery).toBe(true)
    expect(
      auth?.prepareRecoveryRequest?.(request!)?.protectionBypassExecution,
    ).toEqual(executionContext().protectionBypassExecution)
    expect(performSub2ApiProDailyCheckIn).not.toHaveBeenCalled()
  })

  it("preserves disabled and already-checked status dimensions", async () => {
    vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockResolvedValue({
      enabled: false,
      checkedInToday: true,
    })

    await expect(
      sub2apiProProvider.getStatus?.({
        account: createAccount(),
        observedAt: 301,
      }),
    ).resolves.toMatchObject({
      availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
    })
  })

  it("skips mutation when the status proof is unavailable", async () => {
    await expect(
      sub2apiProProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: {
          ...notCheckedStatus,
          availability: CHECK_IN_METHOD_AVAILABILITIES.Disabled,
        },
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: "status_unavailable",
    })
    expect(performSub2ApiProDailyCheckIn).not.toHaveBeenCalled()
  })

  it("maps an applied mutation to a successful result", async () => {
    await expect(
      sub2apiProProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      data: { rewardAmount: 2, newBalance: 10 },
    })
  })

  it.each([
    [new ApiError("login required", 401), "authentication_required"],
    [
      Object.assign(new Error("login required"), { statusCode: 401 }),
      "authentication_required",
    ],
    [new ApiError("unsupported", 404), "method_unsupported"],
    [new ApiError("forbidden", 403), "permission_denied"],
    [new TypeError("Failed to fetch"), "network_error"],
    [Object.assign(new Error("timed out"), { statusCode: 408 }), "timeout"],
    [new ApiError("server unavailable", 500), "source_unavailable"],
    [new Error("unexpected"), "status_unavailable"],
  ] as const)("maps mutation error %s to %s", async (error, reasonCode) => {
    vi.mocked(performSub2ApiProDailyCheckIn).mockRejectedValue(error)

    await expect(
      sub2apiProProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode,
    })
  })

  it("persists mutation-time capability loss without replacing manual selection", async () => {
    let account = createAccount()
    account.checkIn.selection = { mode: "manual", methodId: METHOD_ID }
    vi.mocked(performSub2ApiProDailyCheckIn).mockRejectedValue(
      new ApiError("unsupported", 404),
    )
    const result = await executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: executionContext(),
      revalidateAccount: async (refreshed) => {
        if (refreshed)
          account = {
            ...account,
            checkIn: mergeRefreshedCheckInStatus({
              latest: account.checkIn,
              refreshed,
            }),
          }
        return account
      },
    })
    expect(result).toMatchObject({
      kind: "executed",
      result: { reasonCode: "method_unsupported" },
    })
    expect(account.checkIn.selection).toEqual({
      mode: "manual",
      methodId: METHOD_ID,
    })
    expect(
      account.checkIn.methodKnowledge.methods[METHOD_ID]?.detection.outcome,
    ).toBe("unsupported")
    vi.mocked(performSub2ApiProDailyCheckIn).mockClear()
    await expect(
      executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        isAutomaticExecutionEnabled: async () => true,
        context: executionContext(),
      }),
    ).resolves.toMatchObject({ kind: "skipped", reason: "method_unsupported" })
    expect(performSub2ApiProDailyCheckIn).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    "allows bounded status recovery before a mutation (retry %s)",
    async (retry) => {
      vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockRejectedValue(
        new TypeError("Failed to fetch"),
      )
      await expect(
        executeSelectedCheckIn({
          account: createAccount(),
          globalAutomaticExecutionEnabled: true,
          context: executionContext(),
          requireStatusConfirmationBeforeMutation: retry,
        }),
      ).resolves.toMatchObject({
        kind: "blocked",
        reason: "network_error",
      })
      expect(performSub2ApiProDailyCheckIn).not.toHaveBeenCalled()
    },
  )

  it.each([
    SUB2API_AUTH_PERSISTENCE_STATUSES.IDENTITY_MISMATCH,
    SUB2API_AUTH_PERSISTENCE_STATUSES.WRITE_FAILED,
    SUB2API_AUTH_PERSISTENCE_STATUSES.ACCOUNT_MISSING,
  ])(
    "does not retry an unclassified status failure from auth persistence: %s",
    async (status) => {
      vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockRejectedValue(
        Object.assign(new Error("controlled auth failure"), {
          result: { status },
        }),
      )
      const result = await executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
      })
      expect(result).not.toHaveProperty("retryable", true)
      expect(performSub2ApiProDailyCheckIn).not.toHaveBeenCalled()
    },
  )

  it.each([404, 405])(
    "never retries an authoritative HTTP %s capability loss",
    async (code) => {
      vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockRejectedValue(
        new ApiError("unsupported", code),
      )
      const result = await executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
        requireStatusConfirmationBeforeMutation: true,
      })
      expect(result).toMatchObject({
        kind: "skipped",
        reason: "method_unsupported",
      })
      expect(result).not.toHaveProperty("retryable", true)
      expect(performSub2ApiProDailyCheckIn).not.toHaveBeenCalled()
    },
  )

  it.each([
    ["status", "returns null"],
    ["mutation", "returns null"],
    ["status", "throws"],
    ["mutation", "throws"],
  ])(
    "reports a local failure when %s capability persistence %s",
    async (phase, failure) => {
      const account = createAccount()
      if (phase === "status")
        vi.mocked(fetchSub2ApiProDailyCheckInStatus).mockRejectedValue(
          new ApiError("unsupported", 404),
        )
      else
        vi.mocked(performSub2ApiProDailyCheckIn).mockRejectedValue(
          new ApiError("unsupported", 404),
        )
      await expect(
        executeSelectedCheckIn({
          account,
          globalAutomaticExecutionEnabled: true,
          context: executionContext(),
          revalidateAccount: async (config) => {
            if (
              config?.methodKnowledge.methods[METHOD_ID]?.detection.outcome ===
              "unsupported"
            ) {
              if (failure === "throws") throw new Error("storage write failed")
              return null
            }
            return account
          },
        }),
      ).resolves.toMatchObject({
        kind: "blocked",
        reason: "account_unavailable",
      })
    },
  )

  it("reuses the same-cycle status proof before sending one mutation", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(METHOD_ID)
    if (!registration?.provider.getStatus) throw new Error("Missing Adapter")
    const getStatus = vi
      .spyOn(registration.provider, "getStatus")
      .mockResolvedValue(notCheckedStatus)
    const checkIn = vi
      .spyOn(registration.provider, "checkIn")
      .mockImplementation(async (_account, context) => {
        expect(context.statusProof).toEqual(notCheckedStatus)
        return { status: CHECKIN_RESULT_STATUS.SUCCESS }
      })

    await expect(
      executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
      }),
    ).resolves.toMatchObject({ kind: "executed" })
    expect(getStatus).toHaveBeenCalledTimes(1)
    expect(checkIn).toHaveBeenCalledOnce()
  })

  it("requires authoritative status on the initial run and never posts after GET 401", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(METHOD_ID)
    if (!registration?.provider.getStatus) throw new Error("Missing Adapter")
    vi.spyOn(registration.provider, "getStatus").mockRejectedValue(
      Object.assign(new Error("unauthorized"), { statusCode: 401 }),
    )
    const checkIn = vi.spyOn(registration.provider, "checkIn")

    await expect(
      executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
      }),
    ).resolves.toMatchObject({
      kind: "skipped",
      reason: "authentication_required",
    })
    expect(checkIn).not.toHaveBeenCalled()
  })

  it.each([404, 405] as const)(
    "maps execution-time status HTTP %s to unsupported",
    async (statusCode) => {
      const registration = autoCheckinMethodRegistry.resolveById(METHOD_ID)
      if (!registration?.provider.getStatus) throw new Error("Missing Adapter")
      vi.spyOn(registration.provider, "getStatus").mockRejectedValue(
        new ApiError("unsupported", statusCode),
      )
      const revalidateAccount = vi.fn(async () => createAccount())

      await expect(
        executeSelectedCheckIn({
          account: createAccount(),
          globalAutomaticExecutionEnabled: true,
          context: executionContext(),
          revalidateAccount,
        }),
      ).resolves.toMatchObject({
        kind: "skipped",
        reason: "method_unsupported",
      })
      expect(revalidateAccount).toHaveBeenCalledWith(
        expect.objectContaining({
          methodKnowledge: expect.objectContaining({
            methods: expect.objectContaining({
              [METHOD_ID]: expect.objectContaining({
                detection: expect.objectContaining({
                  outcome: "unsupported",
                }),
              }),
            }),
          }),
        }),
      )
    },
  )

  it("rejects a recovered mutation after account identity changes", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(METHOD_ID)
    if (!registration?.provider.getStatus) throw new Error("Missing Adapter")
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue(
      notCheckedStatus,
    )
    const reboundAccount = createAccount()
    if (!reboundAccount.account_info) throw new Error("Missing account info")
    reboundAccount.account_info.id = "84"
    const revalidateAccount = vi
      .fn()
      .mockResolvedValueOnce(createAccount())
      .mockResolvedValueOnce(reboundAccount)
    vi.spyOn(registration.provider, "checkIn").mockImplementation(
      async (_account, context) => {
        await expect(context.beforeRecoveredMutation?.()).resolves.toBe(false)
        return {
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: "account_unavailable",
        }
      },
    )

    await executeSelectedCheckIn({
      account: createAccount(),
      globalAutomaticExecutionEnabled: true,
      context: executionContext(),
      revalidateAccount,
    })
    expect(revalidateAccount).toHaveBeenCalledTimes(2)
  })

  it.each([
    [
      "account ID",
      (account: ReturnType<typeof createAccount>) => {
        account.id = "replacement-account"
      },
    ],
    [
      "site origin",
      (account: ReturnType<typeof createAccount>) => {
        account.site_url = "https://replacement.example.invalid"
      },
    ],
    [
      "automatic intent",
      (account: ReturnType<typeof createAccount>) => {
        account.checkIn.automaticExecutionEnabled = false
      },
    ],
    [
      "selected method",
      (account: ReturnType<typeof createAccount>) => {
        account.checkIn.selection = { mode: "automatic" }
      },
    ],
    [
      "credentials",
      (account: ReturnType<typeof createAccount>) => {
        if (account.account_info) account.account_info.access_token = ""
      },
    ],
  ])(
    "rejects a recovered mutation after %s changes",
    async (_field, mutateAccount) => {
      const registration = autoCheckinMethodRegistry.resolveById(METHOD_ID)
      if (!registration?.provider.getStatus) throw new Error("Missing Adapter")
      vi.spyOn(registration.provider, "getStatus").mockResolvedValue(
        notCheckedStatus,
      )
      const changedAccount = createAccount()
      mutateAccount(changedAccount)
      const revalidateAccount = vi
        .fn()
        .mockResolvedValueOnce(createAccount())
        .mockResolvedValueOnce(changedAccount)
      vi.spyOn(registration.provider, "checkIn").mockImplementation(
        async (_account, context) => {
          await expect(context.beforeRecoveredMutation?.()).resolves.toBe(false)
          return {
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: "account_unavailable",
          }
        },
      )

      await executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
        revalidateAccount,
      })
      expect(revalidateAccount).toHaveBeenCalledTimes(2)
    },
  )

  it("does not queue another mutation when reconciliation reports the method disabled", async () => {
    vi.mocked(fetchSub2ApiProDailyCheckInStatus)
      .mockResolvedValueOnce({ enabled: true, checkedInToday: false })
      .mockResolvedValueOnce({ enabled: false, checkedInToday: false })
    vi.mocked(performSub2ApiProDailyCheckIn).mockImplementation(
      async (_request) => {
        _request.observer?.onDispatch?.()
        throw new TypeError("Failed to fetch")
      },
    )
    const result = await executeSelectedCheckIn({
      account: createAccount(),
      globalAutomaticExecutionEnabled: true,
      context: executionContext(),
    })
    expect(result).toMatchObject({ kind: "executed" })
    expect(performSub2ApiProDailyCheckIn).toHaveBeenCalledOnce()
  })

  it("turns authoritative not-checked reconciliation into one later safe retry", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(METHOD_ID)
    if (!registration?.provider.getStatus) throw new Error("Missing Adapter")
    vi.spyOn(registration.provider, "getStatus")
      .mockResolvedValueOnce(notCheckedStatus)
      .mockResolvedValueOnce({
        ...notCheckedStatus,
        evidence: { source: "probe", observedAt: 300 },
      })
    const checkIn = vi
      .spyOn(registration.provider, "checkIn")
      .mockResolvedValue({
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
      })

    await expect(
      executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
      }),
    ).resolves.toMatchObject({
      kind: "executed",
      result: {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reconciliation: "not_checked",
      },
    })
    expect(checkIn).toHaveBeenCalledOnce()
  })

  it("starts the later retry with GET and sends only one new mutation", async () => {
    const registration = autoCheckinMethodRegistry.resolveById(METHOD_ID)
    if (!registration?.provider.getStatus) throw new Error("Missing Adapter")
    const order: string[] = []
    vi.spyOn(registration.provider, "getStatus").mockImplementation(
      async () => {
        order.push("GET")
        return notCheckedStatus
      },
    )
    vi.spyOn(registration.provider, "checkIn")
      .mockImplementationOnce(async () => {
        order.push("POST")
        return {
          status: CHECKIN_RESULT_STATUS.UNCERTAIN,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
        }
      })
      .mockImplementationOnce(async () => {
        order.push("POST")
        return { status: CHECKIN_RESULT_STATUS.SUCCESS }
      })

    const input = {
      account: createAccount(),
      globalAutomaticExecutionEnabled: true,
      context: executionContext(),
    }
    await expect(executeSelectedCheckIn(input)).resolves.toMatchObject({
      kind: "executed",
      result: {
        status: CHECKIN_RESULT_STATUS.FAILED,
      },
    })
    expect(order).toEqual(["GET", "POST", "GET"])

    await expect(executeSelectedCheckIn(input)).resolves.toMatchObject({
      kind: "executed",
      result: { status: CHECKIN_RESULT_STATUS.SUCCESS },
    })
    expect(order).toEqual(["GET", "POST", "GET", "GET", "POST"])
  })

  it.each([
    [
      { kind: "already_checked" as const },
      CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
    ],
    [{ kind: "disabled" as const }, CHECKIN_RESULT_STATUS.FAILED],
    [{ kind: "role_forbidden" as const }, CHECKIN_RESULT_STATUS.FAILED],
    [
      { kind: "recovery_status_unavailable" as const },
      CHECKIN_RESULT_STATUS.FAILED,
    ],
    [
      { kind: "recovery_precondition_failed" as const },
      CHECKIN_RESULT_STATUS.FAILED,
    ],
  ])("maps protocol result $0.kind", async (protocolResult, expectedStatus) => {
    vi.mocked(performSub2ApiProDailyCheckIn).mockResolvedValue(protocolResult)

    await expect(
      sub2apiProProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({ status: expectedStatus })
  })

  it("omits an overflowing reward without failing the check-in", async () => {
    vi.mocked(performSub2ApiProDailyCheckIn).mockResolvedValue({
      kind: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
      data: {
        rewardAmount: Number.MAX_VALUE,
        newBalance: 10,
        checkedInAt: "2026-09-28T00:00:00Z",
      },
    })
    const result = await sub2apiProProvider.checkIn(createAccount(), {
      ...executionContext(),
      statusProof: notCheckedStatus,
    })
    expect(result.status).toBe(CHECKIN_RESULT_STATUS.SUCCESS)
    expect(result.reward).toBeUndefined()
  })

  it("reports the awarded USD amount as a native USD award", async () => {
    vi.mocked(performSub2ApiProDailyCheckIn).mockResolvedValue({
      kind: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
      data: {
        rewardAmount: 1.5,
        newBalance: 10,
        checkedInAt: "2026-09-28T00:00:00Z",
      },
    })

    await expect(
      sub2apiProProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      awards: [
        {
          asset: { kind: "currency", code: "USD" },
          amount: { status: "known", value: "1.5" },
        },
      ],
    })
  })

  it.each([
    [
      SUB2API_AUTH_PERSISTENCE_STATUSES.IDENTITY_MISMATCH,
      "authentication_required",
    ],
    [
      SUB2API_AUTH_PERSISTENCE_STATUSES.WRITE_FAILED,
      "account_state_write_failed",
    ],
    [SUB2API_AUTH_PERSISTENCE_STATUSES.ACCOUNT_MISSING, "account_unavailable"],
  ] as const)(
    "stops a recovered mutation on auth-session result %s",
    async (status, reasonCode) => {
      vi.mocked(performSub2ApiProDailyCheckIn).mockRejectedValue(
        Object.assign(new Error("controlled auth failure"), {
          result: { status },
        }),
      )

      await expect(
        sub2apiProProvider.checkIn(createAccount(), {
          ...executionContext(),
          statusProof: notCheckedStatus,
        }),
      ).resolves.toMatchObject({
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode,
        ...(status === SUB2API_AUTH_PERSISTENCE_STATUSES.WRITE_FAILED
          ? {
              messageKey: "autoCheckin:skipReasons.account_state_write_failed",
            }
          : {}),
      })
    },
  )

  it("classifies a lost post-dispatch response as uncertain", async () => {
    vi.mocked(performSub2ApiProDailyCheckIn).mockImplementation(
      async (request) => {
        request.observer?.onDispatch()
        throw new TypeError("Failed to fetch")
      },
    )
    const mutationLifecycle = createAutoCheckinMutationLifecycle()

    await expect(
      sub2apiProProvider.checkIn(createAccount(), {
        ...executionContext(),
        statusProof: notCheckedStatus,
        mutationLifecycle,
      }),
    ).resolves.toMatchObject({
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      // A dispatched mutation whose response was lost cannot read its own status
      // back, which is the reason this provider reports for that state.
      reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    })
  })

  it("resets lifecycle evidence before classifying a recovered pre-dispatch failure", async () => {
    vi.mocked(performSub2ApiProDailyCheckIn).mockImplementation(
      async (request) => {
        request.observer?.onDispatch()
        request.observer?.onPreHandlerUnauthorized?.()
        throw new TypeError("Failed to fetch")
      },
    )

    const result = await executeSelectedCheckIn({
      account: createAccount(),
      globalAutomaticExecutionEnabled: true,
      context: executionContext(),
    })

    expect(result).toMatchObject({
      kind: "executed",
      result: {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: "network_error",
      },
    })
  })

  it("blocks a recovered mutation when account revalidation throws", async () => {
    const revalidateAccount = vi
      .fn()
      .mockResolvedValueOnce(createAccount())
      .mockRejectedValueOnce(new Error("storage unavailable"))
    vi.mocked(performSub2ApiProDailyCheckIn).mockImplementation(
      async (_request, options) => {
        await expect(options?.beforeRecoveredMutation?.()).resolves.toBe(false)
        return { kind: "recovery_precondition_failed" }
      },
    )

    await expect(
      executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
        revalidateAccount,
      }),
    ).resolves.toMatchObject({
      kind: "executed",
      result: {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: "account_unavailable",
      },
    })
  })

  it("classifies a confirmed pre-dispatch network failure as retryable failure", async () => {
    vi.mocked(performSub2ApiProDailyCheckIn).mockRejectedValue(
      new TypeError("Failed to fetch"),
    )
    const registration = autoCheckinMethodRegistry.resolveById(METHOD_ID)
    if (!registration?.provider.getStatus) throw new Error("Missing Adapter")
    vi.spyOn(registration.provider, "getStatus").mockResolvedValue(
      notCheckedStatus,
    )

    await expect(
      executeSelectedCheckIn({
        account: createAccount(),
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
      }),
    ).resolves.toMatchObject({
      kind: "executed",
      result: {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: "network_error",
      },
    })
  })
})
