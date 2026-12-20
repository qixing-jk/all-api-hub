# Usage Analytics

Open **Settings → Usage Analytics** to view saved usage immediately. You can filter, switch metrics and export while the report updates.

## Get recent usage

By default, opening the report imports logs incrementally for enabled accounts that have never synced or last synced successfully at least 60 minutes ago. Fresh accounts, disabled accounts and unsupported accounts in their cooldown period are skipped. If a sync is already running, the page waits for it to finish and checks which accounts still need an update.

- Above the report, **Sync now** requests logs immediately. Applying account or tag filters changes this button to **Sync selected** and limits it to matching accounts. Dates, models and API tokens only affect the report.
- Click the time or progress indicator above the report to open **Sync health**. Check collection availability, the last attempt and any errors. An account with a previous successful import can still have a recent error. Search for accounts, select a batch or retry failed imports. In this panel, **Sync now** covers all enabled accounts regardless of report filters. **Sync pending** checks each account again and skips those already updated or still in cooldown. Manual sync uses the existing protection bypass workflow. Automatic sync does not request manual authorization.
- Each run processes up to 20 pages or 2,000 records per account. Choose **Continue import** to resume from the saved cursor.
- Cancellation takes effect after the current request. Completed accounts keep their updates. An unfinished account keeps its previous cursor.
- If reading local history fails, the last report stays available. Choose **Retry** to read it again.

## Read the report

![Usage Analysis & Model Distribution](../static/image/en/account-model-usage-overview.png)

Choose 7, 14, 30 or 90 days ending on the latest recorded date, or use the calendar. Available records limit the actual range. Filter by tags, accounts or API tokens. Reset filters if nothing matches.

Select costs, total tokens, requests or P95 to change the trend. Overlay requests or switch between daily and weekly views. The 90-day preset and custom ranges over 31 days default to consecutive seven-day groups. The last group can be shorter.

- Costs remain separate by native unit. Reference costs may cover the same requests, so avoid adding them together. Requests with missing prices still count.
- Select a model in the ranking or matrix to focus on it. Remove its chip to clear focus. Select an account in the ranking to filter by account. The weekday and hour heatmap uses local time and covers all models for the selected accounts and tokens.
- P50 and P95 are histogram estimates. Average latency and the slow request rate exclude missing durations. Requests taking at least five seconds count as slow. Slow models and tokens are ranked by slow request count.
- JSON exports include all models and API tokens for the selected accounts and dates, regardless of model focus or token filters.

![Model Latency & Slow Queries](../static/image/en/account-model-latency-overview.png)

### Compare first token and first response

The latency panel opens on **Duration**. Switch metrics to see the mean, approximate P50 and P95, and daily or weekly P95 for the selected range. Gaps indicate missing measurements. Each metric has its own distribution. Neither measures when text appears on screen.

- **First token** uses Refable’s reported time to the first token in milliseconds. Only the sample count is available. Zero is ambiguous and excluded.
- **First response** covers requests explicitly marked as streaming by New API. The first frame may contain only metadata. Coverage shows measured requests / imported streaming requests. A response in the same millisecond counts as zero. Missing and negative values are excluded from averages.

The report also shows active days and input and output tokens per request. The busiest local hour is ranked by request count and hidden when focusing on a model. Paid amounts per request require complete charges in one asset. Rates per million tokens also require usable token counts. Reference costs remain separate.

If input or output counts cannot be verified for every selected request, the report hides token averages per request and the paid rate per million tokens. A legacy aggregate is verifiable only when it covers one request, both counts are positive and their sum matches the total. Explicit zeros in newly imported logs still count as measurements.

### Upgrades and exports

Local history and JSON exports use v4. Upgrades retain cursors and charges, convert v1 and v2 quota to reference USD and preserve v3 reference costs. Identified legacy Refable timings are excluded from duration and slow requests. Only the excluded count remains. For days with multiple sources, migration uses token and model groups to separate samples where possible. Inseparable mixed samples and older durations of unknown origin remain included with a notice. If saving the upgrade fails, the report stays readable and the next read retries the save. Old buckets cannot reconstruct first-token distributions. Only newly imported requests add samples, even on manual sync. Older extensions cannot read v4.

## Configure sync

Open **Settings → Basic settings → Account usage**. Usage sync is enabled by default. New users retain 30 days. Existing profiles keep their saved period, or seven days if no period was specified. Saving a shorter retention period removes expired records. Each successful sync also removes expired records for that account. If cleanup fails, the setting stays saved. Apply it again to retry. Only aggregates and sync state are stored locally, without raw logs.

By default, account refreshes also trigger sync, with a six-hour minimum interval after success. Failure does not restart the interval. Optional **Scheduled background sync** replaces this behavior and is off by default. Browsers without the Alarms API fall back to syncing after account refreshes. To switch to manual mode, turn off scheduled background sync first. Turning off usage history sync or choosing **Manual only** stops automatic log requests. You can still read saved data and sync manually.

## Related Documents

- [Balance History](./balance-history.md)
- [Automatic Refresh and Real-time Data](./auto-refresh.md)
- [Data Import and Export](./data-management.md)
