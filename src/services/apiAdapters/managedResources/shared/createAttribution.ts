import {
  MANAGED_RESOURCE_FAILURE_CODES,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import {
  MANAGED_SITE_MUTATION_COMPLETIONS,
  MANAGED_SITE_MUTATION_OUTCOMES,
  type ManagedSiteMutationResult,
} from "~/services/managedSites/mutations/contracts"

const createAttributionTails = new Map<string, Promise<void>>()

/** Only the code that has not yet called the provider can certify this outcome. */
export class CreateCancelledBeforeDispatch extends Error {}

/** Mark cancelled batch creates as skipped only during preparation, before any write. */
export function rethrowCreatePreparationError(
  error: unknown,
  options?: ResourceOperationOptions,
): never {
  if (options?.finishCreateReadback && options.signal?.aborted) {
    throw new CreateCancelledBeforeDispatch()
  }
  throw error
}

const withSerializedCreateAttribution = async <T>(
  attributionKey: string,
  operation: () => Promise<T>,
): Promise<T> => {
  const previous = createAttributionTails.get(attributionKey)
  const current = (previous ?? Promise.resolve()).then(operation, operation)
  const tail = current.then(
    () => undefined,
    () => undefined,
  )
  createAttributionTails.set(attributionKey, tail)
  try {
    return await current
  } finally {
    if (createAttributionTails.get(attributionKey) === tail) {
      createAttributionTails.delete(attributionKey)
    }
  }
}

const unresolvedCreatedIdentity = <T>(
  result: Extract<
    ManagedSiteMutationResult<unknown>,
    { outcome: typeof MANAGED_SITE_MUTATION_OUTCOMES.Succeeded }
  >,
): ManagedSiteMutationResult<T> => ({
  outcome: MANAGED_SITE_MUTATION_OUTCOMES.Partial,
  confirmedEffects: result.confirmedEffects as readonly [
    (typeof result.confirmedEffects)[number],
    ...(typeof result.confirmedEffects)[number][],
  ],
  completion: MANAGED_SITE_MUTATION_COMPLETIONS.Uncertain,
  diagnostic: {
    code: MANAGED_RESOURCE_FAILURE_CODES.MutationStateUncertain,
    message: MANAGED_RESOURCE_FAILURE_CODES.MutationStateUncertain,
  },
})

/** Only detach source cancellation for read-only verification after a successful create. */
export const createReadbackOptions = (options?: ResourceOperationOptions) =>
  options?.finishCreateReadback ? { ...options, signal: undefined } : options

/** Attributes one create response that omitted its new resource identity. */
export async function attributeCreatedNativeResource<T>(input: {
  attributionKey: string
  options?: ResourceOperationOptions
  listInventory(options?: ResourceOperationOptions): Promise<readonly T[]>
  create(): Promise<ManagedSiteMutationResult<unknown>>
  identity(item: T): string | number
}): Promise<ManagedSiteMutationResult<T>> {
  return await withSerializedCreateAttribution(
    input.attributionKey,
    async () => {
      let existingIds: Set<string | number>
      try {
        input.options?.signal?.throwIfAborted()
        const before = await input.listInventory(input.options)
        existingIds = new Set(before.map(input.identity))
        input.options?.signal?.throwIfAborted()
      } catch (error) {
        rethrowCreatePreparationError(error, input.options)
      }
      const result = await input.create()
      if (result.outcome === MANAGED_SITE_MUTATION_OUTCOMES.Rejected) {
        return result
      }
      if (result.outcome === MANAGED_SITE_MUTATION_OUTCOMES.Uncertain) {
        return result
      }
      if (result.outcome === MANAGED_SITE_MUTATION_OUTCOMES.Partial) {
        const { data: _data, ...withoutUnknownData } = result
        return withoutUnknownData
      }
      try {
        const after = await input.listInventory(
          createReadbackOptions(input.options),
        )
        const created = after.filter(
          (item) => !existingIds.has(input.identity(item)),
        )
        const [createdItem] = created
        return created.length === 1 && createdItem !== undefined
          ? { ...result, data: createdItem }
          : unresolvedCreatedIdentity<T>(result)
      } catch {
        return unresolvedCreatedIdentity<T>(result)
      }
    },
  )
}
