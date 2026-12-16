import { ChevronDown, ChevronUp, FileSearch, TriangleAlert } from "lucide-react"
import { Fragment, useId, useState, useSyncExternalStore } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import toast from "~/lib/notify"
import {
  AUDIT_STATUS,
  FIELD_CODES,
  needsPricingReview,
  pricingAuditJsonl,
  type AuditRow,
} from "~/services/modelPricing/audit/report"
import {
  readPricingAudit,
  subscribePricingAudit,
} from "~/services/modelPricing/audit/session"
import { useDevUnlocked } from "~/utils/core/devMode"

const SUMMARY_CODES = [
  FIELD_CODES.Invalid,
  FIELD_CODES.Unsupported,
  AUDIT_STATUS.Failed,
  AUDIT_STATUS.CacheOnly,
  AUDIT_STATUS.NotInstrumented,
  AUDIT_STATUS.NoPricing,
] as const

/** A tab-wide view independent of account, model filters, and quote results. */
export function LivePricingFieldAudit() {
  const unlocked = useDevUnlocked()
  const rows = useSyncExternalStore(subscribePricingAudit, readPricingAudit)
  return unlocked && rows.length ? <PricingFieldAudit rows={rows} /> : null
}

/** Keep the human summary and the machine export on the same observations. */
export function PricingFieldAudit({
  rows,
  fixture = false,
  simulate = false,
  onSimulate,
}: {
  rows: AuditRow[]
  fixture?: boolean
  simulate?: boolean
  onSimulate?: () => void
}) {
  const { t } = useTranslation("modelList")
  const [open, setOpen] = useState(false)
  const id = useId()
  const title = t("diagnostics.audit.title")
  const heading = (
    <span className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
      <FileSearch aria-hidden className="size-4" />
      {title}
    </span>
  )
  const frame =
    "my-density-4 @container min-w-0 overflow-hidden rounded-lg border bg-card text-sm"

  if (!rows.length)
    return (
      <section aria-label={title} className={frame}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-muted/30 py-3 pr-9 pl-4">
          {heading}
          <p className="text-xs text-muted-foreground">
            {t("diagnostics.audit.empty")}
          </p>
        </div>
      </section>
    )
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pricingAuditJsonl(rows))
      toast.success(t("diagnostics.copied"))
    } catch {
      toast.error(t("diagnostics.copyFailed"))
    }
  }
  return (
    <section aria-label={title} className={frame}>
      {/* Keep text, actions and the list scrollbar clear of the floating Dev Panel trigger. */}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex w-full flex-wrap justify-between gap-x-4 gap-y-2 rounded-none bg-muted/30 py-3 pr-9 pl-4 text-left text-xs font-normal text-muted-foreground focus-visible:ring-inset"
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-2">
            {heading}
            {open ? (
              <ChevronUp className="size-4" aria-hidden />
            ) : (
              <ChevronDown className="size-4" aria-hidden />
            )}
          </span>
          <span>
            {simulate
              ? t("diagnostics.audit.simulated")
              : fixture
                ? t("diagnostics.audit.fixtures")
                : t("diagnostics.audit.session")}
          </span>
        </span>
        <AuditMetrics rows={rows} />
      </Button>
      {open && (
        <div
          id={id}
          className="border-t py-3 pr-9 pl-4 text-xs text-muted-foreground"
        >
          <div className="flex flex-col gap-3 pb-3 @min-[38rem]:flex-row @min-[38rem]:items-center @min-[38rem]:justify-between">
            <p className="min-w-0 leading-relaxed">
              {t("diagnostics.audit.scope")}
            </p>
            <div className="flex flex-wrap gap-2 @min-[38rem]:max-w-1/2 @min-[38rem]:shrink-0">
              {onSimulate && (
                <Button size="sm" variant="outline" onClick={onSimulate}>
                  {simulate
                    ? t("diagnostics.audit.restore")
                    : t("diagnostics.audit.simulate")}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={copy}>
                {t("diagnostics.audit.copy")}
              </Button>
            </div>
          </div>
          <AuditRows rows={rows} />
        </div>
      )}
    </section>
  )
}

/** Group only the two unmapped categories. Failures and cache reads remain distinct. */
function AuditMetrics({ rows }: { rows: readonly AuditRow[] }) {
  const { t } = useTranslation("modelList")
  const counts = new Map<AuditRow["code"], number>()
  for (const { code, count } of rows)
    counts.set(code, (counts.get(code) ?? 0) + count)
  const unmapped =
    (counts.get(FIELD_CODES.Unknown) ?? 0) +
    (counts.get(FIELD_CODES.Unmapped) ?? 0)
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
      {(counts.has(AUDIT_STATUS.Scanned) || unmapped > 0) && (
        <Metric
          attention={unmapped > 0}
          label={t("diagnostics.audit.unmapped", { value: unmapped })}
        />
      )}
      {SUMMARY_CODES.map(
        (code) =>
          counts.has(code) && (
            <Metric
              key={code}
              attention={
                code === FIELD_CODES.Invalid || code === AUDIT_STATUS.Failed
              }
              label={code + " × " + counts.get(code)}
            />
          ),
      )}
      <Metric
        label={t("diagnostics.audit.scanned", {
          count: counts.get(AUDIT_STATUS.Scanned) ?? 0,
        })}
      />
    </span>
  )
}

/** Keep a count and its label together even when the header wraps. */
function Metric({
  attention = false,
  label,
}: {
  attention?: boolean
  label: string
}) {
  return (
    <span
      className={
        attention
          ? "inline-flex items-center gap-1 font-semibold whitespace-nowrap text-destructive-text"
          : "whitespace-nowrap"
      }
    >
      {attention && <TriangleAlert aria-hidden className="size-3.5" />}
      {label}
    </span>
  )
}

/** Sort flagged rows first only while the disclosure is open. */
function AuditRows({ rows }: { rows: readonly AuditRow[] }) {
  const ordered = [...rows].sort(
    (a, b) => Number(needsPricingReview(b)) - Number(needsPricingReview(a)),
  )
  return (
    <ul className="max-h-64 divide-y overflow-auto overscroll-contain border-t font-mono leading-relaxed wrap-anywhere">
      {ordered.map((row) => (
        <li
          key={JSON.stringify(row)}
          className="grid gap-x-4 gap-y-1 py-2 pr-1 @min-[38rem]:grid-cols-[12rem_minmax(0,1fr)]"
        >
          <div className="flex flex-wrap items-baseline gap-x-3 @min-[38rem]:block">
            <strong
              className={
                needsPricingReview(row)
                  ? "text-destructive-text"
                  : "text-foreground"
              }
            >
              {row.code}
            </strong>
            <span className="whitespace-nowrap @min-[38rem]:block">
              {row.kind} × {row.count}
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap gap-x-2">
              {row.fixture && <span>{row.fixture} ·</span>}
              <span>
                {row.site} / {row.source}
              </span>
            </div>
            {row.path && (
              <code className="block text-foreground">
                {row.path.split(".").map((part, index) => (
                  <Fragment key={index}>
                    {index > 0 && (
                      <>
                        .<wbr />
                      </>
                    )}
                    {part}
                  </Fragment>
                ))}
              </code>
            )}
            {row.reason && <span>{row.reason}</span>}
          </div>
        </li>
      ))}
    </ul>
  )
}
