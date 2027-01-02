## Summary

Make independent New API batch imports use the provider-confirmed create outcome for ordinary single-key drafts, removing per-item inventory attribution and detail reads while preserving the existing identity path for grouped, multi-key, advanced and other provider flows.

This is a follow-up to [the large batch preview improvements in #2300](https://github.com/qixing-jk/all-api-hub/pull/2300), which left separate-channel creation out of scope. The branch acceptance record is included in `.scratch/batch-import-create-speed/s1-implementation.md`.

## Explainer

- **What changed:** Added an optional native `createImportOutcome` capability, wired New API ordinary single-key imports to its existing mutation classifier, and kept grouped or identity-consuming imports on the existing create and readback path. Cancellation is checked after the asynchronous create editor resolves.
- **Why:** The ordinary batch result consumes only created, failed or uncertain outcomes. The controlled 1,782-key run therefore drops New API requests from 37,099 to 1,782 without using inventory snapshots to guess a resource identity.
- **Risk & blast radius:** The change is limited to New API independent single-key batch creation. Provider capability and input checks gate the shortcut. Multi-key, grouped, advanced and credential-patch drafts, other managed-site types, persisted storage and UI remain on existing paths. A confirmed rejection remains failed. Response loss, timeout and abort remain uncertain, pre-dispatch cancellation remains skipped, and a confirmed response after dispatch retains its result.
- **Verification:** Maintained Vitest coverage exercises the real batch entry, success and rejection envelopes, delayed visibility, external inventory, read failure, response loss, timeout, abort, invalid JSON, cancellation and identity-preserving fallbacks. The focused regression run passed 63 files and 1,664 tests, the 1,782-key controlled probe passed 12/12, and compile, ESLint, knip and `git diff --check` passed. Evidence uses a local `.invalid` memory fixture and fixed upstream source snapshots.
- **Rollback or follow-up:** Reverting the feature commit restores inventory attribution and detail reads. Before release, verify against an approved New API deployment. Done Hub and Veloera need their own provider contracts before any similar capability is added.

## Merge Danger

**Door:** Two-way

**Blast Radius:** Narrow
