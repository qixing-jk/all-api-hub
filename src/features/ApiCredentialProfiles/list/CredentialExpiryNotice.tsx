import { useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Alert,
  Button,
  InlineMessage,
  Input,
  NoticeActionButton,
} from "~/components/ui"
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
    <InlineMessage role="alert" tone="destructive">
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
      <InlineMessage>{t("apiCredentialProfiles:expiry.working")}</InlineMessage>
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
  const date = expiry && new Date(expiry.expiresAt).toLocaleString()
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
      <Alert compact variant="warning" role="status" description={reason}>
        <div className="flex flex-wrap gap-3 text-xs">
          <NoticeActionButton
            onClick={() =>
              void perform(() => check(profile, CHECK_ACTION.Retry))
            }
          >
            {t("apiCredentialProfiles:expiry.retry")}
          </NoticeActionButton>
          {replace}
        </div>
      </Alert>
    )
  }
  if (!soon && !expired) {
    if (checked)
      return (
        <InlineMessage tone="success">
          {replaced
            ? t("apiCredentialProfiles:expiry.success")
            : t("apiCredentialProfiles:expiry.retrySuccess")}{" "}
          <NoticeActionButton onClick={() => onCheck(undefined)}>
            {t("common:actions.close")}
          </NoticeActionButton>
        </InlineMessage>
      )
    if (localExpired && !expiry)
      return (
        <InlineMessage tone="warning">
          {t("apiCredentialProfiles:expiry.local")}{" "}
          <span className="inline-flex flex-wrap gap-x-3">
            <NoticeActionButton onClick={() => onEdit(profile)}>
              {t("apiCredentialProfiles:expiry.updateDate")}
            </NoticeActionButton>
            {replace}
          </span>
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
        <InlineMessage role="note">
          <span>
            {profile.pausedBeforeExpiry
              ? t("apiCredentialProfiles:expiry.pausedSoon")
              : t("apiCredentialProfiles:expiry.paused")}{" "}
            {t("apiCredentialProfiles:expiry.pauseScope")}
            <span className="mt-1 flex flex-wrap gap-x-3">
              {toggle}
              {replace}
            </span>
          </span>
        </InlineMessage>
        {error}
      </div>
    )

  return (
    <Alert
      compact
      variant={expired ? "destructive" : "warning"}
      role={expired ? "alert" : "status"}
      title={
        expired
          ? replaced
            ? t("apiCredentialProfiles:expiry.still")
            : t("apiCredentialProfiles:expiry.expired")
          : undefined
      }
      description={
        expired
          ? t("apiCredentialProfiles:expiry.warning", { date })
          : t("apiCredentialProfiles:expiry.soon", { date })
      }
    >
      {error}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {replace}
        {toggle}
      </div>
    </Alert>
  )
}
