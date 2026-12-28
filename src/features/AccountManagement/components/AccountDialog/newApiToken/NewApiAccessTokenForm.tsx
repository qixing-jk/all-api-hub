import { RefreshCw } from "lucide-react"
import { useLayoutEffect, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useTranslation } from "react-i18next"

import { Button, InlineMessage } from "~/components/ui"
import type { NewApiAccessTokenCreation } from "~/services/apiService/newApiFamily/accessTokens/creation"

import { NewApiTokenCreationActions } from "./NewApiTokenCreationActions"
import { NewApiTokenDetails } from "./NewApiTokenDetails"
import { NewApiTokenPermissions } from "./NewApiTokenPermissions"
import { NewApiTokenRecovery } from "./NewApiTokenRecovery"
import { NewApiTokenSetupError } from "./NewApiTokenSetupError"
import { NewApiTokenSetupLoading } from "./NewApiTokenSetupLoading"
import {
  TOKEN_SITE_FALLBACK_REASONS,
  type NewApiTokenSiteFallbackReason,
} from "./NewApiTokenSiteFallback"
import { NewApiTokenVerificationFields } from "./NewApiTokenVerificationFields"
import {
  connectionErrors,
  TOKEN_CREATION_FEEDBACK as FEEDBACK,
  siteFallbackErrors,
  type TokenCreationError,
  type TokenReviewConnection,
} from "./tokenCreationFeedback"
import { useNewApiTokenCreation } from "./useNewApiTokenCreation"

