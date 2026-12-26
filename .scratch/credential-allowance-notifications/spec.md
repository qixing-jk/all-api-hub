# Credential & account allowance notifications

## Current scope

The credential library work covers tickets 01–03 and 05. Account thresholds (04) remain undecided. Earlier tickets record the original proposal. The defaults below supersede it. This branch introduces local v1 stores for scheduled backoff and alert levels. The existing profile schema gains optional pause and observation fields. No stored profiles need to be rewritten.

## S0 review after the 2026-12-26 refresh

Compared the original feature at `128ed090bc` with the refresh on `1da6320409`.
See the [local acceptance report](artifacts/s0/acceptance.md) for the paired
Chromium captures and loopback delivery records. The sections below describe the
original plan. The alarm now runs every 30 minutes with per-profile backoff.
New API exposes the token grant through a finite budget on the current mainline.
Keep the grant percentage separate from wallet funds and provider expiry.

## S1 defaults and delivery

Existing credentials without telemetry configuration use automatic background
reads. Turning off allowance notifications suppresses delivery while model and
usage reads continue. Keep explicit choices, including disabled telemetry.
Allowance alerts include the credential display name by default on external
channels, including webhooks. Never include the API key in the payload.

Evaluate only scheduled observations. Manual refresh updates visible facts.
Track recovery independently per signal, including quota windows that change
order. Retry undelivered alerts while still relevant. Pausing an advance
warning leaves the actual expiry alert enabled. See the
[local S1 acceptance report](artifacts/s1/acceptance.md) for controlled
Chromium comparisons and loopback notification evidence.

## Background

The API credential library (凭据库) already has an allowance monitoring layer: `src/features/ApiCredentialProfiles/allowance/apiCredentialAllowance.ts` normalizes token-plan quota windows and wallet-style balances into a shared critical / low / normal / unknown scale (quota remaining <20% / <50%; balance runway <3 / <7 days, estimated from today's spend). Signals are consumed by the profiles list badges, the Overview headline, and the popup stats section — but they are display-only.

The task notification system (`src/types/taskNotifications.ts`, `src/services/notifications/taskNotificationService.ts`) supports browser / Telegram / Feishu / Dingtalk / Wecom / Ntfy / webhook channels and six tasks (autoCheckin, webdavAutoSync, modelSync, usageHistorySync, balanceHistoryCapture, siteAnnouncements). It has no concept of allowance alerts.

## Problem

1. **No notification task exists for allowance.** A credential can sit at critical for weeks and the user only finds out by opening the dashboard.
2. **No background telemetry refresh.** `refreshApiCredentialProfileTelemetry` is only invoked from the options-page controller (`useApiCredentialProfilesController.ts`, manual per-profile refresh). There is no alarm/scheduler in the background entrypoint, so even a notification task would have no data source to evaluate.
3. **Account balances are not covered either.** `dailyBalanceHistory`'s `BalanceHistoryCapture` notification reports capture success/failure counts, not balance thresholds. Account-side spend rate would have to be derived from daily history snapshots (no per-day cost fact exists for accounts).

## Scope

### In scope — Phase 1: credential library allowance alerts

- A background scheduler (alarm) that periodically refreshes telemetry for all profiles with telemetry enabled, following the existing scheduler patterns (see `modelSync/scheduler.ts`, `usageHistory/scheduler.ts`).
- A new task `CredentialAllowance` in `TASK_NOTIFICATION_TASKS`, with the settings toggle, search entries, and product-analytics flags that the existing tasks wire up (`TaskNotificationSettings.tsx`, `Notifications.search.ts`, `productAnalytics/settings.ts` + `privacy.ts` + `contracts.ts`).
- Level-crossing dedup: persist the last-notified allowance level per profile (per signal id) and notify only on transitions into low / critical, so each refresh cycle does not re-fire.
- Notification content uses the existing signal vocabulary: quota remaining % + reset countdown, or balance runway days.
- Provider-native judgment where the provider already answers "will this key work tomorrow": New API tokens are judged on their own grant share, their provider-side expiry, and the account wallet behind them (ticket 05).

### In scope — Phase 2: account balance threshold alerts

- Reuse dailyBalanceHistory snapshots to derive account-side runway (balance / recent daily spend slope) or absolute floor thresholds.
- Same notification task family, same level-crossing dedup keyed by account id.
- Threshold semantics need a design decision (absolute floor vs derived runway) before implementation; see open questions.

### Out of scope

- Per-profile custom thresholds (single shared scale in phase 1; the constants live in `API_CREDENTIAL_ALLOWANCE_THRESHOLDS`).
- Notifying on unknown/errored telemetry (that is a health concern, not allowance).
- Email/push channels beyond the existing seven.
- Mirrored provider reminder thresholds. new-api's own reminder is `QuotaRemindThreshold` on the **account** quota as an absolute number of quota units, and it fires only while a charge crosses it. Reproducing that per-deployment constant would need a per-site setting and would state a currency-scale verdict the extension has not verified for arbitrary forks; the shared percentage scale is used instead.

## Open questions

- Phase 2 threshold semantics: absolute floor is simpler and more predictable; derived runway is consistent with credential-side semantics but is noisier with sparse account history.

## Related

- `src/features/ApiCredentialProfiles/allowance/apiCredentialAllowance.ts` — level scale and signal reduction
- `src/services/apiCredentialProfiles/telemetry/index.ts` — single-profile refresh entry point
- `src/types/taskNotifications.ts` — task/channel preference model
- `src/services/history/dailyBalanceHistory/scheduler.ts` — phase 2 data source
- `src/services/apiCredentialProfiles/allowanceAlertState.ts` — per-profile signal-level dedup store (ticket 03)

## Local acceptance

[Chromium comparisons, delivery regressions and verification limits](artifacts/s1/acceptance.md) (local evidence).
