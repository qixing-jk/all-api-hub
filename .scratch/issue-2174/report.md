# Comparing archived balances with wallet history

[Issue #2174](https://github.com/qixing-jk/all-api-hub/issues/2174) · [Selected C2 design](design-proposal.md) · [User guide](../../docs/docs/balance-history.md)

## Why the histories remain separate

The 2026-12-26 investigation found two kinds of saved records. An entry in `referenceSnapshotsByAccountId` records a daily account total in USD equivalents. An observation in `financialSnapshotsByAccountId` can identify a specific wallet, asset and balance role. Matching the account, currency and date cannot supply the missing wallet identity.

In an early experiment, filling gaps in the USD wallet series with archived totals broke six reporting checks for attribution and native totals. The comparison therefore happens when building the account trend. With archived totals of 2 and 3 and a wallet reading of 4 on the second day, the chart keeps both 3 and 4. The wallet breakdown still shows 4, and coverage remains two days. See the [overlap regression](../../tests/features/BalanceHistory/reporting/useBalanceHistoryReporting.test.tsx).

Only independent currency wallets qualify. An archived amount displayed in CNY uses the account’s current exchange rate. It cannot establish a historical exchange rate. Capture, migration, pruning and the default 30-day window are unchanged. Extending the range can reveal older retained days. Missing observations cannot be recovered from these records.

## Reading a crowded day

When a multi-day tooltip needs scrolling, a diagonal movement toward it can cross other date columns. The [comparison chart](../../src/features/BalanceHistory/reporting/BalanceHistoryComparisonChart.tsx) uses the approach to the near edge of the list to keep the selected day while allowing small rounding errors. Continuous sideways movement changes dates. A gap of at least 250 ms allows a new approach after reading, without delaying the next event.

A very short pause followed by a diagonal move in the same direction can still advance a day. A slow diagonal sweep with a long gap can hold the previous date. In Chromium with eight synthetic accounts, an 80 ms pause could advance a day while pauses of 350 ms and two seconds preserved it on the tested paths. The heading can scroll out of view. The [browser regression](../../e2e/balanceHistoryLayout.spec.ts) checks both the account and its amount after scrolling, since a neighboring account can have the expected amount on the wrong date.

The local Chromium comparisons and investigation logs are indexed in `artifacts/s1/acceptance.md` in the implementation worktree.
