import { resolveDeploymentApiOrigin } from "~/constants/deploymentApiOrigins"
import type { AccountSiteType } from "~/constants/siteType"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile"
import {
  shouldDecorateAccountApiRequestWithAuthSession,
  withAccountAuthSession,
} from "~/services/accounts/accountSiteProfile/authSession"
import { getAccountKeyAuthenticationSecret } from "~/services/accounts/keys/accountKeyAuthenticationSecret"
import {
  ACCOUNT_RUNTIME_KEY_STATUSES,
  buildAccountKeyResourceRuntimeKeyFromFacts,
  buildAccountRuntimeKeyAccount,
  buildServiceCredentialRuntimeKey,
  deriveServiceCredentialRuntimeKeyFields,
  formatAccountRuntimeKeySecretForSite,
  getAccountRuntimeKeyLocator,
  isAccountKeyResourceRuntimeKey,
  isServiceCredentialRuntimeKey,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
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
import {
  ASSOCIATED_PROFILE_SECRET_RESOLUTION_STATUSES,
  resolveAssociatedProfileSecret,
} from "~/services/apiCredentialProfiles/accountImport/accountRuntimeKeyRecovery"
import type { Sub2ApiAuthSessionRequest } from "~/services/apiService/sub2api/auth/authSession"
import {
  createDeferredAbortDeadline,
  runAbortableTask,
} from "~/services/apiTransport/abortableTask"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import type { RequestScheduling } from "~/services/apiTransport/requestScheduling"
import { isSafariNativeCookieEnabled } from "~/services/apiTransport/safariNativeCookie"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { normalizeInviteLinkError } from "~/services/inviteLinks/errors"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, type DisplaySiteData, type SiteAccount } from "~/types"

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

export class StoredAccountApiContextError extends Error {
  readonly code:
    | "MISSING_ACCOUNT_ID"
    | "ACCOUNT_NOT_FOUND"
    | "MISSING_BASE_URL"
    | "MISSING_USER_ID"
    | "MISSING_CREDENTIAL"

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
): AccountApiContext => {
  if (!hasNonEmptyString(source.id)) {
    throw new StoredAccountApiContextError(
      "MISSING_ACCOUNT_ID",
      "account_api_context_missing_account_id",
    )
  }

  if (!hasNonEmptyString(source.siteUrl)) {
    throw new StoredAccountApiContextError(
      "MISSING_BASE_URL",
      "account_api_context_missing_base_url",
    )
  }

  if (!hasNonEmptyString(source.userId)) {
    throw new StoredAccountApiContextError(
      "MISSING_USER_ID",
      "account_api_context_missing_user_id",
    )
  }

  const accessToken =
    typeof source.accessToken === "string" ? source.accessToken : ""
  const cookie = typeof source.cookie === "string" ? source.cookie : undefined

  if (
    source.authType === AuthTypeEnum.None ||
    (source.authType === AuthTypeEnum.AccessToken &&
      !hasNonEmptyString(accessToken) &&
      !source.canHydrateRefreshToken)
  ) {
    throw new StoredAccountApiContextError(
      "MISSING_CREDENTIAL",
      "account_api_context_missing_credential",
    )
  }

  if (
    source.authType === AuthTypeEnum.Cookie &&
    !getAccountSiteProductProfile(source.siteType).auth
      .usesBrowserCookieSession &&
    !hasNonEmptyString(accessToken) &&
    !hasNonEmptyString(cookie)
  ) {
    throw new StoredAccountApiContextError(
      "MISSING_CREDENTIAL",
      "account_api_context_missing_credential",
    )
  }

  const aimlApiKey =
    typeof source.aimlApiKey === "string" ? source.aimlApiKey.trim() : ""
  const request: ApiServiceRequest = {
    directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
    protectionBypassExecution: undefined,
    siteType: source.siteType,
    baseUrl: source.siteUrl,
    ...(aimlApiKey ? { aimlApiKey } : {}),
    managementApiBaseUrl: resolveDeploymentApiOrigin(source.siteUrl),
    accountId: source.id,
    allowAccountCredentialRecovery: true,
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
  }

  return {
    accountId: source.id,
    siteType: source.siteType,
    request: withAccountAuthSession(source.siteType, request),
  }
}

