# Local PR proposal

This proposal is prepared for review only. It does not authorize a push or PR creation.

## Proposed title

Improve site announcement check recovery and status visibility

## Proposed body

Adds a site-check status rail and side drawer so users can distinguish successful, failed, and unsupported sites, inspect per-site reasons, and retry selected failures. Preserves cached announcements with explicit stale-cache context and keeps retry state scoped to the affected source.

The change also makes recovery actions actionable when a source is unavailable, keeps same-site multi-source state stable after results are reread, and adds localized status and recovery copy.

Real-site delivery and login-return verification remain unverified because `api.zzzcoding.org` closed the connection and no usable test account was available. Controlled fixture results do not establish real-site success.

## Suggested review state

Draft if a PR is later opened, until the real-site outbound and login-return checks can be completed with an available site and account. The owner should make the publication decision. This local proposal does not make that decision.

## Route

- Local branch: `qixing-jk/announce-check-drawer`
- Intended base: `5b5b87f34b5fa4f90703acd5a42eff74442d952e`
- Code change: `e377ed68b6e0f2027a9ba7dca4fbc0dff46038d6`
- Existing handoff evidence commit: `18d0d1d2ef97f5248eed519d86b713d25052e8a6`
- Publication: not pushed, no PR opened

No matching local issue or spec was found under `.scratch/announce-check-drawer/`, so this proposal includes no issue-closing reference.
