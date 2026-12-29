import { RefreshCw } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Button, InlineMessage } from "~/components/ui"
import { getNewApiWebsiteTokenCreationTarget } from "~/services/apiAdapters/newApi/variantOperations/tokenCreationPage"
import type { openNewApiAccessTokenCreation } from "~/services/apiService/newApiFamily/accessTokens/client"
import {
  NewApiTokenSessionError,
  NEW_API_TOKEN_SESSION_ERRORS as SESSION_ERRORS,
} from "~/services/apiService/newApiFamily/accessTokens/sessionError"
import { tryParseHttpUrl } from "~/utils/core/urlParsing"

import { NewApiAccessTokenForm } from "./NewApiAccessTokenForm"
import { NewApiTokenSetupError } from "./NewApiTokenSetupError"
import { NewApiTokenSetupLoading } from "./NewApiTokenSetupLoading"
import {
  NewApiTokenSiteFallback,
  TOKEN_SITE_FALLBACK_REASONS,
  type NewApiTokenSiteFallbackReason,
} from "./NewApiTokenSiteFallback"
import {
  tokenChallengeMessage,
  type TokenConnectionFailure,
  type TokenReviewConnection,
} from "./tokenCreationFeedback"

type TokenSession = Awaited<ReturnType<typeof openNewApiAccessTokenCreation>>
type CreatorOwner = {
  active: boolean
  opening?: AbortController
  focusing?: AbortController
  cookieStoreId?: string
  session?: TokenSession
}

