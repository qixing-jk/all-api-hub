import type { AccountBrowserSessionScope } from "~/services/accountBrowserSession"
import type { BrowserResyncedToken } from "~/services/accountBrowserSession/resyncToken"
import type {
  AccountData,
  RefreshAccountResult,
  ApiServiceAccountRequest as RefreshRequest,
} from "~/services/accounts/accountDataModel"
import { determineHealthStatus } from "~/services/accounts/accountHealth"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import { ACCOUNT_REFRESH_FAILURE_MODES } from "~/services/accounts/refresh/constants"
import {
  SAVED_READ_PLANS,
  type SavedReadPlan,
} from "~/services/apiAdapters/contracts/accountRefresh"
import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import {
  getSavedCookieHeader,
  UnchangedRejectedCookieError,
  type createCookieOperationSession,
} from "~/services/apiTransport/cookieOperationSession"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { STORAGE_LOCKS } from "~/services/core/storageKeys"
import { withExtensionStorageWriteLock } from "~/services/core/storageWriteLock"
import { AuthTypeEnum, SiteHealthStatus } from "~/types"
import { t } from "~/utils/i18n/core"

type IsCurrent = () => Promise<boolean>

const SAVED_READ_OWNERS = {
  Native: "native",
  Manual: "manual",
  Shared: "shared",
} as const

const MANUAL_READ_REASONS = {
  NotAdmitted: "notAdmitted",
  UnsupportedAuth: "unsupportedAuth",
  MissingIdentity: "missingIdentity",
  AlreadyUsingBrowser: "alreadyUsingBrowser",
  UnavailablePartition: "unavailablePartition",
} as const

/** Keep each manual outcome discriminated by the exact reason. */
function manualRead<
  Reason extends (typeof MANUAL_READ_REASONS)[keyof typeof MANUAL_READ_REASONS],
>(reason: Reason) {
  return { owner: SAVED_READ_OWNERS.Manual, reason } as const
}

type CookieReads<Profile> = {
  /** Keep the permission guidance of providers that already offered browser recovery. */
  reportRecoveryPermissionFailure?: boolean
  canReEnable?: (data: AccountData) => boolean
  healthStatus?: (
    profile: Profile,
  ) => RefreshAccountResult["healthStatus"] | undefined
  session: Pick<
    ReturnType<typeof createCookieOperationSession>,
    "withSession" | "forFollowUp"
  >
  identity: (request: RefreshRequest) => Promise<Profile>
  readBalance: (
    request: RefreshRequest,
    profile: Profile,
  ) => Promise<AccountData>
  isRejected: (error: unknown) => boolean
}

type TokenReads<Profile> = {
  identity: (request: RefreshRequest) => Promise<Profile>
  readBalance: (
    request: RefreshRequest,
    profile: Promise<Profile>,
  ) => Promise<AccountData>
  isRejected: (error: unknown) => boolean
  browserToken: (
    request: RefreshRequest,
    expected: string,
    browserContext: AccountBrowserSessionScope,
  ) => Promise<BrowserResyncedToken | null>
}

type Observation = {
  canReEnable?: boolean
  healthStatus?: RefreshAccountResult["healthStatus"]
  data: AccountData
  checkInRequest?: ApiServiceRequest
  authUpdate?: Pick<BrowserResyncedToken, "accessToken" | "username">
}

/** An account-bound read cannot be published or recorded as history. */
export class SavedReadIdentityError extends ApiError {}

/** Only pre-existing credentials may tolerate a legacy response with no profile ID. */
export function verifySavedReadIdentity(
  id: unknown,
  expected: string | null,
  requireId: boolean,
) {
  const actual = normalizeAccountIdentity(id)
  if ((!actual && requireId) || (actual && expected && actual !== expected)) {
    throw new SavedReadIdentityError(
      actual
        ? t("accountDialog:messages.autoDetectIdentityMismatch")
        : t("messages:errors.api.invalidResponseFormat"),
      undefined,
      undefined,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )
  }
}

/** Check both the caller and the shared operation deadline before further work. */
function checkCancellation(request: RefreshRequest) {
  request.abortSignal?.throwIfAborted()
  request.abortDeadline?.signal.throwIfAborted()
}

/**
 * Resolve the protocol's saved-refresh admission without taking a lock or reading a session.
 * Browser permissions, origin and identity must still pass their live checks.
 */
