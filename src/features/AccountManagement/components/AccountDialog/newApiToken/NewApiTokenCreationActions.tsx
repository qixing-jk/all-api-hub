import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import { NEW_API_TOKEN_OAUTH_STAGES as STAGES } from "~/services/apiService/newApiFamily/accessTokens/protocol"

import type { useNewApiTokenCreation } from "./useNewApiTokenCreation"

/** Keep the active verification and its available actions together in the footer. */
export function NewApiTokenCreationActions({
  progress,
  provider,
  canCancel,
  cancelVerification,
  pending,
  canSubmit,
  created,
  connectionError,
  submit,
}: ReturnType<typeof useNewApiTokenCreation>["actions"] & {
  provider: string
  connectionError: boolean
}) {
  const { t } = useTranslation("accountDialog")
  const authorizing =
    progress?.stage === STAGES.AUTHORIZING ? progress : undefined
  const pendingLabel = () => {
    switch (progress?.stage) {
      case STAGES.CONNECTING:
        return t("tokenCreation.oauth.connecting")
      case STAGES.CONFIRMING:
        return t("tokenCreation.oauth.confirming")
      case STAGES.ISSUING:
        return t("tokenCreation.oauth.issuing")
      case STAGES.CHECKING:
        return t("tokenCreation.oauth.checking")
      default:
        return t("tokenCreation.verifying")
    }
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {authorizing && (
        <p
          role="status"
          className="basis-full text-sm wrap-anywhere text-muted-foreground sm:min-w-40 sm:flex-1"
        >
          {authorizing.focusFailed
            ? t("tokenCreation.oauth.focusFailed", { provider })
            : t("tokenCreation.oauth.authorizing", { provider })}
        </p>
      )}
      {canCancel && (
        <Button type="button" variant="outline" onClick={cancelVerification}>
          {t("common:actions.cancel")}
        </Button>
      )}
      {authorizing ? (
        <Button type="button" onClick={() => void authorizing.focus()}>
          {t("tokenCreation.oauth.focus")}
        </Button>
      ) : (
        <Button
          type="button"
          variant={connectionError ? "outline" : "default"}
          aria-live="polite"
          onClick={() => void submit()}
          disabled={pending || !canSubmit}
          loading={pending}
        >
          {pending
            ? pendingLabel()
            : created
              ? t("tokenCreation.retryValidation")
              : t("tokenCreation.create")}
        </Button>
      )}
    </div>
  )
}