export const createAccountApiRequestFromStoredAccount = (
  account: StoredAccountApiRequestSource,
  options?: { allowStoredSub2ApiRefreshToken?: boolean },
): AccountApiContext =>
  createAccountApiContextFromSource({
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
  })

/**
 * Build the request DTO for a display account snapshot.
 */
export const createDisplayAccountRequestContext = (
  account: DisplayAccountApiSnapshot,
): AccountApiContext =>
  createAccountApiContextFromSource({
    id: account.id,
    siteUrl: account.baseUrl,
    siteType: account.siteType,
    authType: account.authType,
    userId: account.userId,
    accessToken: account.token,
    cookie: account.cookieAuthSessionCookie,
    aimlApiKey: account.aimlApiKey,
  })

/**
 * Resolve the site adapter and request DTO for a display account.
 */
export const createDisplayAccountApiContext = (
  account: DisplayAccountApiSnapshot,
): DisplayAccountApiCapabilityContext => {
  const capabilities = getSiteTypeCapabilities(account.siteType)
  const context = createDisplayAccountRequestContext(account)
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

interface ResolveAccountRuntimeKeySecretOptions {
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

class AccountRuntimeKeySecretUnavailableError extends Error {
  readonly code = "ACCOUNT_RUNTIME_KEY_SECRET_UNAVAILABLE"

  constructor(readonly reason: string) {
    super(`account_runtime_key_secret_unavailable:${reason}`)
    this.name = "AccountRuntimeKeySecretUnavailableError"
  }
}

const buildRuntimeKeyRequest = (
  request: ApiServiceRequest,
  options: ResolveAccountRuntimeKeySecretOptions,
): ApiServiceRequest =>
  bindApiTransportRequest(
    {
      ...request,
      ...(options.requestScheduling
        ? { requestScheduling: options.requestScheduling }
        : {}),
      ...(options.abortSignal ? { abortSignal: options.abortSignal } : {}),
      ...(options.protectionBypassExecution
        ? { protectionBypassExecution: options.protectionBypassExecution }
        : {}),
    },
    API_DIRECT_REQUEST_REASONS.CallerManaged,
  )

const resolveRequiredAssociatedProfileSecret = async (
  locator: ReturnType<typeof getAccountRuntimeKeyLocator>,
) => {
  const resolution = await resolveAssociatedProfileSecret(locator)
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
  options: {
    signal?: AbortSignal
    protectionBypassExecution?: ProtectionBypassExecution
  } = {},
): Promise<AccountRuntimeKey[]> {
  const { capabilities, serviceCredential, request } =
    createDisplayAccountApiContext(account)
  const runtimeKeyAccount = buildAccountRuntimeKeyAccount(account)

  const resources = capabilities.account?.keyResourceManagement
  let serviceFailure: { error: unknown } | undefined
  const serviceKeys = await fetchDisplayAccountServiceRuntimeKeys(
    account,
    options,
  ).catch((error: unknown) => {
    if (!resources || options.signal?.aborted) throw error
    serviceFailure = { error }
    return []
  })
  if (resources) {
    try {
      const session = await resources.open(
        {
          account: runtimeKeyAccount,
          request: buildRuntimeKeyRequest(request, options),
        },
        options,
      )
      const scope = await session.resolveDefaultScope(options)
      const collection = await session.openCollection(scope.scopeKey, options)
      const facts = await collectAccountKeyResourceInventory(
        collection,
        options,
      )
      const runtimeKeys = [
        ...serviceKeys,
        ...facts
          .filter((item) => item.runtimeKey)
          .map((item) =>
            buildAccountKeyResourceRuntimeKeyFromFacts(account, item),
          ),
      ]
      if (!runtimeKeys.length && serviceFailure) throw serviceFailure.error
      return runtimeKeys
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
  options: { signal?: AbortSignal } = {},
): Promise<AccountRuntimeKey[]> {
  const { serviceCredential, request } = createDisplayAccountApiContext(account)
  if (!serviceCredential) return []
  const credential = await serviceCredential.fetch({
    ...request,
    ...(options.signal ? { abortSignal: options.signal } : {}),
  })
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
  runtimeKey: Extract<AccountRuntimeKey, { source: "account_key_resource" }>,
  accountKeyResources: AccountKeyResourceCapability | undefined,
  request: ApiServiceRequest,
  options: ResolveAccountRuntimeKeySecretOptions,
): Promise<AccountRuntimeKeyResolution> => {
  if (!accountKeyResources) {
    throw new AccountRuntimeKeySecretUnavailableError(
      "provider-capability-unavailable",
    )
  }

  const operationOptions = options.abortSignal
    ? { signal: options.abortSignal }
    : undefined
  const session = await accountKeyResources.open(
    {
      account: {
        id: account.id,
        name: account.name,
        siteType: account.siteType,
      },
      request: buildRuntimeKeyRequest(request, options),
    },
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
    resolution.kind !== ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Resolved ||
    !resolution.secret.trim()
  ) {
    throw new AccountRuntimeKeySecretUnavailableError(
      resolution.kind === ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Unavailable
        ? resolution.failure?.code || "provider-resolution-failed"
        : "empty-provider-secret",
    )
  }
  return resolution.secret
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
    const { serviceCredential, request } =
      createDisplayAccountApiContext(account)
    const resolutionRequest = buildRuntimeKeyRequest(request, options)
    if (!serviceCredential) {
      throw new Error(
        `serviceCredential is not implemented for ${account.siteType}`,
      )
    }

    const credential = await serviceCredential.fetch(resolutionRequest)

    return formatAccountRuntimeKeySecretForSite({
      ...runtimeKey,
      credential,
      ...deriveServiceCredentialRuntimeKeyFields(credential, account.baseUrl),
    })
  }

  if (isAccountKeyResourceRuntimeKey(runtimeKey)) {
    const { accountKeyResources, request } =
      createDisplayAccountApiContext(account)
    const source =
      options.secretSource ?? ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.Auto
    const availability = getInventorySecretAvailability(
      accountKeyResources ?? {
        inventorySecretAvailability:
          INVENTORY_SECRET_AVAILABILITIES.Unavailable,
      },
    )
    const resolveAssociated = async () =>
      resolveRequiredAssociatedProfileSecret(
        getAccountRuntimeKeyLocator(runtimeKey),
      )
    const resolveProvider = async () =>
      requireResolvedProviderAccountKeyResourceSecret(
        await resolveProviderAccountKeyResourceSecret(
          account,
          runtimeKey,
          accountKeyResources,
          request,
          options,
        ),
      )
    const projectResolvedRuntimeKey = (secret: string, baseUrl?: string) =>
      formatAccountRuntimeKeySecretForSite({
        ...runtimeKey,
        ...(baseUrl !== undefined ? { baseUrl } : {}),
        secret,
        status: ACCOUNT_RUNTIME_KEY_STATUSES.Active,
      })

    if (
      source === ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.Auto &&
      hasUsableApiTokenKey(runtimeKey.secret)
    ) {
      return projectResolvedRuntimeKey(runtimeKey.secret)
    }

    // Stored credentials may contain a console session and an API key. Only the
    // provider-selected key may be disclosed, never the storage envelope.
    const accountSecret = runtimeKey.accountCredential
      ? getAccountKeyAuthenticationSecret(account.token, account.siteType)
      : undefined
    if (source === ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.Auto && accountSecret) {
      return projectResolvedRuntimeKey(accountSecret)
    }

    if (
      source === ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.AssociatedProfile ||
      (source === ACCOUNT_RUNTIME_KEY_SECRET_SOURCES.Auto &&
        usesAssociatedProfileByDefault(availability))
    ) {
      const associated = await resolveAssociated()
      return projectResolvedRuntimeKey(
        associated.secret,
        associated.profile.baseUrl,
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
            associated.profile.baseUrl,
          )
        } catch {
          throw providerError
        }
      }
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
