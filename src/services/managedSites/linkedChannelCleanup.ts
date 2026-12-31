import { Storage } from "@plasmohq/storage"

import type { AccountSiteType, ManagedSiteType } from "~/constants/siteType"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { createAccountApiRequestFromStoredAccount } from "~/services/accounts/utils/apiServiceRequest"
import {
  formatOptionalSkPrefixSiteTokenAuthKey,
  formatOptionalSkPrefixSiteTokenComparableKey,
} from "~/services/accountTokens/apiTokenKey"
import {
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
  AccountKeyResourceError,
  type AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  MANAGED_RESOURCE_FAILURE_CODES,
  MANAGED_RESOURCE_FAILURE_RECOVERY_HINTS,
  ManagedResourceError,
  type ManagedResourceKeyCleanup,
  type ManagedResourceRef,
  type ManagedResourceWorkspace,
  type ResourceFailure,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import { getManagedResourceRegistration } from "~/services/apiAdapters/managedResources/registry"
import { collectAccountKeyResourceInventory } from "~/services/apiAdapters/nativeResources/accountKeyResourceInventory"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import { LINKED_CHANNEL_CLEANUP_STORAGE_KEY } from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { getCurrentManagedSiteRuntimeConfigStrict } from "~/services/managedSites/configuration/runtimeConfig"
import { getManagedResourceRefKey } from "~/services/managedSites/managedResourceIdentity"
import { MANAGED_SITE_MUTATION_OUTCOMES } from "~/services/managedSites/mutations/contracts"
import { hasUsableManagedSiteChannelKey } from "~/services/managedSites/utils/channelKeys"
import {
  getManagedSiteChannelKeyComparisonMode,
  normalizeManagedSiteChannelBaseUrl,
} from "~/services/managedSites/utils/channelMatching"

const storage = new Storage({ area: "local" })
const CLEANUP_OPERATION_TIMEOUT_MS = 30_000
const bounded = <T>(
  action: (options: { signal?: AbortSignal }) => Promise<T>,
) =>
  runAbortableTask((signal) => action({ signal }), {
    timeoutMs: CLEANUP_OPERATION_TIMEOUT_MS,
  })

/** A GPT Load pool needs one queued reveal per key, plus paginated reads. */
function runCleanupOperation<T>(
  workspace: ManagedResourceWorkspace,
  action: (options: ResourceOperationOptions) => Promise<T>,
) {
  return workspace.cleanupTimeout === "per-request"
    ? action({
        linkedKeyCleanup: { queueTimeoutMs: CLEANUP_OPERATION_TIMEOUT_MS },
      })
    : bounded(action)
}

type Source = {
  accountId: string
  /** Browser/account origin at deletion time; the gateway URL may differ. */
  accountBaseUrl?: string
  ref?: AccountKeyResourceRef
  tokenId?: number
}
export type LinkedChannelCleanupTask = {
  id: string
  source: Source
  baseUrl: string
  keyHash: string
  /** Literal raw or auth form for providers that preserve the import's sk- prefix. */
  alternateKeyHash?: string
  /** Previously readable native collections must remain readable to prove absence. */
  readableCollections?: string[]
  siteType: ManagedSiteType
  targets: {
    ref: ManagedResourceRef
    name: string
    /** Literal unselected slots from a native write, including duplicate blanks. */
    retainedSlotHashes?: string[]
    /** Literal selected slots, released only after fresh removal confirmation. */
    removalSlotHashes?: string[]
  }[]
  sourceDeleted: boolean
}

export const LINKED_CHANNEL_CLEANUP_PREPARE_REASONS = {
  Unsupported: "unsupported",
  InteractiveVerification: "interactive_verification",
  PermissionDenied: "permission_denied",
  AuthenticationFailed: "authentication_failed",
  ConfigurationUnavailable: "configuration_unavailable",
  SaveFailed: "save_failed",
  SourceKeyUnavailable: "source_key_unavailable",
  Unavailable: "unavailable",
} as const

export type LinkedChannelCleanupPrepareReason =
  (typeof LINKED_CHANNEL_CLEANUP_PREPARE_REASONS)[keyof typeof LINKED_CHANNEL_CLEANUP_PREPARE_REASONS]

/** Pre-delete linked-channel check failure where the source key remains intact. */
export class LinkedChannelCleanupPrepareError extends ManagedResourceError {
  constructor(
    readonly reason: LinkedChannelCleanupPrepareReason,
    failure: ResourceFailure = {
      code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
    },
  ) {
    super(failure)
    this.name = "LinkedChannelCleanupPrepareError"
  }
}

export type LinkedChannelCleanupOutcome = {
  /** Remaining targets left for retry after the source key was deleted. */
  pendingTargetsCount: number
  /** Identifies the deletion notice for this pending task. */
  pendingTaskId?: string
  /** Cleanup readback could not confirm the final state after source deletion. */
  cleanupStatus?: "unconfirmed"
  /** Managed site type owning the remaining pending targets, if any. */
  siteType?: ManagedSiteType
}

/** Normalize pre-delete discovery errors without attributing every error to permissions. */
function toPrepareError(error: unknown): LinkedChannelCleanupPrepareError {
  if (error instanceof LinkedChannelCleanupPrepareError) return error
  if (error instanceof ManagedResourceError) {
    if (
      error.failure.recoveryHint ===
      MANAGED_RESOURCE_FAILURE_RECOVERY_HINTS.InteractiveVerification
    ) {
      return new LinkedChannelCleanupPrepareError(
        LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.InteractiveVerification,
        error.failure,
      )
    }
    if (
      error.failure.recoveryHint ===
      MANAGED_RESOURCE_FAILURE_RECOVERY_HINTS.ConfigurationReadFailed
    )
      return new LinkedChannelCleanupPrepareError(
        LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.ConfigurationUnavailable,
      )
    const codes = MANAGED_RESOURCE_FAILURE_CODES
    const reasons = LINKED_CHANNEL_CLEANUP_PREPARE_REASONS
    let reason: LinkedChannelCleanupPrepareReason = reasons.Unavailable
    switch (error.failure.code) {
      case codes.PermissionDenied:
        reason = reasons.PermissionDenied
        break
      case codes.AuthenticationFailed:
        reason = reasons.AuthenticationFailed
        break
      case codes.ConfigurationRequired:
      case codes.InvalidConfiguration:
        reason = reasons.ConfigurationUnavailable
        break
    }
    return new LinkedChannelCleanupPrepareError(reason, error.failure)
  }
  return new LinkedChannelCleanupPrepareError(
    LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.Unavailable,
    { code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable },
  )
}

/** Persist fingerprints and pending work only; never keep deleted plaintext keys. */
export const getLinkedChannelCleanupTasks = async (): Promise<
  LinkedChannelCleanupTask[]
> =>
  (await storage.get<LinkedChannelCleanupTask[]>(
    LINKED_CHANNEL_CLEANUP_STORAGE_KEY,
  )) ?? []

const activeCleanupTasks = new Map<string, number>()
const activityLockPrefix = "linked-channel-cleanup-active:"

/** Activity locks disappear on context shutdown, leaving persisted work retryable. */
async function withCleanupActivity<T>(
  id: string,
  work: () => Promise<T>,
): Promise<T> {
  activeCleanupTasks.set(id, (activeCleanupTasks.get(id) ?? 0) + 1)
  try {
    return await work()
  } finally {
    const remaining = (activeCleanupTasks.get(id) ?? 1) - 1
    if (remaining) activeCleanupTasks.set(id, remaining)
    else activeCleanupTasks.delete(id)
  }
}

/** A lock hides a task from retry, but does not confirm its removal. */
export async function getLinkedChannelCleanupSnapshot() {
  const tasks = await getLinkedChannelCleanupTasks()
  if (!tasks.length) return { stored: tasks, pending: tasks }
  const locks =
    typeof navigator !== "undefined" && navigator.locks?.query
      ? await navigator.locks.query()
      : undefined
  const heldNames = new Set(locks?.held?.map((lock) => lock.name))
  const current = await getLinkedChannelCleanupTasks()
  const pending = current.filter(
    (task) =>
      tasks.some((previous) => previous.id === task.id) &&
      !activeCleanupTasks.has(task.id) &&
      !heldNames.has(`${activityLockPrefix}${task.id}`) &&
      !heldNames.has(`linked-channel-cleanup:${task.id}`),
  )
  return { stored: current, pending }
}

/** Own activity across discovery, source deletion, and linked cleanup, including failures. */
export async function deleteWithLinkedChannelCleanup(
  input: Parameters<typeof prepareLinkedChannelCleanup>[0] | null,
  deleteSource: () => Promise<void>,
): Promise<LinkedChannelCleanupOutcome> {
  if (!input) {
    await deleteSource()
    return { pendingTargetsCount: 0 }
  }
  const id = crypto.randomUUID()
  return withExtensionStorageWriteLock(`${activityLockPrefix}${id}`, () =>
    withCleanupActivity(id, async () => {
      let task: LinkedChannelCleanupTask | null
      try {
        task = await prepareLinkedChannelCleanup(input, id)
      } catch (error) {
        throw toPrepareError(error)
      }
      await deleteSource()
      return finishLinkedChannelCleanup(task)
    }),
  )
}

/** Upsert one task without losing updates from another extension context. */
async function saveTask(
  task: LinkedChannelCleanupTask,
  proof?: {
    ref: ManagedResourceRef
    retainedSlotHashes?: string[]
    removalSlotHashes?: string[]
  },
) {
  await withExtensionStorageWriteLock(
    LINKED_CHANNEL_CLEANUP_STORAGE_KEY,
    async () => {
      const tasks = await getLinkedChannelCleanupTasks()
      const previous = tasks.find((item) => item.id === task.id)
      // A sibling cleanup can update proof while this task waits for its resource.
      for (const target of task.targets) {
        const saved = previous?.targets.find(
          (item) =>
            getManagedResourceRefKey(item.ref) ===
            getManagedResourceRefKey(target.ref),
        )
        if (saved) {
          target.retainedSlotHashes = saved.retainedSlotHashes
          target.removalSlotHashes = saved.removalSlotHashes
        }
        if (
          proof &&
          getManagedResourceRefKey(target.ref) ===
            getManagedResourceRefKey(proof.ref)
        ) {
          target.retainedSlotHashes = proof.retainedSlotHashes
          target.removalSlotHashes = proof.removalSlotHashes
        }
      }
      await storage.set(LINKED_CHANNEL_CLEANUP_STORAGE_KEY, [
        ...tasks.filter((item) => item.id !== task.id),
        task,
      ])
    },
  )
}

/** Confirmed removals release only matching literal slots on the same resource. */
async function completeTarget(
  task: LinkedChannelCleanupTask,
  target: LinkedChannelCleanupTask["targets"][number],
) {
  await withExtensionStorageWriteLock(
    LINKED_CHANNEL_CLEANUP_STORAGE_KEY,
    async () => {
      const tasks = await getLinkedChannelCleanupTasks()
      const identity = getManagedResourceRefKey(target.ref)
      for (const pending of tasks) {
        if (pending.id === task.id) {
          pending.targets = pending.targets.filter(
            (item) => getManagedResourceRefKey(item.ref) !== identity,
          )
          task.targets = pending.targets
          continue
        }
        for (const sibling of pending.targets) {
          if (getManagedResourceRefKey(sibling.ref) !== identity) continue
          for (const hash of target.removalSlotHashes ?? []) {
            const index = sibling.retainedSlotHashes?.indexOf(hash) ?? -1
            if (index >= 0) sibling.retainedSlotHashes!.splice(index, 1)
          }
        }
      }
      await storage.set(
        LINKED_CHANNEL_CLEANUP_STORAGE_KEY,
        tasks.filter((item) => item.id !== task.id || item.targets.length),
      )
    },
  )
}

/** Selects the source or managed-site key identity contract. */
function cleanupComparisonType(
  workspace: ManagedResourceWorkspace,
  siteType: ManagedSiteType,
  source: Source,
) {
  return workspace.cleanupKeyComparison === "source"
    ? (source.ref?.siteType ?? siteType)
    : siteType
}

/** Hash provider-normalized key identity without storing the credential. */
async function hashLinkedChannelKey(
  key: string,
  siteType: ManagedSiteType | AccountSiteType,
) {
  let comparable = key.trim()
  if (
    getManagedSiteChannelKeyComparisonMode(siteType) === "optional-sk-prefix" &&
    comparable.startsWith("sk-")
  )
    comparable = comparable.slice(3)
  return hashLiteralKey(comparable)
}

/** Hash a retained slot without normalizing its literal value. */
async function hashLiteralKey(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  )
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")
}

