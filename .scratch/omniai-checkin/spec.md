# OmniAi daily check-in (#2011)

The 4.12 report identifies a Sub2API access-token draft. The public [calendar](https://sub.omniai.cc/checkin/calendar.js?v=calendar-20261203) and screenshot agree on a Beijing midnight reset. The standalone page checks enabled, checked_in and can_checkin separately. At ba1ecae6bc the only reader for this status path assumes noon and infers completion from ineligibility. The first OmniAi adaptation adds zero account types. No other console or interchangeable session was verified. Keep the saved origin, access token and existing Sub2API recovery policy. Discovery must stay passive.

## Acceptance

- Discovery and status — drive automatic detection, one shared GET and mutually exclusive calendars. Preserve ChatflowsAI noon, Xiaobai Code, account intent, failure reasons and unknown responses. Check paused, eligible, checked, missing authorization, cancellation and Beijing rollover.
- Execution and rewards — require eligible current-day evidence. Replay empty-body POST, same-day calendar confirmation, duplicate, uncertain delivery and mismatch. Record only confirmed account credits. Do not infer money from the dollar sign or grant from a preview.
- Controls and feedback — use the existing method list, disabled notice, native page and read-only feedback route. Compare real Chromium extension builds with intercepted fixtures at 1280×960 and 390×844. Check save, reopen, resume and same-day repeat.
- Delivery — #2026 reports website availability, #2073 a failed detection despite a webpage path, #2111 supplies only a title and “1”, #2129 asks for support. No independent execution failure is established. The operator paused check-in. Real status payloads, eligibility and grants require resumption and separate authorization.

## Verification and limits

The [discovery replay](../../tests/services/autoCheckin/discovery/omniai.test.ts) changed from 7 failures in 21 cases to all green. The [execution replay](../../tests/services/autoCheckin/providers/omniAi.test.ts) covers manual and scheduled admission, rechecking a stored pause, reserving an uncertain claim and recognizing a conflict only after readback. The existing HTTP suite covers passive versus explicitly authorized reads with a local server. The [Chromium scenario](../../e2e/omniaiCheckin.spec.ts) uses an isolated profile and a synthetic saved account on calendar.example. A paused check-in makes no POST. After resumption, the first manual run and a repeat produce one POST in total.

Use the same-origin Sub2API account token. Confirmed completion alone cannot establish a new reward. A new award requires the POST amount to match the checked day's history amount and a dated observation. Unknown responses, blocked eligibility and inconclusive claims do not authorize a replay. Existing settings remain unchanged. No one-off alarm or storage migration is needed.

The local acceptance report is retained in the primary checkout under `.scratch/local-retained/omniai-checkin/S1-9d79382f/report.md`. It compares ba1ecae6bc and the candidate. The fixtures describe the public frontend contract. They do not establish what an authenticated server returns while paused or whether it credits real accounts after resumption.
