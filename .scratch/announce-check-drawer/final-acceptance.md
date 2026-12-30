# Site announcement checks · Local acceptance

## Outcome

**PASS for the whole local task under the 2026-12-31 acceptance guidance.** The [original complaint](reviews/s2-visual-review-r1.md) was that the aggregate warning left users to find and handle failures one site at a time. In the selected design B, users can open the results drawer from the status rail, distinguish failed and unsupported sources, see why a check failed and retry one or more failures. The R3 code and visual reviews both passed their respective increments.

## Live-site coverage

**Live announcement retrieval was untested.** The [recorded Edge visit](r2/handoff.md) to `https://api.zzzcoding.org` ended with `net::ERR_CONNECTION_CLOSED`. In the coordinator’s 2026-12-31 curl recheck, TLS handshakes did not complete for `api.zzzcoding.org` or `api666.zzzcoding.org`. These observations establish only the connection results. The cause is unknown.

The isolated fixture had an empty token and made no upstream request in that attempt. No usable live test account was available. Live announcement retrieval, retry after returning from a real sign-in, and the ordering of live requests remain untested. The [sign-in screenshot](r3/visual/login.png) shows only the account settings entry point.

The original task concerns understanding and acting on check results. With no usable live setup, the existing reviews and controlled observations below establish that workflow. The earlier overall ratings reflected missing live coverage. Under the 2026-12-31 guidance, this limit on live coverage does not affect acceptance of the workflow.

## Scope and history

- Worktree and branch — `G:/Development_Data/WorkSpaces/orca/all-api-hub/announce-check-drawer` on `qixing-jk/announce-check-drawer`
- Intended base and merge base — `5b5b87f34b5fa4f90703acd5a42eff74442d952e`
- Final code — `e377ed68b6e0f2027a9ba7dca4fbc0dff46038d6`
- Evidence revision — `cafaaa6b23ce00bc68368c84a15305dc383a937b`. Both probe launch records identify this revision and the same build manifest (`fc628e89f0b780db3cb8f2a650dc0bd29d9d42a27a4375801e79d30981401a2d`).
- The [evidence handoff](r2/handoff.md) was updated at `18d0d1d2ef`. The initial S3 documents followed at `82759c26e4`. All changes after the final code through that point were confined to `.scratch/`. This revision also changes only local documents.

## Review and validation evidence

- [R3 code review](reviews/s2-code-review-r3.md) — all three R2 findings resolved, with no remaining code defect reported. Same-site source groups retain their selection and read scope after reordering. Failed sources’ cached announcements are labelled in All sites. A failed account read preserves cached status without marking every source unavailable.
- [R3 visual review](reviews/s2-visual-review-r3.md) — the controlled UI increment passed. The report retains its historical overall rating. Compare the [old summary](artifacts/before-all.png) with the [status rail](r3/visual/current-all-sites.png) and [failure drawer](r3/visual/current-single-failed.png). The [site selector](r3/visual/current-dropdown-zzzcoding.png) distinguishes namesakes by domain. The [cache labels](r3/visual/current-all-sites-failed-cache.png) identify stale results. The [unsupported view](r3/visual/current-single-unsupported-banner.png) offers a site link. See also the [narrow dark view](r3/visual/after-narrow-dark.png).
- [Recorded checks](r2/handoff.md) — Vitest passed 243 tests across 21 files. Compilation, translation extraction and the [production build](r3/build-final-head.log) passed. [R2 Playwright](r2/e2e.log) had 9 passes and 3 failures. The [final run](r3/e2e-final-head.log) passed 12/12 including one build setup and 11 Chromium tests. The BrowserApi context warning remained.
- [Controlled batch and single retries](r3/probe-batch-final-head/events.jsonl) — 12 of 13 failed sources recovered on the first pass. An injected 522 left one failure. Retrying it yielded 13 successes after reopening. With the fixture reset, a single retry requested only `acc-err-3` and left the other 12 failures intact after reopening.
- [Controlled timing](r2/r3-final-head/events.jsonl) — same entry and `acc-err-3` input. With the alarm first, the overlapping manual check showed a busy message. Retrying after the first response produced a second successful request. With the manual check first, the alarm arrived during the request and only one request ran. Both orders persisted success for the target and showed 12 remaining failures after reopening.

## Scratch evidence and publication

- Keep the tracked handoff, [local proposal](local-proposal.md) and [copy-ready PR draft](pr-draft.md) with this acceptance record. The revised S3 text is ready for independent review.
- Retain the local `reviews/`, `r3/`, `r2/` and `artifacts/` evidence, logs and capture scripts in this worktree for review. The independent reviews, screenshots and raw logs are local only. No evidence was moved or deleted.
- The [browser cleanup record](r2/handoff.md) covers the earlier isolated instances. This S3 revision launched no browser and left PID `329600` untouched.
- No public documentation changed. The branch includes localized UI copy. Publication remains the owner’s decision. No push, PR creation or merge was performed.
