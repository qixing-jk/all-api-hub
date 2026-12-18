import { CircleCheck, TriangleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"

import {
  FormField,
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
    <span role="status" className="flex items-start gap-1 text-xs">
      {expired === kind ? (
        <TriangleAlert className="size-3.5 shrink-0 text-warning-indicator" />
      ) : (
        <CircleCheck className="size-3.5 shrink-0 text-success-indicator" />
      )}
      {expired === kind
        ? domains
          ? t("devBridge.domainsExpired")
          : t("devBridge.rawExpired")
        : domains
          ? t("devBridge.domainsRevoked")
          : t("devBridge.rawRevoked")}
    </span>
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

/** Keep the selector independent of the action so the dialog footer can stay in view. */
export function DurationControl({
  label,
  description,
  duration,
  disabled,
  onChange,
}: {
  label: string
  description?: string
  duration?: GrantDuration
  disabled: boolean
  onChange: (value: GrantDuration) => void
}) {
  const { t } = useTranslation("settings")
  const choices = useDurationLabels()
  return (
    <FormField label={label} description={description} disabled={disabled}>
      {({ id, "aria-describedby": describedBy }) => (
        <Select
          value={duration ?? ""}
          disabled={disabled}
          onValueChange={(value) => onChange(value as GrantDuration)}
        >
          <SelectTrigger
            id={id}
            aria-describedby={describedBy}
            className="data-placeholder:text-muted-foreground"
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
      )}
    </FormField>
  )
}
