import { SITE_TYPES } from "~/constants/siteType"
import { NOFXONE_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import {
  BUDGET_LIMIT_STATES,
  BUDGET_PERIODS,
  BUDGET_WINDOW_KINDS,
} from "~/services/amounts/financialConstants"
import {
  keyBudgetFact,
  keyProtocolAmount,
} from "~/services/apiAdapters/accountKeyResources/budgetFacts"
import type {
  AccountKeyFactContext,
  AccountKeyResourceProviderFacts,
} from "~/services/apiAdapters/accountKeyResources/definition"
import { defineAccountKeyResourceCapability } from "~/services/apiAdapters/accountKeyResources/factory"
import { mapAccountKeyResourceFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import { rejectUnsupportedMutation } from "~/services/apiAdapters/accountKeyResources/operationErrors"
import {
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_DISPLAY_FACT_KINDS,
  ACCOUNT_KEY_EXPIRY_STATES,
  ACCOUNT_KEY_GROUP_EMPTY_VALUES,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
  ACCOUNT_KEY_RESOURCE_STATUSES,
  ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS,
  AccountKeyResourceError,
  type AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import {
  fetchNofxoneApiKeys,
  NOFXONE_ENDPOINTS,
  NOFXONE_POINTS_ASSET,
  type NofxoneApiKey,
} from "~/services/apiService/nofxone"
import {
  NOFXONE_KEY_FIELDS as fields,
  NOFXONE_KEY_STATUSES,
} from "~/services/apiService/nofxone/constants"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { maskSecretForDisplay } from "~/utils/core/formatters"

const ACCOUNT_SCOPE_KEY = "account"
const accountScope = {
  scopeKey: ACCOUNT_SCOPE_KEY,
  routeKey: ACCOUNT_SCOPE_KEY,
  displayName: NOFXONE_DISPLAY_NAME,
  isDefault: true,
}

const unsupported = () =>
  new AccountKeyResourceError({
    code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
  })

const readKeys = async (
  request: ApiServiceRequest,
  options?: { signal?: AbortSignal },
) =>
  fetchNofxoneApiKeys({
    ...request,
    ...(options?.signal ? { abortSignal: options.signal } : {}),
  })

const facts = (
  key: NofxoneApiKey,
  ref: AccountKeyResourceRef,
  context: AccountKeyFactContext,
): AccountKeyResourceProviderFacts => {
  const expiry = key.expiresAt === null ? null : Date.parse(key.expiresAt)
  const status =
    expiry !== null && Number.isFinite(expiry) && expiry <= context.observedAt
      ? ACCOUNT_KEY_RESOURCE_STATUSES.Expired
      : key.status === NOFXONE_KEY_STATUSES.Active
        ? ACCOUNT_KEY_RESOURCE_STATUSES.Enabled
        : key.status === NOFXONE_KEY_STATUSES.Inactive
          ? ACCOUNT_KEY_RESOURCE_STATUSES.Disabled
          : ACCOUNT_KEY_RESOURCE_STATUSES.Unknown

  return {
    ref,
    detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
    displayName: key.name,
    maskedLabel: maskSecretForDisplay(key.key),
    runtimeSecret: key.key,
    status,
    runtimeKey: {
      secretAvailable: hasUsableApiTokenKey(key.key),
      modelAccess: {
        groups: [key.group.name],
        allowedModelIds: null,
        suggestedModelIds: [],
      },
      createdAt: Date.parse(key.createdAt),
    },
    fields: [],
    displayFacts: [
      keyBudgetFact(ref, context, {
        fieldId: fields.Quota,
        operation: NOFXONE_ENDPOINTS.ApiKeys,
        asset: NOFXONE_POINTS_ASSET,
        limitState:
          key.quota > 0
            ? BUDGET_LIMIT_STATES.Finite
            : BUDGET_LIMIT_STATES.Unconfigured,
        ...(key.quota > 0 ? { limit: keyProtocolAmount(key.quota) } : {}),
        used: keyProtocolAmount(key.quotaUsed),
        window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
      }),
      // Native limits are measured in points. The console documents the
      // durations, but does not identify fixed or rolling reset boundaries.
      ...(
        [
          [fields.FiveHours, "fiveHours", BUDGET_PERIODS.FiveHours],
          [fields.Day, "oneDay", BUDGET_PERIODS.Day],
          [fields.Week, "sevenDays", BUDGET_PERIODS.Week],
        ] as const
      ).flatMap(([fieldId, field, period]) => {
        const limit = key.rateLimits[field]
        if (limit <= 0) return []
        return [
          keyBudgetFact(ref, context, {
            fieldId,
            operation: NOFXONE_ENDPOINTS.ApiKeys,
            asset: NOFXONE_POINTS_ASSET,
            limitState: BUDGET_LIMIT_STATES.Finite,
            limit: keyProtocolAmount(limit),
            used: keyProtocolAmount(key.usage[field]),
            window: { kind: BUDGET_WINDOW_KINDS.Unknown, period },
          }),
        ]
      }),
      {
        fieldId: "group",
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Group,
        value: key.group.name,
        emptyValue: ACCOUNT_KEY_GROUP_EMPTY_VALUES.AccountGroup,
      },
      {
        fieldId: fields.Expiry,
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Expiry,
        timestampMs:
          key.expiresAt === null
            ? ACCOUNT_KEY_EXPIRY_STATES.Never
            : Number.isFinite(expiry)
              ? expiry
              : null,
      },
    ],
    actions: { canUpdate: false, canDelete: false },
  }
}

const requireKey = (keys: readonly NofxoneApiKey[], id: string) => {
  const key = keys.find((candidate) => candidate.id === id)
  if (!key)
    throw new AccountKeyResourceError({
      code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.NotFound,
    })
  return key
}

export const nofxoneKeyResources = defineAccountKeyResourceCapability({
  siteType: SITE_TYPES.NOFXONE,
  operations: () => ({ create: false, update: false, delete: false }),
  requiresFreshUpdateDetail: () => false,
  inventorySecretAvailability: INVENTORY_SECRET_AVAILABILITIES.Recoverable,
  openConfig: async (input) => input,
  listScopes: async () => [accountScope],
  defaultScopeKey: () => accountScope.scopeKey,
  encodeLocator: (id: string) => id,
  decodeLocator: (id: string) => id,
  locatorFromListItem: (key: NofxoneApiKey) => key.id,
  locatorFromDetail: (key: NofxoneApiKey) => key.id,
  list: async (config, _scope, query, options) => {
    const inventory = await readKeys(config.request, options)
    const search = query?.search?.trim().toLocaleLowerCase()
    const matchingItems = search
      ? inventory.items.filter((key) =>
          `${key.name} ${key.group.name}`.toLocaleLowerCase().includes(search),
        )
      : inventory.items
    return {
      items:
        query?.limit === undefined
          ? matchingItems
          : matchingItems.slice(0, query.limit),
      total: matchingItems.length,
    }
  },
  get: async (config, _scope, id, options) =>
    requireKey((await readKeys(config.request, options)).items, id),
  toListFacts: facts,
  toDetailFacts: facts,
  runtimeKey: {
    async resolve(config, ref, options) {
      const key = requireKey(
        (await readKeys(config.request, options)).items,
        ref.resourceId,
      )
      // The console can still disclose a disabled key without enabling it.
      if (!hasUsableApiTokenKey(key.key))
        return {
          kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Unavailable,
          failure: {
            code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.Unavailable,
          },
        }
      return {
        kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Resolved,
        secret: key.key,
      }
    },
  },
  createEditor: async () => {
    throw unsupported()
  },
  editEditor: () => {
    throw unsupported()
  },
  create: rejectUnsupportedMutation,
  update: rejectUnsupportedMutation,
  delete: rejectUnsupportedMutation,
  mapFailure: mapAccountKeyResourceFailure,
})
