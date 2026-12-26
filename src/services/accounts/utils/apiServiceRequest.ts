import { resolveDeploymentApiOrigin } from "~/constants/deploymentApiOrigins"
import type { AccountSiteType } from "~/constants/siteType"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile"
import {
  bindSavedAccountRequest,
  shouldDecorateAccountApiRequestWithAuthSession,
  type SavedAccountRequestIntent,
} from "~/services/accounts/accountSiteProfile/authSession"
import { getInHandResourceSecret } from "~/services/accounts/keys/accountKeyAuthenticationSecret"
import { buildAccountKeyResourceOpenInput } from "~/services/accounts/keys/accountKeyResourceOpenInput"
import {
  ACCOUNT_RUNTIME_KEY_STATUSES,
  AccountRuntimeKeySecretUnavailableError,
  buildAccountKeyResourceRuntimeKeyFromFacts,
  buildAccountRuntimeKeyAccount,
  buildServiceCredentialRuntimeKey,
  deriveServiceCredentialRuntimeKeyFields,
  formatAccountRuntimeKeySecretForSite,
  getAccountRuntimeKeyLocator,
  hasLinkedRuntimeKeySecret,
  isAccountKeyResourceRuntimeKey,
  isServiceCredentialRuntimeKey,
  type AccountKeyResourceRuntimeKey,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { accountRuntimeKeySecretCache } from "~/services/accounts/keys/accountRuntimeKeySecretCache"
import { getKeyReadExecutionScope } from "~/services/accountTokens/tokenKeyResolver"
import {
  ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS,
  AccountKeyResourceError,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as keyFailures,
  type AccountKeyResourceCapability,
  type AccountRuntimeKeyResolution,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  getInventorySecretAvailability,
  INVENTORY_SECRET_AVAILABILITIES,
} from "~/services/apiAdapters/contracts/inventorySecret"
import type { InviteLinkCapability } from "~/services/apiAdapters/contracts/inviteLink"
import type { ServiceCredentialCapability } from "~/services/apiAdapters/contracts/serviceCredential"
import type { SiteTypeCapabilities } from "~/services/apiAdapters/contracts/siteTypeCapabilities"
import { collectAccountKeyResourceInventory } from "~/services/apiAdapters/nativeResources/accountKeyResourceInventory"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import type { AccountRuntimeKeySecretEvidence } from "~/services/apiCredentialProfiles/accountImport/accountRuntimeKeyEvidence"
import {
  ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES,
  getLinkedProfileSnapshot,
  resolveAssociatedProfileSecret,
  withLinkedRuntimeKeyActions,
} from "~/services/apiCredentialProfiles/accountImport/accountRuntimeKeyRecovery"
import type { Sub2ApiAuthSessionRequest } from "~/services/apiService/sub2api/auth/authSession"
import {
  createDeferredAbortDeadline,
  runAbortableTask,
} from "~/services/apiTransport/abortableTask"
import type { RequestScheduling } from "~/services/apiTransport/requestScheduling"
import { isSafariNativeCookieEnabled } from "~/services/apiTransport/safariNativeCookie"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { normalizeInviteLinkError } from "~/services/inviteLinks/errors"
import {
  createAutomaticProtectionBypassExecution,
  PROTECTION_BYPASS_AUTOMATIC_FEATURES,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  type ProtectionBypassExecution,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, type DisplaySiteData, type SiteAccount } from "~/types"
import { getCurrentTempWindowRequestSource } from "~/utils/browser/tempWindowRequestSource"

export { AccountRuntimeKeySecretUnavailableError }

const hasNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0

const createMissingInviteLinkCapabilityError = (siteType: string): Error =>
  new Error(`inviteLink is not implemented for ${siteType}`)

export const requireDisplayAccountInviteLink = (
  account: Pick<DisplaySiteData, "siteType">,
  inviteLink: InviteLinkCapability | undefined,
): InviteLinkCapability => {
  if (!inviteLink) {
    throw createMissingInviteLinkCapabilityError(account.siteType)
  }

  return inviteLink
}

const ACCOUNT_CONTEXT_ERRORS = {
  MissingAccountId: "MISSING_ACCOUNT_ID",
  AccountNotFound: "ACCOUNT_NOT_FOUND",
  MissingBaseUrl: "MISSING_BASE_URL",
  MissingUserId: "MISSING_USER_ID",
  MissingCredential: "MISSING_CREDENTIAL",
} as const

export class StoredAccountApiContextError extends Error {
  readonly code: (typeof ACCOUNT_CONTEXT_ERRORS)[keyof typeof ACCOUNT_CONTEXT_ERRORS]

  constructor(code: StoredAccountApiContextError["code"], message: string) {
    super(message)
    this.name = "StoredAccountApiContextError"
    this.code = code
  }
}

export interface DisplayAccountApiSnapshot {
  id: DisplaySiteData["id"]
  name?: DisplaySiteData["name"]
  siteType: DisplaySiteData["siteType"]
  baseUrl: DisplaySiteData["baseUrl"]
  authType: DisplaySiteData["authType"]
  userId: DisplaySiteData["userId"]
  token: DisplaySiteData["token"]
  cookieAuthSessionCookie?: DisplaySiteData["cookieAuthSessionCookie"]
  /** Second static credential for sites whose console splits capabilities. */
  aimlApiKey?: string
  tagIds?: DisplaySiteData["tagIds"]
}

interface AccountApiContext {
  accountId: string
  siteType: AccountSiteType
  request: ApiServiceRequest | Sub2ApiAuthSessionRequest
}

interface DisplayAccountApiCapabilityContext extends AccountApiContext {
  capabilities: SiteTypeCapabilities
  inviteLink?: InviteLinkCapability
  accountKeyResources?: AccountKeyResourceCapability
  serviceCredential: ServiceCredentialCapability | undefined
}

interface StoredAccountApiRequestSource {
  id: SiteAccount["id"]
  site_url: SiteAccount["site_url"]
  site_type: SiteAccount["site_type"]
  authType: SiteAccount["authType"]
  account_info: SiteAccount["account_info"]
  cookieAuth?: SiteAccount["cookieAuth"]
  aimlApiAuth?: SiteAccount["aimlApiAuth"]
  sub2apiAuth?: SiteAccount["sub2apiAuth"]
}

/** The stored session can issue an access token without a browser login. */
export const hasStoredSub2ApiRefreshToken = (
  account: Pick<SiteAccount, "site_type" | "authType" | "sub2apiAuth">,
): boolean =>
  shouldDecorateAccountApiRequestWithAuthSession(account.site_type) &&
  account.authType === AuthTypeEnum.AccessToken &&
  hasNonEmptyString(account.sub2apiAuth?.refreshToken)

interface AccountApiRequestSource {
  id: unknown
  siteUrl: unknown
  siteType: AccountSiteType
  authType: AuthTypeEnum
  userId: unknown
  accessToken: unknown
  canHydrateRefreshToken?: boolean
  cookie: unknown
  aimlApiKey: unknown
}

const createAccountApiContextFromSource = (
  source: AccountApiRequestSource,
  intent: SavedAccountRequestIntent = API_DIRECT_REQUEST_REASONS.CallerManaged,
): AccountApiContext => {
  if (!hasNonEmptyString(source.id)) {
    throw new StoredAccountApiContextError(
      ACCOUNT_CONTEXT_ERRORS.MissingAccountId,
      "account_api_context_missing_account_id",
    )
  }

  if (!hasNonEmptyString(source.siteUrl)) {
    throw new StoredAccountApiContextError(
      ACCOUNT_CONTEXT_ERRORS.MissingBaseUrl,
      "account_api_context_missing_base_url",
    )
  }

  if (!hasNonEmptyString(source.userId)) {
    throw new StoredAccountApiContextError(
      ACCOUNT_CONTEXT_ERRORS.MissingUserId,
      "account_api_context_missing_user_id",
    )
  }

  const accessToken =
    typeof source.accessToken === "string" ? source.accessToken : ""
  const cookie = typeof source.cookie === "string" ? source.cookie : undefined

  const missingAccessToken =
    source.authType === AuthTypeEnum.AccessToken &&
    !hasNonEmptyString(accessToken) &&
    !source.canHydrateRefreshToken
  const missingCookie =
    source.authType === AuthTypeEnum.Cookie &&
    !getAccountSiteProductProfile(source.siteType, source.siteUrl).auth
      .usesBrowserCookieSession &&
    !hasNonEmptyString(accessToken) &&
    !hasNonEmptyString(cookie)

  if (
    source.authType === AuthTypeEnum.None ||
    missingAccessToken ||
    missingCookie
  ) {
    throw new StoredAccountApiContextError(
      ACCOUNT_CONTEXT_ERRORS.MissingCredential,
      "account_api_context_missing_credential",
    )
  }

  const aimlApiKey =
    typeof source.aimlApiKey === "string" ? source.aimlApiKey.trim() : ""
  const request = bindSavedAccountRequest(
    {
      siteType: source.siteType,
      baseUrl: source.siteUrl,
      ...(aimlApiKey ? { aimlApiKey } : {}),
      managementApiBaseUrl: resolveDeploymentApiOrigin(source.siteUrl),
      accountId: source.id,
      ...(isSafariNativeCookieEnabled() &&
      source.authType === AuthTypeEnum.Cookie &&
      hasNonEmptyString(cookie)
        ? {
            cookieSession: {
              origin: new URL(source.siteUrl).origin,
              cookieHeader: cookie,
            },
          }
        : {}),
      auth: {
        authType: source.authType,
        userId: source.userId,
        accessToken,
        cookie,
      },
    },
    intent,
  )

  return {
    accountId: source.id,
    siteType: source.siteType,
    request,
  }
}

export const createAccountApiRequestFromStoredAccount = (
  account: StoredAccountApiRequestSource,
  options?: {
    allowStoredSub2ApiRefreshToken?: boolean
    protectionBypassExecution?: ProtectionBypassExecution
  },
): AccountApiContext =>
  createAccountApiContextFromSource(
    {
      id: account.id,
      siteUrl: account.site_url,
      siteType: account.site_type,
      authType: account.authType,
      userId: account.account_info?.id,
      accessToken: account.account_info?.access_token ?? "",
      canHydrateRefreshToken:
        options?.allowStoredSub2ApiRefreshToken &&
        hasStoredSub2ApiRefreshToken(account),
      cookie: account.cookieAuth?.sessionCookie,
      aimlApiKey: account.aimlApiAuth?.apiKey ?? "",
    },
    options?.protectionBypassExecution,
  )

/**
 * Build the request DTO for a display account snapshot.
 */
export const createDisplayAccountRequestContext = (
  account: DisplayAccountApiSnapshot,
  execution?: ProtectionBypassExecution,
): AccountApiContext =>
  createAccountApiContextFromSource(
    {
      id: account.id,
      siteUrl: account.baseUrl,
      siteType: account.siteType,
      authType: account.authType,
      userId: account.userId,
      accessToken: account.token,
      cookie: account.cookieAuthSessionCookie,
      aimlApiKey: account.aimlApiKey,
    },
    execution,
  )

/**
 * Resolve the site adapter and request DTO for a display account.
 */
export const createDisplayAccountApiContext = (
  account: DisplayAccountApiSnapshot,
  execution?: ProtectionBypassExecution,
): DisplayAccountApiCapabilityContext => {
  const capabilities = getSiteTypeCapabilities(account.siteType)
  const context = createDisplayAccountRequestContext(account, execution)
  const accountCapabilities = capabilities.account

  return {
    ...context,
    capabilities,
    inviteLink: accountCapabilities?.inviteLink,
    accountKeyResources: accountCapabilities?.keyResourceManagement,
    serviceCredential: accountCapabilities?.serviceCredential,
  }
}

/**
 * Fetches the current invite link for a display account.
 */
export async function fetchDisplayAccountInviteLink(
  account: DisplayAccountApiSnapshot,
  options: {
    abortSignal?: AbortSignal
    requestTimeoutMs?: number
  } = {},
): Promise<string> {
  const abortDeadline =
    typeof options.requestTimeoutMs === "number" &&
    Number.isFinite(options.requestTimeoutMs) &&
    options.requestTimeoutMs > 0
      ? createDeferredAbortDeadline(options.requestTimeoutMs)
      : undefined

  try {
    const { inviteLink, request } = createDisplayAccountApiContext(account)
    return await runAbortableTask(
      async (signal) => {
        const inviteLinkRequest = {
          ...request,
          ...(signal ? { abortSignal: signal } : {}),
          ...(options.requestTimeoutMs !== undefined
            ? { requestTimeoutMs: options.requestTimeoutMs }
            : {}),
          ...(abortDeadline ? { abortDeadline } : {}),
        }

        return await requireDisplayAccountInviteLink(
          account,
          inviteLink,
        ).fetchInviteLink({
          request: inviteLinkRequest,
        })
      },
      { signals: [options.abortSignal, abortDeadline?.signal] },
    )
  } catch (error) {
    throw normalizeInviteLinkError(error)
  } finally {
    abortDeadline?.dispose()
  }
}

export interface ResolveAccountRuntimeKeySecretOptions {
  /** Share provider reads between inventory search and managed-site checks. */
  shareInventoryRead?: boolean
  /** Signals reuse of a pending or completed read without disclosing the value. */
  onInventoryCacheHit?: () => void
  requestScheduling?: RequestScheduling
  abortSignal?: AbortSignal
  protectionBypassExecution?: ProtectionBypassExecution
  secretSource?: AccountRuntimeKeySecretSource
}

export const ACCOUNT_RUNTIME_KEY_SECRET_SOURCES = {
  Auto: "auto",
  Provider: "provider",
  AssociatedProfile: "associated-profile",
  ProviderThenAssociatedProfile: "provider-then-associated-profile",
} as const

type AccountRuntimeKeySecretSource =
  (typeof ACCOUNT_RUNTIME_KEY_SECRET_SOURCES)[keyof typeof ACCOUNT_RUNTIME_KEY_SECRET_SOURCES]

interface AccountKeyReadOptions {
  signal?: AbortSignal
  protectionBypassExecution?: ProtectionBypassExecution
}

/** Key reads inherit the originating feature or use automatic key-management policy. */
export function createDisplayAccountKeyReadContext(
  account: DisplayAccountApiSnapshot,
  options: AccountKeyReadOptions = {},
) {
  const context = createDisplayAccountApiContext(
    account,
    options.protectionBypassExecution ??
      createAutomaticProtectionBypassExecution(
        PROTECTION_BYPASS_AUTOMATIC_FEATURES.KeyManagement,
        PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.UiLifecycle,
        getCurrentTempWindowRequestSource(),
      ),
  )
  if (options.signal) context.request.abortSignal = options.signal
  return context
}

const resolveRequiredAssociatedProfileSecret = async (
  locator: ReturnType<typeof getAccountRuntimeKeyLocator>,
  evidence?: AccountRuntimeKeySecretEvidence,
) => {
  const resolution = evidence
    ? await resolveAssociatedProfileSecret(locator, evidence)
    : await resolveAssociatedProfileSecret(locator)
  if (
    resolution.status !== ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES.Resolved
  ) {
    throw new AccountRuntimeKeySecretUnavailableError(resolution.status)
  }
  return resolution
}

const usesAssociatedProfileByDefault = (
  availability: ReturnType<typeof getInventorySecretAvailability>,
) => availability !== INVENTORY_SECRET_AVAILABILITIES.Recoverable

/**
 * Fetch account runtime keys for verification/model probing flows.
 *
 * Native resource facts expose policy and identity without plaintext. Sites like
 * SharedChat expose an account-bound singleton service credential instead.
 */
export async function fetchDisplayAccountRuntimeKeys(
  account: DisplayAccountApiSnapshot,
  options: AccountKeyReadOptions = {},
): Promise<AccountRuntimeKey[]> {
  const context = createDisplayAccountKeyReadContext(account, options)
  const { accountKeyResources: resources, serviceCredential, request } = context
  const runtimeKeyAccount = buildAccountRuntimeKeyAccount(account)

  let serviceFailure: { error: unknown } | undefined
  const serviceKeys = await readServiceRuntimeKeys(account, context).catch(
    (error: unknown) => {
      if (!resources || options.signal?.aborted) throw error
      serviceFailure = { error }
      return []
    },
  )
  if (resources) {
    try {
      const session = await resources.open(
        { account: runtimeKeyAccount, request },
        options,
      )
      const scope = await session.resolveDefaultScope(options)
      const collection = await session.openCollection(scope.scopeKey, options)
      const facts = await collectAccountKeyResourceInventory(
        collection,
        options,
      )
      accountRuntimeKeySecretCache.syncInventory(account, scope.scopeKey, facts)
      const runtimeKeys = [
        ...serviceKeys,
        ...facts
          .filter((item) => item.runtimeKey)
          .map((item) =>
            buildAccountKeyResourceRuntimeKeyFromFacts(account, item),
          ),
      ]
      if (!runtimeKeys.length && serviceFailure) throw serviceFailure.error
      return withLinkedRuntimeKeyActions(runtimeKeys, resources)
    } catch (error) {
      // Independent runtime credentials stay usable when their management inventory is inaccessible.
      // The native Key Management workspace still reports its own management failure.
      if (
        serviceKeys.length &&
        error instanceof AccountKeyResourceError &&
        [
          keyFailures.ConfigurationRequired,
          keyFailures.PermissionDenied,
          keyFailures.AuthenticationFailed,
        ].some((code) => code === error.failure.code)
      )
        return serviceKeys
      throw error
    }
  }
  if (!serviceCredential)
    throw new AccountKeyResourceError({ code: keyFailures.Unavailable })
  return serviceKeys
}

/** Reads the independent saved service credential without opening management inventory. */
export async function fetchDisplayAccountServiceRuntimeKeys(
  account: DisplayAccountApiSnapshot,
  options: AccountKeyReadOptions = {},
): Promise<AccountRuntimeKey[]> {
  return readServiceRuntimeKeys(
    account,
    createDisplayAccountKeyReadContext(account, options),
  )
}

/** Share the inventory's session and execution when a site also offers a service key. */
async function readServiceRuntimeKeys(
  account: DisplayAccountApiSnapshot,
  { serviceCredential, request }: DisplayAccountApiCapabilityContext,
): Promise<AccountRuntimeKey[]> {
  if (!serviceCredential) return []
  const credential = await serviceCredential.fetch(request)
  return credential.key.trim()
    ? [
        buildServiceCredentialRuntimeKey(
          buildAccountRuntimeKeyAccount(account),
          credential,
          {
            canRotate: typeof serviceCredential.rotate === "function",
          },
        ),
      ]
    : []
}

const resolveProviderAccountKeyResourceSecret = async (
  account: DisplayAccountApiSnapshot,
  runtimeKey: AccountKeyResourceRuntimeKey,
  { accountKeyResources, request }: DisplayAccountApiCapabilityContext,
  signal?: AbortSignal,
): Promise<AccountRuntimeKeyResolution> => {
  if (!accountKeyResources) {
    throw new AccountRuntimeKeySecretUnavailableError(
      "provider-capability-unavailable",
    )
  }

  const operationOptions = signal ? { signal } : undefined
  const session = await accountKeyResources.open(
    buildAccountKeyResourceOpenInput(account, request),
    operationOptions,
  )
  if (!session.runtimeKey) {
    throw new AccountRuntimeKeySecretUnavailableError(
      "provider-resolution-unavailable",
    )
  }

  return session.runtimeKey.resolve(runtimeKey.resourceRef, operationOptions)
}

const requireResolvedProviderAccountKeyResourceSecret = (
  resolution: AccountRuntimeKeyResolution,
) => {
  if (
    resolution.kind === ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Unavailable
  ) {
    throw new AccountRuntimeKeySecretUnavailableError(
      resolution.failure?.code || "provider-resolution-failed",
      resolution.failure?.recoveryHint,
      resolution.failure?.rateLimited,
    )
  }
  if (!resolution.secret.trim()) {
    throw new AccountRuntimeKeySecretUnavailableError("empty-provider-secret")
  }
  return resolution.secret
}

const createSecretResolutionContext = (
  account: DisplayAccountApiSnapshot,
  options: ResolveAccountRuntimeKeySecretOptions,
) => {
  const context = createDisplayAccountKeyReadContext(account, {
    signal: options.abortSignal,
    protectionBypassExecution: options.protectionBypassExecution,
  })
  if (options.requestScheduling) {
    context.request.requestScheduling = options.requestScheduling
  }
  return context
}

/**
 * Resolves a runtime-key clone, using an in-hand secret in automatic mode.
 * Callers that require a fresh provider read select the Provider source.
 */
export async function resolveDisplayAccountRuntimeKeySecret<
  TRuntimeKey extends AccountRuntimeKey,
>(
  account: DisplayAccountApiSnapshot,
  runtimeKey: TRuntimeKey,
  options: ResolveAccountRuntimeKeySecretOptions = {},
): Promise<TRuntimeKey> {
  if (isServiceCredentialRuntimeKey(runtimeKey)) {
    const { serviceCredential, request } = createSecretResolutionContext(
      account,
      options,
    )
    if (!serviceCredential) {
      throw new Error(
        `serviceCredential is not implemented for ${account.siteType}`,
      )
    }

    const credential = await serviceCredential.fetch(request)

    return formatAccountRuntimeKeySecretForSite({
      ...runtimeKey,
      credential,
      ...deriveServiceCredentialRuntimeKeyFields(credential, account.baseUrl),
    })
  }

  if (isAccountKeyResourceRuntimeKey(runtimeKey)) {
    const context = createSecretResolutionContext(account, options)
    const { accountKeyResources } = context
    const source =
      options.secretSource ?? ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.Auto
    const availability = getInventorySecretAvailability(
      accountKeyResources,
      runtimeKey.providerSecretAvailable,
    )
    const resolveAssociated = async () => {
      const associated = await resolveRequiredAssociatedProfileSecret(
        getAccountRuntimeKeyLocator(runtimeKey),
        runtimeKey.keyMask || runtimeKey.secret
          ? { keyMask: runtimeKey.keyMask, runtimeSecret: runtimeKey.secret }
          : undefined,
      )
      if (
        !hasLinkedRuntimeKeySecret(
          associated.secret,
          !usesAssociatedProfileByDefault(availability),
        )
      )
        throw new AccountRuntimeKeySecretUnavailableError(
          "invalid-local-secret",
        )
      return associated
    }
    const resolveProvider = async ({
      signal = options.abortSignal,
      requestScheduling = options.requestScheduling,
    } = {}) => {
      context.request.abortSignal = signal
      context.request.requestScheduling = requestScheduling
      return requireResolvedProviderAccountKeyResourceSecret(
        await resolveProviderAccountKeyResourceSecret(
          account,
          runtimeKey,
          context,
          signal,
        ),
      )
    }
    const projectResolvedRuntimeKey = (
      secret: string,
      linkedProfile?: AccountKeyResourceRuntimeKey["linkedProfile"],
    ) =>
      formatAccountRuntimeKeySecretForSite({
        ...runtimeKey,
        ...(linkedProfile
          ? { baseUrl: linkedProfile.baseUrl, linkedProfile }
          : {}),
        secret,
        status: ACCOUNT_RUNTIME_KEY_STATUSES.Active,
      })

    if (source === ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.Auto) {
      const secret = getInHandResourceSecret(runtimeKey, account.token)
      if (secret) return projectResolvedRuntimeKey(secret)
    }

    if (
      source === ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.AssociatedProfile ||
      (runtimeKey.providerSecretAvailable === false &&
        source ===
          ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.ProviderThenAssociatedProfile) ||
      (source === ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.Auto &&
        usesAssociatedProfileByDefault(availability))
    ) {
      const associated = await resolveAssociated()
      return projectResolvedRuntimeKey(
        associated.secret,
        getLinkedProfileSnapshot(associated.profile),
      )
    }

    if (
      source ===
      ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.ProviderThenAssociatedProfile
    ) {
      try {
        const secret = await resolveProvider()
        return projectResolvedRuntimeKey(secret)
      } catch (providerError) {
        try {
          const associated = await resolveAssociated()
          return projectResolvedRuntimeKey(
            associated.secret,
            getLinkedProfileSnapshot(associated.profile),
          )
        } catch {
          throw providerError
        }
      }
    }

    if (
      options.shareInventoryRead &&
      source === ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.Auto &&
      availability === INVENTORY_SECRET_AVAILABILITIES.Recoverable
    ) {
      const secret = await accountRuntimeKeySecretCache.resolve(
        account,
        runtimeKey,
        resolveProvider,
        {
          executionScope: getKeyReadExecutionScope(context.request),
          onCacheHit: options.onInventoryCacheHit,
          signal: options.abortSignal,
          requestScheduling: options.requestScheduling,
        },
      )
      return projectResolvedRuntimeKey(secret)
    }

    const secret = await resolveProvider()
    return projectResolvedRuntimeKey(secret)
  }

  return runtimeKey
}

/**
 * Guard used by invite-link entry points before enabling fetch/copy actions.
 */
export const canFetchDisplayAccountInviteLink = (
  account: DisplaySiteData | null | undefined,
): account is DisplaySiteData => {
  if (!account || account.disabled === true) {
    return false
  }

  if (!getSiteTypeCapabilities(account.siteType).account?.inviteLink) {
    return false
  }

  try {
    createDisplayAccountRequestContext(account)
    return true
  } catch {
    return false
  }
}
