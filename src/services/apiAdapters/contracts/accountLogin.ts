import {
  type ACCOUNT_COOKIE_VALIDATION_REASONS,
  type ACCOUNT_COOKIE_VALIDATION_STATUS,
} from "~/constants/accountCookieValidation"
import {
  type ACCOUNT_LOGIN_CONFIGURATION_KINDS,
  type ACCOUNT_LOGIN_CREDENTIAL_KINDS,
} from "~/constants/accountLogin"
import type {
  AccountLoginMethodId,
  AccountPasswordIdentity,
} from "~/constants/accountLogin"
import type {
  BrowserLoginFailureReason,
  BrowserLoginSessionMode,
  LoginVerificationReason,
} from "~/constants/browserLogin"
import { type BROWSER_LOGIN_STATUS } from "~/constants/browserLogin"
import type { ApiTransportFetchContext } from "~/services/apiTransport/type"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import type { SiteAccount, Sub2ApiAuthConfig } from "~/types"
import type { TempWindowRequestSource } from "~/types/tempWindowFetch"

/** Adapters select their identity fields; login does not require saved API credentials. */
export type AccountLoginTarget = Pick<SiteAccount, "site_url"> &
  Partial<Pick<SiteAccount, "id" | "site_name" | "site_type" | "login">> & {
    account_info: Partial<
      Pick<SiteAccount["account_info"], "id" | "username" | "access_token">
    >
  }

/** Optional effects observed during login; absence does not make login fail. */
export interface AccountLoginEvidence {
  checkedIn?: boolean
  /** This operation issued the returned credential; existing browser sessions omit it. */
  credentialIssued?: boolean
}

/** Captured console credentials retain their provider-owned renewal material. */
export type AccountLoginCredential =
  | { cookie: string; accessToken?: never; sub2apiAuth?: never }
  | { cookie?: never; accessToken: string; sub2apiAuth?: Sub2ApiAuthConfig }

/** Operations owned by a verified login context; valid only during its callback. */
export interface AccountAuthenticatedSession {
  readonly tabId: number
  readonly abortSignal?: AbortSignal
  navigate(
    url: string,
    options?: { reuseCurrentPage?: boolean },
  ): Promise<unknown>
  waitForReadyPage(url: string): Promise<void>
  setVerificationReason(
    reason: LoginVerificationReason,
    allowManualVerification?: boolean,
  ): void
  assertOrigin(): Promise<void>
  sendSiteAction<T = unknown>(
    action: string,
    /** Prepared after page protection clears, immediately before delivery. */
    details?:
      Record<string, unknown> | (() => Promise<Record<string, unknown>>),
    /** Local admission guard for each delivery attempt, including a missing receiver retry. */
    beforeSend?: () => Promise<void>,
  ): Promise<T>
}

export interface AccountLoginRequest {
  /** Stops queued/active login work; local only, never sent to a content script. */
  abortSignal?: AbortSignal
  account: AccountLoginTarget
  /** An ID returned by this adapter's discovery; never interpreted by the caller. */
  methodId: AccountLoginMethodId
  requestId: string
  /**
   * Whether a person is expected to complete the provider sign-in. Absent means
   * one is; a run triggered by an alarm passes `false`.
   */
  attended?: boolean
  /** Fresh login is required only when the task depends on the login action itself. */
  sessionMode?: BrowserLoginSessionMode
  /** Labels login reminders without forcing a fresh website session. */
  checkIn?: boolean
  /** Export the verified login context's credential before that context closes. */
  captureCredential?: boolean
  /** Holds the context and its same-origin queue until this operation settles. */
  onAuthenticated?: (session: AccountAuthenticatedSession) => Promise<void>
}

export interface AccountLoginMethod {
  id: AccountLoginMethodId
  label: string
}

