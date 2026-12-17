import { useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import {
  Badge,
  Button,
  Checkbox,
  InlineMessage,
  Input,
  NoticeActionButton,
} from "~/components/ui"
import {
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "~/components/ui/dialog"
import { useMediaQuery } from "~/hooks/useMediaQuery"
import { cn } from "~/lib/utils"
import type { RawBridgeAccountOption as Account } from "~/services/devBridge/contracts"
import { SiteHealthStatus } from "~/types"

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
  children,
  warning,
  error,
  refresh,
  failure,
  pending,
  accounts,
  disabled,
  ids,
  onChange,
}: {
  children: ReactNode
  warning?: string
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
  // Leave room above the grant controls for a review row even with wrapped warnings.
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
  return (
    <DialogContent
      className={cn(
        "flex h-dvh max-w-full flex-col gap-3 rounded-none p-4 text-xs wrap-anywhere sm:max-w-full",
        twoColumns &&
          "h-[min(640px,88dvh)] rounded-2xl p-5 sm:max-w-[min(960px,95vw)]",
      )}
    >
      <div className="flex shrink-0 items-center gap-4 pr-8">
        <DialogTitle>{t("devBridge.rawAccess")}</DialogTitle>
        {!failure && (
          <NoticeActionButton disabled={pending} onClick={refresh}>
            {t("common:actions.refresh")}
          </NoticeActionButton>
        )}
      </div>
      <DialogDescription className="text-xs">
        {t("devBridge.rawAccessHelp")}
      </DialogDescription>
      <div
        className={cn(
          "grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] gap-x-3 gap-y-2",
          twoColumns && "grid-cols-[minmax(0,3fr)_minmax(0,2fr)]",
        )}
      >
        {/* Scroll the stacked lists together on short screens, leaving the grant controls in view. */}
        <div
          className={cn(
            "grid min-h-0 grid-cols-1 grid-rows-[minmax(12rem,1fr)_auto] gap-3 overflow-y-auto",
            twoColumns && "contents",
          )}
        >
          <div
            className={cn(
              "flex min-h-0 min-w-0 flex-col gap-2 overflow-y-auto",
              twoColumns && "row-span-2",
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
                      if (event.nativeEvent.isComposing || !matches.length)
                        return
                      if (
                        event.key === "ArrowUp" ||
                        event.key === "ArrowDown"
                      ) {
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
                    {Object.values(ACCOUNT_FILTER).map((key) => (
                      <Button
                        type="button"
                        size="xs"
                        key={key}
                        className="border border-transparent px-1.5"
                        aria-pressed={filter === key}
                        variant={filter === key ? "secondary" : "ghost"}
                        onClick={() => {
                          setFilter(key)
                          setActive(-1)
                        }}
                      >
                        {filterLabels[key]}
                      </Button>
                    ))}
                    <span className="ml-auto text-muted-foreground">
                      {t("devBridge.matches")} {matches.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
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
                    <NoticeActionButton
                      disabled={!ids.length || pending}
                      onClick={() => onChange([])}
                    >
                      {t("devBridge.clear")}
                    </NoticeActionButton>
                  </div>
                  <div
                    ref={list}
                    className={cn(
                      "min-h-16 flex-1 divide-y divide-border overflow-y-auto",
                      twoColumns && "overscroll-contain",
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
                </>
              ))}
          </div>
          <div
            className={cn(
              "flex min-w-0 flex-col gap-2 border-t pt-2",
              twoColumns && "min-h-0 border-t-0 border-l pt-0 pl-4",
            )}
          >
            <div className="font-medium">
              {t("devBridge.selected")} {checked.length}/{choices.length}
            </div>
            <div
              className={cn(
                "h-[clamp(3rem,12dvh,6rem)] divide-y overflow-y-auto",
                twoColumns && "h-auto flex-1 overscroll-contain",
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
                  <NoticeActionButton
                    className="shrink-0"
                    disabled={disabled}
                    onClick={() => toggleId(a.accountId)}
                  >
                    {t("common:actions.remove")}
                  </NoticeActionButton>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div
          className={cn(
            "flex min-w-0 flex-col gap-2",
            twoColumns && "border-l pl-4",
          )}
        >
          <div className="max-h-[14dvh] space-y-1 overflow-y-auto">
            {error && (
              <InlineMessage role="alert" size="sm" tone="warning">
                {error}
              </InlineMessage>
            )}
            {warning && (
              <InlineMessage role="note" tone="warning" size="sm">
                {warning}
              </InlineMessage>
            )}
            {checked.some((a) => a.disabled || a.missingCredential) && (
              <InlineMessage tone="warning" size="sm">
                {t("devBridge.credentialWarning")}
              </InlineMessage>
            )}
          </div>
          {children}
        </div>
      </div>
    </DialogContent>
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
        "flex cursor-pointer items-center gap-2 rounded-md px-1 py-2 hover:bg-muted " +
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
