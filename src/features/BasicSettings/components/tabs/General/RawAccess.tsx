import { ShieldAlert } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { FieldHelpPopover } from "~/components/FieldHelpPopover"
import { Badge, Button, CardItem } from "~/components/ui"
import { Dialog, DialogTrigger } from "~/components/ui/dialog"
import {
  BRIDGE_ERROR,
  BRIDGE_OPERATION,
  GRANT_DURATION,
  GRANT_KIND,
  type BridgeResponse,
  type GrantDuration,
} from "~/services/devBridge/contracts"

import {
  AccessNotice,
  useDurationLabels,
  type AccessProps,
} from "./DevBridgeGrantControls"
import { RawAccountPicker } from "./RawAccountPicker"
import { RawHandoff } from "./RawHandoff"

const SELECTION_FAILURE = { List: "list", Binding: "binding" } as const
type SelectionFailure =
  (typeof SELECTION_FAILURE)[keyof typeof SELECTION_FAILURE]

/** Keep raw selection separate from the active grant and reset drafts after revocation. */
export function RawAccess({
  pending,
  rawAccess,
  accounts,
  totalAccounts,
  refreshState,
  installationId,
  update,
  state,
  revokedAccess,
  hasAccessPassword,
  errorMessage,
}: AccessProps) {
  const { t, i18n } = useTranslation("settings")
  const labels = useDurationLabels()
  const [duration, setDuration] = useState<GrantDuration>(
    GRANT_DURATION.FiveMinutes,
  )
  const [ids, setIds] = useState<string[]>([])
  const grantedCount =
    rawAccess &&
    ("accountIds" in rawAccess
      ? rawAccess.accountIds.length
      : "accountId" in rawAccess
        ? 1
        : accounts?.length)
  const grantedAll =
    rawAccess &&
    ("allAccounts" in rawAccess ||
      (grantedCount && grantedCount === totalAccounts))
  const deadline =
    rawAccess &&
    (rawAccess.expiresAt === null
      ? rawAccess.session
        ? t("devBridge.session")
        : t("devBridge.permanent")
      : t("devBridge.until", {
          time: new Date(rawAccess.expiresAt).toLocaleString(i18n.language),
        }))
  return (
    <CardItem
      rightContentClassName="min-h-(--density-control-sm)"
      icon={<ShieldAlert className="size-5 text-muted-foreground" />}
      title={t("devBridge.rawAccess")}
      titleContent={
        <>
          <FieldHelpPopover
            label={t("devBridge.rawAccess")}
            content={t("devBridge.rawAccessHelp")}
          />
          {rawAccess ? (
            <Badge role="status" variant="warning">
              {t("devBridge.rawAccessActive")}
              {grantedCount
                ? " · " + t("devBridge.accountCount", { count: grantedCount })
                : ""}
              {grantedAll ? " · " + t("devBridge.allAccounts") : ""}
            </Badge>
          ) : (
            <Badge variant="secondary">
              {t("devBridge.notGranted")}
              {ids.length > 0 && ` · ${t("devBridge.selected")} ${ids.length}`}
            </Badge>
          )}
        </>
      }
      description={
        rawAccess ? (
          <span className="block text-xs" title={deadline}>
            {deadline}
          </span>
        ) : state.expiredAccess === GRANT_KIND.Raw ||
          revokedAccess === GRANT_KIND.Raw ? (
          <AccessNotice
            kind={GRANT_KIND.Raw}
            expired={state.expiredAccess}
            revoked={revokedAccess}
          />
        ) : (
          <span className="block text-xs">
            {hasAccessPassword ? (
              <>
                {t("devBridge.rawDuration")} · {labels[duration]}
              </>
            ) : (
              t("devBridge.passwordRequired")
            )}
          </span>
        )
      }
      rightContent={
        rawAccess ? (
          <div className="flex w-full flex-col justify-end gap-1 sm:w-auto sm:flex-row sm:items-center">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="px-1 text-destructive-text sm:px-3"
              disabled={pending}
              onClick={() => void update(BRIDGE_OPERATION.RevokeRaw)}
            >
              {t("devBridge.revokeRaw")}
            </Button>
            <RawHandoff
              accounts={accounts ?? []}
              access={rawAccess}
              refresh={refreshState}
              installationId={installationId}
              deadline={deadline}
            />
          </div>
        ) : (
          <RawGrant
            ids={ids}
            setIds={setIds}
            duration={duration}
            setDuration={setDuration}
            pending={pending}
            hasAccessPassword={hasAccessPassword}
            update={update}
            errorMessage={errorMessage}
          />
        )
      }
    />
  )
}

/** Retain the draft across dismissals, but drop it as soon as a grant replaces the picker. */
function RawGrant({
  ids,
  setIds,
  duration,
  setDuration,
  pending,
  hasAccessPassword,
  update,
  errorMessage,
}: Pick<
  AccessProps,
  "pending" | "hasAccessPassword" | "update" | "errorMessage"
> & {
  ids: string[]
  setIds: (ids: string[]) => void
  duration: GrantDuration
  setDuration: (duration: GrantDuration) => void
}) {
  const { t } = useTranslation("settings")
  const [options, setOptions] = useState<BridgeResponse>()
  const [changed, setChanged] = useState(false)
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState<SelectionFailure>()
  const refresh = async () => {
    const next = await update(BRIDGE_OPERATION.RawAccounts, { explicit: true })
    if (!next?.success || !next.accounts)
      return setFailed(SELECTION_FAILURE.List)
    if (!next.selectionIdentity) return setFailed(SELECTION_FAILURE.Binding)
    setFailed(undefined)
    if (ids.length && options?.selectionIdentity !== next.selectionIdentity) {
      setIds([])
      setChanged(true)
    }
    setOptions(next)
  }
  const selectionReady = !failed && !!options?.selectionIdentity
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) void refresh()
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="w-full sm:w-auto"
          size="sm"
          aria-label={t("devBridge.rawAccount")}
          disabled={pending || !hasAccessPassword}
        >
          {t("devBridge.chooseAccount")}
        </Button>
      </DialogTrigger>
      {hasAccessPassword && (
        <RawAccountPicker
          refresh={refresh}
          duration={duration}
          setDuration={setDuration}
          pending={pending}
          accounts={failed ? undefined : options?.accounts}
          failure={
            failed === SELECTION_FAILURE.List
              ? t("devBridge.listFailed")
              : failed === SELECTION_FAILURE.Binding
                ? t("devBridge.bindingUnavailable")
                : undefined
          }
          disabled={pending || !selectionReady}
          ids={ids}
          onChange={(next) => {
            setIds(next)
            setChanged(false)
          }}
          error={changed ? t("devBridge.rawSelectionChanged") : errorMessage}
          onGrant={async () => {
            const response = await update(BRIDGE_OPERATION.UnlockRaw, {
              duration,
              selectionIdentity: options?.selectionIdentity,
              accountIds: ids,
            })
            if (response?.success) {
              setIds([])
              setOpen(false)
              setOptions(undefined)
            }
            if (
              (response?.error === BRIDGE_ERROR.RawSelectionChanged ||
                response?.error === BRIDGE_ERROR.ConsentChanged) &&
              response.state?.enabled !== false
            ) {
              setIds([])
              setChanged(true)
              setOpen(true)
              await refresh()
            }
          }}
        />
      )}
    </Dialog>
  )
}
