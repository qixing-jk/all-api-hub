# Site-specific check-in workflow

Use for new methods and isolated site-specific fixes. For a fix, start with the affected code and tests and follow the relevant steps here. For additions, track each capability and its adaptation rationale or evidence-backed exclusion in the existing [check-in checklist](capability-assessment.md#check-in-adaptation) and handoff table.

## Reproduce the reported path first

Read the original reports, follow-up comments and relevant attachments. Cite each source and preserve differences between reports. Record which clues guided the investigation, which were ruled out and why, and which remain open. Treat editable feedback as a starting point. Mark missing facts unknown.

Compare each run with the reported conditions in the task record.

- Record the entry domain, redirects, final origin, browser and extension versions, draft or saved account, authentication method, account refresh result and time.
- Check the current account and global automatic check-in switches, candidate methods and discovery results, selection mode and selected method. Keep partial scans distinct from negative results. Preserve relevant request counts, sources and response differences even on the same route.
- Trace linked history separately by time, method, manual or scheduled trigger, result and reason. A feedback entry point cannot identify the execution trigger. Do not project current settings onto earlier attempts or attach unrelated history to a draft.

Prefer reproducing the user's steps in the installed extension under the original conditions. Check access, site rules, eligibility and the site-day window early.

Preserve the day's claim for the candidate. Before opening the baseline with an eligible account, guard against both scheduled runs and the default UI-open trigger. For example, in a fresh isolated profile, turn off global automatic check-in before adding the account or transferring a session.

Leave the user's profile unchanged. If another profile can claim for the same account, verify the candidate before that run or use a separate authorized account. Record the initial state and any changed conditions, keep a matching control where possible and say what the substitute can establish.

## Choose the scope

Assess site identity, account refresh, discovery, selection and execution independently. Keep `unknown` local to the observation and distinguish [intent, readiness and outcome](../../../../CONTEXT.md#relationships).

- **Unknown site type.** Check for missed recognition of an [existing type](../../../../docs/agents/site-integrations.md#site-types-and-upstream-relationships) using the actual origins, identity, authentication and balance contracts. If compatible, restore recognition first and retest existing methods. Consider a new base adapter only for a distinct account protocol. Leave the type unresolved if evidence is insufficient.
- **Known type.** Locate the first affected step. Distinguish no matching method, disabled automation, no selection, failed execution and unconfirmed readback. Verify disabled deployment, account eligibility and upstream absence separately. Branding, a single HTTP 200 or a generic error cannot establish compatibility.

Reuse shared controls and messages. Keep verified protocol differences in the owning adapter or method. For check-in alone, leave `docs/docs/**` and READMEs unchanged unless explicitly requested. Remove task-introduced documentation drift, one-site UI branches, announcements or warnings from the diff. Apply normal catalog rules to separately scoped site support.

## Establish discovery, status and execution separately

Read the closest provider under `src/services/checkin/autoCheckin/providers/`. Inspect `registry.ts`, discovery and feedback consumers before adding a method.

- Open the live native site UI (when accessible) and inspect its navigation, menus, dashboard, profile/account, and activity/welfare/reward/check-in pages (plus any triggered modals or buttons) to produce a **native UI page inventory** before capturing requests or concluding check-in is absent. Record the visited pages/entries and observed UI state (entry point, disabled notice, or confirmed absence across all relevant views); an endpoint probe list or guessed-endpoint 404 cannot substitute for opening the feature page. If live UI access is unavailable and pinned frontend source does not settle it, mark check-in availability `unverified` rather than `unsupported`.
- Capture native status and mutation requests/responses independently: authentication, method/body, timezone/day boundary, enablement, already-checked state, eligibility and reward fields. A status request must not perform the action.
- Keep candidate discovery read-only, including hidden side effects of transport helpers such as credential issuance, opening a login window, or recovery-triggered writes. Apply [deployment compatibility](evidence-and-validation.md#handle-deployment-differences) to reuse structural clues and scope origin fallbacks. Verify execution eligibility independently of candidate discovery.
- Distinguish disabled, unavailable, not checked, already checked, auth failure and inconclusive responses. A guessed endpoint's 404 or missing credential does not establish family-wide absence. Do not treat an unknown status as permission to submit.
- Each method definition declares `feedbackStatusRoutes`. For GET readback, declare at least one verified route or a date-aware route factory. When only a verified read-only POST can read status, set `supportsStatusReadback: true`, `statusReadMethod: "POST"` and `feedbackStatusRoutes: []`. Keep that query in the provider. Keep path/query builders pure and shared with execution. Feedback consumes these definitions, not a parallel route switch or a POST status fallback.
- For split origins, feedback status queries use the maintained deployment API-origin map; asset scanning stays on the browser origin and shares the existing scan budgets. Cover affected feedback behavior in `tests/services/checkin/feedback/`.
- Bind cancellation and asynchronous results to the current account/origin/credentials. Test cancellation and timeout even when provider work ignores its signal, so late discovery cannot overwrite a newer draft or trigger fallback.

## Execute and reconcile rewards

Default to extension submission and status readback. Use the verified claim endpoint or reuse existing page assistance when the site requires its own UI. In that flow the extension opens the page and triggers the native control, the site handles submission, and the extension checks the result. Leave any required human verification to the user and offer a retry if verification expires or fails. Avoid new token relays.

Distinguish direct submission, page assistance and manual-only claims in acceptance. A status check or website link alone cannot establish automatic check-in. When only manual claims are possible, document the site restriction and why neither submission path works.

Verify successful execution, duplicate/already-checked semantics and authoritative readback. Use existing centralized retry/reconciliation policy. After an uncertain response, read status where available rather than blindly replaying a mutation. Record timezone/reset semantics and whether an extension run observed a fresh grant or only the already-completed state; do not perform extra daily mutations solely for evidence.

Keep points, expiring bonus credit, subscription allowance and cash balance distinct using the [balance contract](balance-semantics.md). Populate quota rewards only from a verified balance-equivalent amount and valid finite conversion. Preserve authoritative reward/status data through polling, retry and result-replacement paths; absence of a reward field is not zero reward. Include manual/automatic execution, feedback and result UI consumers affected by the method.

Set `AutoCheckinProviderOutcome.reward` from the granted amount using the existing `readQuotaReward` or `readUsdReward` helper for verified monetary units. For a balance-equivalent native asset without a cash conversion, retain the atomic `amount` and explicit `asset` in the native reward variant. Leave it unset when the response has no authoritative amount; do not substitute a usual award or estimated balance delta. Record the source field, unit and supporting evidence in the current task's spec/evidence index.

## Verify the candidate

Start implementation with focused failing tests for the affected discovery, provider, transport and consumers. Cover missing credentials without recovery side effects, duplicates, uncertainty, cancellation and rewards where applicable. Explain whether discovery is structurally reusable or hostname-specific.

For a new method or provider, test an existing Auto account using a generic method. Verify it discovers and selects the applicable replacement when eligible. Respect the discovery cooldown and preserve manual selections, custom paths and disabled settings.

As soon as the candidate runs, verify the worktree build via CDP on the real deployment with an authorized logged-in session. Follow [live extension automation](../../live-extension-ui-automation/SKILL.md) from the normal extension entry point and [persist the probe and flow](evidence-and-validation.md#persist-probes-and-cdp-automation). Use an isolated profile and keep any authorized daily-browser session transfer read-only at the source. Claim only within site rules and authorization, in a natural eligible window. If login, a saved account or eligibility is missing, identify the minimum step needed and continue independent checks.

## Report verified outcomes and gaps

**Start with whether the user can complete check-in in the extension, on which tested revision/build, and where verification stops.** Fold applicable rows into the existing [acceptance record](../../../../docs/agents/task-acceptance.md#account-for-the-behavior-changes). Link each decisive claim to sanitized evidence from the same attempt, with the date, deployment/version, tested conditions and differences from the current candidate.

| User path | Report or baseline | Candidate extension evidence | Limits and next step |
| --- | --- | --- | --- |
| Detect and save | Identity, draft and settings | Detected type and method, selection and switches before save and after reopening | Changed origin, browser, auth or settings |
| Read and execute | Site day, initial status, eligibility and trigger | Relevant wait, prompt, intervention, submission count and result. For manual guidance, follow the actual entry and verify the return state. | Blocker and recovery action |
| Read back and repeat | Original receipt or uncertainty | Site and extension history, confirmed reward or balance change, additional submissions on a safe same-day repeat | Unproven grant, amount or repeat behavior |

Separate extension runs from direct protocol calls, manual website actions and mocks. A restricted account proves only the restriction and an already-checked skip proves only the skip. Require direct evidence for credited amounts, scheduled first claims, consecutive days and resolution in the reported browser. Record irreversible changes.

For unchanged UI, a brief sanitized timeline normally suffices. For changed UI, include key [before/after previews](visual-previews.md). Follow [evidence retention](../../../../docs/agents/issue-tracker.md#retention-and-cleanup). Open each retained or attached copy and check that its evidence remains readable without the original worktree. Keep full logs, credentials and private account data out of the handoff.

At [independent review](integration-acceptance.md), compare the original reports, implementation claims and actual run evidence. Before release, compare the tested commit with the candidate and justify reuse against behavior, build inputs and environment. Rerun affected steps after changes. Missing critical live extension evidence leaves acceptance incomplete. Mark paths partial or unverified with the next action, responsible party and condition for retesting. Review, release authorization and verification of the released build are separate decisions.
