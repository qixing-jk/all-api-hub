import { Database, ShieldAlert } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  InlineMessage,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "~/components/ui"
import {
  BRIDGE_ERROR,
  BRIDGE_OPERATION,
  BRIDGE_SCOPES,
  GRANT_DURATION,
  GRANT_KIND,
  type BridgeOperation,
  type BridgeResponse,
  type BridgeScope,
  type BridgeState,
  type GrantDuration,
  type GrantKind,
} from "~/services/devBridge/contracts"

interface AccessProps {
  pending: boolean
  state: BridgeState
  revokedAccess?: GrantKind
  hasAccessPassword: boolean
  accounts: BridgeResponse["accounts"]
  rawAccess: BridgeResponse["rawAccess"]
  update: (
    operation: BridgeOperation,
    values?: Record<string, unknown>,
  ) => Promise<BridgeResponse | undefined>
}

/** Scope switches apply immediately. Only the explicit button changes the deadline. */
export function DevBridgeAccess(props: AccessProps) {
  const { pending, state, update, hasAccessPassword } = props
  const { t, i18n } = useTranslation("settings")
  const scopeLabels = {
    accounts: t("devBridge.scopes.accounts"),
    configs: t("devBridge.scopes.configs"),
    diagnostics: t("devBridge.scopes.diagnostics"),
    preferences: t("devBridge.scopes.preferences"),
    runtime: t("devBridge.scopes.runtime"),
  } satisfies Record<BridgeScope, string>
  const all = state.scopes.length === BRIDGE_SCOPES.length
  const persistent = state.persistent
  return (
    <>
      <fieldset disabled={pending} className="min-w-0 space-y-2">
        <legend className="w-full">
          <span className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
            <span>
              <Database className="mr-2 inline size-4 text-muted-foreground" />
              {t("devBridge.domains")}
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={pending}
              onClick={() =>
                void update(BRIDGE_OPERATION.Scope, {
                  all: true,
                  allowed: !all,
                })
              }
            >
              {all ? t("devBridge.clearDomains") : t("devBridge.allDomains")}
            </Button>
          </span>
        </legend>
        <p className="text-xs text-muted-foreground">
          {persistent
            ? persistent.expiresAt === null
              ? t("devBridge.permanentActive")
              : t("devBridge.finiteActive", {
                  time: new Date(persistent.expiresAt).toLocaleString(
                    i18n.language,
                  ),
                })
            : t("devBridge.sessionOnly")}
        </p>
        {!state.scopes.length && (
          <AccessNotice
            kind={GRANT_KIND.Domains}
            expired={state.expiredAccess}
            revoked={props.revokedAccess}
          />
        )}
        {BRIDGE_SCOPES.map((scope) => (
          <label
            key={scope}
            className="flex items-center justify-between gap-3 py-1 text-sm"
          >
            <span>{scopeLabels[scope]}</span>
            <Switch
              disabled={pending}
              checked={state.scopes.includes(scope)}
              onChange={(allowed) =>
                void update(BRIDGE_OPERATION.Scope, { scope, allowed })
              }
            />
          </label>
        ))}
        {hasAccessPassword && (
          <DurationControl
            key={String(persistent?.expiresAt)}
            pending={pending}
            initial={persistent ? undefined : GRANT_DURATION.Session}
            disabled={!state.scopes.length}
            onGrant={(duration) =>
              void update(BRIDGE_OPERATION.GrantDomains, {
                duration,
                scopes: state.scopes,
              })
            }
          />
        )}
      </fieldset>
      {hasAccessPassword && <RawAccess {...props} />}
    </>
  )
}

