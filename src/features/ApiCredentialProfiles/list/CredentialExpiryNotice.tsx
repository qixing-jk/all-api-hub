import { useState, type ReactNode } from "react"
import { Trans, useTranslation } from "react-i18next"

import {
  Button,
  InlineMessage,
  Input,
  NoticeActionButton,
} from "~/components/ui"
import { cn } from "~/lib/utils"
import { apiCredentialProfilesStorage as storage } from "~/services/apiCredentialProfiles/storage/profiles"
import { refreshApiCredentialProfileTelemetry } from "~/services/apiCredentialProfiles/telemetry"
import { type ApiCredentialProfile } from "~/types/apiCredentialProfiles"

import {
  API_CREDENTIAL_ALLOWANCE_LEVELS,
  isExpiryPaused,
  type ApiCredentialExpiryAllowanceSignal,
} from "../allowance/apiCredentialAllowance"

type Props = {
  profile: ApiCredentialProfile
  expiry?: ApiCredentialExpiryAllowanceSignal
  customExpiry: boolean
  httpStatus?: number
  checked?: ExpiryCheck
  onCheck: (result?: ExpiryCheck) => void
  localExpired: boolean
  onEdit: (profile: ApiCredentialProfile) => void
}

const CHECK_ACTION = { Replace: "replace", Retry: "retry" } as const

export type ExpiryCheck = {
  action: (typeof CHECK_ACTION)[keyof typeof CHECK_ACTION]
  updatedAt: number
  checkedAt?: number
  failed?: boolean
}

