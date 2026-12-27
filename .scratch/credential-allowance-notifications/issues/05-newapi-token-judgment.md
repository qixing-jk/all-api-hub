# 05: Judge New API tokens the way new-api does

Status: ready-for-agent

## Summary

A New API credential reported its token through `/api/usage/token/`, but the allowance layer produced only an unknown-runway balance signal, so a nearly-exhausted token never alerted. Judge the token with the provider's own rules instead.

## Details

Verified against `QuantumNous/new-api` on 2026-10-25:

- `controller/token.go` `GetTokenUsage` serves `total_granted = remain + used`, `total_used = used`, `total_available = remain`, `unlimited_quota`, `expires_at` (0 when `-1`), and — only when the token sets `allow_user_quota_query` — `user_quota: { total_available, total_used }`.
- `model/token.go` `ValidateUserToken` refuses a token when status is exhausted/expired/disabled, `expired_time` has passed, or `!unlimited_quota && remain_quota <= 0`.
- `middleware/auth.go` `SetupContextForToken` only sets `token_quota` when not unlimited.
- `service/quota.go` `quotaReminderDue` fires once when a balance charge crosses the user's threshold from above; the site default is `QuotaRemindThreshold = 1000` quota units. Its own reminder therefore never re-fires while the balance stays below the threshold.
- `PreWssConsumeQuota` gates on the **account** wallet (`GetUserQuota`) and then the token quota, so a funded token on an empty account wallet still fails.

Three signals were added on top of the existing quota-window / balance vocabulary:

1. `grant:total` — remaining share of the token's own grant (`total_available / total_granted`), reusing the existing 20% / 50% quota thresholds. Skipped when `unlimited === true`, since new-api never refuses an unlimited token on quota.
2. `expiry:token` — critical once `expiresAt` has passed, low inside 7 days. A non-positive `expiresAt` (new-api's never-expiring sentinel) stays unjudged.
3. `wallet:user` — the account wallet behind the token: critical at zero, normal when funded so a top-up resets the crossing. Absent when the token hides user quota.

The wallet threshold is deliberately binary: `user_quota` is gated behind `allow_user_quota_query`, so most tokens report nothing, and inventing a partial threshold for the rest would read as a specific allowance verdict the provider never gave.

## Acceptance

- A New API token with no `todayCost` produces a judgeable signal (`grant:total`) and alerts on crossing.
- An expired token alerts; a never-expiring one does not.
- An unlimited token never produces a grant signal.
- Unit tests cover the signal construction, the wallet fact mapping, and a scheduler crossing.

## Blocked by

02, 03.

## Comments

Finite New API budgets and compatible legacy grant pairs both feed the grant signal. Independent custom sources cannot establish the expiry of the saved key.
