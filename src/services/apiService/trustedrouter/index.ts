import { z } from "zod"

import { CURRENCIES } from "~/constants/money"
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
  SITE_TYPES,
  TRUSTED_ROUTER_MANAGEMENT_API_BASE_URL,
} from "~/services/accountSiteDefinitions/identifiers"
import { balancePosition } from "~/services/amounts/balance"
import {
  divideDecimalByInteger,
  parseDecimal,
} from "~/services/amounts/decimal"
import {
  ASSET_KINDS,
  BALANCE_NATURES,
  BALANCE_ROLES,
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
  WALLET_BALANCE_COLLECTION_KEY,
} from "~/services/amounts/financialConstants"
import {
  TRUSTED_ROUTER_ENDPOINTS,
  TRUSTED_ROUTER_MICRODOLLARS_PER_USD,
  TRUSTED_ROUTER_RESPONSE_ERRORS,
} from "~/services/apiService/trustedrouter/constants"
import { fetchTrustedRouterManagement } from "~/services/apiService/trustedrouter/transport"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

export * from "./keyManagement"

const workspaceListSchema = z
  .array(z.object({ id: z.string().trim().min(1), name: z.string() }))
  .length(1)

const creditsSchema = z.object({
  total_credits_microdollars: z.number().int(),
  total_usage_microdollars: z.number().int(),
  reserved_microdollars: z.number().int(),
  available_microdollars: z.number().int(),
})

/**
 * Resolves the workspace that owns the balance and the keys.
 *
 * A management key sees exactly its own workspace here. Keys without
 * management permission are refused with 403, so this read also proves the
 * credential can manage the account.
 */
export async function fetchTrustedRouterWorkspace(
  request: ApiServiceRequest,
): Promise<{ id: string; name: string }> {
  const body = await fetchTrustedRouterManagement(
    request,
    TRUSTED_ROUTER_ENDPOINTS.workspaces,
  )
  const parsed = workspaceListSchema.safeParse(body.data)
  const workspace = parsed.data?.[0]
  if (!workspace) throw new Error(TRUSTED_ROUTER_RESPONSE_ERRORS.Workspace)
  return { id: workspace.id, name: workspace.name.trim() || workspace.id }
}

const toUsd = (microdollars: number) =>
  divideDecimalByInteger(
    parseDecimal(microdollars)!,
    TRUSTED_ROUTER_MICRODOLLARS_PER_USD,
  )

/** Reads the workspace's prepaid credits as canonical account data. */
export async function fetchAccountData(
  request: ApiServiceAccountRequest,
): Promise<AccountData> {
  const body = await fetchTrustedRouterManagement(
    request,
    TRUSTED_ROUTER_ENDPOINTS.credits,
  )
  const credits = creditsSchema.safeParse(body.data)
  if (!credits.success) throw new Error(TRUSTED_ROUTER_RESPONSE_ERRORS.Credits)

  const {
    total_credits_microdollars: purchased,
    total_usage_microdollars: used,
    reserved_microdollars: reserved,
    available_microdollars: available,
  } = credits.data
  const workspaceId =
    typeof request.auth.userId === "string" ? request.auth.userId.trim() : ""
  const scope = accountBalanceScope(request, {
    authority: new URL(TRUSTED_ROUTER_MANAGEMENT_API_BASE_URL).origin,
    ...(workspaceId ? { workspaceId } : {}),
  })
  const observedAt = Date.now()
  return {
    ...accountBalanceObservation(
      scope,
      (
        [
          ["available", BALANCE_ROLES.Available, available, ["available"]],
          [
            "ledger",
            BALANCE_ROLES.Ledger,
            purchased - used,
            ["total_credits", "total_usage"],
          ],
          ["reserved", BALANCE_ROLES.Reserved, reserved, ["reserved"]],
        ] as const
      ).map(([id, role, microdollars, inputs]) =>
        balancePosition({
          id,
          role,
          collectionKey: WALLET_BALANCE_COLLECTION_KEY,
          scope,
          asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          nature: BALANCE_NATURES.Prepaid,
          value: toUsd(microdollars),
          observedAt,
          source: {
            adapter: SITE_TYPES.TRUSTED_ROUTER,
            operation: TRUSTED_ROUTER_ENDPOINTS.credits,
            contractVersion: "credits-microdollars/v1",
            kind:
              inputs.length === 1
                ? EVIDENCE_KINDS.Reported
                : EVIDENCE_KINDS.Derived,
            inputs: inputs.map((input) => `${input}_microdollars`),
          },
        }),
      ),
      observedAt,
      FINANCIAL_ENUMERATION.Complete,
    ),
    today_quota_consumption: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_requests_count: 0,
    today_income: 0,
    todayStatsAvailability: createUnsupportedTodayStatsAvailability(),
    checkIn: request.checkIn,
  }
}
