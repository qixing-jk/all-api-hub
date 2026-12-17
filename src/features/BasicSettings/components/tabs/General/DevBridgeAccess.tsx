import { Database } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { FieldHelpPopover } from "~/components/FieldHelpPopover"
import { Button, CardItem, InlineMessage, Switch } from "~/components/ui"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog"
import {
  BRIDGE_OPERATION,
  BRIDGE_REDACTION,
  BRIDGE_SCOPES,
  GRANT_DURATION,
  GRANT_KIND,
  type BridgeScope,
} from "~/services/devBridge/contracts"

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
      <Dialog open={open} onOpenChange={setOpen}>
        <CardItem
          icon={<Database className="size-4" />}
          title={t("devBridge.domains")}
          leftContent={
            <div className="space-y-1 text-xs text-muted-foreground">
              <div className="truncate" title={active}>
                {t("devBridge.selected")} {state.scopes.length}/
                {BRIDGE_SCOPES.length} · {details} · <span>{active}</span>
              </div>
              <div className="h-5 overflow-y-auto" title={labels}>
                {labels ? (
                  <span className="block truncate">{labels}</span>
                ) : state.expiredAccess === GRANT_KIND.Domains ||
                  props.revokedAccess === GRANT_KIND.Domains ? (
                  <AccessNotice
                    kind={GRANT_KIND.Domains}
                    expired={state.expiredAccess}
                    revoked={props.revokedAccess}
                  />
                ) : (
                  t("devBridge.notGranted")
                )}
              </div>
            </div>
          }
          rightContent={
            <DialogTrigger asChild>
              <Button
                type="button"
                className="w-full sm:w-40"
                size="sm"
                variant="outline"
                disabled={pending}
              >
                {t("devBridge.configure")}
              </Button>
            </DialogTrigger>
          }
        />
        <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-auto p-4 text-sm sm:max-w-xl sm:p-6">
          <DialogTitle className="pr-6">{t("devBridge.configure")}</DialogTitle>
          <DialogDescription>{t("devBridge.snapshotHelp")}</DialogDescription>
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
                  className="w-36"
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
            <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1">
              {Object.values(BRIDGE_REDACTION).map((redaction) => (
                <Button
                  type="button"
                  key={redaction}
                  disabled={pending}
                  size="sm"
                  className="border border-transparent"
                  variant={state.redaction === redaction ? "outline" : "ghost"}
                  aria-pressed={state.redaction === redaction}
                  onClick={() => {
                    if (state.redaction !== redaction)
                      void update(BRIDGE_OPERATION.Redaction, { redaction })
                  }}
                >
                  {redactionLabels[redaction]}
                </Button>
              ))}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {persistent ? active : t("devBridge.sessionOnly")}
          </p>
          {props.errorMessage && (
            <InlineMessage tone="destructive" role="alert">
              {props.errorMessage}
            </InlineMessage>
          )}
          {hasAccessPassword && (
            <DurationControl
              key={String(persistent?.expiresAt)}
              pending={pending}
              initial={persistent ? undefined : GRANT_DURATION.Session}
              disabled={!state.scopes.length}
              onGrant={async (duration) => {
                if (
                  (
                    await update(BRIDGE_OPERATION.GrantDomains, {
                      duration,
                      scopes: state.scopes,
                    })
                  )?.success
                )
                  setOpen(false)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <RawAccess
        key={props.rawAccess ? "active" : String(hasAccessPassword)}
        {...props}
      />
    </>
  )
}