/** Implemented method facts; deployment discovery separately reports current availability. */
export interface AccountLoginMethodDefinition extends AccountLoginMethod {
  /** Uses the browser's current external identity for unattended authentication. */
  browserIdentity?: true
  /** Automatic check-in executes this login method itself. */
  automaticCheckIn?: true
  configuration:
    | { kind: typeof ACCOUNT_LOGIN_CONFIGURATION_KINDS.None }
    | {
        kind: typeof ACCOUNT_LOGIN_CONFIGURATION_KINDS.Password
        identity: AccountPasswordIdentity
      }
  /** Credential this method can export after verifying the target identity. */
  credentialRecovery?: (typeof ACCOUNT_LOGIN_CREDENTIAL_KINDS)[keyof typeof ACCOUNT_LOGIN_CREDENTIAL_KINDS]
}

export type AccountCookieValidationTarget = AccountLoginTarget &
  Partial<Pick<SiteAccount, "cookieAuth">> & {
    abortSignal?: AbortSignal
    protectionBypassExecution?: ProtectionBypassExecution
    tempWindowRequestSource?: TempWindowRequestSource
    fetchContext?: ApiTransportFetchContext
  }

/** A fresh confirmation belongs to one exact draft credential and account scope. */
export type AccountCookieValidationEvidence = {
  cookie: string
  siteUrl: string
  siteType: SiteAccount["site_type"]
  userId: string
}

/** A saved-credential diagnostic is independent of normal account health. */
export type AccountCookieValidationResult =
  | {
      status: Exclude<
        (typeof ACCOUNT_COOKIE_VALIDATION_STATUS)[keyof typeof ACCOUNT_COOKIE_VALIDATION_STATUS],
        typeof ACCOUNT_COOKIE_VALIDATION_STATUS.Unavailable
      >
    }
  | {
      status: typeof ACCOUNT_COOKIE_VALIDATION_STATUS.Unavailable
      reason: (typeof ACCOUNT_COOKIE_VALIDATION_REASONS)[keyof typeof ACCOUNT_COOKIE_VALIDATION_REASONS]
    }

/** Domain outcome shared by browser, native and provider-specific login implementations. */
export type AccountLoginResult =
  | {
      status: typeof BROWSER_LOGIN_STATUS.Authenticated
      /** Verified identity normalized by the adapter, not necessarily a numeric user ID. */
      identity: string
      credential?: AccountLoginCredential
      evidence?: AccountLoginEvidence
    }
  | {
      status:
        | typeof BROWSER_LOGIN_STATUS.Unsupported
        | typeof BROWSER_LOGIN_STATUS.Cancelled
        | typeof BROWSER_LOGIN_STATUS.Failed
        | typeof BROWSER_LOGIN_STATUS.IdentityMismatch
        | typeof BROWSER_LOGIN_STATUS.InteractionRequired
        | typeof BROWSER_LOGIN_STATUS.SessionBusy
        | typeof BROWSER_LOGIN_STATUS.Uncertain
      message?: string
      reason?: BrowserLoginFailureReason
    }

/** Each adapter owns discovery, authentication and identity verification for its protocol. */
export interface AccountLoginCapability {
  readonly methods: readonly AccountLoginMethodDefinition[]
  /** Non-Cookie credentials supply their native verification and rotation lock. */
  readonly credentialRecovery?: {
    readonly lock: string
    verify(
      result: AccountLoginResult,
      target: AccountCookieValidationTarget & Pick<SiteAccount, "authType">,
    ): Promise<AccountCredentialRecoveryResult>
  }
  /** Read-only deployment discovery; never performs login or logs out. */
  discover(account: AccountLoginTarget): Promise<AccountLoginMethod[]>
  supports(account: AccountLoginTarget): boolean
  login(request: AccountLoginRequest): Promise<AccountLoginResult>
  /** Revoke only a newly issued, abandoned credential, never a borrowed browser session. */
  discardCredential?(
    account: AccountLoginTarget,
    credential: AccountLoginCredential,
  ): Promise<void>
}

/** A successful recovery must include an independently verified credential. */
export type AccountCredentialRecoveryResult =
  | (Extract<
      AccountLoginResult,
      { status: typeof BROWSER_LOGIN_STATUS.Authenticated }
    > & {
      credential: AccountLoginCredential
    })
  | Exclude<
      AccountLoginResult,
      { status: typeof BROWSER_LOGIN_STATUS.Authenticated }
    >
