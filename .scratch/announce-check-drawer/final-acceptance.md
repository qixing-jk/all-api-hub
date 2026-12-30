# Local acceptance and branch handoff

## Outcome

The local branch contains the selected solution B, a status rail with a side drawer, and the subsequent recovery fixes. The user-visible flow lets a person see counts by outcome, inspect failure reasons, distinguish unsupported sites, open the relevant account or original site, and retry one or more failed sources. Failed-source cached announcements are labelled in the all-sites view.

This is an incremental local handoff, not a full real-site acceptance. Do not infer successful outbound requests or successful real login-return recovery from the controlled evidence.

## Scope and history

- Worktree: `G:/Development_Data/WorkSpaces/orca/all-api-hub/announce-check-drawer`
- Branch: `qixing-jk/announce-check-drawer`
- Intended base and merge base: `5b5b87f34b5fa4f90703acd5a42eff74442d952e`
- Code candidate: `e377ed68b6e0f2027a9ba7dca4fbc0dff46038d6`
- Existing evidence handoff: `18d0d1d2ef97f5248eed519d86b713d25052e8a6`
- Branch commits remain grouped by feature, recovery correction, scoped-cache correction, and evidence handoff. No history rewrite was needed.
- The branch name is retained as supplied for this worktree. It is descriptive of the delivered feature.
- No push, PR creation, or merge was performed.

## Validation evidence

Existing final-build evidence is retained in `r3/` and binds the production build, E2E, controlled timing and batch probes to code revision `cafaaa6b23ce00bc68368c84a15305dc383a937b`. The later existing commit `18d0d1d2ef` changes only the evidence handoff document, not executable code.

- Targeted E2E: 12 passed in `r3/e2e-final-head.log`.
- Targeted Vitest rerun during this handoff: 21 files and 243 tests passed.
- Controlled timing and post-reopen readback: `r3/timing-final-head.log` and the linked structured event log in `r2/handoff.md`.
- Controlled batch and single-source recovery: `r3/batch-final-head.log` and the linked event log in `r2/handoff.md`.
- Visual review R3: `reviews/s2-visual-review-r3.md` reports the controlled visual increment PASS and the overall item NEEDS_FIX only because the real-site evidence is missing.
- The final proposal and acceptance Markdown links were checked against local files and resolved successfully.

The controlled timing and batch scenarios use synthetic accounts and injected results. They verify application behavior and persistence under those fixtures. They do not verify that the real site can be reached or that a real authenticated user can complete the flow.

## Open gap

The site `https://api.zzzcoding.org` returned `net::ERR_CONNECTION_CLOSED` during the recorded real-site attempt, and the isolated test fixture had an empty token. There was no usable real account. Real outbound announcement retrieval and a real login-return retry therefore remain unverified. The orchestrator's same-day TLS recheck also found both checked domains could not complete their handshake, as supplied in the task context.

When the site and a usable account are available, independently verify a real outbound check and a login-return followed by a retry. Record actual requests and persisted readback. Keep fixture evidence labelled as controlled evidence. Until then, the whole item remains incomplete even though the controlled UI and recovery increment passed.

## Review evidence and remaining independent review

The supplied task context says the R3 code review (`ctx_1060ad04bdda`) found the three R2 Should-Fix items resolved and no remaining defects. In this worktree, `reviews/` contains code-review R1 and R2 reports and visual-review R1, R2 and R3 reports, but no R3 code-review report or report carrying that context ID. The claim is preserved as coordinator-supplied context and is not represented here as a locally inspected report.

No new executable changes were made during this local S3 handoff. The two handoff documents added here have not received an independent review. If they are revised, their claims should be checked against the evidence links before any external use. The real-site behavior remains the substantive independent acceptance gap.

## Scratch evidence disposition

- Keep the untracked `r3/` final build logs, E2E logs, structured timing and batch evidence, screenshots, and probe sources for review. They are the only local evidence tying the controlled scenarios to the final code revision.
- Keep the untracked `reviews/` reports, including earlier review rounds, because they document findings, remediation history, and the unresolved real-site limitation.
- Keep the untracked `r2/` fixtures, run scripts, probe outputs, and old logs for now. They include historical failure and before/after context, and some logs are referenced by review reports. No cleanup was performed because these materials have not been fully reconciled for redundant or superseded copies.
- Ignored build and capture logs and the ignored `artifacts/` directory were left unchanged. No scratch evidence was moved to another worktree.
- PID `329600` was not touched. The isolated browser processes listed in the existing handoff had recorded normal shutdown and no remaining listener. No isolated browser was launched for this S3 handoff.

## Documentation and owner decision

This handoff adds no Chinese page under `docs/docs/`, so no `en/` or `ja/` page translation is needed for this change. Existing UI translation resources are part of the code change and include English and Japanese resources.

Recommendation: keep the branch local and do not publish it as fully accepted while real-site evidence is unavailable. The local proposal is available in `local-proposal.md`. The owner retains the decision whether and when to publish; no publication is authorized or performed here.
