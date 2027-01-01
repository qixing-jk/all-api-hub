import { MAGPIE_ENDPOINT_FIELDS, MAGPIE_PROTOCOLS } from "~/constants/magpie"
import { MANAGED_RESOURCE_KINDS } from "~/services/accountSiteDefinitions/contracts"
import { toProtocolRoot } from "~/services/aiApi/protocolAddress"
import {
  MANAGED_RESOURCE_FAILURE_CODES,
  ManagedResourceError,
  type ManagedChannelImportCreateSeed,
  type ManagedResourceKeyCleanup,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import { magpieCleanupBaseUrls } from "~/services/apiAdapters/managedResources/magpie/displayFacts"
import type { MagpieProviderCommand } from "~/services/apiAdapters/managedResources/magpie/editorProjection"
import {
  applyMagpieKeyPool,
  prepareMagpieKeyPool,
} from "~/services/apiAdapters/managedResources/magpie/keyPoolMutations"
import {
  getMagpieProvider,
  requireMagpieApiProvider,
} from "~/services/apiAdapters/managedResources/magpie/nativeRuntime"
import { withImportDispatch } from "~/services/apiAdapters/managedResources/shared/importCancellation"
import { magpieKeyFingerprint } from "~/services/apiService/magpie/keyIdentity"
import {
  deleteMagpieProvider,
  mutateMagpieProviderKey,
  readMagpieProviderKey,
  saveMagpieProvider,
  setMagpieProviderEnabled,
  type MagpieProvider,
} from "~/services/apiService/magpie/providers"
import { buildMagpieProviderSavePayload } from "~/services/apiService/magpie/providerUpdate"
import { MagpieApiError } from "~/services/apiService/magpie/request"
import {
  MANAGED_SITE_MUTATION_EFFECT_KINDS,
  MANAGED_SITE_MUTATION_FINAL_STATES,
  MANAGED_SITE_MUTATION_OUTCOMES,
  type ManagedSiteMutationConfirmedEffect,
} from "~/services/managedSites/mutations/contracts"
import { createManagedSiteMutationSequence } from "~/services/managedSites/mutations/execution"
import { hasUsableManagedSiteChannelKey } from "~/services/managedSites/utils/channelKeys"
import type { MagpieConfig } from "~/types/magpieConfig"

/** Retain confirmed steps when a later native action fails or loses its response. */
async function mutate<T>(
  run: (
    step: <V>(
      effect: ManagedSiteMutationConfirmedEffect,
      execute: () => Promise<V>,
    ) => Promise<V>,
  ) => Promise<T>,
) {
  const sequence = createManagedSiteMutationSequence({ idempotent: false })
  try {
    const data = await run(async (effect, execute) => {
      const attempt = sequence.beginStep()
      try {
        const value = await execute()
        attempt.markPossiblyDispatched()
        attempt.markResponseReceived()
        attempt.confirmEffect(effect)
        return value
      } catch (error) {
        if (error instanceof MagpieApiError) {
          if (error.dispatched) attempt.markPossiblyDispatched()
          if (error.dispatched && error.status !== undefined)
            attempt.markResponseReceived()
          if (error.dispatched && error.confirmedNonApplication)
            attempt.confirmNonApplication()
        }
        throw error
      } finally {
        attempt.complete()
      }
    })
    return sequence.finish({
      finalState: MANAGED_SITE_MUTATION_FINAL_STATES.Confirmed,
      data,
    })
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return sequence.finish({
        finalState: MANAGED_SITE_MUTATION_FINAL_STATES.Unconfirmed,
        diagnostic: { message: "Magpie operation aborted before dispatch" },
      })
    }
    if (!(error instanceof MagpieApiError)) throw error
    return sequence.finish({
      finalState: MANAGED_SITE_MUTATION_FINAL_STATES.Unconfirmed,
      diagnostic: {
        message: error.message,
        ...(error.status === undefined ? {} : { statusCode: error.status }),
      },
    })
  }
}

const effect = (
  kind: ManagedSiteMutationConfirmedEffect["kind"],
  resourceId: string,
): ManagedSiteMutationConfirmedEffect => ({
  kind,
  resourceKind: MANAGED_RESOURCE_KINDS.Channel,
  resourceId,
})
const saved = (items: MagpieProvider[], id: string, enabled?: boolean) => {
  const provider = items.find((item) => item.id === id)
  if (!provider || (enabled !== undefined && provider.off === enabled))
    throw new MagpieApiError(
      "Magpie write could not be confirmed",
      200,
      true,
      false,
    )
  return provider
}