/** Compare source endpoints with the same URL normalization used by key checks. */
function matchesUrl(urls: readonly string[] | null, baseUrl: string) {
  if (!urls) return false
  return urls.some(
    (url) =>
      normalizeManagedSiteChannelBaseUrl(url) ===
      normalizeManagedSiteChannelBaseUrl(baseUrl),
  )
}

/** Respect the saved source's prefix contract in either direction. */
function alternateSourceKey(key: string, source: Source) {
  const sourceType = source.ref?.siteType
  const raw = formatOptionalSkPrefixSiteTokenComparableKey(key, sourceType)
  const auth = formatOptionalSkPrefixSiteTokenAuthKey(key, sourceType)
  if (raw && raw !== auth) return key.trim() === raw ? auth : raw
}

/** Find all matching credentials and reject unreadable inventory entries. */
async function matchingIndices(
  {
    keys,
    keyRefs,
    confirmedEmpty,
    allowEmptyKeys,
    matchSourceKeyFormats,
  }: Omit<ManagedResourceKeyCleanup, "remove" | "baseUrls">,
  { keyHash, alternateKeyHash, source }: LinkedChannelCleanupTask,
  siteType: ManagedSiteType | AccountSiteType,
) {
  if (keyRefs) {
    if (
      keyRefs.length !== keys.length ||
      keyRefs.some((ref) => !/^[\da-f]{10}$/u.test(ref)) ||
      new Set(keyRefs).size !== keyRefs.length
    )
      throw new ManagedResourceError({
        code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
      })
    return keyRefs.flatMap((ref, index) =>
      keyHash.startsWith(ref) || alternateKeyHash?.startsWith(ref)
        ? [index]
        : [],
    )
  }
  if (!keys.length && confirmedEmpty) return []
  if (
    !keys.length ||
    keys.some(
      (key) =>
        !hasUsableManagedSiteChannelKey(key) &&
        !(allowEmptyKeys && !key.trim()),
    )
  )
    throw new ManagedResourceError({
      code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
    })
  const matches = await Promise.all(
    keys.map(async (key) => {
      if (!key.trim()) return false
      const hash = await hashLinkedChannelKey(key, siteType)
      if (hash === keyHash) return true
      if (!matchSourceKeyFormats) return false
      if (alternateKeyHash) return hash === alternateKeyHash
      // Older tasks stored only the source hash. Compare the other form of
      // the live credential without needing to reveal the deleted source.
      const alternate = alternateSourceKey(key, source)
      return (
        !!alternate &&
        (await hashLinkedChannelKey(alternate, siteType)) === keyHash
      )
    }),
  )
  return matches.flatMap((match, index) => (match ? [index] : []))
}

