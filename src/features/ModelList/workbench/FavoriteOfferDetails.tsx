import type { TFunction } from "i18next"
import { Clock, TriangleAlert, WifiOff } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Badge } from "~/components/ui"
import { pricingQuoteUnitLabel } from "~/features/ModelList/pricing/pricingScenarioOptions"
import { cn } from "~/lib/utils"
import { MODEL_LIST_SOURCE_IDENTITY_KINDS } from "~/services/modelCatalog/sourceIdentity"
import {
  samePriceDomain,
  WORKBENCH_STALE_REASONS,
  type WorkbenchPrice,
  type WorkbenchSourceSnapshot,
} from "~/services/modelList/workbench"
import type { DisplaySiteData } from "~/types"

import type { BatchVerifyModelItem } from "../verification/batchVerification"
import {
  didLastRefreshFailWithoutSuccess,
  type comparablePrice,
  type getOffers,
} from "./workbenchPrice"

/** Use the same precision for the navigation, minimum and source rows. */
export function formatAmount(price: WorkbenchPrice) {
  return `${price.currency} ${price.amount.toFixed(4)}`
}

/** Formats a stored or current unit quote using the catalog's localized labels. */
export function formatPrice(
  t: TFunction<"modelList">,
  price: ReturnType<typeof comparablePrice>,
) {
  if (!price) return undefined
  return `${formatAmount(price)} / ${pricingQuoteUnitLabel(t, price.unit)}`
}

/** Keep a neutral label when older snapshots have no participation data. */
function staleQuoteLabel(
  t: TFunction<"modelList">,
  reason: WorkbenchSourceSnapshot["staleReason"],
) {
  if (reason === WORKBENCH_STALE_REASONS.FAILED)
    return t("favorites.sourceRefreshFailed")
  if (reason === WORKBENCH_STALE_REASONS.SKIPPED)
    return t("favorites.sourceRefreshSkipped")
  return t("favorites.notUpdated")
}

// A tenth of a percentage point expressed as a ratio.
const PRICE_DIFFERENCE_STEP = 0.001

/** Avoid rounding a small positive difference to +0%. */
function relativePrice(
  price: WorkbenchPrice,
  minimum: WorkbenchPrice,
  percent: Intl.NumberFormat,
) {
  if (minimum.amount <= 0 || price.amount <= minimum.amount) return
  const difference = (price.amount - minimum.amount) / minimum.amount
  if (!Number.isFinite(difference)) return
  return difference < PRICE_DIFFERENCE_STEP / 2
    ? `<${percent.format(PRICE_DIFFERENCE_STEP)}`
    : percent.format(difference)
}