/** Create a unique provider, apply its key pool, then set its requested status. */
export async function createMagpieResource(
  config: MagpieConfig,
  command: MagpieProviderCommand,
  options?: ResourceOperationOptions,
) {
  const id = `aah-${crypto.randomUUID()}`
  if (command.keyPool?.update.length || command.keyPool?.remove.length)
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.ValidationFailed,
    })
  const operations = command.keyPool
    ? await prepareMagpieKeyPool(
        {
          id,
          keyList: [
            {
              id: await magpieKeyFingerprint(String(command.fields.key ?? "")),
              masked: "",
              active: true,
              on: true,
            },
          ],
        },
        command.keyPool,
      )
    : []
  return withImportDispatch(options, async (writeOptions) =>
    mutate(async (step) => {
      let provider = await step(
        effect(MANAGED_SITE_MUTATION_EFFECT_KINDS.ResourceCreated, id),
        async () =>
          saved(
            await saveMagpieProvider(
              config,
              { ...command.fields, id, new: true },
              writeOptions,
            ),
            id,
          ),
      )
      provider = await applyMagpieKeyPool(
        config,
        provider,
        operations,
        (run) =>
          step(
            effect(MANAGED_SITE_MUTATION_EFFECT_KINDS.ResourceUpdated, id),
            run,
          ),
        writeOptions,
      )
      if (command.enabled === false)
        provider = await step(
          effect(MANAGED_SITE_MUTATION_EFFECT_KINDS.StatusUpdated, id),
          async () =>
            saved(
              await setMagpieProviderEnabled(config, id, false, writeOptions),
              id,
              false,
            ),
        )
      return provider
    }),
  )
}

type MagpieResourceUpdateCommand = MagpieProviderCommand & {
  requireExplicitModels?: boolean
  expectedImportSeed?: ManagedChannelImportCreateSeed
}

/** Append through native key actions; existing fields and model policy remain untouched. */
export async function appendMagpieImportCredentials(
  config: MagpieConfig,
  id: string,
  seed: ManagedChannelImportCreateSeed,
  options?: ResourceOperationOptions,
) {
  const credentials = seed.credentials ?? [seed.credential]
  if (
    !credentials.length ||
    credentials.some(
      (key) => !hasUsableManagedSiteChannelKey(key) || /[\r\n]/.test(key),
    )
  )
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.ValidationFailed,
    })
  return updateMagpieResourceById(
    config,
    id,
    {
      fields: {},
      expectedImportSeed: seed,
      keyPool: {
        add: credentials.map((key) => ({
          key,
          name: "",
          protocol: "",
          on: true,
          weight: 1,
        })),
        update: [],
        remove: [],
      },
    },
    options,
  )
}

/** Read fresh before replacement-like saves, preserving fields outside this edit. */
export async function updateMagpieResource(
  config: MagpieConfig,
  detail: MagpieProvider,
  command: MagpieResourceUpdateCommand,
  options?: ResourceOperationOptions,
) {
  return updateMagpieResourceById(config, detail.id, command, options)
}

/** Model-only callers need an identity; the write still reads the latest provider. */
export async function updateMagpieResourceById(
  config: MagpieConfig,
  id: string,
  command: MagpieResourceUpdateCommand,
  options?: ResourceOperationOptions,
) {
  const current = requireMagpieApiProvider(
    await getMagpieProvider(config, id, options),
  )
  if (command.expectedImportSeed) {
    const seed = command.expectedImportSeed
    const field = MAGPIE_ENDPOINT_FIELDS.find(
      (field) => field === seed.channelType,
    )
    const expectedRoot = field
      ? toProtocolRoot(MAGPIE_PROTOCOLS[field], seed.baseUrl)
      : null
    if (
      !field ||
      !expectedRoot ||
      !current[field] ||
      toProtocolRoot(MAGPIE_PROTOCOLS[field], current[field]) !== expectedRoot
    )
      throw new ManagedResourceError({
        code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged,
      })
  }
  // Recheck immediately before saving: native edits can restore an automatic catalog.
  if (command.requireExplicitModels && !current.chosen?.length)
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged,
    })
  if (
    command.primaryKeyRef &&
    current.keyList?.find((key) => key.active)?.id !== command.primaryKeyRef
  )
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged,
    })
  const replacement =
    typeof command.fields.key === "string"
      ? await magpieKeyFingerprint(command.fields.key)
      : undefined
  if (
    replacement &&
    current.keyList?.some((key) => key.id === replacement && !key.active)
  )
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.ValidationFailed,
    })
  const operations = await prepareMagpieKeyPool(
    current,
    command.keyPool,
    replacement,
  )
  if (
    !Object.keys(command.fields).length &&
    !operations.length &&
    (command.enabled === undefined || command.enabled !== current.off)
  )
    return createManagedSiteMutationSequence({ idempotent: true }).finish({
      finalState: MANAGED_SITE_MUTATION_FINAL_STATES.Confirmed,
      data: current,
    })
  return withImportDispatch(options, async (writeOptions) =>
    mutate(async (step) => {
      let provider = current
      if (Object.keys(command.fields).length)
        provider = await step(
          effect(
            MANAGED_SITE_MUTATION_EFFECT_KINDS.ResourceUpdated,
            current.id,
          ),
          async () =>
            saved(
              await saveMagpieProvider(
                config,
                buildMagpieProviderSavePayload(current, command.fields),
                writeOptions,
              ),
              current.id,
            ),
        )
      provider = await applyMagpieKeyPool(
        config,
        provider,
        operations,
        (run) =>
          step(
            effect(
              MANAGED_SITE_MUTATION_EFFECT_KINDS.ResourceUpdated,
              current.id,
            ),
            run,
          ),
        writeOptions,
      )
      if (command.enabled !== undefined && command.enabled === provider.off)
        provider = await step(
          effect(MANAGED_SITE_MUTATION_EFFECT_KINDS.StatusUpdated, current.id),
          async () =>
            saved(
              await setMagpieProviderEnabled(
                config,
                current.id,
                command.enabled!,
                writeOptions,
              ),
              current.id,
              command.enabled,
            ),
        )
      return provider
    }),
  )
}