/** Collect every matching native channel before the source key is destroyed. */
export async function prepareLinkedChannelCleanup(
  input: {
    source: Source
    baseUrl: string
    key: string
  },
  id = crypto.randomUUID(),
): Promise<LinkedChannelCleanupTask | null> {
  // A non-null input means the user explicitly requested linked cleanup.
  // Resolve type and configuration together. Only a completed scan can report no matches.
  const runtime = await getCurrentManagedSiteRuntimeConfigStrict().catch(() => {
    throw new LinkedChannelCleanupPrepareError(
      LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.ConfigurationUnavailable,
    )
  })
  if (!runtime)
    throw new LinkedChannelCleanupPrepareError(
      LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.ConfigurationUnavailable,
      { code: MANAGED_RESOURCE_FAILURE_CODES.ConfigurationRequired },
    )
  const { siteType } = runtime
  if (!hasUsableManagedSiteChannelKey(input.key))
    throw new LinkedChannelCleanupPrepareError(
      LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.SourceKeyUnavailable,
      { code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable },
    )
  const registration = getManagedResourceRegistration(siteType, "channel")
  const workspace = registration
    ? await bounded((options) => registration.open(options))
    : null
  if (!workspace?.openKeyCleanup)
    throw new LinkedChannelCleanupPrepareError(
      LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.Unsupported,
      { code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable },
    )
  const comparisonType = cleanupComparisonType(
    workspace,
    siteType,
    input.source,
  )
  const task: LinkedChannelCleanupTask = {
    id,
    source: input.source,
    baseUrl: input.baseUrl,
    keyHash: await hashLinkedChannelKey(input.key, comparisonType),
    siteType,
    targets: [],
    sourceDeleted: false,
  }
  let cursor: string | undefined
  const cursors = new Set<string>()
  const seen = new Set<string>()
  let received = 0
  const collections = workspace.cleanupSuccessRequiresReadback
    ? new Set<string>()
    : undefined
  do {
    const page = await runCleanupOperation(workspace, (options) =>
      workspace.list(
        { cursor },
        {
          ...options,
          linkedKeyCleanupBaseUrl: input.baseUrl,
          ...(collections && { linkedKeyCleanupCollections: collections }),
        },
      ),
    )
    received += page.items.length
    for (const item of page.items) {
      const urls = item.keyCleanupBaseUrls ?? []
      if (urls.some((url) => url.trim()) && !matchesUrl(urls, input.baseUrl))
        continue
      const identity = getManagedResourceRefKey(item.ref)
      if (seen.has(identity)) continue
      seen.add(identity)
      const credentials = await runCleanupOperation(workspace, (options) =>
        workspace.openKeyCleanup!(item.ref, {
          ...options,
          linkedKeyCleanupBaseUrl: input.baseUrl,
        }),
      )
      if (
        credentials.baseUrls &&
        !matchesUrl(credentials.baseUrls, input.baseUrl)
      )
        continue
      // A fresh source reveal may omit the prefix that was added for export.
      if (
        (credentials.keyRefs?.length || credentials.matchSourceKeyFormats) &&
        !task.alternateKeyHash
      ) {
        const alternate = alternateSourceKey(input.key, input.source)
        if (alternate)
          task.alternateKeyHash = await hashLinkedChannelKey(
            alternate,
            siteType,
          )
      }
      if (!(await matchingIndices(credentials, task, comparisonType)).length)
        continue
      // An unresolved endpoint matters only if this pool contains the source key.
      if (!credentials.baseUrls)
        throw new ManagedResourceError({
          code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
        })
      task.targets.push({ ref: item.ref, name: item.displayName })
    }
    cursor = page.nextCursor
    if (cursor && cursors.has(cursor))
      throw new ManagedResourceError({
        code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
      })
    if (cursor) cursors.add(cursor)
    if (!cursor && page.total !== undefined && received < page.total)
      throw new ManagedResourceError({
        code: MANAGED_RESOURCE_FAILURE_CODES.Unavailable,
      })
  } while (cursor)
  if (!task.targets.length) return null
  if (collections?.size) task.readableCollections = [...collections]
  try {
    await saveTask(task)
  } catch {
    throw new LinkedChannelCleanupPrepareError(
      LINKED_CHANNEL_CLEANUP_PREPARE_REASONS.SaveFailed,
    )
  }
  return task
}

