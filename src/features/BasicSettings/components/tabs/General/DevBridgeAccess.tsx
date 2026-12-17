import { Database } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { FieldHelpPopover } from "~/components/FieldHelpPopover"
import { SegmentedControl } from "~/components/SegmentedControl"
import { Badge, Button, CardItem, InlineMessage, Switch } from "~/components/ui"
import { Dialog, DialogTrigger } from "~/components/ui/dialog"
import {
  BRIDGE_OPERATION,
  BRIDGE_REDACTION,
  BRIDGE_SCOPES,
  GRANT_DURATION,
  GRANT_KIND,
  type BridgeScope,
  type GrantDuration,
} from "~/services/devBridge/contracts"

import { BridgeCancel, BridgeDialog } from "./BridgeDialog"
import {
  AccessNotice,
  DurationControl,
  type AccessProps,
} from "./DevBridgeGrantControls"
import { RawAccess } from "./RawAccess"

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
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<{
    expiresAt?: number | null
    duration: GrantDuration
  }>()
  const duration =
    draft && draft.expiresAt === persistent?.expiresAt
      ? draft.duration
      : persistent
        ? undefined
        : GRANT_DURATION.Session
  /** Dismissing the dialog only discards the unapplied duration. */
  function changeOpen(next: boolean) {
    if (!next) setDraft(undefined)
    setOpen(next)
  }
  const active = persistent
    ? persistent.expiresAt === null
      ? t("devBridge.permanentActive")
      : t("devBridge.finiteActive", {
          time: new Date(persistent.expiresAt).toLocaleString(i18n.language),
        })
    : t("devBridge.session")
  const labels = state.scopes.map((scope) => scopeLabels[scope]).join(" · ")
  const redactionLabels = {
    [BRIDGE_REDACTION.Masked]: t("devBridge.masked"),
    [BRIDGE_REDACTION.Redacted]: t("devBridge.redacted"),
  }
  const details =
    redactionLabels[state.redaction] ??
    redactionLabels[BRIDGE_REDACTION.Redacted]
  return (
    <>
      <Dialog open={open} onOpenChange={changeOpen}>
        <CardItem
          icon={<Database className="size-5 text-muted-foreground" />}
          title={t("devBridge.domains")}
          titleContent={
            <Badge variant={labels ? "success" : "secondary"}>
              {state.scopes.length}/{BRIDGE_SCOPES.length} ·{" "}
              {labels ? t("devBridge.active") : t("devBridge.notShared")}
            </Badge>
          }
          description={
            !labels &&
            (state.expiredAccess === GRANT_KIND.Domains ||
              props.revokedAccess === GRANT_KIND.Domains) ? (
              <AccessNotice
                kind={GRANT_KIND.Domains}
                expired={state.expiredAccess}
                revoked={props.revokedAccess}
              />
            ) : (
              <span
                className="block truncate text-xs"
                title={[labels, details, active].filter(Boolean).join(" · ")}
              >
                {labels && <>{labels} · </>}
                {details} · <span>{active}</span>
              </span>
            )
          }
          rightContent={
            <DialogTrigger asChild>
              <Button
                type="button"
                className="w-full sm:w-auto"
                size="sm"
                variant="outline"
                disabled={pending}
              >
                {t("devBridge.configure")}
              </Button>
            </DialogTrigger>
          }
        />
        <BridgeDialog
          icon={Database}
          title={t("devBridge.configure")}
          description={t("devBridge.snapshotHelp")}
          footerClassName={!hasAccessPassword ? "max-sm:hidden" : undefined}
          footer={
            <>
              <BridgeCancel close={!hasAccessPassword} />
              {hasAccessPassword && (
                <Button
                  type="button"
                  disabled={pending || !state.scopes.length || !duration}
                  onClick={async () => {
                    if (
                      duration &&
                      (
                        await update(BRIDGE_OPERATION.GrantDomains, {
                          duration,
                          scopes: state.scopes,
                        })
                      )?.success
                    )
                      changeOpen(false)
                  }}
                >
                  {t("devBridge.applyDuration")}
                </Button>
              )}
            </>
          }
        >
          <fieldset disabled={pending} className="min-w-0 space-y-2">
            <legend className="w-full">
              <span className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
                <span>{t("devBridge.domains")}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    void update(BRIDGE_OPERATION.Scope, {
                      all: true,
                      allowed: !all,
                    })
                  }
                >
                  {all
                    ? t("devBridge.clearDomains")
                    : t("devBridge.allDomains")}
                </Button>
              </span>
            </legend>
            <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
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
            </div>
          </fieldset>
          <div className="space-y-2 border-y py-3">
            <div className="flex items-center gap-1 font-medium">
              {t("devBridge.redaction")}
              <FieldHelpPopover
                label={t("devBridge.redaction")}
                content={t("devBridge.redactionHelp")}
              />
            </div>
            <SegmentedControl
              layout="fill"
              value={state.redaction}
              aria-label={t("devBridge.redaction")}
              options={Object.values(BRIDGE_REDACTION).map((value) => ({
                value,
                label: redactionLabels[value],
                disabled: pending,
                buttonClassName: "min-w-0",
              }))}
              onValueChange={(redaction) => {
                if (state.redaction !== redaction)
                  void update(BRIDGE_OPERATION.Redaction, { redaction })
              }}
            />
          </div>
          {hasAccessPassword ? (
            <DurationControl
              label={t("devBridge.duration")}
              duration={duration}
              description={persistent ? active : t("devBridge.sessionOnly")}
              disabled={pending || !state.scopes.length}
              onChange={(duration) =>
                setDraft({ duration, expiresAt: persistent?.expiresAt })
              }
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              {persistent ? active : t("devBridge.sessionOnly")}
            </p>
          )}
          {props.errorMessage && (
            <InlineMessage tone="destructive" role="alert">
              {props.errorMessage}
            </InlineMessage>
          )}
        </BridgeDialog>
      </Dialog>
      <RawAccess
        key={props.rawAccess ? "active" : String(hasAccessPassword)}
        {...props}
      />
    </>
  )
}
