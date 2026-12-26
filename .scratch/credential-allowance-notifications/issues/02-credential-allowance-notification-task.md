# 02: CredentialAllowance notification task + settings surface

Status: ready-for-agent

## Summary

Register a new `CredentialAllowance` task in the task notification system so allowance level crossings can reach all seven channels, with the settings toggle and analytics wiring the existing tasks have.

## Details

- Add `CredentialAllowance: "credentialAllowance"` to `TASK_NOTIFICATION_TASKS` (`src/types/taskNotifications.ts`), include it in `TASK_NOTIFICATION_TASK_ORDER` (default on, like the others via `normalizeTaskNotificationPreferences` backfill).
- Settings UI: `TaskNotificationSettings.tsx` task row + `Notifications.search.ts` search entry; i18n keys for label/description in all app locales (watch the dynamic-key extractor: keys must be statically referenced, see project i18n guidance).
- Product analytics: mirror the `task_notifications_*_task_enabled` pattern in `productAnalytics/settings.ts`, `privacy.ts`, `contracts.ts`.
- Notification content built from the allowance signal: quota window → remaining % + reset countdown; balance → runway days. Reuse `formatAllowanceCountdown` / `formatAllowanceSignalLabel` formatting helpers where possible.

## Acceptance

- A level transition into low/critical on any monitored profile fires a notification through the enabled channels exactly once per crossing (dedup is ticket 03; this ticket only guarantees delivery plumbing works).
- Settings toggle gates delivery; test notification path unaffected.
- All existing notification-related tests still pass; new unit tests for task registration and content building.

## Blocked by

01 (the scheduler provides the evaluation point where notification is triggered).

## Comments

The task is available in all nine application locales. It covers expiry and wallet signals too. Notifications include the credential name. Manual refresh does not trigger delivery.
