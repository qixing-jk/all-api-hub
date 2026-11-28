import {
  createAccountKeyResourceCreatedRuntimeSecret,
  createUnattributedAccountCreatedRuntimeSecret,
} from "~/services/accounts/keys/createdRuntimeSecret"
import { UNRESTRICTED_RUNTIME_KEY_MODEL_ACCESS } from "~/services/accounts/keys/runtimeKeyModelAccess"
import {
  SITE_TYPES,
  TEAMO_ROUTER_DISPLAY_NAME,
  TEAMO_ROUTER_INFERENCE_BASE_URL,
} from "~/services/accountSiteDefinitions/identifiers"
import { toProtocolRoot } from "~/services/aiApi/protocolAddress"
import type { AccountKeyResourceProviderFacts } from "~/services/apiAdapters/accountKeyResources/definition"
import { keyLastUsedDisplayFacts } from "~/services/apiAdapters/accountKeyResources/displayFacts"
import { defineAccountKeyResourceCapability } from "~/services/apiAdapters/accountKeyResources/factory"
import { mapAccountKeyResourceFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import {
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_MUTATION_CERTAINTIES,
  AccountKeyResourceError,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failureCodes,
  ACCOUNT_KEY_RESOURCE_STATUSES as statuses,
  type AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { RESOURCE_DISPLAY_FACT_KINDS } from "~/services/apiAdapters/contracts/resourceNative"
import { runNativeResourceMutation } from "~/services/apiAdapters/nativeResources/mutation"
import {
  createTeamorouterApiKey,
  fetchTeamorouterApiKeys,
  findTeamorouterApiKey,
  revokeTeamorouterApiKey,
  TEAMO_ROUTER_KEY_STATUSES,
  type TeamorouterApiKey,
} from "~/services/apiService/teamorouter"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { API_TYPES } from "~/services/verification/aiApiVerification"

import { teamRouterAccountPersistence } from "./accountPersistence"
import {
  createTeamorouterKeyEditor,
  TEAMO_ROUTER_KEY_FIELDS,
  type TeamorouterKeyCreateCommand,
} from "./keyEditor"

const ACCOUNT_SCOPE_KEY = "account"

/** The console's only session is the account's own organisation. */
const ACCOUNT_SCOPE = {
  scopeKey: ACCOUNT_SCOPE_KEY,
  routeKey: ACCOUNT_SCOPE_KEY,
  displayName: TEAMO_ROUTER_DISPLAY_NAME,
  isDefault: true,
} as const

const withSignal = (
  request: ApiServiceRequest,
  options?: { signal?: AbortSignal },
): ApiServiceRequest => ({
  ...request,
  ...(options?.signal ? { abortSignal: options.signal } : {}),
})

const displayNameOf = (key: TeamorouterApiKey) =>
  key.name || `${TEAMO_ROUTER_DISPLAY_NAME} #${key.id}`

/** Matches the console's own mask: the stored prefix plus a fixed dot run. */
const maskedLabelOf = (key: TeamorouterApiKey) => `${key.prefix}••••••••`

const facts = (
  key: TeamorouterApiKey,
  ref: AccountKeyResourceRef,
): AccountKeyResourceProviderFacts => ({
  ref,
  displayName: displayNameOf(key),
  maskedLabel: maskedLabelOf(key),
  credentialMaskedKey: maskedLabelOf(key),
  // Inventory rows only ever carry the masked prefix; the plaintext exists once,
  // in the create response, and is never reconstructed here.
  runtimeSecret: undefined,
  status:
    key.status === TEAMO_ROUTER_KEY_STATUSES.Active
      ? statuses.Enabled
      : statuses.Disabled,
  detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
  runtimeKey: {
    modelAccess: UNRESTRICTED_RUNTIME_KEY_MODEL_ACCESS,
    baseUrl: TEAMO_ROUTER_INFERENCE_BASE_URL,
    createdAt: key.issuedAt,
  },
  fields: [
    ...(key.ownerEmail
      ? [
          {
            fieldId: TEAMO_ROUTER_KEY_FIELDS.OwnerEmail,
            kind: RESOURCE_DISPLAY_FACT_KINDS.Text,
            value: key.ownerEmail,
          },
        ]
      : []),
    ...(key.requestCount !== null
      ? [
          {
            fieldId: TEAMO_ROUTER_KEY_FIELDS.RequestCount,
            kind: RESOURCE_DISPLAY_FACT_KINDS.Number,
            value: key.requestCount,
          },
        ]
      : []),
  ],
  displayFacts: keyLastUsedDisplayFacts(key.lastUsedAt),
  searchValues: [String(key.id), key.name, key.prefix, key.ownerEmail],
  actions: {
    // The adapted lifecycle exposes creation and revocation only.
    canUpdate: false,
    canDelete: false,
    // Revoking invalidates the credential but keeps the record, which is exactly
    // what the console's own "Revoke" action does.
    canRevoke: key.status === TEAMO_ROUTER_KEY_STATUSES.Active,
  },
})

/** Refuses to hand out a runtime secret that the inventory cannot provide. */
const unsupportedInventorySecret = () =>
  new AccountKeyResourceError({ code: failureCodes.Unavailable })

const rejectUnsupportedMutation = async () => {
  throw new AccountKeyResourceError(
    { code: failureCodes.Unavailable },
    ACCOUNT_KEY_MUTATION_CERTAINTIES.NotApplied,
  )
}

export const teamRouterKeyResources = defineAccountKeyResourceCapability({
  siteType: SITE_TYPES.TEAMO_ROUTER,
  getKeyAuthenticationSecret:
    teamRouterAccountPersistence.getKeyAuthenticationSecret,
  requiresFreshUpdateDetail: () => false,
  inventorySecretAvailability:
    INVENTORY_SECRET_AVAILABILITIES.CreateResponseOnly,
  openConfig: async (input) => input,
  listScopes: async () => [ACCOUNT_SCOPE],
  defaultScopeKey: () => ACCOUNT_SCOPE_KEY,
  encodeLocator: (id: string) => id,
  decodeLocator: (id: string) => id,
  locatorFromListItem: (key: TeamorouterApiKey) => String(key.id),
  locatorFromDetail: (key: TeamorouterApiKey) => String(key.id),
  runtimeKey: {
    resolve: async () => {
      throw unsupportedInventorySecret()
    },
  },
  list: async (config, _scope, _query, options) => {
    const items = await fetchTeamorouterApiKeys(
      withSignal(config.request, options),
    )
    return { items, total: items.length }
  },
  get: (config, _scope, id, options) =>
    findTeamorouterApiKey(withSignal(config.request, options), id),
  toListFacts: facts,
  toDetailFacts: facts,
  createEditor: async (_config, _scope, _options, _inventory, intent) =>
    createTeamorouterKeyEditor(intent?.nameHint),
  editEditor: () => {
    // Native editing is not adapted; do not offer fields without a verified
    // write contract.
    throw new AccountKeyResourceError({ code: failureCodes.Unavailable })
  },
  create: (config, scope, command: TeamorouterKeyCreateCommand, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        const { secret, item } = await createTeamorouterApiKey(
          request,
          command.name,
        )
        const secretInput = {
          displayName: item ? displayNameOf(item) : command.name,
          secret,
          credential: {
            accountName: config.account.name ?? TEAMO_ROUTER_DISPLAY_NAME,
            apiType: API_TYPES.OPENAI_COMPATIBLE,
            baseUrl: toProtocolRoot(
              API_TYPES.OPENAI_COMPATIBLE,
              TEAMO_ROUTER_INFERENCE_BASE_URL,
            )!,
            tagIds: [],
          },
        }
        return {
          detail: item,
          createdSecret: item
            ? createAccountKeyResourceCreatedRuntimeSecret({
                ...secretInput,
                ref: {
                  accountId: config.account.id,
                  siteType: SITE_TYPES.TEAMO_ROUTER,
                  scopeKey: scope.scopeKey,
                  resourceId: String(item.id),
                },
              })
            : createUnattributedAccountCreatedRuntimeSecret({
                ...secretInput,
                accountId: config.account.id,
              }),
        }
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  update: rejectUnsupportedMutation,
  delete: rejectUnsupportedMutation,
  revoke: (config, _scope, id, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        const key = await revokeTeamorouterApiKey(request, id)
        if (key.status !== TEAMO_ROUTER_KEY_STATUSES.Revoked)
          throw new Error("TeamoRouter inventory did not confirm revocation")
        return key
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  mapFailure: mapAccountKeyResourceFailure,
})
