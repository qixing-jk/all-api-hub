import type {
  AccountData,
  ApiServiceAccountRequest,
  RefreshAccountResult,
} from "~/services/accounts/accountDataModel"
import {
  accountBalanceObservation,
  accountBalanceScope,
} from "~/services/accounts/balanceSnapshot"
import { createUnsupportedTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import { readAccountRefreshResult } from "~/services/accounts/refresh/accountRefreshResult"
import { observeAmount } from "~/services/amounts/balance"
import { parseDecimal } from "~/services/amounts/decimal"
import {
  ASSET_KINDS,
  BALANCE_CASH_CLASSIFICATIONS,
  BALANCE_FUNDING,
  BALANCE_NATURES,
  BALANCE_ROLES,
  BALANCE_VALIDITY_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
} from "~/services/amounts/financialConstants"
import { getSavedCookieHeader } from "~/services/apiTransport/cookieOperationSession"
import { isAuthenticationRequiredError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { EMRANK_ENDPOINTS, EMRANK_TOKEN_ASSET } from "./constants"
import { fetchEmRankIdentity, InvalidEmRankIdentityError } from "./identity"
import {
  EMRANK_ACCOUNT_REFRESH,
  emRankStatusRequest,
  readEmRank,
  withEmRankSession,
} from "./transport"

/** Malformed identities share the public 401 but do not establish expiry. */
function canRetryWithBrowserSession(
  request: ApiServiceAccountRequest,
  error: unknown,
): boolean {
  return (
    isAuthenticationRequiredError(error) &&
    !(error instanceof InvalidEmRankIdentityError) &&
    Boolean(request.allowAccountCredentialRecovery) &&
    Boolean(request.accountId) &&
    Boolean(request.auth.userId) &&
    Boolean(getSavedCookieHeader(request))
  )
}

/** Only saved account refresh may retry a rejected Cookie with a browser snapshot. */
export async function refreshAccount(
  request: ApiServiceAccountRequest,
): Promise<RefreshAccountResult> {
  let checkInRequest: ApiServiceRequest | undefined
  const result = await readAccountRefreshResult(async () => {
    try {
      return await withEmRankSession(
        request,
        readAccountDataInSession,
        EMRANK_ACCOUNT_REFRESH,
      )
    } catch (error) {
      if (!canRetryWithBrowserSession(request, error)) throw error

      return withEmRankSession(
        {
          ...request,
          auth: { ...request.auth, cookie: undefined },
          cookieAuthSessionCookie: undefined,
        },
        async (scoped) => {
          const data = await readAccountDataInSession(scoped)
          checkInRequest = emRankStatusRequest(scoped)
          return data
        },
        EMRANK_ACCOUNT_REFRESH,
      )
    }
  })
  return result.success && checkInRequest
    ? { ...result, checkInRequest }
    : result
}

/** Preserves signed atomic Token balances without inventing a cash conversion. */
export async function fetchAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  return withEmRankSession(request, readAccountDataInSession)
}

/** Both the initial read and any retry must verify identity before quota. */
async function readAccountDataInSession(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  await fetchEmRankIdentity(request)
  const endpoint = EMRANK_ENDPOINTS.Account
  const body = await readEmRank(request, endpoint)
  const parsed = parseDecimal(body.quota)
  const tokens =
    parsed !== undefined && /^-?\d+$/.test(parsed) ? parsed : undefined
  const scope = accountBalanceScope(request)
  const capturedAt = Date.now()
  return {
    ...accountBalanceObservation(
      scope,
      [
        {
          id: "balance",
          collectionKey: "account",
          scope,
          role: BALANCE_ROLES.Available,
          nature: BALANCE_NATURES.Prepaid,
          funding: BALANCE_FUNDING.Unknown,
          cashClassification: BALANCE_CASH_CLASSIFICATIONS.NotCash,
          asset: { kind: ASSET_KINDS.Quota, ...EMRANK_TOKEN_ASSET },
          amount: observeAmount(
            tokens,
            {
              adapter: "emrank",
              contractVersion: "1",
              operation: endpoint,
              kind: EVIDENCE_KINDS.Reported,
              inputs: ["quota"],
            },
            capturedAt,
          ),
          validity: { kind: BALANCE_VALIDITY_KINDS.Unknown },
        },
      ],
      capturedAt,
      FINANCIAL_ENUMERATION.Complete,
    ),
    today_quota_consumption: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_requests_count: 0,
    today_income: 0,
    // The console has no verified "today" window contract for the
    // extension's own day; a rolling counter must not be relabelled.
    todayStatsAvailability: createUnsupportedTodayStatsAvailability(),
    checkIn: request.checkIn,
  }
}
