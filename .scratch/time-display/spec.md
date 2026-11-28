# Timestamp presentation

Status: ready-for-human

Recent events show relative age for less than seven elapsed days, then a compact calendar timestamp, including the year when it differs from the current year. Freshness indicators remain relative; deadlines and scheduled runs retain exact dates. Hover, keyboard focus and click expose the precise timestamp. Existing rich tooltips show the exact time inline without nesting interactive controls.

`DateTime` owns disclosure and subscribes to one page clock. `getTimeDisplay` owns formatting policy. Callers preserve explicit milliseconds or protocol seconds and their existing missing-value text. Native key creation, last-use and expiry facts carry typed timestamps so the UI can refresh them. Provider calendar dates accept day keys and ISO instants, with an unavailable fallback for invalid values.

[The field-by-field audit](audit.md) records the presentation policy and intentional exceptions: provider dates and timezones, reporting windows, diagnostics, transactions, editable dates, durations and frozen exports. Persisted values and execution schedules retain their native contracts. Announcement display and ordering share the same valid publication-time or first-discovery fallback.

[Local acceptance evidence](artifacts/acceptance.md) is the reviewer entry point for behavior checks, inspected Chrome screenshots, before/after comparisons and unresolved evidence gaps. The original visual baseline is `430f46609e`. Check-in and credential screenshots are final-state evidence only; the baseline runner rejected the old build after source changes. Other consumer panels have component coverage without individual browser screenshots. Firefox and Safari were not run.

The branch also consolidates existing key-card states, announcement filters, dedupe strategies, quota labels, model-sync outcomes and WebDAV status contracts without changing their runtime values. Supporting audits, intermediate attempts and logs remain local under `artifacts/`.

Model-sync handling of non-Error rejections remains a separate behavior follow-up in `src/features/ManagedSiteModelSync/commands/useManagedSiteModelSyncCommands.ts`: replacing direct `error.message` access requires an explicit fallback policy and regression coverage.

Keep `artifacts/` local for review, including unsuccessful capture attempts. No review-only media or execution logs belong in the delivery commits.
