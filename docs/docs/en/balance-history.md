# Balance History

> Records daily account balance and income/expense snapshots, allowing for long-term trend observation with charts. Ideal for reconciliation, understanding top-up and consumption patterns, or troubleshooting "why the balance fluctuates."

## Feature Overview

![Balance History & Trend Analysis](../static/image/en/balance-history.png)

- **Daily Snapshot Recording**: Each account records at most one snapshot per day.
- **Records Balance and Transactions**: Can save balance, today's income, today's expenses, recording time, and source.
- **Multi-Account Summary**: Supports viewing summaries by tag, account, and time range.
- **Chart Analysis**: Provides overview, trends, account distribution, and account summary tables.
- **Manual Maintenance**: Refresh accounts or clear expired records.

## What Data is Recorded

Each account retains at most one aggregated snapshot per day. Common fields include:

- Balance / Quota: `quota`
- Today's Income: `today_income`
- Today's Expenses: `today_quota_consumption`
- Recording Time: `capturedAt`
- Source: `source`

The `source` currently has two main categories:

- **Refresh Driven**: Updates the daily snapshot after a successful account refresh.
- **Automatic end-of-day refresh**: A background catch-up fetch near the end of the day.

## Getting started

**Record balance history** is on by default. Open **Settings → Balance History** and select **How are balances recorded?** to see what gets recorded, which accounts refresh and when trends appear.

- If you have no accounts, select **Add account**. If all accounts are disabled, select **Manage accounts** and enable an account again to see its saved records.
- If you have enabled accounts but no records, select **Refresh all accounts**. You can retry if the first refresh fails. Filters and the cleanup action appear once records exist.
- If recording is off, select **Go to settings** and turn on **Record balance history** under **Settings → Basic Settings → Balance History**. Turning it off keeps saved records and stops both recording and automatic end-of-day refreshes.

You can also change **Retention (days)** and enable **Automatic end-of-day refresh**, which is off by default.

## Two Recording Methods

### 1. Refresh Driven

When an account refresh is successful, the daily snapshot is updated.

Features:

- No need for extra waiting for scheduled tasks.
- Better suited for accumulating data naturally when opening the plugin daily.
- Adheres to "Show Today's Cashflow" related toggles; does not force log retrieval solely for balance history.

### 2. Automatic end-of-day refresh

When enabled, the plugin attempts to fetch daily data around `23:55` each day.

Features:

- Suitable for those who want to maximize completeness of income/expense history.
- Relies on browser support for the `Alarms API`.
- Is best-effort and does not guarantee success every day.

## Important Considerations Before Use

If you wish to record **Income/Expense History**, it is recommended to meet at least one of the following conditions:

- Enable "Show Today's Cashflow" to fetch daily transactions during refreshes.
- Enable "Automatic end-of-day refresh" for the plugin to catch up before the end of each day.

If neither of these is enabled, the balance history will typically only show stable balance snapshots, and income/expense charts may be empty.

## How to View the Page

After navigating to **`Settings → Balance History`**, commonly used areas include:

### Filter Area

Supports filtering by the following dimensions:

- Tags
- Accounts
- Time Range
- Quick Intervals (Last 7 Days, 30 Days, 90 Days, 180 Days, 1 Year)
- Native currency (All, USD, CNY). This filter applies only to the current report. The reference currency for older snapshots still follows the global currency setting.

### Overview

The overview totals USD and CNY balances separately. It uses each account's latest valid balance in the selected interval, so the dates may vary by account. Click an amount to check the accounts, dates, and values at full precision. The overview converts each CNY balance to USD at that account's exchange rate and shows the sum for reference. This reference total is hidden if any account lacks a reliable rate. It never counts toward the USD balance.

- **Updated today** shows how many accounts have a record for today. Click the **pending** or **wallet conflict** count to filter the account table. Even after a refresh, accounts that may share a wallet are excluded from native currency balance, income, and expense totals. You can still view their details.
- Click **Range net** or **Outcome total** to check income, expenses, and coverage. The site's daily usage appears separately. If the site provides no billing date, check the latest reading and the time it was recorded.
- You can still view saved history while recording is paused. The overview shows the last recorded date when you view a past interval or pause recording. If only older snapshots are available, amounts appear in the reference currency. If the last day of the interval has no snapshot, you can check each account's latest record.
- If the interval has no data, follow the prompts to extend the time range or reset the filters.

### Trend Chart

