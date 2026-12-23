import { ACCOUNT_USAGE_SCOPES } from "~/constants/accountUsage"
import { SITE_TYPES } from "~/constants/siteType"
import type {
  AccountData,
  ApiServiceAccountRequest,
} from "~/services/accounts/accountDataModel"
import {
  accountBalanceObservation,
  accountBalanceScope,
  accountReportingScope,
} from "~/services/accounts/balanceSnapshot"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { createUnsupportedTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import { balancePosition, observeAmount } from "~/services/amounts/balance"
import {
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
} from "~/services/amounts/financialConstants"
import { getSavedCookieHeader } from "~/services/apiTransport/cookieOperationSession"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types"

import { NOFXONE_ENDPOINTS, NOFXONE_POINTS_ASSET } from "./constants"
import { fetchNofxoneIdentity, NofxoneSignedOutError } from "./identity"
import { readNofxoneDashboard, withNofxoneSession } from "./transport"

const dashboardLabels = {
  Remaining: "Remaining points",
  Requests: "Requests today",
  Spent: "Points used today",
} as const

/** Extract a unique server-rendered card by its English label, ignoring the serialized translations. */
function cardValues(cards: string[], label: string) {
  const matches = cards.filter(
    (card) =>
      card.match(/data-slot="card-description"[^>]*>([^<]+)</)?.[1]?.trim() ===
      label,
  )
  if (matches.length !== 1) return []
  const content = matches[0]?.match(
    /data-slot="card-content"[^>]*>(.*?)<\/div>/s,
  )?.[1]
  return Array.from(
    content?.matchAll(/<p\b[^>]*>([^<]*)<\/p>/g) ?? [],
    (match) => match[1]!.trim(),
  )
}

/** Keep the console's dollar-prefixed points in their native unit. */
function points(value?: string) {
  return value
    ?.match(/^\$((?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?) points$/)?.[1]
    ?.replaceAll(",", "")
}

/** Accept only complete, safely representable counters. */
function count(value?: string) {
  if (!value || !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value)) return undefined
  const result = Number(value.replaceAll(",", ""))
  return Number.isSafeInteger(result) ? result : undefined
}

/** Only a saved refresh can borrow a browser session, verified again before the dashboard. */
export async function fetchNofxoneRefreshData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  try {
    return await fetchNofxoneAccountData(request)
  } catch (error) {
    if (
      !(error instanceof NofxoneSignedOutError) ||
      !request.allowAccountCredentialRecovery ||
      !request.accountId?.trim() ||
      !normalizeAccountIdentity(request.auth.userId) ||
      !getSavedCookieHeader(request)
    )
      throw error

    return fetchNofxoneAccountData({
      ...request,
      auth: { ...request.auth, cookie: undefined },
      cookieAuthSessionCookie: undefined,
    })
  }
}

/** Verify the session before collecting optional site-day metrics and available points. */
export async function fetchNofxoneAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  return withNofxoneSession(request, async (scoped) => {
    await fetchNofxoneIdentity(scoped)
    const html = await readNofxoneDashboard(scoped).catch((error) => {
      if (scoped.abortSignal?.aborted) throw error
      return ""
    })
    const cards = html.split('<div data-slot="card"').slice(1)
    const available = points(cardValues(cards, dashboardLabels.Remaining)[0])
    const observedAt = Date.now()
    const scope = accountBalanceScope(scoped)
    const asset = NOFXONE_POINTS_ASSET
    const source = {
      adapter: SITE_TYPES.NOFXONE,
      operation: NOFXONE_ENDPOINTS.Dashboard,
      contractVersion: "1",
      kind: EVIDENCE_KINDS.Reported,
    } as const
    const todayStatsAvailability = createUnsupportedTodayStatsAvailability()
    const data: AccountData = {
      // A missing amount still belongs to the same points wallet on retry.
      ...accountBalanceObservation(
        scope,
        [
          balancePosition({
            id: "points",
            scope,
            asset,
            value: available,
            observedAt,
            source: { ...source, inputs: [dashboardLabels.Remaining] },
          }),
        ],
        observedAt,
        FINANCIAL_ENUMERATION.Complete,
      ),
      today_quota_consumption: 0,
      today_prompt_tokens: 0,
      today_completion_tokens: 0,
      today_requests_count: 0,
      today_income: 0,
      todayStatsAvailability,
      checkIn: scoped.checkIn,
    }
    if (scoped.includeTodayCashflow === false) return data
    const [requests, tokens] = cardValues(cards, dashboardLabels.Requests)
    const totalRequests = count(requests)
    const totalTokens = count(tokens?.match(/^(.+) tokens$/)?.[1])
    const spent = points(cardValues(cards, dashboardLabels.Spent)[0])
    // The site does not specify its day boundary or the input/output split.
    if (
      totalRequests !== undefined ||
      totalTokens !== undefined ||
      spent !== undefined
    ) {
      data.usage = {
        scope: ACCOUNT_USAGE_SCOPES.SiteToday,
        observedAt,
        totalRequests,
        totalTokens,
        ...(spent === undefined
          ? {}
          : {
              cost: {
                asset,
                scope: accountReportingScope(scoped),
                amount: observeAmount(
                  spent,
                  { ...source, inputs: [dashboardLabels.Spent] },
                  observedAt,
                ),
              },
            }),
      }
      for (const metric of ["consumption", "requests", "tokens"] as const) {
        todayStatsAvailability[metric] = {
          status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
          reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
        }
      }
    }
    return data
  })
}
