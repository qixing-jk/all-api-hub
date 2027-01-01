import type { AccountSiteType } from "~/constants/siteType"
import { createCookieRecoverySessionRequest } from "~/services/accountCredentialRecovery/sessionRequest"
import type { AccountKeyResourcePage } from "~/services/apiAdapters/accountKeyResources/definition"
import { defineAccountKeyResourceCapability } from "~/services/apiAdapters/accountKeyResources/factory"
import { mapAccountKeyResourceFailure as mapFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import { accountKeyDefaultScopes } from "~/services/apiAdapters/accountKeyResources/scopeInventory"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { resourceValuesEqual } from "~/services/apiAdapters/nativeResources/editableChanges"
import { toFacts } from "~/services/apiAdapters/newApi/keys/accountKeyDisplayFacts"
import {
  ACCOUNT_SCOPE_KEY,
  decodeTokenId,
  encodeTokenId,
  requireTokenId,
} from "~/services/apiAdapters/newApi/keys/accountKeyIdentity"
import {
  collectValidatedInventoryTokens,
  readEditableToken,
  requestWithOptions,
  resolveRuntimeKey,
} from "~/services/apiAdapters/newApi/keys/accountKeyInventory"
import {
  createNewApiAccountToken,
  deleteNewApiAccountToken,
  updateNewApiAccountToken,
} from "~/services/apiAdapters/newApi/keys/accountKeyMutations"
import {
  inspectProvisioning,
  provisionRequirement,
  renameProvisionedResource,
} from "~/services/apiAdapters/newApi/keys/accountKeyProvisioning"
import {
  createNewApiKeyEditor,
  needsModelGroupDirectory,
} from "~/services/apiAdapters/newApi/keys/keyResourceEditor"
import {
  resolveNewApiKeyVariant,
  type NewApiKeyVariant,
} from "~/services/apiAdapters/newApi/keys/keyVariant"
import type { NewApiToken } from "~/services/apiService/newApiFamily/tokenTypes"
import { AuthTypeEnum } from "~/types"

/** Creates the New API-family native account-token resource capability. */
export const createNewApiAccountKeyResources = (
  siteType: AccountSiteType,
  variant: NewApiKeyVariant = resolveNewApiKeyVariant(siteType),
) => {
  const declaredOperations = variant.operations?.({
    authType: AuthTypeEnum.Cookie,
  })
  const projectActions = (facts: ReturnType<typeof toFacts>) =>
    declaredOperations
      ? {
          ...facts,
          actions: {
            ...facts.actions,
            canUpdate: declaredOperations.update,
            canDelete: declaredOperations.delete,
          },
        }
      : facts
  return defineAccountKeyResourceCapability({
    siteType,
    requiresFreshUpdateDetail: (command) =>
      !resourceValuesEqual(command.baseline, command.values),
    operations: variant.operations,
    inventorySecretAvailability: INVENTORY_SECRET_AVAILABILITIES.Recoverable,
    checksModelGroups: variant.group.editable,
    defaultCreation: variant.defaultCreation,
    openConfig: async (input) => ({
      account: input.account,
      request: createCookieRecoverySessionRequest(input.request),
      transport: variant.transport,
      variant,
    }),
    listScopes: async (config) =>
      accountKeyDefaultScopes(ACCOUNT_SCOPE_KEY, config),
    provisioning: {
      inspect: inspectProvisioning,
      provision: provisionRequirement,
      ...(declaredOperations?.update === false
        ? {}
        : { rename: renameProvisionedResource }),
    },
    runtimeKey: { resolve: resolveRuntimeKey },
    defaultScopeKey: () => ACCOUNT_SCOPE_KEY,
    encodeLocator: encodeTokenId,
    decodeLocator: decodeTokenId,
    locatorFromListItem: (item: NewApiToken) => requireTokenId(item.id),
    locatorFromDetail: (detail: NewApiToken) => requireTokenId(detail.id),
    list: async (
      config,
      _scope,
      _query,
      options,
    ): Promise<AccountKeyResourcePage<NewApiToken>> => {
      const items = await collectValidatedInventoryTokens(config, options)
      return { items, total: items.length }
    },
    get: async (config, _scope, tokenId, options) => {
      const token = (
        await collectValidatedInventoryTokens(config, options)
      ).find((candidate) => candidate.id === tokenId)
      if (!token) throw new Error("token_not_found")
      return readEditableToken(config, token, options)
    },
    toListFacts: (token, ref, context) =>
      projectActions(toFacts(token, ref, context)),
    toDetailFacts: (token, ref, context) =>
      projectActions(toFacts(token, ref, context)),
    createEditor: async (config, _scope, options, _inventory, intent) =>
      createNewApiKeyEditor(
        config.variant,
        config.request,
        undefined,
        intent,
        siteType,
        needsModelGroupDirectory(variant, intent)
          ? await config.transport.fetchUserGroups(
              requestWithOptions(config, options),
            )
          : undefined,
      ),
    editEditor: (config, _scope, detail) =>
      createNewApiKeyEditor(
        config.variant,
        config.request,
        detail,
        undefined,
        siteType,
      ),
    create: createNewApiAccountToken,
    update: updateNewApiAccountToken,
    delete: deleteNewApiAccountToken,
    mapFailure,
  })
}