On narrow screens, use the **Trend** and **Account breakdown** tabs above the chart to switch views.

When you view a wallet balance **By account**, the trend also shows archived snapshots that match your filters. On the line chart, dashed lines and open points use the left axis for converted snapshots. Solid lines and filled points use the right axis for wallet balances in their original currency. The axes share a scale when the currencies match and use separate scales otherwise. If you choose CNY as the reference currency, each account’s current exchange rate applies to its archived amounts.

Hover over or tap a date to check each amount. The two readings stay separate on the same day, and wallet totals exclude archived amounts. Select a legend entry to hide or show one source for one account. Scroll a long comparison legend or use the arrows on paged legends. Choose **Converted balance** to see just the archive.

The comparison chart stays visible even when both sources have records for only one day. If you have a single day of native readings with no archive to compare, the page lists the amounts. Extend the date range to look for earlier records.

Allows switching to view:

- Balance
- Income
- Expenses
- Net Change

Also allows switching the view scope:

- **By Account**: View the curve for each account separately.
- **Summary**: Sums up selected accounts daily.

Charts support:

- Line chart / Bar chart switching
- Multi-account comparison
- Incomplete coverage indication

### Account Distribution

Used to view the distribution of a specific day's or metric's data across different accounts.

Supports:

- Switching between bar and pie charts
- Typing a reference date or choosing one from the calendar when viewing balances
- Switching between Balance / Income / Expenses / Net Change

With only one record, the page shows the amount directly. With multiple records, you can switch to a pie chart even when some values are negative. In that case, slice sizes use absolute values, while the legend and tooltips keep the original signs. For example, balances of 30 CNY and −10 CNY take up 75% and 25% of the pie. The total balance is still 20 CNY.

If all values are zero or the metric cannot be summed, only the bar chart is available. Click the disabled **Pie** button to see why. If you change the date or metric and a pie chart is no longer available, the page automatically switches back to a bar chart.

### Account Summary Table

The table summarizes each account's data within the current interval:

- Starting Balance
- Ending Balance
- Income in Interval
- Expenses in Interval
- Net Change in Interval
- Snapshot Coverage Rate
- Transaction Coverage Rate

The account table shows 20 rows per page. Searches cover all pages. Selecting pending accounts or wallet conflicts from the overview clears the table search and returns you to the first page. The time range and native currency filters stay in place.

## Common Operations

### Refresh accounts

**Refresh all accounts** updates every enabled account. When you check accounts, the button shows how many you selected and refreshes only those accounts. Dates, native currency and tags filter the report. Selecting just a tag still refreshes all enabled accounts.

In the overview, **Refresh only N pending accounts** updates only the accounts listed as pending. This action is unavailable while recording is paused or when viewing a past interval. Refreshing updates today's records without filling gaps on earlier dates.

### Find saved records

Try a wider date range if the selected dates have no records. Select **Reset filters** if no accounts, tags or currencies match. If reading local history fails, **Reload history** reads local data again without contacting sites.

### Clear expired records

**Clear expired records** removes records older than the retention period for all accounts, regardless of the current filters.

## Important Limitations

- **Other assets** lists separately tracked allowances with recorded values, such as credit limits or total token quotas. It omits vouchers already included in the balance, key allocations, outstanding debts, and pending charges to avoid double counting. If a plan becomes unlimited, Balance History still shows the remaining allowance recorded before the change.
- **Best-Effort**: Browser sleep, network anomalies, or site restrictions may result in missing snapshots for certain dates.
- **No Historical Backfill**: Does not retroactively scan entire historical logs to fill in past dates, avoiding excessive requests.
- **Local Storage Only**: In the current version, balance history data is stored locally and is not migrated with regular data import/export or WebDAV.
- **Disabled Accounts Skipped**: Related refresh and scheduled tasks automatically skip disabled accounts.

## Usage Recommendations

- To observe long-term trends, increase the retention days.
- To ensure more complete income/expense data, enable **Automatic end-of-day refresh**.
- For reconciliation, filter by specific tags or accounts first, then view the summary table for higher efficiency.
- If you are more concerned with request volume, model distribution, and latency rather than balance changes, please refer to [Usage Analytics](./usage-analytics.md).

## Related Documentation

- [Usage Analytics](./usage-analytics.md)
- [Auto Refresh and Real-time Data](./auto-refresh.md)
- [Frequently Asked Questions](./faq.md)