/** Reconcile an interrupted source deletion before retrying remote cleanup. */
async function sourceIsAbsent(
  task: LinkedChannelCleanupTask,
): Promise<boolean> {
  const account = (await accountQueries.getAllAccounts()).find(
    (item) => item.id === task.source.accountId,
  )
  if (
    !account ||
    !matchesUrl([account.site_url], task.source.accountBaseUrl ?? task.baseUrl)
  )
    return false
  const { request } = createAccountApiRequestFromStoredAccount(account)
  const capability = getSiteTypeCapabilities(account.site_type).account
  if (task.source.ref) {
    const ref = task.source.ref
    if (
      ref.siteType !== account.site_type ||
      !capability?.keyResourceManagement
    )
      return false
    const session = await capability.keyResourceManagement.open({
      account: { id: account.id, siteType: account.site_type },
      request,
    })
    const collection = await session.openCollection(ref.scopeKey)
    try {
      await collection.get(ref)
      return false
    } catch (error) {
      if (
        error instanceof AccountKeyResourceError &&
        error.failure.code === ACCOUNT_KEY_RESOURCE_FAILURE_CODES.NotFound
      )
        return true
      throw error
    }
  }
  if (task.source.tokenId === undefined || !capability?.keyResourceManagement)
    return false
  const session = await capability.keyResourceManagement.open({
    account: { id: account.id, siteType: account.site_type },
    request,
  })
  const scope = await session.resolveDefaultScope()
  const collection = await session.openCollection(scope.scopeKey)
  // Persisted cleanup tasks can still contain numeric IDs from before native resources.
  return !(await collectAccountKeyResourceInventory(collection)).some(
    (resource) => resource.runtimeKey?.legacyTokenId === task.source.tokenId,
  )
}

