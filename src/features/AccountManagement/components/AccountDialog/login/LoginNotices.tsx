import { isEqual } from "lodash-es"
import { useTranslation } from "react-i18next"

import { Button, Notice, NoticeActionButton } from "~/components/ui"
import { getAutoCheckinResultMessage } from "~/features/AutoCheckin/utils/autoCheckin"
import { getBrowserLoginIdentity } from "~/services/accountLogin/identityScope"
import type { LoginProviderClaimConflict } from "~/services/accountLogin/providerClaims"
import type {
  AccountLoginMethodDefinition,
  AccountLoginTarget,
} from "~/services/apiAdapters/contracts/accountLogin"
import { isAgentRouterAuthorizationFailure } from "~/services/checkin/autoCheckin/execution/resultPolicy"
import type { AccountLoginConfiguration } from "~/types/accountLogin"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  getAutoCheckinSkipReasonTranslationKey,
  type CheckinAccountResult,
} from "~/types/autoCheckin"
import {
  LOGIN_PROVIDER_EVIDENCE_OUTCOMES,
  type LoginProviderEvidence,
} from "~/types/loginProviderEvidence"

interface LoginActions {
  onFocusMethod: () => void
  onClear: () => void
}

interface LoginHistory {
  target: AccountLoginTarget
  savedLogin?: AccountLoginConfiguration
  savedMethod?: AccountLoginMethodDefinition
  loginEvidence?: LoginProviderEvidence
  checkInResult?: CheckinAccountResult
}

/** Select one actionable problem for the saved login, before comparing the draft. */
function resolveLoginIssue({
  target,
  savedLogin,
  savedMethod,
  loginEvidence,
  checkInResult,
}: LoginHistory) {
  const identity = getBrowserLoginIdentity(target, savedMethod)
  const evidence =
    savedLogin &&
    identity &&
    loginEvidence &&
    loginEvidence.provider === identity.provider &&
    loginEvidence.scope === identity.scope &&
    loginEvidence.identity === identity.identity &&
    Boolean(identity.identity) &&
    Number.isFinite(loginEvidence.at) &&
    loginEvidence.at > 0 &&
    loginEvidence.at <= Date.now()
      ? loginEvidence
      : undefined
  // Generic check-in failures can follow a mismatch from the same attempt.
  // AgentRouter's explicit login-page and timeout results describe a new failure.
  const hasMismatch =
    evidence?.outcome === LOGIN_PROVIDER_EVIDENCE_OUTCOMES.IdentityMismatch
  if (
    checkInResult?.status === CHECKIN_RESULT_STATUS.FAILED &&
    (checkInResult.reasonCode ===
      AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED ||
      checkInResult.reasonCode ===
        AUTO_CHECKIN_SKIP_REASON.LOGIN_PROVIDER_REQUIRED ||
      checkInResult.messageKey ===
        getAutoCheckinSkipReasonTranslationKey(
          AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
        )) &&
    checkInResult.timestamp > 0 &&
    checkInResult.timestamp <= Date.now() &&
    (!evidence || evidence.at < checkInResult.timestamp) &&
    (!hasMismatch || isAgentRouterAuthorizationFailure(checkInResult))
  )
    return { at: checkInResult.timestamp, failure: checkInResult }

  return hasMismatch ? { at: evidence.at, failure: undefined } : undefined
}

