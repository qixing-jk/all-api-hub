import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import {
  resolveAccountCredentialIdentity,
  type AccountCredentialIdentity,
} from "~/services/accounts/keys/accountCredentialIdentity"
import { createAccountKeyResourceCreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import {
  TRUSTED_ROUTER_API_BASE_URL,
  TRUSTED_ROUTER_DISPLAY_NAME,
} from "~/services/accountSiteDefinitions/identifiers"
import { toProtocolRoot } from "~/services/aiApi/protocolAddress"
import {
  ASSET_KINDS,
  BUDGET_ENFORCEMENT,
  BUDGET_LIMIT_STATES,
  BUDGET_PERIODS,
  BUDGET_WINDOW_KINDS,
} from "~/services/amounts/financialConstants"
import {
  keyBudgetFact,
  keyProtocolAmount,
  keyRestrictionScope,
} from "~/services/apiAdapters/accountKeyResources/budgetFacts"
import type {
  AccountKeyFactContext,
  AccountKeyResourceProviderFacts,
} from "~/services/apiAdapters/accountKeyResources/definition"
import { keyExpiryDisplayFact } from "~/services/apiAdapters/accountKeyResources/displayFacts"
import { defineAccountKeyResourceCapability } from "~/services/apiAdapters/accountKeyResources/factory"
import { mapAccountKeyResourceFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import {
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_DISPLAY_FACT_KINDS,
  ACCOUNT_KEY_PERMISSION_ROLES,
  ACCOUNT_KEY_RESOURCE_STATUSES,
  ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies,
  type AccountKeyResourceOpenInput,
  type AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import {
  NATIVE_RESOURCE_MUTATION_CERTAINTIES,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/resourceNative"
import {
  createTrustedRouterKey,
  deleteTrustedRouterKey,
  fetchTrustedRouterCurrentKeyHash,
  fetchTrustedRouterKey,
  fetchTrustedRouterKeys,
  updateTrustedRouterKey,
  type TrustedRouterKey,
} from "~/services/apiService/trustedrouter"
import {
  TRUSTED_ROUTER_INFERENCE_SCOPE,
  TRUSTED_ROUTER_MICRODOLLARS_PER_USD,
} from "~/services/apiService/trustedrouter/constants"
import { ApiError } from "~/services/apiTransport/errors"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { normalizeToMs } from "~/utils/core/formatters"

import {
  createTrustedRouterKeyEditor,
  editTrustedRouterKeyEditor,
} from "./keyEditor"
import { TRUSTED_ROUTER_KEY_FIELDS } from "./keyResourceFields"

type TrustedRouterKeyRow = {
  key: TrustedRouterKey
  accountCredentialIdentity: AccountCredentialIdentity
}

const toRow = (
  key: TrustedRouterKey,
  currentKeyHash: string | null,
): TrustedRouterKeyRow => ({
  key,
  accountCredentialIdentity: resolveAccountCredentialIdentity({
    resourceIdentity: {
      resourceId: key.hash,
      credentialResourceId: currentKeyHash,
    },
  }),
})

const createdSecret = (
  account: AccountKeyResourceOpenInput["account"],
  scopeKey: string,
  key: TrustedRouterKey,
  secret: string,
) =>
  createAccountKeyResourceCreatedRuntimeSecret({
    ref: {
      accountId: account.id,
      siteType: SITE_TYPES.TRUSTED_ROUTER,
      scopeKey,
      resourceId: key.hash,
    },
    displayName: key.name,
    secret,
    credential: {
      accountName: account.name ?? TRUSTED_ROUTER_DISPLAY_NAME,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: toProtocolRoot(
        API_TYPES.OPENAI_COMPATIBLE,
        TRUSTED_ROUTER_API_BASE_URL,
      )!,
      tagIds: [],
    },
  })

/** Null and undefined amounts stay unreported instead of reading as zero. */
const usd = (microdollars: number | null | undefined) =>
  microdollars == null
    ? undefined
    : keyProtocolAmount(microdollars, TRUSTED_ROUTER_MICRODOLLARS_PER_USD)

const WINDOWS = [
  [TRUSTED_ROUTER_KEY_FIELDS.LimitDaily, "daily", BUDGET_PERIODS.Day],
  [TRUSTED_ROUTER_KEY_FIELDS.LimitWeekly, "weekly", BUDGET_PERIODS.Week],
  [TRUSTED_ROUTER_KEY_FIELDS.LimitMonthly, "monthly", BUDGET_PERIODS.Month],
] as const

/** The lifetime limit is always shown; window limits only when they are set. */
const budgetFacts = (
  key: TrustedRouterKey,
  ref: AccountKeyResourceRef,
  context: AccountKeyFactContext,
) => {
  const shared = {
    scope: keyRestrictionScope({ models: null, groups: null }),
    asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
    enforcement: key.budget_alert_only
      ? BUDGET_ENFORCEMENT.Advisory
      : BUDGET_ENFORCEMENT.Hard,
    includesByok: key.include_byok_in_limit,
  }
  return [
    keyBudgetFact(ref, context, {
      ...shared,
      fieldId: TRUSTED_ROUTER_KEY_FIELDS.Limit,
      operation: "keys/limit",
      limitState:
        key.limit_microdollars == null
          ? BUDGET_LIMIT_STATES.Unlimited
          : BUDGET_LIMIT_STATES.Finite,
      limit: usd(key.limit_microdollars),
      remaining: usd(key.limit_remaining_microdollars),
      used: usd(key.usage_microdollars),
      byokUsed: usd(key.byok_usage_microdollars),
      usedIncludesByok: false,
      reserved: usd(key.reserved_microdollars),
      window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
    }),
    ...WINDOWS.flatMap(([fieldId, window, period]) => {
      const limit = key[`limit_${window}_microdollars`]
      if (limit == null) return []
      const remaining = key[`limit_${window}_remaining_microdollars`]
      const resetsAt = Date.parse(key[`limit_${window}_resets_at`] ?? "")
      return [
        keyBudgetFact(ref, context, {
          ...shared,
          fieldId,
          operation: `keys/limit-${window}`,
          limitState: BUDGET_LIMIT_STATES.Finite,
          limit: usd(limit),
          remaining: usd(remaining),
          // Without live window data the API repeats lifetime usage here and
          // leaves the remaining amount empty.
          used:
            remaining == null
              ? undefined
              : usd(key[`usage_${window}_microdollars`]),
          usedIncludesByok: key.include_byok_in_limit,
          window: {
            kind: BUDGET_WINDOW_KINDS.Periodic,
            period,
            timeZone: "UTC",
            ...(Number.isFinite(resetsAt) ? { resetsAt } : {}),
          },
        }),
      ]
    }),
  ]
}

const readStatus = (key: TrustedRouterKey) => {
  if (key.disabled) return ACCOUNT_KEY_RESOURCE_STATUSES.Disabled
  const expiresAt = key.expires_at ? normalizeToMs(key.expires_at) : null
  return expiresAt !== null && expiresAt <= Date.now()
    ? ACCOUNT_KEY_RESOURCE_STATUSES.Expired
    : ACCOUNT_KEY_RESOURCE_STATUSES.Enabled
}

const facts = (
  { key, accountCredentialIdentity }: TrustedRouterKeyRow,
  ref: AccountKeyResourceRef,
  context: AccountKeyFactContext,
): AccountKeyResourceProviderFacts => ({
  ref,
  displayName: key.name,
  maskedLabel: key.label,
  status: readStatus(key),
  accountCredentialIdentity,
  detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
  displayFacts: [
    {
      fieldId: TRUSTED_ROUTER_KEY_FIELDS.Management,
      kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Permission,
      role: ACCOUNT_KEY_PERMISSION_ROLES.Manage,
      granted: key.management,
    },
    ...budgetFacts(key, ref, context),
    keyExpiryDisplayFact(
      TRUSTED_ROUTER_KEY_FIELDS.ExpiresAt,
      key.expires_at ?? "",
    ),
  ],
  runtimeSecret: undefined,
  runtimeKey: {
    // Exporting a management key would let a chat client manage every key in
    // the workspace.
    inference:
      !key.management &&
      (key.scopes.length === 0 ||
        key.scopes.includes(TRUSTED_ROUTER_INFERENCE_SCOPE)),
    modelAccess: {
      groups: null,
      allowedModelIds: null,
      suggestedModelIds: [],
    },
    createdAt: normalizeToMs(key.created_at) ?? undefined,
  },
  fields: [],
  searchValues: [key.hash, key.name, key.label],
  actions: { canUpdate: true, canDelete: true, canRotate: false },
})

/** A 4xx means the write was refused; anything else may have been applied. */
const classifyMutationFailure = (error: unknown) => {
  const status = error instanceof ApiError ? error.statusCode : undefined
  return status !== undefined && status >= 400 && status < 500 && status !== 408
    ? NATIVE_RESOURCE_MUTATION_CERTAINTIES.NotApplied
    : NATIVE_RESOURCE_MUTATION_CERTAINTIES.PossiblyApplied
}

const requestWith = (
  request: AccountKeyResourceOpenInput["request"],
  options?: ResourceOperationOptions,
) => (options?.signal ? { ...request, abortSignal: options.signal } : request)

export const trustedRouterAccountKeyResources =
  defineAccountKeyResourceCapability({
    siteType: SITE_TYPES.TRUSTED_ROUTER,
    statusActions: {
      enable: {
        available: (row: TrustedRouterKeyRow) => row.key.disabled,
        buildCommand: () => ({ disabled: false }),
      },
      disable: {
        available: (row: TrustedRouterKeyRow) => !row.key.disabled,
        buildCommand: () => ({ disabled: true }),
      },
    },
    requiresFreshUpdateDetail: () => false,
    inventorySecretAvailability:
      INVENTORY_SECRET_AVAILABILITIES.CreateResponseOnly,
    defaultCreation: creationPolicies.EditorDefaults,
    openConfig: async (input) => ({
      account: input.account,
      request: input.request,
      // Single-key responses do not say which key the account signs in with, and
      // an edit runs in a session of its own that never lists the keys.
      currentKey: { hash: null as string | null },
    }),
    // A management key only reaches its own workspace.
    listScopes: async () => [
      {
        scopeKey: "default",
        routeKey: "default",
        displayName: TRUSTED_ROUTER_DISPLAY_NAME,
        isDefault: true,
      },
    ],
    defaultScopeKey: () => "default",
    encodeLocator: (hash: string) => hash,
    decodeLocator: (hash: string) => hash,
    locatorFromListItem: (row: TrustedRouterKeyRow) => row.key.hash,
    locatorFromDetail: (row: TrustedRouterKeyRow) => row.key.hash,
    list: async (config, _scope, _query, options) => {
      const request = requestWith(config.request, options)
      const [keys, currentKeyHash] = await Promise.all([
        fetchTrustedRouterKeys(request),
        // The inventory is still useful without the "this account's key" mark.
        fetchTrustedRouterCurrentKeyHash(request).catch(() => null),
      ])
      config.currentKey.hash = currentKeyHash
      return {
        items: keys.map((key) => toRow(key, currentKeyHash)),
        total: keys.length,
      }
    },
    get: async (config, _scope, hash, options) => {
      const request = requestWith(config.request, options)
      const [key, currentKeyHash] = await Promise.all([
        fetchTrustedRouterKey(request, hash),
        config.currentKey.hash ??
          // Editing must keep working without the "this account's key" mark.
          fetchTrustedRouterCurrentKeyHash(request).catch(() => null),
      ])
      config.currentKey.hash = currentKeyHash
      return toRow(key, currentKeyHash)
    },
    toListFacts: facts,
    toDetailFacts: facts,
    createEditor: async (_config, _scope, _options, _inventory, intent) =>
      createTrustedRouterKeyEditor(intent?.nameHint),
    editEditor: (_config, _scope, detail: TrustedRouterKeyRow) =>
      editTrustedRouterKeyEditor(detail.key),
    create: async (config, scope, command, options) => {
      try {
        const { key, secret } = await createTrustedRouterKey(
          requestWith(config.request, options),
          command,
        )
        return {
          certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
          value: {
            detail: toRow(key, config.currentKey.hash),
            createdSecret: createdSecret(
              config.account,
              scope.scopeKey,
              key,
              secret,
            ),
          },
        }
      } catch (error) {
        return { certainty: classifyMutationFailure(error), failure: error }
      }
    },
    update: async (config, _scope, state, command, options) => {
      if (Object.keys(command).length === 0) {
        return {
          certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
          value: state.current,
        }
      }
      try {
        const request = requestWith(config.request, options)
        const updated = await updateTrustedRouterKey(
          request,
          state.current.key.hash,
          command,
        )
        return {
          certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
          // The update response can carry older usage than the detail route. The
          // change is already saved, so a failed read must not report otherwise.
          value: toRow(
            await fetchTrustedRouterKey(request, updated.hash).catch(
              () => updated,
            ),
            config.currentKey.hash,
          ),
        }
      } catch (error) {
        return { certainty: classifyMutationFailure(error), failure: error }
      }
    },
    delete: async (config, _scope, hash, options) => {
      try {
        await deleteTrustedRouterKey(requestWith(config.request, options), hash)
        return {
          certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
          value: undefined,
        }
      } catch (error) {
        return { certainty: classifyMutationFailure(error), failure: error }
      }
    },
    mapFailure: mapAccountKeyResourceFailure,
  })