/** Repeated anonymous slots must each have a counterpart in the new inventory. */
function containsSlots(actual: readonly string[], required: readonly string[]) {
  const remaining = new Map<string, number>()
  for (const key of actual) remaining.set(key, (remaining.get(key) ?? 0) + 1)
  return required.every((key) => {
    const count = remaining.get(key) ?? 0
    if (!count) return false
    remaining.set(key, count - 1)
    return true
  })
}

/** Bind native inventory checks to the persisted target, including explicit retries. */
function createCleanupProof(
  task: LinkedChannelCleanupTask,
  target: LinkedChannelCleanupTask["targets"][number],
  comparisonType: ManagedSiteType | AccountSiteType,
): NonNullable<ResourceOperationOptions["linkedKeyCleanupProof"]> {
  return {
    async retainSlots(keys, removedKeys) {
      await saveTask(task, {
        ref: target.ref,
        retainedSlotHashes: await Promise.all(keys.map(hashLiteralKey)),
        removalSlotHashes: await Promise.all(removedKeys.map(hashLiteralKey)),
      })
    },
    async verifySlots(keys) {
      if (!target.retainedSlotHashes) return
      const hashes = await Promise.all(keys.map(hashLiteralKey))
      // The selected slots are still present, so this proof's write is not in effect.
      if (
        target.removalSlotHashes?.length &&
        containsSlots(hashes, target.removalSlotHashes)
      )
        return
      if (!containsSlots(hashes, target.retainedSlotHashes))
        throw new ManagedResourceError({
          code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged,
        })
    },
    async verifyAbsence(rows, targetResourceId) {
      // Other planned rows have their own cleanup. Always inspect this target
      // locator and any unplanned locator for the same endpoint.
      const keys = rows.flatMap(({ resourceId, keys }) =>
        task.targets.some((target) => target.ref.resourceId === resourceId) &&
        (!targetResourceId || targetResourceId !== resourceId)
          ? []
          : keys,
      )
      const matches = await matchingIndices(
        {
          keys,
          confirmedEmpty: true,
          allowEmptyKeys: true,
          matchSourceKeyFormats: true,
        },
        task,
        comparisonType,
      )
      if (matches.length)
        throw new ManagedResourceError({
          code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged,
        })
    },
  }
}

