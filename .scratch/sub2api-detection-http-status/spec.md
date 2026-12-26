# Sub2API read-only check-in discovery and missing routes

2026-12-26 · Baseline `9a5778dc213dc6e82d4f5ba7f8c012b2b8ec6a11` · [Chromium results](#chromium-results)

A controlled OmniAi investigation found that changing a sibling GET
from text 404 to JSON 404 could leave a valid calendar unselected. The
reported deployment's authenticated responses remain unknown. Reproduce on
main with an existing ChatflowsAI noon calendar and a neutral synthetic
Sub2API origin. No new site registration, live account, claim or issue closure.

## Acceptance

- Exercise `discoverCheckInMethods` over loopback HTTP. Vary only Denxio's
  GET first, then all unrelated routes. HTTP 404 and 405 must give the
  missing route the same unsupported result for empty objects, message-only
  JSON and conventional failures. A unique confirmed match can then be
  selected automatically. Missing routes alone cannot create a match.
- Keep malformed 200, authentication, rate limiting, outages, cancellation
  and timeouts inconclusive under existing priority rules. Never infer HTTP
  status from business fields. Preserve manual choices and explicit
  automatic execution preferences. Leave POST uncertainty intact
  even when status and claim share a path.
- Verify the existing account editor in isolated Chromium before and after
  with controlled responses. Compare unresolved and resolved states, save
  and reopen, and check request methods. Use service tests for protocol
  variants and selection policy. No changes to layout, storage or permissions.

The same discovery decision feeds account detection and completion, saved
account redetection, site migration and background discovery. Preserve the
existing merge policy, including replacement of an unsupported automatic
selection. An unknown peer of equal priority still blocks new selection.

For a new account with no explicit switch preference, the existing default
turns automatic execution off when every candidate is unsupported. Empty
JSON responses with HTTP 404 or 405 can now trigger that default where
discovery previously stayed inconclusive. Saving with the switch off skips
scheduled discovery. If the site later recovers, redetect the method and
enable automatic execution to resume scheduled check-ins.

## Decision and reproduction

On this baseline a single JSON 404 at `/api/v1/tbe-sponsor-checkin/status`
left ChatflowsAI matched and Denxio unknown. With that one case corrected,
seven more peers still blocked the same match when all other routes returned
empty JSON objects. Keep the HTTP observation on malformed envelopes for
Sub2API detection only. Exposing it as a normal `ApiError.statusCode` would
also change selected-status refresh and could prevent reconciliation of a
claim. Loxo uses the same GET and POST path, so the URL alone cannot decide.

With project dependencies and Playwright Chromium installed, run
`pnpm exec vitest run tests/services/apiService/sub2api/checkin/checkInHttpExecution.test.ts -t "Sub2API sibling status routes"`
and `pnpm e2e e2e/sub2apiCheckinDiscovery.spec.ts --project=chromium`.
Both use synthetic accounts. The browser compares a malformed 200 against
an empty-object 404 in the same editor, then checks saved state. Establishing
the cause on a particular deployment still requires its authorized signed-in
status responses from the affected discovery round.

## Chromium results

The [account editor test](../../e2e/sub2apiCheckinDiscovery.spec.ts) used a
synthetic Sub2API account with automatic execution off. ChatflowsAI returned
a valid calendar in both rounds. Only the HTTP status of Denxio's empty
JSON object changed. All requests to the simulated site were GETs.

| Step | Baseline `9a5778dc21` | Fix `6251a18e95` |
| --- | --- | --- |
| Detect with HTTP 200 | Waiting to confirm an available method | Waiting to confirm an available method |
| Retry with HTTP 404 | Still waiting | Automatic selection: ChatflowsAI |
| Save and reopen | Test stopped at the failed selection assertion | ChatflowsAI stayed selected and automatic execution stayed off |
