import { Pause, RefreshCw, UserPlus, Users } from "lucide-react"
import { useRef, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { HelpHintIcon } from "~/components/icons/productIcons"
import { Button, IconButton } from "~/components/ui"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "~/components/ui/sheet"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { ACCOUNT_MANAGEMENT_ROUTE_ACTIONS } from "~/features/AccountManagement/routeParams"
import { END_OF_DAY_REFRESH_TIME_LABEL } from "~/features/BalanceHistory/contracts"
import { pushWithinOptionsPage } from "~/utils/navigation/optionsPage"

import type { useBalanceHistoryViewModel } from "./workspace/useBalanceHistoryViewModel"

type GuidanceModel = Pick<
  ReturnType<typeof useBalanceHistoryViewModel>,
  | "totalAccounts"
  | "hasEnabledAccounts"
  | "hasDisabledHistory"
  | "isStoreEmpty"
  | "shouldShowEnableBalanceHistoryHint"
  | "paused"
  | "canRefresh"
  | "isRefreshing"
  | "refreshLabel"
>

/** Keep the full explanation accessible from both first use and the report. */
export function HistoryHelp({
  compact = false,
  content,
  settingsAction,
}: {
  compact?: boolean
  content?: { title: string; description: string; sections: string[][] }
  settingsAction: ReactNode
}) {
  const { t } = useTranslation("balanceHistory")
  const titleRef = useRef<HTMLHeadingElement>(null)
  const icon = <HelpHintIcon aria-hidden className="size-4" />
  const sections = content?.sections ?? [
    [t("help.automatic"), t("help.automaticText")],
    [t("help.refresh"), t("help.refreshText")],
    [t("help.trend"), t("help.trendText")],
    [
      t("help.night"),
      t("help.nightText", { time: END_OF_DAY_REFRESH_TIME_LABEL }),
    ],
  ]
  return (
    <Sheet>
      <SheetTrigger asChild>
        {compact ? (
          <IconButton
            variant="outline"
            size="sm"
            aria-label={content?.title ?? t("help.title")}
          >
            {icon}
          </IconButton>
        ) : (
          <Button variant="link" className="px-1" leftIcon={icon}>
            {content?.title ?? t("help.title")}
          </Button>
        )}
      </SheetTrigger>
      <SheetContent
        className="w-full max-w-full sm:max-w-md"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          titleRef.current?.focus()
        }}
      >
        <SheetHeader className="border-b border-border">
          <SheetTitle ref={titleRef} tabIndex={-1} className="outline-none">
            {content?.title ?? t("help.title")}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {content?.description ?? t("help.description")}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 space-y-density-6 overflow-y-auto px-4 pb-density-6">
          {sections.map(([title, body]) => (
            <section key={title}>
              <h3 className="text-base font-semibold">{title}</h3>
              <p className="mt-density-2 text-sm leading-relaxed text-muted-foreground">
                {body}
              </p>
            </section>
          ))}
          {settingsAction}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** Borderless canvas shared by onboarding and recoverable report filters. */
export function HistoryEmptyState({
  icon,
  title,
  description,
  children,
  compact = false,
}: {
  icon: ReactNode
  title: string
  description: string
  children: ReactNode
  compact?: boolean
}) {
  return (
    <section
      className={`flex flex-col items-center justify-center gap-y-density-2 text-center ${compact ? "min-h-[270px] px-4 pt-9 pb-11 sm:min-h-[310px] sm:px-6 sm:pt-13 sm:pb-16" : "min-h-[300px] px-4 pt-11 pb-13 sm:min-h-[360px] sm:px-6 sm:pt-16 sm:pb-18"}`}
    >
      {icon}
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-[34em] text-sm leading-relaxed text-muted-foreground">
        {description}
      </p>
      <div className="mt-density-2 flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-density-2 [&>button]:min-h-[38px]">
        {children}
      </div>
    </section>
  )
}

/** The calendar and account illustrations use the current theme accent. */
export function Illustration({
  account,
  disabled,
}: {
  account: boolean
  disabled: boolean
}) {
  return (
    <svg
      aria-hidden="true"
      className={disabled ? "text-muted-foreground" : "text-link"}
      width="148"
      height="98"
      viewBox="0 0 160 104"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <ellipse
        cx="80"
        cy="53"
        rx="63"
        ry="44"
        className={disabled ? "fill-muted" : "fill-primary-soft"}
      />
      {!disabled && (
        <path
          d="M14 44h9m-4.5-4.5v9m106-25h10m-5-5v10M30 78h6m-3-3v6"
          stroke="currentColor"
          strokeWidth="2"
          opacity=".44"
        />
      )}
      <g transform="rotate(-6 76 51)" stroke="currentColor" strokeWidth="2.4">
        {account ? (
          <>
            <rect
              x="42"
              y="22"
              width="72"
              height="58"
              rx="11"
              className="fill-background"
              strokeDasharray={disabled ? "5 4" : undefined}
            />
            <circle cx="63" cy="45" r="7.5" />
            <path d="M53 65c2.2-5.2 17.8-5.2 20 0" />
            <path d="M81 42h20M81 52h14" opacity=".42" strokeWidth="3" />
          </>
        ) : (
          <>
            <rect
              x="45"
              y="21"
              width="66"
              height="62"
              rx="10"
              className="fill-background"
            />
            <path d="M45 40h66M61 15v12m33-12v12" />
            <path
              d="M58 52h4m13 0h4m13 0h4M58 65h4m13 0h4"
              strokeWidth="5.5"
              opacity=".34"
            />
          </>
        )}
      </g>
      {disabled ? (
        <>
          <rect
            x="86"
            y="59"
            width="42"
            height="24"
            rx="12"
            className="fill-current stroke-background"
            strokeWidth="4"
          />
          <circle cx="99" cy="71" r="6" className="fill-background" />
        </>
      ) : (
        <>
          <circle
            cx="107"
            cy="73"
            r="20"
            className="fill-primary stroke-background"
            strokeWidth="4"
          />
          <path
            d={account ? "M107 65v16M99 73h16" : "M107 63v10l6 4"}
            className="stroke-primary-foreground"
            strokeWidth="2.6"
          />
        </>
      )}
    </svg>
  )
}

/** Return to the account list to re-enable accounts with saved records. */
export function ManageHistoryAccounts() {
  const { t } = useTranslation("balanceHistory")
  return (
    <Button
      leftIcon={<Users aria-hidden className="size-4" />}
      onClick={() => pushWithinOptionsPage(`#${MENU_ITEM_IDS.ACCOUNT}`)}
    >
      {t("actions.accounts")}
    </Button>
  )
}

/** Offer the single next step for the current recording and account state. */
export function HistoryGuidance({
  model,
  settingsAction,
  onRefresh,
}: {
  model: GuidanceModel
  settingsAction: ReactNode
  onRefresh: () => void
}) {
  const { t } = useTranslation("balanceHistory")
  const { totalAccounts: count, hasEnabledAccounts, isStoreEmpty } = model
  const help = isStoreEmpty && <HistoryHelp settingsAction={settingsAction} />
  if (model.shouldShowEnableBalanceHistoryHint)
    return (
      <HistoryEmptyState
        icon={
          <Pause
            aria-hidden
            className="size-[54px] rounded-full bg-muted p-3.5 text-muted-foreground"
          />
        }
        title={t("hints.disabled.title")}
        description={t("hints.disabled.description")}
      >
        {settingsAction}
        {help}
      </HistoryEmptyState>
    )
  const illustration = (
    <Illustration
      account={!hasEnabledAccounts}
      disabled={count > 0 && !hasEnabledAccounts}
    />
  )
  if (!count)
    return (
      <HistoryEmptyState
        icon={illustration}
        title={t("empty.noAccounts")}
        description={
          model.paused ? t("hints.disabled.description") : t("empty.addHint")
        }
      >
        <Button
          leftIcon={<UserPlus aria-hidden className="size-4" />}
          onClick={() =>
            pushWithinOptionsPage(`#${MENU_ITEM_IDS.ACCOUNT}`, {
              action: ACCOUNT_MANAGEMENT_ROUTE_ACTIONS.Add,
            })
          }
        >
          {t("actions.addAccount")}
        </Button>
        {help}
      </HistoryEmptyState>
    )
  if (!hasEnabledAccounts)
    return (
      <HistoryEmptyState
        icon={illustration}
        title={t("empty.allDisabled")}
        description={
          model.hasDisabledHistory
            ? t("empty.savedDisabled", { count })
            : model.paused
              ? t("hints.disabled.description")
              : t("empty.disabled", { count })
        }
      >
        <ManageHistoryAccounts />
        {help}
      </HistoryEmptyState>
    )
  return (
    <HistoryEmptyState
      icon={illustration}
      title={t("empty.title")}
      description={t("empty.description")}
    >
      <Button
        leftIcon={<RefreshCw aria-hidden className="size-4" />}
        disabled={!model.canRefresh}
        loading={model.isRefreshing}
        onClick={onRefresh}
      >
        {model.refreshLabel}
      </Button>
      {help}
    </HistoryEmptyState>
  )
}