/** A stored expiry takes precedence over a local revocation notice. */
function AccessNotice({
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

const ACCOUNT_PREFIX = "id:"
const ALL_ACCOUNTS = "all"
type Account = NonNullable<BridgeResponse["accounts"]>[number]

/** Show the same reference as the verification CLI, including after a restart. */
function accountLabel(account: Account) {
  return (
    account.ref +
    ". " +
    (account.siteType ?? "Account") +
    (account.origin ? " · " + account.origin : "")
  )
}

/** Keep raw selection separate from the active grant and reset drafts after revocation. */
function RawAccess({
  pending,
  rawAccess,
  accounts,
  update,
  state,
  revokedAccess,
}: AccessProps) {
  const { t, i18n } = useTranslation("settings")
  const [options, setOptions] = useState<BridgeResponse>()
  const [selection, setSelection] = useState<{
    target: string
    identity: string
  } | null>()
  const refreshOptions = async () => {
    const result = await update(BRIDGE_OPERATION.RawAccounts, {
      explicit: true,
    })
    const next = result?.success ? result : undefined
    setOptions(next)
    // An unchanged label or local ID cannot confirm the refreshed account.
    setSelection((previous) =>
      previous && previous.identity !== next?.selectionIdentity
        ? null
        : previous,
    )
  }
  const selected =
    rawAccess && "accountId" in rawAccess
      ? accounts?.find((account) => account.accountId === rawAccess.accountId)
      : undefined
  return (
    <section className="space-y-2 border-t border-border pt-3">
      <h4 className="flex items-center gap-2 text-sm font-medium">
        <ShieldAlert className="size-4 text-muted-foreground" />
        {t("devBridge.rawAccess")}
      </h4>
      <p className="text-xs text-muted-foreground">
        {t("devBridge.rawAccessHelp")}
      </p>
      {rawAccess ? (
        <>
          <InlineMessage role="status" size="sm" tone="warning">
            <span className="break-all">
              {t("devBridge.rawAccessActive")} ·{" "}
              <span>
                {"allAccounts" in rawAccess
                  ? t("devBridge.allAccounts")
                  : selected
                    ? accountLabel(selected)
                    : t("devBridge.rawAccount")}
              </span>{" "}
              ·{" "}
              {rawAccess.expiresAt === null
                ? rawAccess.session
                  ? t("devBridge.session")
                  : t("devBridge.permanent")
                : t("devBridge.until", {
                    time: new Date(rawAccess.expiresAt).toLocaleString(
                      i18n.language,
                    ),
                  })}
            </span>
          </InlineMessage>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={pending}
            onClick={async () => {
              if ((await update(BRIDGE_OPERATION.RevokeRaw))?.success)
                setSelection(undefined)
            }}
          >
            {t("devBridge.revokeRaw")}
          </Button>
        </>
      ) : (
        <>
          <AccessNotice
            kind={GRANT_KIND.Raw}
            expired={state.expiredAccess}
            revoked={revokedAccess}
          />
          {selection === null && (
            <InlineMessage role="alert" size="sm" tone="warning">
              {t("devBridge.rawSelectionChanged")}
            </InlineMessage>
          )}
          <Select
            value={selection?.target ?? ""}
            disabled={pending}
            onOpenChange={(open) => {
              if (open) void refreshOptions()
            }}
            onValueChange={(value) => {
              if (options?.selectionIdentity)
                setSelection({
                  target: value,
                  identity: options.selectionIdentity,
                })
            }}
          >
            <SelectTrigger
              aria-label={t("devBridge.rawAccount")}
              className="w-full min-w-0 data-placeholder:text-muted-foreground"
              size="sm"
            >
              <SelectValue placeholder={t("devBridge.chooseAccount")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                value={ALL_ACCOUNTS}
                disabled={!options?.selectionIdentity}
              >
                {t("devBridge.allAccounts")}
              </SelectItem>
              {options?.accounts?.map((account) => (
                <SelectItem
                  key={account.accountId}
                  value={ACCOUNT_PREFIX + account.accountId}
                >
                  {accountLabel(account)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DurationControl
            raw
            pending={pending}
            disabled={!selection}
            initial={GRANT_DURATION.FiveMinutes}
            onGrant={async (duration) => {
              if (!selection) return
              const { target, identity } = selection
              const response = await update(BRIDGE_OPERATION.UnlockRaw, {
                duration,
                selectionIdentity: identity,
                ...(target === ALL_ACCOUNTS
                  ? { allAccounts: true }
                  : { accountId: target.slice(ACCOUNT_PREFIX.length) }),
              })
              if (response?.success) setSelection(undefined)
              if (
                response?.error === BRIDGE_ERROR.RawSelectionChanged &&
                response.state?.enabled !== false
              ) {
                setSelection(null)
                await refreshOptions()
              }
            }}
          />
        </>
      )}
    </section>
  )
}

/** Offer identical durations for both independent choices. */
function DurationControl({
  raw,
  pending,
  initial,
  disabled,
  onGrant,
}: {
  raw?: boolean
  pending: boolean
  initial?: GrantDuration
  disabled: boolean
  onGrant: (duration: GrantDuration) => void
}) {
  const { t } = useTranslation("settings")
  const [duration, setDuration] = useState<GrantDuration | undefined>(initial)
  const label = raw ? t("devBridge.rawDuration") : t("devBridge.duration")
  const choices = {
    session: t("devBridge.session"),
    fiveMinutes: t("devBridge.fiveMinutes"),
    hour: t("devBridge.hour"),
    day: t("devBridge.day"),
    permanent: t("devBridge.permanent"),
  } satisfies Record<GrantDuration, string>
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Select
        value={duration ?? ""}
        disabled={pending || (!raw && disabled)}
        onValueChange={(value) => setDuration(value as GrantDuration)}
      >
        <SelectTrigger
          size="sm"
          className="w-auto min-w-[160px] data-placeholder:text-muted-foreground"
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
        variant="outline"
        disabled={pending || disabled || !duration}
        onClick={() => duration && onGrant(duration)}
      >
        {raw ? t("devBridge.unlockRaw") : t("devBridge.applyDuration")}
      </Button>
    </div>
  )
}