export function resolveSavedReadPlan(
  plan: SavedReadPlan | undefined,
  request: RefreshRequest,
) {
  if (!plan || plan.source === "current")
    return {
      owner: SAVED_READ_OWNERS.Native,
      reason: "adapterManaged",
    } as const
  if (
    !request.accountId?.trim() ||
    request.allowAccountCredentialRecovery !== true
  )
    return manualRead(MANUAL_READ_REASONS.NotAdmitted)
  if (request.auth.authType !== plan.authType)
    return manualRead(MANUAL_READ_REASONS.UnsupportedAuth)
  if (!normalizeAccountIdentity(request.auth.userId))
    return manualRead(MANUAL_READ_REASONS.MissingIdentity)
  if (plan.authType === AuthTypeEnum.Cookie && !getSavedCookieHeader(request))
    return manualRead(MANUAL_READ_REASONS.AlreadyUsingBrowser)
  const context = request.fetchContext
  if (
    plan.authType === AuthTypeEnum.AccessToken
      ? context?.incognito || context?.cookieStoreId
      : context?.incognito && !context.cookieStoreId
  )
    return manualRead(MANUAL_READ_REASONS.UnavailablePartition)
  return { owner: SAVED_READ_OWNERS.Shared, ...plan } as const
}

/** A superseded request must not publish even a failed health observation. */
export class SupersededSavedReadError extends Error {}

/** Revalidate the saved account between independent reads, including time spent awaiting storage. */
async function assertCurrentRead(
  request: RefreshRequest,
  isCurrent?: IsCurrent,
) {
  checkCancellation(request)
  if (isCurrent && !(await isCurrent())) throw new SupersededSavedReadError()
  checkCancellation(request)
}

/** Serialize recovery for this account without holding the account data transaction. */
function recoverCurrentRead(
  request: RefreshRequest,
  isCurrent: IsCurrent | undefined,
  recover: () => Promise<Observation | null>,
) {
  return runAbortableTask(
    () =>
      withExtensionStorageWriteLock(
        `${STORAGE_LOCKS.ACCOUNT_CREDENTIAL_RECOVERY}:${request.accountId}`,
        async () => {
          await assertCurrentRead(request, isCurrent)
          const recovered = await recover()
          await assertCurrentRead(request, isCurrent)
          return recovered
        },
      ),
    { signals: [request.abortSignal, request.abortDeadline?.signal] },
  )
}

/** Preserve provider warnings while invalidating only unverified observations. */
function savedReadFailure(
  error: unknown,
  recovering: boolean,
  plan: SavedReadPlan,
  isRejected: (error: unknown) => boolean,
): RefreshAccountResult {
  const mismatch =
    error instanceof ApiError &&
    error.code === API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH
  const expiredToken =
    plan.authType === AuthTypeEnum.AccessToken && isRejected(error)
  const healthStatus = mismatch
    ? { status: SiteHealthStatus.Warning, message: error.message }
    : expiredToken && error instanceof Error
      ? {
          status: SiteHealthStatus.Warning,
          message: t("account:healthStatus.httpError", {
            statusCode: 401,
            message: error.message,
          }),
        }
      : determineHealthStatus(error)
  return {
    success: false,
    healthStatus,
    ...(recovering || mismatch || expiredToken
      ? { failureMode: ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount }
      : {}),
  }
}

/**
 * Only this saved refresh may replay a rejected read. Identity probes and
 * replacement reads run without nested admission. Failures publish no data.
 */
function defineSavedRead(
  plan: SavedReadPlan,
  isRejected: (error: unknown) => boolean,
  read: (
    request: RefreshRequest,
    expected: string | null,
    replacement: boolean,
    isCurrent?: IsCurrent,
  ) => Promise<Observation | null>,
) {
  const refreshAccount = async (
    request: RefreshRequest,
    isCurrent?: IsCurrent,
  ): Promise<RefreshAccountResult> => {
    const expected = normalizeAccountIdentity(request.auth.userId)
    const scoped = { ...request, allowAccountCredentialRecovery: false }
    let recovering = false
    try {
      checkCancellation(scoped)
      let observation: Observation | null
      try {
        observation = await read(scoped, expected, false, isCurrent)
      } catch (error) {
        if (
          !isRejected(error) ||
          resolveSavedReadPlan(plan, request).owner !== SAVED_READ_OWNERS.Shared
        )
          throw error
        checkCancellation(scoped)
        recovering = true
        observation = await recoverCurrentRead(scoped, isCurrent, () =>
          read(scoped, expected, true, isCurrent),
        )
        if (!observation) throw error
      }
      if (!observation) throw new Error("Missing account observation")
      checkCancellation(scoped)
      return {
        success: true,
        ...observation,
        healthStatus: observation.healthStatus ?? {
          status: SiteHealthStatus.Healthy,
          message: t("account:healthStatus.normal"),
        },
      }
    } catch (error) {
      if (error instanceof SupersededSavedReadError) throw error
      return savedReadFailure(error, recovering, plan, isRejected)
    }
  }
  return Object.assign(refreshAccount, { savedRead: plan })
}

