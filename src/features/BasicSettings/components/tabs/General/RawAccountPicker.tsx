import { RefreshCw, ShieldAlert } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { SegmentedControl } from "~/components/SegmentedControl"
import { SizingText } from "~/components/SizingText"
import {
  Badge,
  Button,
  Checkbox,
  InlineMessage,
  Input,
  NoticeActionButton,
} from "~/components/ui"
import { useMediaQuery } from "~/hooks/useMediaQuery"
import { cn } from "~/lib/utils"
import type {
  RawBridgeAccountOption as Account,
  GrantDuration,
} from "~/services/devBridge/contracts"
import { SiteHealthStatus } from "~/types"

import { BridgeCancel, BridgeDialog } from "./BridgeDialog"
import { DurationControl, useDurationLabels } from "./DevBridgeGrantControls"
import {
  ACCOUNT_FILTER,
  accountLabel,
  authLabel,
  filterAccounts,
  userLabel,
  type AccountFilter,
} from "./rawAccountLabels"

const VISIBLE_TAGS = 2

/** Search and review use internal labels. Only a confirmed reference goes into the command. */
export function RawAccountPicker({
  duration,
  setDuration,
  onGrant,
  error,
  refresh,
  failure,
  pending,
  accounts,
  disabled,
  ids,
  onChange,
}: {
  duration: GrantDuration
  setDuration: (value: GrantDuration) => void
  onGrant: () => void
  error?: string
  refresh: () => void
  failure?: string
  pending: boolean
  accounts?: Account[]
  disabled: boolean
  ids: string[]
  onChange: (ids: string[]) => void
}) {
  const { t } = useTranslation("settings")
  const sheet = useMediaQuery("(max-width: 719.98px)")
  const labels = useDurationLabels()
  const twoColumns = useMediaQuery("(min-width: 720px) and (min-height: 480px)")
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<AccountFilter>(ACCOUNT_FILTER.All)
  const [active, setActive] = useState(-1)
  const list = useRef<HTMLDivElement>(null)
  const filterLabels = {
    [ACCOUNT_FILTER.All]: t("devBridge.all"),
    [ACCOUNT_FILTER.Enabled]: t("common:status.enabled"),
    [ACCOUNT_FILTER.Token]: ACCOUNT_FILTER.Token,
    [ACCOUNT_FILTER.Cookie]: ACCOUNT_FILTER.Cookie,
  }
  const choices = accounts ?? []
  const selected = new Set(ids)
  const checked = choices.filter((a) => selected.has(a.accountId))
  const all = checked.length > 0 && checked.length === choices.length
  const { matches, ref } = filterAccounts(choices, query, filter)
  /** Rebuild the selection in bridge order, including hidden matches. */
  function toggleId(id: string) {
    if (disabled) return
    if (selected.has(id)) selected.delete(id)
    else selected.add(id)
    onChange(choices.map((a) => a.accountId).filter((id) => selected.has(id)))
  }
  const grantLabel = all ? t("devBridge.unlockAll") : t("devBridge.unlockRaw")
  const controls = (
    <>
      <div className="max-h-[14dvh] space-y-1 overflow-y-auto">
        {error && (
          <InlineMessage role="alert" size="sm" tone="warning">
            {error}
          </InlineMessage>
        )}
        {all && (
          <InlineMessage role="note" tone="warning" size="sm">
            {t("devBridge.allWarning")}
          </InlineMessage>
        )}
        {checked.some((a) => a.disabled || a.missingCredential) && (
          <InlineMessage tone="warning" size="sm">
            {t("devBridge.credentialWarning")}
          </InlineMessage>
        )}
      </div>

      <DurationControl
        label={t("devBridge.rawDuration")}
        duration={duration}
        disabled={pending}
        onChange={setDuration}
      />
    </>
  )
  return (
    <BridgeDialog
      sheet={sheet}
      icon={ShieldAlert}
      title={t("devBridge.rawAccess")}
      description={t("devBridge.rawAccessHelp")}
      className={cn(
        "h-[min(640px,94dvh)] sm:max-w-[min(960px,95vw)]",
        // Scroll the sheet itself if the header and warnings would hide the review row.
        sheet &&
          "h-[92dvh] max-h-[92dvh] grid-rows-[auto_minmax(6rem,1fr)_auto] overflow-y-auto sm:max-w-none",
      )}
      headerAction={
        !failure && (
          <Button
            type="button"
            size={sheet ? "icon-sm" : "sm"}
            variant="outline"
            disabled={pending}
            aria-label={t("common:actions.refresh")}
            onClick={refresh}
          >
            <RefreshCw />
            {!sheet && t("common:actions.refresh")}
          </Button>
        )
      }
      bodyClassName={cn(
        "space-y-0",
        sheet && "overscroll-auto",
        twoColumns
          ? "grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4"
          : "space-y-3",
      )}
      footerClassName={!twoColumns && !sheet ? "sm:items-end" : undefined}
      footer={
        <>
          {twoColumns ? (
            <span className="mr-auto text-xs text-muted-foreground">
              {t("devBridge.selected")} {checked.length} · {labels[duration]}
            </span>
          ) : (
            <div className="grid w-full min-w-0 gap-1">{controls}</div>
          )}
          {!sheet && <BridgeCancel />}
          <Button
            type="button"
            variant={all ? "warning" : "default"}
            disabled={disabled || !checked.length}
            onClick={onGrant}
          >
            <span className="grid min-w-0 flex-1 grid-cols-1 items-center">
              <SizingText
                className="col-start-1 row-start-1"
                text={`${t("devBridge.unlockAll")} · ${choices.length}`}
              />
              <span className="col-start-1 row-start-1">
                {checked.length
                  ? `${grantLabel} · ${checked.length}`
                  : grantLabel}
              </span>
            </span>
          </Button>
        </>
      }
    >
      <div
        className={cn(
          "flex min-w-0 flex-col gap-2",
          twoColumns && "min-h-0 overflow-y-auto",
        )}
      >
        {failure && (
          <InlineMessage role="alert" tone="destructive" size="sm">
            {failure}{" "}
            <NoticeActionButton disabled={pending} onClick={refresh}>
              {t("common:actions.retry")}
            </NoticeActionButton>
          </InlineMessage>
        )}
        {pending && !accounts && (
          <span role="status">{t("common:status.loading")}</span>
        )}
        {accounts &&
          (!choices.length ? (
            <InlineMessage size="sm">{t("devBridge.empty")}</InlineMessage>
          ) : (
            <>
              <Input
                type="search"
                aria-label={t("devBridge.search")}
                placeholder={t("devBridge.search")}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setActive(-1)
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || !matches.length) return
                  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                    event.preventDefault()
                    const next =
                      event.key === "ArrowDown"
                        ? (active + 1) % matches.length
                        : active <= 0
                          ? matches.length - 1
                          : active - 1
                    setActive(next)
                    list.current?.children[next]?.scrollIntoView?.({
                      block: "nearest",
                    })
                  } else if (event.key === "Enter" && matches[active]) {
                    event.preventDefault()
                    toggleId(matches[active].accountId)
                  }
                }}
              />
              <div className="flex flex-wrap items-center gap-1">
                <SegmentedControl
                  layout="fit"
                  size="sm"
                  aria-label={t("devBridge.search")}
                  value={filter}
                  options={Object.values(ACCOUNT_FILTER).map((value) => ({
                    value,
                    label: filterLabels[value],
                  }))}
                  onValueChange={(value) => {
                    setFilter(value)
                    setActive(-1)
                  }}
                />
                <span className="ml-auto text-xs text-muted-foreground">
                  {t("devBridge.matches")} {matches.length}
                </span>
              </div>
              <div className="flex min-h-32 flex-1 flex-col overflow-hidden rounded-lg border text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1 border-b bg-surface-subtle/60 px-3 py-1.5">
                  <label className="flex cursor-pointer items-center gap-2">
                    <Checkbox
                      disabled={disabled}
                      checked={all || (ids.length ? "indeterminate" : false)}
                      onCheckedChange={() =>
                        onChange(all ? [] : choices.map((a) => a.accountId))
                      }
                    />
                    {t("devBridge.allAccounts")} · {choices.length}
                  </label>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={!ids.length || pending}
                    onClick={() => onChange([])}
                  >
                    {t("devBridge.clear")}
                  </Button>
                </div>
                <div
                  ref={list}
                  className={cn(
                    "min-h-16 flex-1 divide-y divide-border overflow-y-auto",
                    twoColumns ? "overscroll-contain" : "max-h-[32dvh]",
                  )}
                >
                  {matches.map((a, index) => (
                    <RawAccountRow
                      key={a.accountId}
                      account={a}
                      active={index === active}
                      selected={selected.has(a.accountId)}
                      disabled={disabled}
                      toggle={() => toggleId(a.accountId)}
                      matchedRef={ref}
                    />
                  ))}
                  {!matches.length && (
                    <InlineMessage size="sm">
                      <span>{t("devBridge.noMatches")}</span>{" "}
                      <NoticeActionButton
                        onClick={() => {
                          setQuery("")
                          setFilter(ACCOUNT_FILTER.All)
                          setActive(-1)
                        }}
                      >
                        {t("devBridge.resetSearch")}
                      </NoticeActionButton>
                    </InlineMessage>
                  )}
                </div>
              </div>
            </>
          ))}
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-col gap-2 border-t pt-2 text-xs",
          twoColumns && "min-h-0 overflow-y-auto border-t-0 border-l pt-0 pl-4",
        )}
      >
        <div className="font-medium">
          {t("devBridge.selected")} {checked.length}/{choices.length}
        </div>
        <div
          className={cn(
            "h-[clamp(3rem,12dvh,6rem)] divide-y overflow-y-auto",
            twoColumns && "h-auto min-h-14 flex-1 overscroll-contain",
          )}
        >
          {checked.map((a) => (
            <div
              key={a.accountId}
              className="flex items-center justify-between gap-2 py-2"
            >
              <span className="min-w-0">
                <span className="block truncate" title={accountLabel(a)}>
                  #{a.ref} ·{" "}
                  {[a.siteName || a.siteType, a.origin]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="wrap-anywhere text-muted-foreground">
                  {[userLabel(a), authLabel(a)].filter(Boolean).join(" · ")}
                </span>
                {a.missingCredential &&
                  " · " + t("devBridge.missingCredential")}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="shrink-0"
                disabled={disabled}
                onClick={() => toggleId(a.accountId)}
              >
                {t("common:actions.remove")}
              </Button>
            </div>
          ))}
        </div>
        {twoColumns && controls}
      </div>
    </BridgeDialog>
  )
}

