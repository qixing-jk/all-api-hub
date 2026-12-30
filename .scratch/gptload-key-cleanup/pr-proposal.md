# PR 提案

## 标题

fix: clean linked GPT Load credentials by native id

## 建议状态

Ready for independent review of the local handoff. This is a local copy-ready proposal only. The current task authorizes neither push nor PR creation. The final acceptance entry point is [acceptance-s3.md](artifacts/acceptance-s3.md).

The implementation range is 52ad182613..463d7010d7 on base e783e0fe56 and contains nine task commits covering S1, R4/R5 repairs, R6 classic fallback handling and the natural fallback probe record. The current local handoff adds only this proposal and spec wording.

## Summary

When deleting an account key with linked-channel cleanup enabled, GPT Load could report that the key could not be deleted and leave the source account key in place. The cleanup adapter treated a credential pool as a scalar key and could not safely complete the linked cleanup.

This change reads GPT Load's native credential rows and removes matching rows by native credential ID. It preserves unrelated credentials and channels, deletes a whole channel only when the current matching pool is complete, and keeps incomplete reads or failed writes retryable. If a group contains the same key but its current endpoint cannot be resolved, the extension keeps the source key or retains a retry task if deletion already succeeded. GPT Load cleanup requests use a bounded queue deadline so large pools can finish under the existing rate limiter without changing other providers' cleanup budget.

## Explainer

- **What changed:** Added the GPT Load native credential and group operations needed by linked cleanup, validated inventories before writes, bounded each GPT Load cleanup request, and retained pending work when reads or business-level deletes fail. The Key Management instructions now describe the several-minute rate-limit case and the accepted concurrency boundary in user-facing terms.
- **Why:** The original confirmation path failed before source deletion whenever linked cleanup was selected for the affected GPT Load credentials.
- **Risk & blast radius:** The change is scoped to GPT Load linked cleanup and shared task failure handling. The accepted boundary remains that a whole-channel delete is not atomic with the final inventory read. If another client adds a credential between that read and the server delete, the new credential can still be removed with the channel. Users should wait for a whole-channel cleanup to finish before adding credentials from another window or tool.
- **Verification** covers default and overridden endpoints, mismatched reveal IDs, missing child routes, rate-limited pools, incomplete inventories, rejected writes, retries and the unchecked path. The [cleanup tests](../../tests/services/managedSites/gptLoadLinkedChannelCleanup.test.ts) cover the decision to retain or clear pending work.
- **Rollback or follow-up** can revert the branch changes to restore the previous adapter and cleanup behavior. A future upstream conditional or atomic GPT Load delete API could close the accepted concurrency window.

## Validation

- 25 affected Vitest files, 655 tests passed
- TypeScript type check passed
- Production build passed with 394 files
- Chromium used the production build with temporary GPT Load and New API services and isolated temporary accounts. OpenRouter address matching used a locally routed source. Response faults were injected.

The evidence does not claim a natural external rate-limit rejection or a frozen-version E2E hash comparison. The v1.4.14 probe establishes a natural classic fallback, but that release lacks the credential routes required for this cleanup. The rc.71 and rc.72 instances expose the credential routes but do not naturally fall back. The classic fallback conclusion therefore remains controlled evidence, which the owner accepted for this handoff. The local artifacts directory is ignored and remains available for independent review.

## Owner-accepted boundaries

- Whole-channel deletion has a final read-to-write concurrency window. A credential added by another client in that window can be removed with the channel. The owner accepted this boundary and the user-facing guide now tells users to wait for completion before adding credentials from another window or tool.
- Classic fallback is supported by controlled evidence only. The owner accepted the missing same-version natural combination because v1.4.14 falls back without the credential API, while rc.71 and rc.72 expose the API without naturally falling back.

## Independent recommendation

The range is worth opening as a PR for independent review. The user-visible failure is fixed, matching rows are removed by native ID, incomplete or failed cleanup remains retryable, and the accepted boundaries are explicit in the implementation and guide. The publication decision is intentionally left for the owner to make separately.

## Related issues

No verified hosted issue link was available in the local task materials. The original symptom and the accepted scope are recorded in [spec.md](spec.md).