/** Keep both recovery actions visible when a warning wraps in the popup. */
function ExpiryStrip({
  expired = false,
  message,
  children,
}: {
  expired?: boolean
  message: ReactNode
  children: ReactNode
}) {
  return (
    <InlineMessage
      size="sm"
      role={expired ? "alert" : "status"}
      tone={expired ? "destructive" : "warning"}
      className={cn(
        "rounded-md border px-2.5 py-density-1-5 leading-normal",
        expired
          ? "border-destructive-border bg-destructive-soft text-destructive-soft-foreground"
          : "border-warning-border bg-warning-soft text-warning-soft-foreground",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 max-sm:flex-col max-sm:items-stretch">
        <div className="min-w-0">{message}</div>
        <div className="flex max-w-full shrink-0 flex-wrap gap-x-3 gap-y-0.5 text-xs">
          {children}
        </div>
      </div>
    </InlineMessage>
  )
}

/** A real space separates copied text and collapses when the actions wrap. */
function InlineExpiryActions({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="text-[0px] [word-spacing:0.75rem]"> </span>
      <span className="inline-flex max-w-full flex-wrap gap-x-3">
        {children}
      </span>
    </>
  )
}

/** Omit local midnight and zero seconds without hiding a precise expiry. */
function formatExpiry(expiresAt: number) {
  const date = new Date(expiresAt)
  if (date.getSeconds() !== 0) return date.toLocaleString()
  if (date.getHours() === 0 && date.getMinutes() === 0)
    return date.toLocaleDateString()

  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

/** Keep the replacement draft and result local to the key row. */
export function CredentialExpiryNotice({
  profile,
  expiry,
  customExpiry,
  httpStatus,
  checked,
  onCheck,
  localExpired,
  onEdit,
}: Props) {
  const { t } = useTranslation(["apiCredentialProfiles", "common"])
  const [editing, setEditing] = useState<ApiCredentialProfile>()
  const [value, setValue] = useState("")
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const expired = expiry?.level === API_CREDENTIAL_ALLOWANCE_LEVELS.Critical
  const soon = expiry?.level === API_CREDENTIAL_ALLOWANCE_LEVELS.Low
  const paused = expiry && isExpiryPaused(profile, expiry)

  const perform = async (action: () => Promise<void>) => {
    setPending(true)
    setFailed(false)
    try {
      await action()
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }
  const check = async (
    current: ApiCredentialProfile,
    action: ExpiryCheck["action"],
  ) => {
    try {
      const refreshed = await refreshApiCredentialProfileTelemetry(current.id)
      onCheck({
        action,
        updatedAt: current.updatedAt,
        checkedAt: refreshed.lastSyncTime,
      })
    } catch {
      onCheck({
        action,
        updatedAt: current.updatedAt,
        checkedAt: current.telemetrySnapshot?.lastSyncTime,
        failed: true,
      })
    }
  }
  const resetDraft = () => {
    setEditing(undefined)
    setValue("")
    setFailed(false)
  }
  const error = failed && (
    <InlineMessage
      size="sm"
      className="leading-normal"
      role="alert"
      tone="destructive"
    >
      {t("apiCredentialProfiles:expiry.failed")}
    </InlineMessage>
  )
  if (editing)
    return (
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault()
          void perform(async () => {
            const saved = await storage.updateProfile(
              editing.id,
              { apiKey: value.trim() },
              editing,
            )
            resetDraft()
            await check(saved, CHECK_ACTION.Replace)
          })
        }}
      >
        <Input
          type="password"
          autoComplete="new-password"
          autoFocus
          disabled={pending}
          placeholder={t("apiCredentialProfiles:dialog.placeholders.apiKey")}
          aria-label={t("apiCredentialProfiles:expiry.replace")}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        {error}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            size="sm"
            disabled={
              pending || !value.trim() || value.trim() === editing.apiKey
            }
          >
            {t("apiCredentialProfiles:expiry.save")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={resetDraft}
          >
            {t("common:actions.cancel")}
          </Button>
        </div>
      </form>
    )
  if (pending)
    return (
      <InlineMessage size="sm" className="leading-normal">
        {t("apiCredentialProfiles:expiry.working")}
      </InlineMessage>
    )
  const replace = (
    <NoticeActionButton
      onClick={() => {
        setFailed(false)
        setEditing(profile)
      }}
    >
      {t("apiCredentialProfiles:expiry.replace")}
    </NoticeActionButton>
  )
  const date = expiry && formatExpiry(expiry.expiresAt)
  const replaced = checked?.action === CHECK_ACTION.Replace
  if (customExpiry || (checked && (checked.failed || !expiry))) {
    let reason = replaced
      ? t("apiCredentialProfiles:expiry.unknown")
      : t("apiCredentialProfiles:expiry.retryUnknown")
    if (!checked?.failed) {
      if (customExpiry && date) {
        reason = t("apiCredentialProfiles:expiry.custom", { date })
      } else if (httpStatus) {
        reason = replaced
          ? t("apiCredentialProfiles:expiry.http", { status: httpStatus })
          : t("apiCredentialProfiles:expiry.retryHttp", { status: httpStatus })
      } else if (profile.telemetrySnapshot?.source) {
        reason = replaced
          ? t("apiCredentialProfiles:expiry.missing")
          : t("apiCredentialProfiles:expiry.retryMissing")
      }
    }
    return (
      <ExpiryStrip message={reason}>
        <NoticeActionButton
          onClick={() => void perform(() => check(profile, CHECK_ACTION.Retry))}
        >
          {t("apiCredentialProfiles:expiry.retry")}
        </NoticeActionButton>
        {replace}
      </ExpiryStrip>
    )
  }
  if (!soon && !expired) {
    if (checked)
      return (
        <InlineMessage size="sm" className="leading-normal" tone="success">
          {replaced
            ? t("apiCredentialProfiles:expiry.success")
            : t("apiCredentialProfiles:expiry.retrySuccess")}
          <InlineExpiryActions>
            <NoticeActionButton onClick={() => onCheck(undefined)}>
              {t("common:actions.close")}
            </NoticeActionButton>
          </InlineExpiryActions>
        </InlineMessage>
      )
    if (localExpired && !expiry)
      return (
        <InlineMessage size="sm" className="leading-normal" tone="warning">
          {t("apiCredentialProfiles:expiry.local")}
          <InlineExpiryActions>
            <NoticeActionButton onClick={() => onEdit(profile)}>
              {t("apiCredentialProfiles:expiry.updateDate")}
            </NoticeActionButton>{" "}
            {replace}
          </InlineExpiryActions>
        </InlineMessage>
      )
    return null
  }
  const toggle = (
    <NoticeActionButton
      onClick={() =>
        void perform(() => storage.setExpiryPaused(profile, !paused))
      }
    >
      {paused
        ? t("apiCredentialProfiles:expiry.resume")
        : t("apiCredentialProfiles:expiry.pause")}
    </NoticeActionButton>
  )
  if (paused)
    return (
      <div>
        <InlineMessage size="sm" className="leading-normal" role="note">
          {t("apiCredentialProfiles:expiry.pauseScope", {
            message: profile.pausedBeforeExpiry
              ? t("apiCredentialProfiles:expiry.pausedSoon")
              : t("apiCredentialProfiles:expiry.paused"),
          })}
          <InlineExpiryActions>
            {toggle} {replace}
          </InlineExpiryActions>
        </InlineMessage>
        {error}
      </div>
    )

  const message =
    expired && !replaced ? (
      <>
        <strong className="font-semibold">
          {t("apiCredentialProfiles:expiry.expired", { date })}
        </strong>{" "}
        · {t("apiCredentialProfiles:expiry.warning")}
      </>
    ) : (
      <Trans
        t={t}
        i18nKey={
          expired
            ? "apiCredentialProfiles:expiry.still"
            : "apiCredentialProfiles:expiry.soon"
        }
        components={{ status: <strong className="font-semibold" /> }}
        values={{ date }}
      />
    )
  return (
    <>
      <ExpiryStrip expired={expired} message={message}>
        {replace}
        {toggle}
      </ExpiryStrip>
      {error}
    </>
  )
}