/** Share saved-read cancellation and identity safeguards without selecting a second session. */
export function defineCurrentCookieRefresh<Profile extends { id: unknown }>(
  protocol: Pick<CookieReads<Profile>, "identity" | "readBalance"> & {
    withSession?: CookieReads<Profile>["session"]["withSession"]
  },
) {
  return defineSavedRead(
    SAVED_READ_PLANS.CurrentCookie,
    () => false,
    async (request, expected, _replacement, isCurrent) => {
      const read = async (scoped: RefreshRequest) => {
        const identity = await protocol.identity(scoped)
        verifySavedReadIdentity(identity?.id, expected, true)
        await assertCurrentRead(scoped, isCurrent)
        return { data: await protocol.readBalance(scoped, identity) }
      }
      return protocol.withSession
        ? protocol.withSession(request, read)
        : read(request)
    },
  )
}

/** A rejected saved Cookie may borrow a verified, URL-scoped snapshot for this refresh only. */
export function defineCookieAccountRefresh<Profile extends { id: unknown }>(
  protocol: CookieReads<Profile>,
) {
  return defineSavedRead(
    { ...SAVED_READ_PLANS.Cookie },
    protocol.isRejected,
    async (request, expected, borrowed, isCurrent) => {
      const rejectedHeader = borrowed
        ? getSavedCookieHeader(request)
        : undefined
      const attempt = borrowed
        ? {
            ...request,
            auth: {
              ...request.auth,
              cookie: undefined,
              accessToken: undefined,
            },
            cookieAuthSessionCookie: undefined,
          }
        : request
      const observation = protocol.session.withSession(
        attempt,
        async (scoped) => {
          if (!getSavedCookieHeader(scoped))
            await assertCurrentRead(scoped, isCurrent)
          const identity = await protocol.identity(scoped)
          verifySavedReadIdentity(identity?.id, expected, true)
          await assertCurrentRead(scoped, isCurrent)
          const data = await protocol.readBalance(scoped, identity)
          return {
            data,
            ...(protocol.canReEnable
              ? { canReEnable: protocol.canReEnable(data) }
              : {}),
            ...(protocol.healthStatus
              ? { healthStatus: protocol.healthStatus(identity) }
              : {}),
            ...(borrowed
              ? { checkInRequest: protocol.session.forFollowUp(scoped) }
              : {}),
          }
        },
        rejectedHeader,
      )
      if (!borrowed) return observation
      // Preserve the site's own sign-out reason if the browser cannot supply
      // a different credential. An actual retry still reports its own result.
      return observation.catch((error) => {
        if (error instanceof UnchangedRejectedCookieError) return null
        if (
          error instanceof ApiError &&
          error.code === API_ERROR_CODES.COOKIE_PERMISSION_REQUIRED &&
          !protocol.reportRecoveryPermissionFailure
        )
          return null
        throw error
      })
    },
  )
}

/**
 * The page claim only filters candidates. A replacement token must prove
 * ownership before starting statistics. Existing tokens retain parallel reads.
 */
export function defineBrowserTokenAccountRefresh<
  Profile extends { id: unknown },
>(protocol: TokenReads<Profile>) {
  return defineSavedRead(
    { ...SAVED_READ_PLANS.AccessToken },
    protocol.isRejected,
    async (request, expected, replacement, isCurrent) => {
      if (!replacement) {
        const profile = protocol.identity(request)
        const [user, data] = await Promise.all([
          profile,
          protocol.readBalance(request, profile),
        ])
        verifySavedReadIdentity(user?.id, expected, false)
        return { data }
      }
      if (!expected) return null
      // The plan only admits the ordinary default partition. Filter before
      // reading tab contents, even when another partition has the same user.
      const candidate = await protocol.browserToken(request, expected, {
        incognito: false,
        defaultCookieStoreOnly: true,
      })
      await assertCurrentRead(request, isCurrent)
      if (
        !candidate ||
        normalizeAccountIdentity(candidate.userId) !== expected ||
        !candidate.accessToken.trim() ||
        candidate.accessToken.trim() === request.auth.accessToken?.trim()
      )
        return null
      const { accessToken, username } = candidate
      const scoped = {
        ...request,
        auth: { ...request.auth, accessToken, cookie: undefined },
        cookieSession: undefined,
        cookieAuthSessionCookie: undefined,
      }
      const profile = await protocol.identity(scoped)
      verifySavedReadIdentity(profile?.id, expected, true)
      await assertCurrentRead(scoped, isCurrent)
      const data = await protocol.readBalance(scoped, Promise.resolve(profile))
      return {
        data,
        authUpdate: { accessToken, ...(username ? { username } : {}) },
      }
    },
  )
}