/** Save CLIProxyAPI collection evidence as soon as each sibling read succeeds. */
function persistReadableCollection(
  task: LinkedChannelCleanupTask,
  collections: Set<string>,
) {
  return async (kind: string) => {
    if (!collections.has(kind)) return
    const readableCollections = [...collections]
    await saveTask({ ...task, readableCollections })
    task.readableCollections = readableCollections
  }
}

/** Re-read a target, remove only matching credentials, and confirm the resulting state. */
async function cleanTarget(
  workspace: ManagedResourceWorkspace,
  task: LinkedChannelCleanupTask,
  target: LinkedChannelCleanupTask["targets"][number],
) {
  const { ref } = target
  const comparisonType = cleanupComparisonType(
    workspace,
    task.siteType,
    task.source,
  )
  const proof = workspace.cleanupSuccessRequiresReadback
    ? createCleanupProof(task, target, comparisonType)
    : undefined
  const collections = proof ? new Set(task.readableCollections) : undefined
  const withCleanupContext = async <T>(
    action: (options: ResourceOperationOptions) => Promise<T>,
  ) => {
    try {
      return await runCleanupOperation(workspace, (options) =>
        action({
          ...options,
          linkedKeyCleanupBaseUrl: task.baseUrl,
          ...(proof &&
            collections && {
              linkedKeyCleanupProof: proof,
              linkedKeyCleanupCollections: collections,
              linkedKeyCleanupCollectionRead: persistReadableCollection(
                task,
                collections,
              ),
            }),
        }),
      )
    } finally {
      // Even a failed proof may have seen a newly supported collection.
      if (
        collections &&
        collections.size > (task.readableCollections?.length ?? 0)
      ) {
        task.readableCollections = [...collections]
        await saveTask(task)
      }
    }
  }
  try {
    const current = await withCleanupContext((options) =>
      workspace.openKeyCleanup!(ref, options),
    )
    if (!matchesUrl(current.baseUrls, task.baseUrl))
      throw new ManagedResourceError({
        code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged,
      })
    const indices = await matchingIndices(current, task, comparisonType)
    if (!indices.length) {
      if (proof) {
        await withCleanupContext((options) =>
          workspace.openKeyCleanup!(ref, {
            ...options,
            linkedKeyCleanupVerifyAbsence: true,
          }),
        )
      }
      return
    }
    // A native pool can own the last-key decision from its locked inventory.
    const removeWholeChannel =
      !current.keyRefs &&
      (current.removeWholeChannel ?? indices.length === current.keys.length)
    // A mandatory fresh read supersedes even a locked NotFound if the row returns.
    let failure: unknown
    const previousProof = {
      ref,
      retainedSlotHashes: target.retainedSlotHashes,
      removalSlotHashes: target.removalSlotHashes,
    }
    try {
      const result = await withCleanupContext((options) =>
        removeWholeChannel
          ? workspace.delete(ref, options)
          : current.remove(indices, options),
      )
      if (proof && result.outcome === MANAGED_SITE_MUTATION_OUTCOMES.Rejected)
        await saveTask(task, previousProof)
      if (
        result.outcome === MANAGED_SITE_MUTATION_OUTCOMES.Succeeded &&
        !workspace.cleanupSuccessRequiresReadback
      )
        return
      if (result.outcome !== MANAGED_SITE_MUTATION_OUTCOMES.Succeeded)
        failure = new ManagedResourceError({
          code: MANAGED_RESOURCE_FAILURE_CODES.MutationStateUncertain,
        })
    } catch (error) {
      if (!workspace.cleanupSuccessRequiresReadback) failure = error
    }
    try {
      const after = await withCleanupContext((options) =>
        workspace.openKeyCleanup!(ref, {
          ...options,
          ...(proof && { linkedKeyCleanupVerifyAbsence: true }),
        }),
      )
      if (
        !matchesUrl(after.baseUrls, task.baseUrl) ||
        (await matchingIndices(after, task, comparisonType)).length
      )
        throw (
          failure ??
          new ManagedResourceError({
            code: MANAGED_RESOURCE_FAILURE_CODES.MutationStateUncertain,
          })
        )
      const retained = current.keys.filter(
        (_, index) => !indices.includes(index),
      )
      const missingRetainedSlot = current.allowEmptyKeys
        ? !containsSlots(after.keys, retained)
        : retained.some((key) => !after.keys.includes(key))
      if (missingRetainedSlot)
        throw new ManagedResourceError({
          code: MANAGED_RESOURCE_FAILURE_CODES.ResourceChanged,
        })
    } catch (error) {
      if (
        error instanceof ManagedResourceError &&
        error.failure.code === MANAGED_RESOURCE_FAILURE_CODES.NotFound
      )
        return
      throw error
    }
  } catch (error) {
    if (
      error instanceof ManagedResourceError &&
      error.failure.code === MANAGED_RESOURCE_FAILURE_CODES.NotFound
    )
      return
    throw error
  }
}

