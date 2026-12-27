# 华强北AI daily check-in · [#2061](https://github.com/qixing-jk/all-api-hub/issues/2061)

2026-12-26. The Edge 158 / v4.13.0 report shows a floating button. Settings, history, saved identity and execution trigger are unknown. Replaying the widget shape on the reported version and on main (1da6320409) found no matching method. This first adaptation builds on the standalone calendar helpers from OmniAi (c16642807c).

## Scope and evidence

Keep this method under the existing Sub2API type. Keep saved URL, Bearer authentication, switches and selection policy. No verified alternate origin. The observed profile entry on [a.12300.top](https://a.12300.top/profile) opens a panel and refreshes status. Its [widget](https://a.12300.top/checkin/widget.js?v=20261205) (SHA256 b23c8e6dad4b5fa6e92fe0ba75119127dd2c68f08ddc19f9ae2dc6102cb3e08e, lines 10–27 and 124–186) reads auth_token and sends a bodyless POST only for enabled, unchecked status. The separate /checkin/ page has different branding. Prefer /profile as the native entry. The widget checks the top-level enabled flag. The extension also requires config.enabled as observed in the available state. Disagreement between those flags has not been observed live.

- Discovery and status — exercise discoverAccountCheckInMethods and account editing. A passive shared GET /api/checkin/status, code 0 inferred from widget, enabled and checked flags, config.enabled and mode, numeric streak, today_amount, balance, month_count and total_days from an observed HTTP 200 on the signed-in profile before claiming. Separate this from ChatflowsAI noon and OmniAi midnight, without inventing a reset time. Reject malformed or mixed proof. Check disabled, already checked, auth failure, cancellation and no credentials.
- Execution and rewards — exercise executeSelectedCheckIn and scheduling. Verify one POST /api/checkin, positive readback, lost/duplicate response, unconfirmed state, no blind retry. Keep credits native to the account, with no conversion from ¥ to dollars or reliance on a preview.
- Controls and feedback — use the existing method, read-only feedback and result controls. Compare hqb-detect-wide and hqb-detect-narrow on a synthetic saved account, then verify save/reopen, success and repeat at 1280×960 and 390×844. Account onboarding and real grants are outside authorization.

## Combination with the missing-route fix

The [Chromium comparison](artifacts/s1-combo/index.html) uses the original widget revision 885ed1f365 and the frozen discovery base 7aca385ef6. Empty JSON 404 and 405 responses from other methods previously left this widget pending. Require automatic selection and persistence for both, keeping the account switch unchanged. An empty HTTP 200 from one peer must still block selection. An empty HTTP 404 on a claim still needs verification if readback is inconclusive. This replay cannot establish how the other endpoints responded on the reported deployment.

## Evaluation

The [shared-route cases](../../tests/services/autoCheckin/discovery/omniai.test.ts) reproduced zero matches before adding the widget reader. With the new reader the same fixture selects only hqb:daily-checkin. All three candidates share one passive status GET. The widget requires its own structure, excludes period and checked_in clues, and treats either disabled flag as unavailable. The device day bounds uncertain claims because the widget supplies no server date. A time zone change cannot free an unresolved reservation while the old day remains active. No migration or change to prior method defaults.

The [execution tests](../../tests/services/autoCheckin/providers/hqb.test.ts) cover fresh admission, scheduled resumption, unavailable proof, passive discovery, receipt and readback, conflicts, lost responses and pending reservations. The widget patches the account balance on success. Attribute site credits only for a valid returned amount and balance with checked status and matching post-claim today_amount. A checked status alone can confirm completion without attributing a grant. An inconclusive submission stays pending without an automatic retry.

The [isolated Chromium workflow](../../e2e/hqbCheckin.spec.ts) on widget.example changed from inconclusive detection to a saved automatic choice, one submission and a skipped repeat. It uses generated data with other endpoints returning 404. Successful recognition of the account itself, actual authenticated response fields on a checked day, server reset, reward denomination, Edge behavior and a real credit require separate authorized observations. No website-side action was taken.

## Ownership of a lost submission

A reservation with a device day must share its calendar with confirmation and history. Otherwise a checked observation after midnight can settle yesterday's lost POST, and even a same-day verification can leave its reservation behind. Use the method's dynamic device timezone throughout, as WorkBuddy does. The widget does not establish a server timezone. ChatflowsAI noon and OmniAi midnight remain separate.

For an uncertain submission, verification can report today's status while leaving a prior day's history and reservation intact. A matching same-day check clears the reservation without attributing a new award. Keep the existing result UI and verification action. The history timestamp records when the observation arrived. The stored day identifies the attempt. No earlier undated results are backfilled.

Reproduce with the provider tests through manual execution and status verification. The [local combination review](artifacts/s3-combo/index.html) compares the same synthetic widget on the discovery base 7aca385ef6 and the combined build. Recheck discovery, saved intent, one-time submission and verification on the actual integration base after both prerequisites land. Keep #2061 open until the reported environment and a live claim can be verified.

## Shared-route compatibility

The [frozen OmniAi integration review](artifacts/S3-5e18356779/report.md) uses 5e18356779 on 441d6d376f, which includes the missing-route fix. Preserve automatic and manual choices when changing deployments according to the existing selection policy. Exercise all six transitions among the two calendars and the widget. A complete scan can replace an unsupported automatic choice with the sole match. A manual choice and the account switch must survive the same scan. The browser test wait covers the existing 15-second discovery budget and editor updates. It does not change the runtime deadline.

## Preflight after #2209

The [main integration review](artifacts/s3-main-5af2ddc077/report.md) supersedes earlier release recommendations. The [authorized live run](artifacts/cdp-285/round2/report.md) on 7823d9124d confirmed one real grant and a skipped repeat in Edge 159. Keep that observation separate from Chromium replays on the rebased build.
