import type { ComponentProps } from "react"
import { vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import type AccountForm from "~/features/AccountManagement/components/AccountDialog/form/AccountForm"
import { getAccountDialogSitePolicy } from "~/features/AccountManagement/components/AccountDialog/form/sitePolicy"
import { createEmptyAccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/models"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { AuthTypeEnum } from "~/types"
import type { CheckInConfig } from "~/types"

export const createCheckIn = (input?: {
  siteType?: Parameters<typeof createCompatibilityCheckInConfig>[0]["siteType"]
  supported?: boolean
  automaticExecutionEnabled?: boolean
  customCheckIn?: CheckInConfig["customCheckIn"]
}): CheckInConfig =>
  createCompatibilityCheckInConfig({
    siteType: input?.siteType ?? SITE_TYPES.UNKNOWN,
    supported: input?.supported ?? false,
    automaticExecutionEnabled: input?.automaticExecutionEnabled ?? true,
    customCheckIn: input?.customCheckIn,
  })

/** A selected PM-API method whose deployment enforces its own checkin captcha. */
export const createVerificationGatedCheckIn = (input?: {
  automaticExecutionEnabled?: boolean
}): CheckInConfig => {
  const checkIn = createEmptyAccountDialogDraft(SITE_TYPES.PMAPI).checkIn
  checkIn.automaticExecutionEnabled = input?.automaticExecutionEnabled ?? false
  checkIn.selection = {
    mode: "manual",
    methodId: AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn,
  }
  checkIn.methodKnowledge.methods[AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn] = {
    detection: {
      outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
      evidence: {
        source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
        observedAt: 1,
      },
    },
    status: {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      requiresManualVerification: true,
      evidence: { source: "probe", observedAt: 1 },
    },
  }
  return checkIn
}

export const createProps = (): ComponentProps<typeof AccountForm> => ({
  draft: {
    ...createEmptyAccountDialogDraft(),
    authType: AuthTypeEnum.AccessToken,
    siteName: "Example Site",
    username: "alice",
    userId: "12",
    accessToken: "secret-token",
    exchangeRate: "7.2",
    manualBalanceUsd: "",
    notes: "existing note",
    tagIds: [],
    excludeFromTotalBalance: false,
    excludeFromTodayIncome: false,
    cookieAuthSessionCookie: "",
    sub2apiUseRefreshToken: false,
    sub2apiRefreshToken: "",
    sub2apiTokenExpiresAt: null,
    siteType: SITE_TYPES.UNKNOWN,
    checkIn: createCheckIn(),
  },
  sitePolicy: getAccountDialogSitePolicy(SITE_TYPES.UNKNOWN),
  isDetected: false,
  isManualBalanceUsdInvalid: false,
  showAccessToken: false,
  isImportingCookies: false,
  showCookiePermissionWarning: false,
  isImportingSub2apiSession: false,
  onSiteNameChange: vi.fn(),
  onUsernameChange: vi.fn(),
  onUserIdChange: vi.fn(),
  onAccessTokenChange: vi.fn(),
  onAimlApiKeyChange: vi.fn(),
  onExchangeRateChange: vi.fn(),
  onManualBalanceUsdChange: vi.fn(),
  onShowAccessTokenChange: vi.fn(),
  onNotesChange: vi.fn(),
  onSelectedTagIdsChange: vi.fn(),
  onExcludeFromTotalBalanceChange: vi.fn(),
  onExcludeFromTodayIncomeChange: vi.fn(),
  onCookieAuthSessionCookieChange: vi.fn(),
  onImportCookieAuthSessionCookie: vi.fn(),
  onOpenCookiePermissionSettings: vi.fn(),
  onRequestCookieAuthPermissions: vi.fn(),
  onSub2apiUseRefreshTokenChange: vi.fn(),
  onSub2apiRefreshTokenChange: vi.fn(),
  onImportSub2apiSession: vi.fn(),
  tags: [],
  tagCountsById: {},
  createTag: vi.fn(),
  renameTag: vi.fn(),
  deleteTag: vi.fn(),
  onSiteTypeChange: vi.fn(),
  onAuthTypeChange: vi.fn(),
  onLoginChange: vi.fn(),
  onCheckInChange: vi.fn(),
  onCheckInSelectionChange: vi.fn(),
  onRedetectCheckInMethods: vi.fn(),
  isRedetectingCheckInMethods: false,
  checkInRedetectionFeedback: null,
})

export const withSitePolicy = (
  props: ComponentProps<typeof AccountForm>,
): ComponentProps<typeof AccountForm> => ({
  ...props,
  sitePolicy: getAccountDialogSitePolicy(
    props.draft.siteType ?? SITE_TYPES.UNKNOWN,
    props.siteUrl,
  ),
})

export function createAgentRouterProps() {
  const props = createProps()
  props.siteUrl = "https://agentrouter.org"
  props.draft.siteType = SITE_TYPES.NEW_API
  props.draft.authType = AuthTypeEnum.AccessToken
  props.draft.accessToken = "existing-access-token"
  props.draft.checkIn = {
    automaticExecutionEnabled: true,
    selection: {
      mode: "automatic",
      methodId: AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
    },
    methodKnowledge: {
      methods: {
        [AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn]: {
          detection: {
            outcome: "matched",
            evidence: { source: "probe", observedAt: 123 },
          },
        },
      },
    },
  }
  return props
}
