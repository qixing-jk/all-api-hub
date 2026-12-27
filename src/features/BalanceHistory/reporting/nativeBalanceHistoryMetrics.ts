import type { TFunction } from "i18next"

import { FINANCIAL_METRIC_KINDS } from "~/components/financialMetricKinds"
import { HISTORY_METRIC_PREFIXES } from "~/features/BalanceHistory/contracts"
import {
  ASSET_KINDS,
  BALANCE_FUNDING,
  BALANCE_ROLES,
  OBSERVATION_STATUSES,
} from "~/services/amounts/financialConstants"
import type { buildFinancialHistorySeries } from "~/services/history/dailyBalanceHistory/selectors"
import { getBalanceQualifiers } from "~/utils/core/balancePresentation"

import type { getFinancialHistoryPresentation } from "./financialHistoryPresentation"
import {
  canSumFinancialHistory,
  getFinancialHistoryDayEntries,
  groupFinancialHistoryMetrics,
  isWallet,
  latestHistoryIndex,
  summarizeHistoryPositions,
} from "./financialHistorySelection"
import { historyAccountLabel } from "./presentation"

/** Build metrics from balances with native wallet identity. */
export function buildNativeBalanceHistoryMetrics({
  financialHistory,
  conflicts,
  historyPresentation,
  accountDisplayLabelById,
  t,
}: {
  conflicts: Set<string>
  financialHistory: ReturnType<typeof buildFinancialHistorySeries>
  historyPresentation: ReturnType<typeof getFinancialHistoryPresentation>
  accountDisplayLabelById: Map<string, string>
  t: TFunction<"balanceHistory">
}) {
  const { metricLabel, optionLabel, displayValue, unitLabel, displayAmount } =
    historyPresentation
  const groups = groupFinancialHistoryMetrics(financialHistory.series).flatMap(
    (group) => {
      const included = group.items.filter(
        (item) => !conflicts.has(item.accountId),
      )
      if (!included.length || included.length === group.items.length)
        return [group]
      return [
        { ...group, items: included },
        {
          ...group,
          key: group.key + ":conflicts",
          items: group.items.filter((item) => conflicts.has(item.accountId)),
        },
      ]
    },
  )
  const baseLabels = groups.map(({ items, sourceSpecific }) => {
    const first = items[0]!
    // A window can keep its identity across plans. Label its numeric history
    // with the plan that supplied the last reading, even after it became unlimited.
    const allowance =
      first.allowance &&
      [...first.observations]
        .reverse()
        .find(
          (record) =>
            record.status === OBSERVATION_STATUSES.Known &&
            record.value !== null,
        )?.allowance
    const metric = allowance ? { ...first, allowance } : first
    const label = sourceSpecific ? optionLabel(metric) : metricLabel(metric)
    return conflicts.has(first.accountId)
      ? label + " · " + t("balanceHistory:dashboard.conflict")
      : label
  })
  const labels = groups.map(({ items }, index) => {
    const label = baseLabels[index]!
    if (baseLabels.indexOf(label) === baseLabels.lastIndexOf(label))
      return label
    const qualifiers = items.map(({ position }) =>
      getBalanceQualifiers(position, t),
    )
    return [
      label,
      ...qualifiers[0]!.filter((value) =>
        qualifiers.every((group) => group.includes(value)),
      ),
    ].join(" · ")
  })
  return groups.map(({ key, items }, index) => {
    const first = items[0]!
    const label = labels[index]!
    const unit = unitLabel(first.position.asset)
    const { asset, role } = first.position
    const isAllowance = first.allowance || role === BALANCE_ROLES.Allowance
    const description =
      asset.kind === ASSET_KINDS.Quota
        ? t("balanceHistory:metricHelp.quotaHint", { unit })
        : isAllowance
          ? items.every(
              ({ position }) => position.funding === BALANCE_FUNDING.Granted,
            )
            ? t("balanceHistory:metricHelp.bonusHint")
            : t("balanceHistory:metricHelp.allowanceHint")
          : role === BALANCE_ROLES.Ledger
            ? t("balanceHistory:metricHelp.ledgerHint")
            : t("balanceHistory:metricHelp.nativeHint")
    const excluded = conflicts.has(first.accountId)
    const canSum =
      !excluded && items.length > 1 && canSumFinancialHistory(items)
    const latest = items.map((item) => {
      const index = latestHistoryIndex(item)
      const value = index < 0 ? null : item.values[index]!
      return {
        item,
        day: financialHistory.dayKeys[index],
        amount: value === null ? undefined : displayAmount(asset, value),
        value,
      }
    })
    const overviewEntries = summarizeHistoryPositions(
      latest.map(({ item, value }) => ({ accountId: item.accountId, value })),
      canSum,
    ).map(({ accountId, value, covered, total }) => ({
      accountId,
      accountLabel: accountId
        ? historyAccountLabel(accountDisplayLabelById, accountId)
        : undefined,
      amount: value === null ? undefined : displayAmount(asset, value),
      covered,
      total,
    }))
    const totals = canSum
      ? financialHistory.dayKeys.map((_, day) => {
          const entries = getFinancialHistoryDayEntries(items, day, canSum)
          return entries.length === 1 ? entries[0] : undefined
        })
      : undefined
    return {
      key,
      sourceKeys: items.map(
        (item) => `${HISTORY_METRIC_PREFIXES.Native}${item.key}`,
      ),
      kind:
        first.position.asset.kind === ASSET_KINDS.Quota
          ? FINANCIAL_METRIC_KINDS.Tokens
          : isAllowance
            ? FINANCIAL_METRIC_KINDS.Allowance
            : FINANCIAL_METRIC_KINDS.Balance,
      isWallet: items.every(isWallet),
      latest,
      excluded,
      label:
        labels.indexOf(label) === labels.lastIndexOf(label)
          ? label
          : label +
            " · " +
            t("balanceHistory:native.sources.numbered", {
              number: labels
                .slice(0, index + 1)
                .filter((value) => value === label).length,
            }),
      unit,
      description,
      currencyCode:
        asset.kind === ASSET_KINDS.Currency ? asset.code : undefined,
      overviewEntries,
      totalSeries: totals
        ? {
            name: t("balanceHistory:trend.scopes.total"),
            values: totals.map((entry) =>
              entry?.value == null
                ? null
                : Number(displayValue(asset, entry.value)),
            ),
            valueFormatter: (_value: number | string, day: number) => {
              const entry = totals[day]
              return entry?.value == null
                ? "—"
                : `${displayAmount(asset, entry.value)} · ${t("balanceHistory:native.coverage", { covered: entry.covered, total: entry.total })}`
            },
          }
        : undefined,
      openingEntries: getFinancialHistoryDayEntries(items, 0, canSum).flatMap(
        ({ accountId, value, covered, total }) =>
          value === null
            ? []
            : [
                {
                  accountId,
                  amount: displayAmount(asset, value),
                  covered,
                  total,
                },
              ],
      ),
      series: items.map((item) => ({
        accountId: item.accountId,
        name: historyAccountLabel(accountDisplayLabelById, item.accountId),
        values: item.values.map((value) =>
          value === null
            ? null
            : Number(displayValue(item.position.asset, value)),
        ),
        valueFormatter: (_value: number | string, day: number) => {
          const value = item.values[day]
          return value == null ? "—" : displayAmount(item.position.asset, value)
        },
      })),
    }
  })
}
