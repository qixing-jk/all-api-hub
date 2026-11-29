# VC daily gift check-in

Status: ready-for-human

Related requests: [#1922](https://github.com/qixing-jk/all-api-hub/issues/1922) and [#1863](https://github.com/qixing-jk/all-api-hub/issues/1863). This adaptation covers daily check-in; the token-generation complaint in #1863 is outside its scope. The local [acceptance report](artifacts/acceptance.md) retains behavior, visual and live evidence with their limits.

## Scope and native contract

Support the daily gift at `https://sub.vcnovb.cn/dashboard` within the existing Sub2API account type. Lottery, referral, native key management and managed-site capabilities are outside this change. `docs.vcnovb.cn` is documentation and `canana.vcnovb.cn` is a separate image studio; neither is a session or check-in alias.

Observed on 2026-11-29: the authenticated GET `/api/v1/user/checkin` accepts a timezone query and returns `enabled`, `checked_in`, `date`, `timezone`, `resets_at` and history/reward fields. The observed reset calendar was `Asia/Shanghai`. Existing FreeAPI and Xingchi contracts on the same route are incompatible. Match the VC response structurally and classify siblings; the hostname is a discovery hint, not proof of support.

Native bundle references: `/assets/user-B-BxQP92.js`, `/assets/DashboardView-NWQjWk7f.js` and `/assets/index-BxFAV5hk.js`. The dashboard opens a dialog, then a separate claim sends POST `/api/v1/user/checkin` with `{}`. The native client uses `record.date` and `record.amount`; its history displays the amount with `$` separately from ordinary balance and gift balance.

Read public captcha switches through the shared credentialless settings client only when checking claim eligibility. Any verified enabled switch requires the native page. All three switches must be explicitly false before an automatic claim. Missing flags or settings failures block the claim without disproving structural discovery or invalidating saved authentication. Discovery remains passive.

Reuse saved per-account Sub2API access/refresh credentials and existing identity-bound authentication recovery. Revalidate current account intent, method, status and server day immediately before mutation. Never replay an uncertain claim. No new credential issuance, rotation path, extension API or permission is introduced. Explicit account recovery routes take precedence; the official origin and a positively matched compatible deployment can otherwise open `/dashboard`.

One extension-led live claim returned HTTP 200 with `{code: 0, message: "success", data: {awarded: true, record: {id: <positive integer>, date: "2026-11-29", amount: 0.9, created_at: <timestamp>}}}`. The receipt's ID, amount and date matched native history. A second UI invocation sent no additional POST. Actual duplicate-response semantics remain unobserved because the extension prevents repeat mutation.

Only `awarded === true` with the admitted day establishes a new grant. A receipt may omit amount or ID; invalid supplied values, false/missing award flags and malformed replies use passive status reconciliation without inventing award details. Result observation time and grant day are independent: history orders observations, while award retention follows the selected method's reset calendar, including late responses and repeated skipped results. Results retain the verified `resetTimeZone` with `siteDay` so older rows without attribution are compared under the same observed calendar; rejected admissions use the day at rejection rather than a pre-reset probe's day.

## Generic award meaning and compatibility

`ConfirmedAward.kind` and `restrictions` represent optional verified facts. `gift-credit` is independent of asset, denomination and destination. Restrictions currently express eligible groups only, no withdrawal and no transfer. Missing fields or an empty list do not imply unrestricted cash. Explicit group IDs remain in `scope.groups`; VC does not report them, so the group list stays unknown while its verified limitation is retained separately.

The provider supplies these facts. Generic result UI renders them without identifying providers or inferring meaning from wallet names. `walletId` distinguishes destinations only. Same-event merging preserves known category and restrictions when another receipt supplies only an amount. All nine application locales carry the result labels and VC setup disclosure. The existing generic Sub2API/check-in guides remain applicable; no public catalog entry changes.

The strict award representation introduced by `5acf84b5c3` shipped in `v4.12.0`; VC itself is unreleased. Compatibility follows the standard forward-upgrade path: the new version reads and updates released records without losing existing awards when `kind`, `restrictions` and row-level `siteDay` are absent. New optional `kind` and `restrictions` fields persist directly on each award, while `siteDay` remains on its result row. All status updates retain the existing registered write lock, read inside that lock and abort after a failed read. There is no shadow projection or downgrade round-trip contract; v4.12.0's strict award reader cannot read the new optional fields.

## Acceptance and reproduction

The maintained seams are `discoverCheckInMethods`, `executeSelectedCheckIn`, status persistence and the real extension account/result UI. Tests cover structural detection and sibling rejection; disabled, checked, captcha and unknown states; account admission; date boundaries; one-POST reconciliation; award enrichment; forward-upgrade storage compatibility; original/USD/CNY rendering; native details; narrow scrolling; and dashboard recovery. Shared HTTP fixtures assert that public settings carry neither Authorization nor Cookie headers.

`node scripts/test-vc-checkin-e2e-live.mjs --isolate` exercises normal onboarding, discovery, save/reopen and redetection without claiming, then removes its temporary extension account. Add `--execute` only for an authorized real grant and repeat check with native-history corroboration. An already-checked account leaves fresh-grant acceptance incomplete. Coverage records passing, blocked, failed and not-run cases separately, including cleanup failures.

Prerequisites: the current worktree's `.output/chrome-mv3-dev`, a verified isolated CDP profile, an authenticated website tab on the target origin and independently verified `VC_EXPECTED_USER_ID`. `AAH_DEV_PROFILE_DIR` and `CDP_PORT` select the profile. Load local configuration through the shared environment loader. No token is accepted on the command line or written to evidence; session transfer is setup followed by ordinary extension onboarding, without seeded accounts.

Live evidence uses Playwright Chromium 156.0.8078.4. The real grant predates later receipt tightening, generic metadata and runner refactoring; retained native response/history data plus controlled tests support those follow-ups. The runner's final authenticated phases were not rerun. Captcha, disabled, date/error and credential-renewal variants have controlled provider/HTTP evidence, not live-site coverage. Firefox/Safari were not exercised. No comparable pre-change screenshots exist; final-state screenshots establish rendering only.

The original temporary extension account was removed with readback, the isolated browser was closed and the daily Edge bridge detached. The final daily-source identity recheck stalled even though tab listing still found the dashboard; this remains a source-session verification gap. No refresh token was transferred or credential rotation performed.

## Evidence retention

Preserve this sanitized contract and semantic rationale, the scoped artifact exclusion and maintained runner/tests in Git. Keep reports, screenshots, response evidence and validation logs local under `artifacts/`; the acceptance report also links retained generic UI captures under `.scratch/visual-captures/`. Preserve the failed pre-claim WXT rebuild attempt and the later successful run. Do not replay a grant or reset provider dates to regenerate evidence. Local chronological notes and history-rewrite records belong in the acceptance artifacts rather than this protocol specification.