/** Explicit, draft-bound management credential creation. */
export function NewApiAccessTokenForm({
  flow,
  loginRequired,
  openSiteAction,
  openSiteError,
  onCreated,
  onReconnect,
  reconnecting = false,
  reviewConnection,
  onReviewListLoaded,
  sessionRevision,
  loadStartedAt,
  renderSiteFallback,
  siteOpening = false,
  footer,
  onBusyChange,
  reviewing,
  onReviewingChange,
  onReturnToAccount,
}: {
  loginRequired?: string
  openSiteAction?: ReactNode
  openSiteError?: ReactNode
  flow: NewApiAccessTokenCreation
  onCreated: (token: string) => void
  onReconnect?: () => void
  reconnecting?: boolean
  reviewConnection?: TokenReviewConnection
  onReviewListLoaded?: () => void
  sessionRevision?: unknown
  loadStartedAt?: number
  renderSiteFallback?: (reason: NewApiTokenSiteFallbackReason) => ReactNode
  siteOpening?: boolean
  footer?: HTMLElement | null
  onBusyChange?: (busy: boolean) => void
  reviewing: boolean
  onReviewingChange: (reviewing: boolean) => void
  onReturnToAccount?: () => void
}) {
  const { t } = useTranslation("accountDialog")
  const {
    capabilities,
    settings,
    permissions,
    verification,
    hasAvailableMethods,
    complete,
    disabled,
    actions: creationActions,
    error,
    retryLoad,
    recovery,
  } = useNewApiTokenCreation({
    flow,
    onCreated,
    onReconnect,
    reconnecting,
    sessionRevision,
    siteOpening,
    onBusyChange,
    reviewing,
    onReviewingChange,
  })
  const { created, pending, submit } = creationActions
  const { uncertain } = recovery
  const uncertaintyNotice = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (uncertain && !reviewing) uncertaintyNotice.current?.focus()
  }, [uncertain, reviewing])

  const connectionError = error !== "" && connectionErrors.has(error)
  const connectionNotice = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!connectionError) return
    const notice = connectionNotice.current
    notice?.focus()
    // Focus alone may leave both recovery actions below the sticky footer.
    notice?.scrollIntoView?.({ block: "center" })
  }, [connectionError, error])
  const errorCopy: Record<TokenCreationError, string> = {
    [FEEDBACK.UNAVAILABLE]: t("tokenCreation.unavailable"),
    [FEEDBACK.VALIDATION_FAILED]: t("tokenCreation.validationFailed"),
    [FEEDBACK.UNCERTAIN]: t("tokenCreation.uncertain"),
    [FEEDBACK.BUSY]: t("tokenCreation.busy"),
    [FEEDBACK.FAILED]: t("tokenCreation.failed"),
    [FEEDBACK.LOCKED]: t("tokenCreation.locked"),
    [FEEDBACK.LIMIT]: t("tokenCreation.limit"),
    [FEEDBACK.IDENTITY]: t("tokenCreation.identity"),
    [FEEDBACK.SESSION]:
      loginRequired ?? t("tokenCreation.connection.unconfirmed"),
    [FEEDBACK.UNCONFIRMED]: t("tokenCreation.connection.unconfirmed"),
    [FEEDBACK.CHALLENGE]: t("tokenCreation.connection.challenge"),
    [FEEDBACK.DISCONNECTED]: t("tokenCreation.connection.disconnected"),
    [FEEDBACK.RESTART]: t("tokenCreation.oauth.restart"),
    [FEEDBACK.INVALID_PASSWORD]: t("tokenCreation.invalidPassword"),
    [FEEDBACK.INVALID_CODE]: t("tokenCreation.invalidCode"),
    [FEEDBACK.CANCELLED]: t("tokenCreation.cancelled"),
    [FEEDBACK.TIMEOUT]: t("tokenCreation.timeout"),
  }
  if (complete) return <p role="status">{t("tokenCreation.complete")}</p>
  if (!capabilities) {
    if (!error || reconnecting)
      return (
        <NewApiTokenSetupLoading
          startedAt={loadStartedAt}
          renderSiteFallback={renderSiteFallback}
        />
      )
    return (
      <NewApiTokenSetupError
        title={t("tokenCreation.connection.optionsTitle")}
        message={errorCopy[error]}
        tone="destructive"
        footer={footer}
        actions={
          <>
            {connectionError && openSiteAction}
            <Button
              type="button"
              disabled={siteOpening}
              leftIcon={<RefreshCw className="size-4" />}
              onClick={retryLoad}
            >
              {connectionError
                ? t("tokenCreation.reconnect")
                : t("common:actions.retry")}
            </Button>
          </>
        }
      >
        {connectionError && openSiteError}
        {renderSiteFallback?.(TOKEN_SITE_FALLBACK_REASONS.UNAVAILABLE)}
      </NewApiTokenSetupError>
    )
  }
  if (reviewing)
    return (
      <NewApiTokenRecovery
        flow={flow}
        draftName={settings.name}
        footer={footer}
        uncertain={uncertain}
        onReturnToAccount={onReturnToAccount}
        onPendingChange={recovery.setRecoveryPending}
        onReconnect={onReconnect}
        reconnecting={reconnecting}
        reviewConnection={reviewConnection}
        onListLoaded={onReviewListLoaded}
        loginRequired={loginRequired}
        openSiteAction={openSiteAction}
        openSiteError={openSiteError}
        sessionRevision={sessionRevision}
        onReviewed={recovery.finishReview}
        onRevokedCreated={recovery.clearCreated}
      />
    )
  if (uncertain) {
    const reviewAction = (
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onReturnToAccount && (
          <Button type="button" variant="ghost" onClick={onReturnToAccount}>
            {t("tokenCreation.useExistingToken")}
          </Button>
        )}
        <Button type="button" onClick={() => onReviewingChange(true)}>
          {t("tokenCreation.reviewTokens")}
        </Button>
      </div>
    )
    return (
      <section
        className="space-y-4 text-sm"
        aria-label={t("tokenCreation.title")}
      >
        <InlineMessage
          ref={uncertaintyNotice}
          tabIndex={-1}
          role="alert"
          tone="warning"
        >
          {t("tokenCreation.uncertain")}
        </InlineMessage>
        <p className="wrap-anywhere text-muted-foreground">
          {t("tokenCreation.reviewDraft", { name: settings.name })}
        </p>
        {footer ? createPortal(reviewAction, footer) : reviewAction}
      </section>
    )
  }
  const showSiteFallback =
    !pending &&
    !created &&
    !reconnecting &&
    ((error !== "" && siteFallbackErrors.has(error)) || !hasAvailableMethods)
  const provider = capabilities.verification.oauth_providers.find(
    ({ slug }) => slug === verification.provider,
  )
  const actions = (
    <NewApiTokenCreationActions
      {...creationActions}
      provider={provider?.name || verification.provider}
      connectionError={connectionError}
    />
  )
  const showReconnect =
    onReconnect && (connectionError || error === FEEDBACK.VALIDATION_FAILED)
  const showReview =
    error === FEEDBACK.LIMIT || error === FEEDBACK.VALIDATION_FAILED

  return (
    <section
      className="space-y-5 text-sm text-foreground"
      aria-label={t("tokenCreation.title")}
    >
      <p className="text-muted-foreground">{t("tokenCreation.description")}</p>
      <div className="space-y-5">
        <NewApiTokenDetails
          {...settings}
          defaultExpiryDays={capabilities.catalog.default_expiry_days}
          disabled={disabled}
        />
        <NewApiTokenPermissions {...permissions} disabled={disabled} />
        <div className="space-y-3">
          <NewApiTokenVerificationFields
            verification={capabilities.verification}
            {...verification}
            feedbackRef={connectionError ? connectionNotice : undefined}
            feedbackMessage={error ? errorCopy[error] : undefined}
            feedbackTone={
              error === FEEDBACK.CANCELLED ? "neutral" : "destructive"
            }
            disabled={disabled}
            onSubmit={() => void submit()}
          />
          {(showReconnect || showReview) && (
            <div className="flex flex-wrap gap-2">
              {showReconnect && (
                <Button
                  type="button"
                  size="sm"
                  disabled={pending || reconnecting}
                  onClick={onReconnect}
                >
                  {t("tokenCreation.reconnect")}
                </Button>
              )}
              {connectionError && openSiteAction}
              {showReview && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending || reconnecting}
                  onClick={() => onReviewingChange(true)}
                >
                  {t("tokenCreation.reviewTokens")}
                </Button>
              )}
            </div>
          )}
          {connectionError && openSiteError}
          {!hasAvailableMethods && (
            <InlineMessage role="alert" tone="destructive" size="sm">
              {t("tokenCreation.noMethods")}
            </InlineMessage>
          )}
          {showSiteFallback &&
            renderSiteFallback?.(TOKEN_SITE_FALLBACK_REASONS.UNAVAILABLE)}
        </div>
      </div>
      {footer ? createPortal(actions, footer) : actions}
    </section>
  )
}