/** Independent targets remain retryable after partial failure or extension restart. */
export async function runLinkedChannelCleanup(
  task: LinkedChannelCleanupTask,
  sourceDeleted = false,
) {
  return withExtensionStorageWriteLock(
    `linked-channel-cleanup:${task.id}`,
    () =>
      withCleanupActivity(task.id, async () => {
        const stored = (await getLinkedChannelCleanupTasks()).find(
          (item) => item.id === task.id,
        )
        if (!stored) return
        task = stored
        if (
          !task.sourceDeleted &&
          !sourceDeleted &&
          !(await sourceIsAbsent(task))
        )
          return
        task.sourceDeleted = true
        await saveTask(task)
        const registration = getManagedResourceRegistration(
          task.siteType,
          "channel",
        )
        const workspace = registration
          ? await bounded((options) => registration.open(options))
          : null
        if (!workspace?.openKeyCleanup) return
        for (const target of [...task.targets]) {
          try {
            await withExtensionStorageWriteLock(
              `linked-channel-cleanup-resource:${getManagedResourceRefKey(target.ref)}`,
              async () => {
                const latest = (await getLinkedChannelCleanupTasks()).find(
                  (item) => item.id === task.id,
                )
                const current = latest?.targets.find(
                  (item) =>
                    getManagedResourceRefKey(item.ref) ===
                    getManagedResourceRefKey(target.ref),
                )
                if (!latest || !current) return
                task = latest
                await cleanTarget(workspace, task, current)
                await completeTarget(task, current)
              },
            )
          } catch {
            /* Keep the exact pending target for an explicit retry. */
          }
        }
      }),
  )
}

/** Finish source deletion successfully even when remote cleanup remains pending. */
export async function finishLinkedChannelCleanup(
  task: LinkedChannelCleanupTask | null,
): Promise<LinkedChannelCleanupOutcome> {
  if (!task) return { pendingTargetsCount: 0 }
  try {
    await runLinkedChannelCleanup(task, true)
  } catch {
    // Even after an execution error, the saved targets can confirm what remains.
  }
  let remaining: LinkedChannelCleanupTask | undefined
  try {
    remaining = (await getLinkedChannelCleanupTasks()).find(
      (item) => item.id === task.id,
    )
  } catch {
    // The source delete already completed. Keep that fact separate from an
    // unavailable cleanup readback so the caller can close the delete flow.
    return { pendingTargetsCount: 0, cleanupStatus: "unconfirmed" }
  }
  return {
    pendingTargetsCount: remaining?.targets.length ?? 0,
    ...(remaining?.targets.length
      ? { pendingTaskId: remaining.id, siteType: remaining.siteType }
      : {}),
  }
}