/** Keep historical problems secondary while editing a different login. */
export function LoginIssueNotice({
  login,
  evidenceOpen,
  onToggleEvidence,
  onFocusMethod,
  onClear,
  ...history
}: LoginHistory &
  LoginActions & {
    login?: AccountLoginConfiguration
    evidenceOpen: boolean
    onToggleEvidence: () => void
  }) {
  const { t } = useTranslation(["accountDialog", "messages"])
  const issue = resolveLoginIssue(history)
  if (!issue) return null
  const { savedLogin, savedMethod } = history
  if (
    login?.methodId !== savedLogin?.methodId ||
    !isEqual(login?.credentials, savedLogin?.credentials)
  ) {
    return (
      <p className="text-xs text-muted-foreground">
        {t("login.previousMethodIssue")}
      </p>
    )
  }
  const { failure } = issue
  const mismatch = !failure
  const date = new Date(issue.at)
  return (
    <Notice
      role={mismatch ? "note" : "alert"}
      tone={mismatch ? "warning" : "destructive"}
      size="sm"
      title={
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span>
            {failure
              ? getAutoCheckinResultMessage(t, failure)
              : t("login.identityMismatch")}
          </span>
          <time
            className="text-xs font-normal text-muted-foreground"
            dateTime={date.toISOString()}
          >
            {date.toLocaleString()}
          </time>
        </div>
      }
      description={
        mismatch
          ? t("login.identityMismatchHelp")
          : t("login.checkInFailureDescription")
      }
      actions={
        <>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onFocusMethod}
          >
            {mismatch ? t("login.chooseAnotherMethod") : t("login.change")}
          </Button>
          {mismatch && (
            <Button type="button" size="sm" variant="outline" onClick={onClear}>
              {t("login.clearSelection")}
            </Button>
          )}
          <NoticeActionButton
            aria-expanded={evidenceOpen}
            onClick={onToggleEvidence}
          >
            {evidenceOpen ? t("login.hideEvidence") : t("login.viewEvidence")}
          </NoticeActionButton>
        </>
      }
    >
      {evidenceOpen && (
        <div className="mt-2 text-xs text-muted-foreground">
          {savedMethod && (
            <p>{t("login.configuredMethod", { method: savedMethod.label })}</p>
          )}
          <p>{t("login.evidenceExplanation")}</p>
        </div>
      )}
    </Notice>
  )
}

/** Keep distinct accounts separate even when their display names match. */
function groupClaimOwners(claims: readonly LoginProviderClaimConflict[]) {
  const owners = new Map<string, { account: string; providers: string[] }>()
  for (const claim of claims) {
    const owner = owners.get(claim.owner.id)
    if (owner) {
      if (!owner.providers.includes(claim.providerLabel))
        owner.providers.push(claim.providerLabel)
    } else {
      owners.set(claim.owner.id, {
        account: claim.owner.site_name,
        providers: [claim.providerLabel],
      })
    }
  }
  return [...owners].map(([accountId, owner]) => ({
    accountId,
    ...owner,
  }))
}

/** Explain unavailable methods and offer one edit action per owner. */
export function LoginClaimNotice({
  claims,
  conflicts,
  onFocusMethod,
  onClear,
  onEditClaimOwner,
}: LoginActions & {
  claims: readonly LoginProviderClaimConflict[]
  conflicts: readonly LoginProviderClaimConflict[]
  onEditClaimOwner?: (accountId: string) => void
}) {
  const { t } = useTranslation(["accountDialog", "messages"])
  return (
    <Notice
      role="note"
      tone="warning"
      size="sm"
      description={
        conflicts.length
          ? t("messages:errors.validation.loginProviderInUse", {
              provider: conflicts
                .map((claim) => claim.providerLabel)
                .join(" / "),
              account: conflicts
                .map((claim) => claim.owner.site_name)
                .join(" / "),
            })
          : t("login.claimedMethodsUnavailable")
      }
      actions={
        <>
          {conflicts.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onFocusMethod}
            >
              {t("login.chooseAnotherMethod")}
            </Button>
          )}
          {groupClaimOwners(claims).map((owner) => (
            <Button
              key={owner.accountId}
              type="button"
              size="sm"
              variant="outline"
              className="h-auto max-w-full wrap-anywhere whitespace-normal"
              onClick={() => onEditClaimOwner?.(owner.accountId)}
              disabled={!onEditClaimOwner}
            >
              {t("login.editClaimOwnerMethod", {
                account: owner.account,
                provider: owner.providers.join(", "),
              })}
            </Button>
          ))}
          {conflicts.length > 0 && (
            <Button type="button" size="sm" variant="outline" onClick={onClear}>
              {t("login.clearSelection")}
            </Button>
          )}
        </>
      }
    />
  )
}