/** Acquire a website session only after the user's explicit create action. */
export function NewApiTokenCreator({
  siteUrl,
  userId,
  onCreated,
  onReturnToAccount,
  reviewing,
  onReviewingChange,
  footer,
  onBusyChange,
}: {
  siteUrl: string
  userId: string
  onCreated: (token: string) => void
  onReturnToAccount: () => void
  reviewing: boolean
  onReviewingChange: (reviewing: boolean) => void
  footer: HTMLElement | null
  onBusyChange: (busy: boolean) => void
}) {
  const { t } = useTranslation("accountDialog")
  const [session, setSession] = useState<TokenSession>()
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<TokenConnectionFailure>()
  const [reviewConnection, setReviewConnection] =
    useState<TokenReviewConnection>()
  const [loadStartedAt, setLoadStartedAt] = useState<number>()
  const [siteOpening, setSiteOpening] = useState(false)
  const [openingSiteTab, setOpeningSiteTab] = useState(false)
  const [siteTabOpenFailed, setSiteTabOpenFailed] = useState(false)
  const owner = useRef<CreatorOwner>({ active: false })
  const open = useCallback(
    async (retry?: {
      tabId?: number
      refresh?: boolean
      inReview?: boolean
    }) => {
      const { tabId, refresh = false, inReview = false } = retry ?? {}
      const current = owner.current
      if (!current.active || current.opening) return
      current.opening = new AbortController()
      setLoadStartedAt(Date.now())
      setPending(true)
      setSiteTabOpenFailed(false)
      if (inReview) setReviewConnection(undefined)
      let reloading = refresh
      let targetTabId = tabId ?? current.session?.tabId
      try {
        const { openNewApiAccessTokenCreation, reloadNewApiTokenTab } =
          await import("~/services/apiService/newApiFamily/accessTokens/client")
        if (!current.active) return
        if (refresh)
          targetTabId = await reloadNewApiTokenTab(
            siteUrl,
            tabId,
            current.cookieStoreId,
            current.opening.signal,
          )
        reloading = false
        if (!current.active) return
        const session = await openNewApiAccessTokenCreation(
          siteUrl,
          userId,
          retry && {
            preferredTabId: targetTabId,
            cookieStoreId: current.cookieStoreId,
          },
          (selected, cookieStoreId) => {
            targetTabId = selected
            current.cookieStoreId ??= cookieStoreId
          },
          current.opening.signal,
        )
        if (!current.active) {
          session.cancel()
          return
        }
        if (current.session) {
          current.session.flow.reconnect(session.flow)
          session.flow = current.session.flow
        }
        current.session?.cancel()
        current.session = session
        setSession(session)
        setFailure(undefined)
      } catch (error) {
        if (!current.active) return
        const sessionError =
          error instanceof NewApiTokenSessionError ? error : undefined
        const code =
          sessionError?.code ??
          (reloading
            ? SESSION_ERRORS.RELOAD_REQUIRED
            : SESSION_ERRORS.UNAVAILABLE)
        const connection = {
          code,
          tabId: sessionError?.tabId ?? targetTabId,
          reloadRequired: reloading || code === SESSION_ERRORS.RELOAD_REQUIRED,
        }
        if (inReview) setReviewConnection(connection)
        else setFailure(connection)
      } finally {
        current.opening = undefined
        if (current.active) setPending(false)
      }
    },
    [siteUrl, userId],
  )
  useEffect(() => {
    const current: CreatorOwner = { active: true }
    owner.current = current
    setSession(undefined)
    setFailure(undefined)
    // Defer acquisition until the effect's active lifetime is established.
    queueMicrotask(() => {
      if (current.active) void open()
    })
    return () => {
      current.active = false
      current.opening?.abort()
      current.focusing?.abort()
      current.session?.cancel()
    }
  }, [open])
  useEffect(() => {
    if (!reviewing) setReviewConnection(undefined)
  }, [reviewing])
  const onReviewListLoaded = useCallback(() => {
    setReviewConnection((current) =>
      current?.code ? { ...current, code: undefined } : current,
    )
    setSiteTabOpenFailed(false)
  }, [])

  const siteTarget = getNewApiWebsiteTokenCreationTarget(siteUrl)
  const renderSiteFallback = (
    reason: NewApiTokenSiteFallbackReason,
    secondaryAction?: ReactNode,
  ) =>
    siteTarget && (
      <NewApiTokenSiteFallback
        target={siteTarget}
        userId={userId}
        reason={reason}
        disabled={
          reason === TOKEN_SITE_FALLBACK_REASONS.UNAVAILABLE &&
          (pending || openingSiteTab)
        }
        promotedActions={
          secondaryAction ? { footer, secondaryAction } : undefined
        }
        onOpeningChange={setSiteOpening}
        onOpened={() => {
          if (owner.current.active) onReturnToAccount()
        }}
      />
    )
  const openSite = async () => {
    const current = owner.current
    setOpeningSiteTab(true)
    setSiteTabOpenFailed(false)
    try {
      const { focusNewApiTokenTab } =
        await import("~/services/apiService/newApiFamily/accessTokens/client")
      if (current.active) {
        current.focusing = new AbortController()
        await focusNewApiTokenTab(
          siteUrl,
          failure?.tabId ?? reviewConnection?.tabId ?? current.session?.tabId,
          current.cookieStoreId,
          current.focusing.signal,
        )
      }
    } catch {
      if (current.active) setSiteTabOpenFailed(true)
    } finally {
      current.focusing = undefined
      if (current.active) setOpeningSiteTab(false)
    }
  }

  const loginRequired = t("tokenCreation.connection.sessionRequired", {
    site: tryParseHttpUrl(siteUrl)?.host,
    userId,
  })
  const openSiteAction = (
    <Button
      type="button"
      variant="outline"
      size={session && !failure ? "sm" : "default"}
      loading={openingSiteTab}
      disabled={pending || siteOpening}
      leftIcon={<WorkflowTransitionIcon className="size-4" />}
      onClick={() => void openSite()}
    >
      {t("tokenCreation.connection.openSite")}
    </Button>
  )
  const openSiteError = siteTabOpenFailed && (
    <InlineMessage role="alert" tone="warning" size="sm">
      {t("tokenCreation.connection.openSiteFailed")}
    </InlineMessage>
  )
  const reloadRequired = failure?.reloadRequired
  const unsupported = failure?.code === SESSION_ERRORS.UNSUPPORTED
  const promoteSite = unsupported && Boolean(siteTarget)
  const failureMessages = {
    [SESSION_ERRORS.RELOAD_REQUIRED]: t(
      "tokenCreation.connection.reloadRequired",
    ),
    [SESSION_ERRORS.IDENTITY_MISMATCH]: t(
      "tokenCreation.connection.identityMismatch",
    ),
    [SESSION_ERRORS.UNSUPPORTED]: t("tokenCreation.connection.unsupported"),
    [SESSION_ERRORS.LOGIN_REQUIRED]: loginRequired,
    [SESSION_ERRORS.CHALLENGE]: tokenChallengeMessage(t, reloadRequired),
    [SESSION_ERRORS.UNAVAILABLE]: t("tokenCreation.connection.unconfirmed"),
  }
  const retry = failure && (
    <Button
      type="button"
      variant={promoteSite ? "outline" : "default"}
      loading={pending}
      disabled={siteOpening || openingSiteTab}
      leftIcon={<RefreshCw className="size-4" />}
      onClick={() =>
        void open({ tabId: failure.tabId, refresh: reloadRequired })
      }
    >
      {reloadRequired
        ? t("tokenCreation.connection.reloadAndRetry")
        : failure.code === SESSION_ERRORS.UNAVAILABLE ||
            failure.code === SESSION_ERRORS.LOGIN_REQUIRED ||
            failure.code === SESSION_ERRORS.CHALLENGE
          ? t("tokenCreation.reconnect")
          : t("common:actions.retry")}
    </Button>
  )

  return (
    <>
      {session ? (
        <div hidden={Boolean(failure)}>
          <NewApiAccessTokenForm
            flow={session.flow}
            loginRequired={loginRequired}
            openSiteAction={openSiteAction}
            openSiteError={openSiteError}
            onCreated={(token) => {
              if (owner.current.active) onCreated(token)
            }}
            footer={failure ? null : footer}
            onBusyChange={onBusyChange}
            reviewing={reviewing}
            onReviewingChange={onReviewingChange}
            onReturnToAccount={onReturnToAccount}
            onReconnect={() => {
              if (reviewing) {
                void open({
                  tabId: reviewConnection?.tabId,
                  refresh: reviewConnection?.reloadRequired,
                  inReview: true,
                })
              } else void open({})
            }}
            reconnecting={pending}
            reviewConnection={reviewConnection}
            onReviewListLoaded={onReviewListLoaded}
            sessionRevision={session}
            loadStartedAt={loadStartedAt}
            renderSiteFallback={failure ? undefined : renderSiteFallback}
            siteOpening={siteOpening}
          />
        </div>
      ) : !failure ? (
        <NewApiTokenSetupLoading
          startedAt={loadStartedAt}
          renderSiteFallback={renderSiteFallback}
        />
      ) : null}
      {failure && (
        <NewApiTokenSetupError
          title={
            unsupported
              ? t("tokenCreation.connection.unsupportedTitle")
              : t("tokenCreation.connection.title")
          }
          message={failureMessages[failure.code]}
          footer={footer}
          actions={
            promoteSite ? undefined : (
              <>
                {!unsupported &&
                  failure.code !== SESSION_ERRORS.RELOAD_REQUIRED &&
                  openSiteAction}
                {retry}
              </>
            )
          }
        >
          {openSiteError}
          {renderSiteFallback(
            TOKEN_SITE_FALLBACK_REASONS.UNAVAILABLE,
            promoteSite ? retry : undefined,
          )}
        </NewApiTokenSetupError>
      )}
    </>
  )
}
