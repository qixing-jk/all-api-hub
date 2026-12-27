import type {
  AccountData,
  ApiServiceAccountRequest,
} from "~/services/accounts/accountDataModel"
import {
  accountBalanceObservation,
  accountBalanceScope,
} from "~/services/accounts/balanceSnapshot"
import { createUnsupportedTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import {
  GPTGOD_CREDIT_ASSET,
  GPTGOD_WEB_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import { balancePosition } from "~/services/amounts/balance"
import {
  ASSET_KINDS,
  BALANCE_ROLES,
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
  WALLET_BALANCE_COLLECTION_KEY,
} from "~/services/amounts/financialConstants"
import type { UserInfo } from "~/services/apiAdapters/contracts/accountBootstrap"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import {
  GPTGOD_ENDPOINTS,
  GPTGOD_GATEWAY_ACCOUNT_PATH,
  GPTGOD_REGISTER_PATH,
} from "./constants"
import { parseGptGodIdentity } from "./identity"
import {
  GptGodSignedOutError,
  invalidGptGodResponse,
  readGptGod,
} from "./transport"

export type GptGodUserFacts = {
  identity: { id: string; username: string; access_token: null }
  /** Account credits; the site prices every model in this asset. */
  credits: number
  /** Authoritative today's check-in flag. */
  checkedInToday: boolean
  /** Credits the console says today's check-in grants, when it publishes one. */
  checkInCredits: number | null
  inviteCode: string
}

const requireNonNegative = (value: unknown, endpoint: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw invalidGptGodResponse(endpoint)
  return value
}

/**
 * Reads the authenticated account facts once per captured-Cookie operation.
 *
 * An unauthenticated `GET /api/user/info?lite=1` still answers HTTP 200 with a
 * public subset (`activity_config`, `feature`, `models`, `settings`,
 * `suggest_models`), so identity — never the envelope — decides whether the
 * caller is signed in.
 */
export async function fetchGptGodUserFacts(
  request: ApiServiceRequest,
): Promise<GptGodUserFacts> {
  const endpoint = `${GPTGOD_ENDPOINTS.Info}?lite=1`
  const data = await readGptGod(request, endpoint)
  const identity = parseGptGodIdentity({ code: 0, data })
  if (!identity) {
    // The console deliberately serves public configuration to logged-out users.
    // An incomplete authenticated record remains a protocol error.
    if (
      isRecord(data) &&
      !("uid" in data) &&
      !("email" in data) &&
      isRecord(data.feature) &&
      isRecord(data.settings)
    )
      throw new GptGodSignedOutError(
        "GPT-GOD console session expired",
        401,
        endpoint,
        API_ERROR_CODES.HTTP_401,
      )
    throw invalidGptGodResponse(endpoint)
  }
  if (
    request.auth.userId !== undefined &&
    String(request.auth.userId).trim() &&
    String(request.auth.userId) !== identity.id
  )
    throw new ApiError(
      "GPT-GOD account identity mismatch",
      undefined,
      GPTGOD_ENDPOINTS.Info,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )
  if (!isRecord(data) || typeof data.checkin !== "boolean")
    throw invalidGptGodResponse(endpoint)

  const credits = requireNonNegative(data.tokens, endpoint)
  const creditsTable = isRecord(data.checkin_credits)
    ? data.checkin_credits
    : {}
  const webCredits = creditsTable.web
  const checkInCredits =
    typeof webCredits === "number" &&
    Number.isFinite(webCredits) &&
    webCredits > 0
      ? webCredits
      : null

  return {
    identity,
    credits,
    checkedInToday: data.checkin,
    checkInCredits,
    inviteCode:
      typeof data.invite_code === "string" ? data.invite_code.trim() : "",
  }
}

/** Validate the live console identity before returning any saved-account facts. */
export async function fetchUserInfo(
  request: ApiServiceRequest,
): Promise<UserInfo> {
  const facts = await fetchGptGodUserFacts(request)
  return facts.identity
}

/**
 * Credits are the site's only balance and have no fixed cash rate: the recharge
 * ladder adds bonus tiers (10 CNY buys 100,000–200,000 credits), so the balance
 * stays a provider-scoped native asset and never enters monetary totals.
 */
export async function fetchAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  return buildGptGodAccountData(request, await fetchGptGodUserFacts(request))
}

/** Projects the same native balance for console and gateway observations. */
export function buildGptGodAccountData(
  request: ApiServiceAccountRequest,
  facts: { credits: number },
  source:
    | typeof GPTGOD_ENDPOINTS.Info
    | typeof GPTGOD_GATEWAY_ACCOUNT_PATH = GPTGOD_ENDPOINTS.Info,
): AccountData {
  const scope = accountBalanceScope(request)
  const observedAt = Date.now()
  return {
    ...accountBalanceObservation(
      scope,
      [
        balancePosition({
          id: "credits",
          collectionKey: WALLET_BALANCE_COLLECTION_KEY,
          scope,
          observedAt,
          asset: { kind: ASSET_KINDS.Quota, ...GPTGOD_CREDIT_ASSET },
          value: facts.credits,
          role: BALANCE_ROLES.Available,
          source: {
            adapter: "gptgod",
            // Both credentials observe the same wallet. Keep the collection identity stable.
            operation: `${GPTGOD_ENDPOINTS.Info}:tokens`,
            ...(source === GPTGOD_GATEWAY_ACCOUNT_PATH
              ? { inputs: [`${source}:tokens`] }
              : {}),
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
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
    // The console reports statistics for a period the user picks; it has no
    // verified "today" window for the extension's own day.
    todayStatsAvailability: createUnsupportedTodayStatsAvailability(),
    checkIn: request.checkIn,
  }
}

/** Builds the invite URL from the account's own code; nothing else is verifiable. */
export async function fetchInviteLink(
  request: ApiServiceRequest,
): Promise<string> {
  return buildGptGodInviteLink((await fetchGptGodUserFacts(request)).inviteCode)
}

/** Uses the same canonical console invitation URL for either credential. */
export function buildGptGodInviteLink(inviteCode: string) {
  if (!inviteCode)
    throw new ApiError(
      "GPT-GOD invite code unavailable",
      undefined,
      GPTGOD_ENDPOINTS.Info,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  return `${GPTGOD_WEB_ORIGIN}${GPTGOD_REGISTER_PATH}/${encodeURIComponent(inviteCode)}`
}