/** Confirm disappearance; never remove resources merely related to the selected id. */
export async function deleteMagpieResource(
  config: MagpieConfig,
  id: string,
  options?: ResourceOperationOptions,
) {
  requireMagpieApiProvider(await getMagpieProvider(config, id, options))
  return deleteCheckedMagpieProvider(config, id, options)
}

/** Dispatch without opening another gap between the checked inventory and the write. */
function deleteCheckedMagpieProvider(
  config: MagpieConfig,
  id: string,
  options?: ResourceOperationOptions,
) {
  return mutate(async (step) =>
    step(
      effect(MANAGED_SITE_MUTATION_EFFECT_KINDS.ResourceDeleted, id),
      async () => {
        const remaining = await deleteMagpieProvider(config, id, options)
        if (remaining.some((item) => item.id === id))
          throw new MagpieApiError(
            "Magpie deletion could not be confirmed",
            200,
            true,
            false,
          )
      },
    ),
  )
}

/**
 * 0.1.1126 always reveals the primary key even when asked for another ref.
 * Only use the single-key reveal on inventories without a native key list.
 */
async function cleanupRefs(
  config: MagpieConfig,
  provider: MagpieProvider,
  options?: ResourceOperationOptions,
) {
  if (provider.account) return []
  if (provider.keyList?.length) {
    const refs = provider.keyList.map((key) => key.id)
    if (refs.some((ref) => !/^[\da-f]{10}$/u.test(ref)))
      throw new ManagedResourceError({
        code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
      })
    return refs
  }
  if (!provider.key.set) return []
  const key = await readMagpieProviderKey(config, provider.id, options)
  if (!hasUsableManagedSiteChannelKey(key))
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
    })
  return [await magpieKeyFingerprint(key)]
}

/** Bind selections to native refs and re-evaluate the last-key decision immediately before writing. */
export async function openMagpieKeyCleanup(
  config: MagpieConfig,
  detail: MagpieProvider,
  options?: ResourceOperationOptions,
): Promise<ManagedResourceKeyCleanup> {
  const keyRefs = await cleanupRefs(config, detail, options)
  return {
    baseUrls: magpieCleanupBaseUrls(detail),
    keys: keyRefs,
    keyRefs,
    async remove(indices, writeOptions) {
      const selected = new Set(indices.map((index) => keyRefs[index]))
      const current = requireMagpieApiProvider(
        await getMagpieProvider(config, detail.id, writeOptions),
      )
      if (
        MAGPIE_ENDPOINT_FIELDS.some((field) => current[field] !== detail[field])
      )
        throw new ManagedResourceError({
          code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged,
        })
      const latest = await cleanupRefs(config, current, writeOptions)
      const targets = latest.filter((ref) => selected.has(ref))
      if (targets.length && targets.length === latest.length)
        return deleteCheckedMagpieProvider(config, current.id, writeOptions)
      const retained = latest.filter((ref) => !selected.has(ref))
      for (const ref of targets) {
        const result = await mutateMagpieProviderKey(
          config,
          "remove",
          { id: current.id, ref },
          writeOptions,
        )
        const saved = result.find((item) => item.id === current.id)
        if (
          !saved?.keyList ||
          saved.keyList.some((key) => key.id === ref) ||
          retained.some((id) => !saved.keyList?.some((key) => key.id === id))
        )
          throw new ManagedResourceError({
            code: MANAGED_RESOURCE_FAILURE_CODES.MutationStateUncertain,
          })
      }
      return {
        outcome: MANAGED_SITE_MUTATION_OUTCOMES.Succeeded,
        data: undefined,
        confirmedEffects: [],
      }
    },
  }
}
