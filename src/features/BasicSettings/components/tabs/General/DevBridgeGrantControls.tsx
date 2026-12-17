import { useState } from "react"
import { useTranslation } from "react-i18next"

import { SizingText } from "~/components/SizingText"
import {
  Button,
  InlineMessage,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import {
  GRANT_DURATION,
  GRANT_KIND,
  type BridgeOperation,
  type BridgeResponse,
  type BridgeState,
  type GrantDuration,
  type GrantKind,
} from "~/services/devBridge/contracts"

export interface AccessProps {
  errorMessage?: string
  installationId?: string
  pending: boolean
  state: BridgeState
  revokedAccess?: GrantKind
  hasAccessPassword: boolean
  totalAccounts?: number
  refreshState: () => Promise<void>
  accounts: BridgeResponse["accounts"]
  rawAccess: BridgeResponse["rawAccess"]
  update: (
    operation: BridgeOperation,
    values?: Record<string, unknown>,
  ) => Promise<BridgeResponse | undefined>
}

/** A stored expiry takes precedence over a local revocation notice. */
export function AccessNotice({
  kind,
  expired,
  revoked,
}: {
  kind: GrantKind
  expired?: GrantKind
  revoked?: GrantKind
}) {
  const { t } = useTranslation("settings")
  if (expired !== kind && revoked !== kind) return null
  const domains = kind === GRANT_KIND.Domains
  return (
    <InlineMessage
      role="status"
      size="sm"
      tone={expired === kind ? "warning" : "success"}
    >
      {expired === kind
        ? domains
          ? t("devBridge.domainsExpired")
          : t("devBridge.rawExpired")
        : domains
          ? t("devBridge.domainsRevoked")
          : t("devBridge.rawRevoked")}
    </InlineMessage>
  )
}

/** The summary and duration picker always describe the same draft. */
export function useDurationLabels() {
  const { t } = useTranslation("settings")
  return {
    session: t("devBridge.session"),
    fiveMinutes: t("devBridge.fiveMinutes"),
    hour: t("devBridge.hour"),
    day: t("devBridge.day"),
    permanent: t("devBridge.permanent"),
  } satisfies Record<GrantDuration, string>
}

type DurationProps = {
  pending: boolean
  disabled: boolean
  onGrant: (duration: GrantDuration) => void
} & (
  | { initial?: GrantDuration; raw?: never }
  | {
      initial?: never
      raw: {
        total: number
        selected: number
        all: boolean
        duration: GrantDuration
        setDuration: (duration: GrantDuration) => void
      }
    }
)

/** Snapshot drafts reset with the deadline. Raw drafts survive closing the picker. */
export function DurationControl({
  raw,
  pending,
  initial,
  disabled,
  onGrant,
}: DurationProps) {
  const { t } = useTranslation("settings")
  const [localDuration, setDuration] = useState<GrantDuration | undefined>(
    initial,
  )
  const duration = raw?.duration ?? localDuration
  const label = raw ? t("devBridge.rawDuration") : t("devBridge.duration")
  const rawAction = raw?.all
    ? t("devBridge.unlockAll")
    : t("devBridge.unlockRaw")
  const choices = useDurationLabels()
  return (
    <div
      className={
        raw
          ? "grid grid-cols-1 gap-2"
          : "grid grid-cols-1 items-center gap-2 sm:grid-cols-2"
      }
    >
      <span
        className={
          raw
            ? "text-xs text-muted-foreground"
            : "text-xs text-muted-foreground sm:col-span-2"
        }
      >
        {label}
      </span>
      <Select
        value={duration ?? ""}
        disabled={pending || (!raw && disabled)}
        onValueChange={(value) =>
          (raw?.setDuration ?? setDuration)(value as GrantDuration)
        }
      >
        <SelectTrigger
          size="sm"
          className="w-full min-w-0 data-placeholder:text-muted-foreground"
          aria-label={label}
        >
          <SelectValue placeholder={t("devBridge.changeDuration")} />
        </SelectTrigger>
        <SelectContent>
          {Object.values(GRANT_DURATION).map((value) => (
            <SelectItem key={value} value={value}>
              {choices[value]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        type="button"
        size="sm"
        variant={raw?.all ? "warning" : "default"}
        disabled={pending || disabled || !duration}
        onClick={() => duration && onGrant(duration)}
      >
        {raw ? (
          <span className="grid min-w-0 flex-1 grid-cols-1 items-center">
            <SizingText
              className="col-start-1 row-start-1"
              text={`${t("devBridge.unlockAll")} · ${raw.total}`}
            />
            <span className="col-start-1 row-start-1">
              {raw.selected ? `${rawAction} · ${raw.selected}` : rawAction}
            </span>
          </span>
        ) : (
          t("devBridge.applyDuration")
        )}
      </Button>
    </div>
  )
}