/** Keep status badges and identity details together for each selectable account. */
function RawAccountRow({
  account: a,
  active,
  selected,
  disabled,
  toggle,
  matchedRef,
}: {
  account: Account
  active: boolean
  selected: boolean
  disabled: boolean
  toggle: () => void
  matchedRef?: string
}) {
  const { t } = useTranslation("settings")
  const isError = a.healthStatus === SiteHealthStatus.Error
  return (
    <label
      className={
        "flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-muted " +
        (active ? "bg-muted" : selected ? "bg-primary/10" : "")
      }
    >
      <Checkbox
        checked={selected}
        disabled={disabled}
        onCheckedChange={toggle}
      />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="grid w-full grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
            <strong className="truncate text-sm" title={a.siteName}>
              {a.siteName || a.origin || t("devBridge.scopes.accounts")}
            </strong>
            <span className="truncate" title={userLabel(a)}>
              {userLabel(a)}
            </span>
            <span className="truncate text-muted-foreground" title={a.siteType}>
              {[authLabel(a), a.siteType].filter(Boolean).join(" · ")}
            </span>
          </span>
          {a.disabled && (
            <Badge variant="secondary">{t("common:status.disabled")}</Badge>
          )}
          {a.missingCredential && (
            <Badge variant="warning">{t("devBridge.missingCredential")}</Badge>
          )}
          {(a.healthStatus === SiteHealthStatus.Warning || isError) && (
            <span
              className={
                isError ? "text-destructive" : "text-warning-indicator"
              }
            >
              {isError ? t("common:status.error") : t("devBridge.warning")}
            </span>
          )}
          {matchedRef && (
            <span>
              {t("devBridge.matches")} #{matchedRef}
            </span>
          )}
        </span>
        <span className="block truncate text-muted-foreground" title={a.notes}>
          {[
            a.origin,
            a.tags?.slice(0, VISIBLE_TAGS).join(" · "),
            a.tags && a.tags.length > VISIBLE_TAGS
              ? "+" + (a.tags.length - VISIBLE_TAGS)
              : "",
            a.notes,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
    </label>
  )
}
