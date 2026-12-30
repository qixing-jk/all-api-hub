# PR 提案

## 标题

fix: clean linked GPT Load credentials by native id

## 建议状态

Ready for review after the local handoff is independently reviewed. This is a local copy-ready proposal only. The current task authorizes neither push nor PR creation.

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

The evidence does not claim a natural external rate-limit rejection or a frozen-version E2E hash comparison. The local artifacts directory is ignored and remains available for independent review.

## Related issues

No verified hosted issue link was available in the local task materials. The original symptom and the accepted scope are recorded in [spec.md](spec.md).