/** Display quote eligibility and the snapshot status for the selected model. */
export function FavoriteOfferDetails({
  offers,
  testItems,
  accounts,
  dateFormat,
  isOnline,
}: {
  offers: ReturnType<typeof getOffers>
  testItems: BatchVerifyModelItem[]
  accounts: DisplaySiteData[]
  dateFormat: Intl.DateTimeFormat
  isOnline: boolean
}) {
  const { t, i18n } = useTranslation("modelList")
  const percent = new Intl.NumberFormat(
    i18n.resolvedLanguage || i18n.language,
    {
      style: "percent",
      signDisplay: "always",
      maximumFractionDigits: 1,
    },
  )
  const snapshot = offers.snapshot
  const missing = snapshot?.missingSourceIds?.map(
    (id) =>
      accounts.find(
        (account) =>
          id === account.id ||
          id === "personalized-catalog:" + account.id ||
          id.startsWith(account.id + ":runtime-key:"),
      )?.name ?? t("favorites.unknownSource"),
  )
  const testByOffer = new Map(
    testItems.map((item) => [item.favorite?.offerId, item]),
  )
  const refreshFailed = didLastRefreshFailWithoutSuccess(snapshot)
  const hasWarning = snapshot?.refreshFailedAt !== undefined
  const StatusIcon = !isOnline ? WifiOff : hasWarning ? TriangleAlert : Clock
  const changeLabel = !isOnline
    ? t("favorites.offlineChange")
    : t("favorites.change", {
        status: refreshFailed
          ? t("favorites.notUpdated")
          : snapshot?.capturedAt !== undefined
            ? t("favorites.updatedRecord")
            : t("favorites.firstRecord"),
      })

  return (
    <div className="mt-4">
      {(offers.rows.length > 0 || offers.lowest) && (
        <div className="flex items-baseline justify-between gap-3 border-b pb-2">
          <h4 className="shrink-0 text-sm font-semibold">
            {t("favorites.offers")}
          </h4>

          <p className="min-w-0 text-end text-xs text-muted-foreground tabular-nums">
            <StatusIcon
              aria-hidden
              className={cn(
                "me-1 inline size-3.5 align-text-bottom",
                hasWarning && isOnline && "text-warning-text",
              )}
            />
            {snapshot?.capturedAt !== undefined && (
              <>
                {testItems.some((item) => item.favorite)
                  ? dateFormat.format(snapshot.capturedAt)
                  : t("favorites.snapshotAt", {
                      date: dateFormat.format(snapshot.capturedAt),
                    })}
                {" · "}
              </>
            )}
            <span className="inline-block">{changeLabel}</span>
          </p>
        </div>
      )}
      {snapshot?.refreshFailedAt !== undefined && (
        <p className="my-2 text-sm text-warning-text" role="status">
          {t(
            refreshFailed
              ? "favorites.refreshFailedAt"
              : "favorites.partialRefreshFailedAt",
            { date: dateFormat.format(snapshot.refreshFailedAt) },
          )}
        </p>
      )}
      {missing?.map((name, index) => (
        <p
          key={snapshot?.missingSourceIds?.[index]}
          className="border-b py-2 text-sm text-warning-text"
        >
          {name} ·{" "}
          {offers.rows.length > 0 && (
            <>{t("favorites.sourceRefreshFailed")} · </>
          )}
          {t("groupQuotes.noQuote")}
        </p>
      ))}
      {offers.rows.length > 0 && (
        <ul className="divide-y">
          {offers.rows.map((source) => {
            const minimum =
              !source.stale &&
              !offers.stale &&
              source.price &&
              samePriceDomain(source.price, offers.lowest)
                ? offers.lowest
                : undefined
            const test = testByOffer.get(source.id)
            const key = test?.sourceIdentity
            const lowest = minimum && source.price?.amount === minimum.amount
            const increase =
              minimum &&
              source.price &&
              relativePrice(source.price, minimum, percent)
            return (
              <li
                key={source.id}
                className="grid grid-cols-1 items-baseline gap-x-4 gap-y-0.5 py-3 text-sm sm:grid-cols-2"
              >
                <span className="font-medium sm:row-span-2">
                  {source.name}
                  {source.referenceCatalog && (
                    <span className="text-xs text-muted-foreground">
                      {" · "}
                      {t("displayFacts.providerReferenceCatalog")}
                    </span>
                  )}
                  {source.group && (
                    <span className="font-mono text-xs text-muted-foreground">
                      {" "}
                      · {source.group}
                    </span>
                  )}
                  {test && (
                    <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                      {test.favorite?.chooseFrom
                        ? t("favorites.chooseAccountKey")
                        : t("favorites.testWith", {
                            key:
                              key?.kind ===
                              MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_RUNTIME_KEY
                                ? key.runtimeKeyName ||
                                  t("favorites.originalKey")
                                : key?.kind ===
                                    MODEL_LIST_SOURCE_IDENTITY_KINDS.ACCOUNT_TOKEN
                                  ? key.tokenName || t("favorites.originalKey")
                                  : t("favorites.testKeyPending"),
                          })}
                    </span>
                  )}
                </span>
                <span className="text-balance tabular-nums sm:text-end">
                  {source.referenceCatalog && source.price && (
                    <Badge variant="warning" className="me-1">
                      {t("referencePrice")}
                    </Badge>
                  )}
                  {formatPrice(t, source.price) ??
                    (source.planRestricted
                      ? t("displayFacts.planRestricted")
                      : t("favorites.notComparable"))}
                </span>
                {lowest && (
                  <span className="text-xs font-medium text-success-text sm:text-end">
                    {t("favorites.lowest")}
                  </span>
                )}
                {increase && (
                  <span className="text-xs text-muted-foreground tabular-nums sm:text-end">
                    {t("favorites.aboveLowest", { difference: increase })}
                  </span>
                )}
                {(source.stale || !isOnline) && (
                  <span className="text-xs text-warning-text sm:text-end">
                    {staleQuoteLabel(t, source.staleReason)}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
