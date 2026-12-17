# 轻享AI daily check-in on Sub2API

The extension could read the status URL on [gogogo.aiqingxiang.xyz](https://gogogo.aiqingxiang.xyz/) but could not select a method ([#1985](https://github.com/qixing-jk/all-api-hub/issues/1985)). This is a first adaptation, absent from v4.14.0 and baseline `6a740e1f13`. The saved Sub2API URL already identifies the installation. Keep the existing account type, manual selection, automatic execution preference and Bearer lifecycle. No migration, new permissions or credential settings are needed. Makeup purchases stay on the site.

## Evidence and scope

The test account on 2026-12-17 confirmed an already checked status and a duplicate receipt. [PR #2112](https://github.com/qixing-jk/all-api-hub/pull/2112) records a fresh grant of 10.25 on 2026-12-18 (+08). The [loopback fixture](../../tests/services/apiService/sub2api/checkin/checkInHttpExecution.test.ts) uses sanitized fields and simulated transitions. Reports [#2006](https://github.com/qixing-jk/all-api-hub/issues/2006) and [#2048](https://github.com/qixing-jk/all-api-hub/issues/2048) refer to a different host, `gogo.aiqingxiang.xyz`. Its protocol and credential equivalence remain unverified. Never redirect a saved credential between these hosts.

| User task | Before | Accepted behavior and evidence |
| --- | --- | --- |
| Detect a method | Linxi was inconclusive and no method was selected | Passive GET `/api/v1/check-in/status` with no timezone override. Match boolean streak and makeup flags and a valid date. Linxi requires a Turnstile field even when false. NexaVlinks uses a different route and puzzle. Origin hints alone cannot authorize a claim. |
| Select and verify | No 轻享AI option | Automatic discovery and manual selection expose the localized source across nine languages. Feedback uses the same GET. A passive 401 does not start recovery. Explicit verification or initial admission may renew credentials after identity verification. Expired credentials can require login. |
| Run an ordinary check-in | No matching claim | Recheck enabled, unchecked status for the admitted server date before one bodyless POST `/api/v1/check-in`. Account intent and device-day freshness are checked at dispatch. The server reset timezone and any atomic date precondition remain unverified. |
| Cross a reset | A late receipt could mark the next day checked | A date change at dispatch skips the attempt. Store the admitted server date in history and the observed date on this method's status. A passive GET after a valid receipt distinguishes a reset from a lagging flag. If unavailable, show the receipt as last known. An ambiguous receipt triggers GET without replay and stays uncertain across periods. |
| Verify or run again | The device clock cannot identify the server day | Verification updates current status but preserves another day's run and same-day rewards. A scheduled run rechecks cached completion with GET before deciding whether to claim. |
| Interpret the result | No verified grant unit | The observed duplicate had `already_checked_in=true`, `reward_amount=10` and no success message. It yields no new award. Only this method's successful POST permits an omitted message. The simulated fresh grant uses 12 to distinguish it from the status estimate of 10. Record the returned amount as an unknown asset. |

## Verification and remaining evidence

Run `pnpm exec vitest run tests/services/apiService/sub2api/checkin/checkInHttpExecution.test.ts -t Gogogo`. The fixture checks discovery, disabled and malformed responses, identity and renewal failures, duplicate handling, date mismatches and uncertain writes. For the local review see [acceptance and screenshots](artifacts/s3/acceptance.md) when present in the working copy. These files stay outside Git.

The rollover tests simulate a reset. The exact reset timezone, reward unit and saved selection after reopening still need live verification. Do not repeat a grant for evidence.
