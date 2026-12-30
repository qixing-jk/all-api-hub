# Local proposal for site announcement checks

**Local acceptance passed.** [Copy the PR title and body](pr-draft.md) or [inspect the acceptance evidence](final-acceptance.md). The proposed change lets users go from a warning about 13 failures and 4 unsupported sites to specific reasons, filtered retries and links to the relevant account or site.

## Live-site coverage

The [Edge visit](r2/handoff.md) to `api.zzzcoding.org` ended with `net::ERR_CONNECTION_CLOSED`. The coordinator’s curl recheck on 2026-12-31 did not complete TLS handshakes for `api.zzzcoding.org` or `api666.zzzcoding.org`. The cause is unknown. No usable live test account was available. Live outbound retrieval, sign-in return and retry, and live request ordering were untested.

## Basis for acceptance

The [R3 code review](reviews/s2-code-review-r3.md) found all three fixes complete. The [R3 visual review](reviews/s2-visual-review-r3.md) passed the UI increment. The [final Playwright run](r3/e2e-final-head.log) passed 12/12. Controlled retries preserved the results after reopening. Under the 2026-12-31 guidance, the live coverage limit leaves the local PASS unchanged.

## Branch and publication

- Branch — `qixing-jk/announce-check-drawer` from `5b5b87f34b5fa4f90703acd5a42eff74442d952e`
- Final code — `e377ed68b6e0f2027a9ba7dca4fbc0dff46038d6`
- Evidence revision — `cafaaa6b23ce00bc68368c84a15305dc383a937b`. Later handoffs `18d0d1d2ef` and `82759c26e4` changed only local documentation.
- The owner decides whether to publish. No push, PR creation or merge was authorized or performed. No issue-closing reference was identified.
