# Stellaisle check-in, #2101

This deployment-specific fix covers discovery and execution for a saved New API account. The [local acceptance report](artifacts/s1/report.md) contains Chromium comparisons with intercepted responses. No live claims, top-ups or session changes were made during those tests.

## Evidence on 2026-12-26

- [Feedback](https://github.com/qixing-jk/all-api-hub/issues/2101) on Edge 159 and 4.13.0 reports healthy access-token refresh, enabled participation, stale manual New API selection, unknown invalid response, unsupported Xingya and no history. The partial scan saw 403 on GET /api/user/checkin. Its cause remains unknown. The screenshot shows the December recharge requirement at /start. Prior investigation reproduced the mismatch with an authenticated flat response on 4.13.0, 4.16.0 and ba1ecae6bc. The deployment-specific handling is new. Existing saved selections and status keys require no migration.
- This is a deployed New API account with an existing method. Preserve selection, account identity, credential choices and feedback route. No new method or site type. On the verified https://token.stellaisle.com origin only, GET /api/user/checkin?month=YYYY-MM returns success and data with boolean enabled, checked_today, recharge_required and recharged, without stats. Public /start → index.4b1a8cdac3.js → 1090.d50333e156.js checks enabled && !checked_today && (!recharge_required || recharged). The mobile page shows “本月充值任意金额后即可开启每日签到。” and a monthly calendar. The public /api/status flag turnstile_check was true. The page owns verification and submission, so hand off to it and re-read status after the user returns. No alternate origin, reset zone, receipt or reward conversion was established.
- Verify discovery, stale manual recovery, save/reopen, temporary restriction, later eligibility, native page navigation, checked repeat, disabled deployment, malformed response, denied read, configured login and unrelated New API behavior. Never treat an unknown response as evidence of a claim or infer an award. Use the normal manual run with scheduled and UI-open triggers off. Scheduled live claims, Edge, live login and reward credit are excluded.

## Decisions and acceptance boundaries

- Use the ordinary New API calendar GET with the saved credential. The four fields also occur in other protocols in parts. Restrict interpretation and the /start default to this origin. Respect user-entered page and API paths. Keep any claim under user control even with login or assistance configured.
- Preserve daily participation and manual selection while the account is restricted. An early browser run showed that the saved lock survived a later eligibility change. Recheck this deployment on the next run without changing other New API deployments. Today's checked flag takes precedence over the recharge gate. A disabled deployment keeps its own status.
- Use the existing non-retryable manual verification result and direct page action. Do not suggest automatic login or an assisted challenge for this check-in. A new GET after completion can show already checked. Only a genuine receipt could prove an award.
- Reproduce via `pnpm e2e e2e/stellaisleCheckin.spec.ts --project=chromium --workers=1`. The saved-account fixture excludes live onboarding and verification. The native challenge, grant, reward, site-day rollover and original Edge 403 need independent authorized evidence.

## Website claims and credential recovery

- A pre-execution eligibility read can precede the execution timestamp after account revalidation. Reading again to confirm a handoff can misattribute a later `checked_today=true` to the extension even with zero submissions. A handoff explicitly requires no claim confirmation. Keep the next run's status read and normal post-submission confirmation on other New API sites.
- The result row and legacy login links must consult the same site-aware login mode as the editor. With saved access-token authentication, a 401 or a missing token keeps its existing reason and has no check-in login action here. Old links land on Account Authentication.
