# Acceptance report

S1 R3 更新见 [artifacts/s1-r3-acceptance.md](artifacts/s1-r3-acceptance.md)。

Baseline 96409275d03350ba6f1bf64f1284b1ae6ca7c094 matched origin/main before implementation. The original GPT Load confirmation action failed before source deletion when linked cleanup was enabled because the native group adapter declared scalar key cleanup for a credential pool.

| Scenario | Baseline | Candidate | Evidence |
| --- | --- | --- | --- |
| One key, linked cleanup checked | Confirmation failed, no source DELETE | Source deleted, matching group deleted, peer preserved | artifacts/candidate.log, gptload-single-* |
| Two keys, target in pool | Confirmation failed | Only target credential DELETE, retained key and peer preserved | artifacts/candidate.log, gptload-pool-* |
| Source raw key imported with sk- | Source deleted while target remained | Matched and removed using source site optional-prefix semantics | artifacts/candidate.log, gptload-prefix-* |
| Unchecked | Source only | Source only, linked channels unchanged | artifacts/candidate.log, gptload-unchecked-* |
| Rejected group or row write | Not reached from original failure | Source deletion is retained, target stays pending and retry clears it | artifacts/candidate.log, controlled runner rows |
| Empty pool, source changed, lost response | Not covered in final browser run | Unit and controlled tests cover empty pool, changed pool/address and bounded retry behavior | tests/services/managedSites/gptLoadLinkedChannelCleanup.test.ts |

The adapter now reads native credential rows, verifies the latest group snapshot before writing, deletes the whole group only when the current matching pool is complete, and deletes matching rows by native credential ID otherwise. A confirmed empty pool is skipped. Unreadable secrets, changed snapshots after the bounded retry and uncertain writes remain retryable. No UI layout, defaults, permissions or unrelated site adapter behavior changed.

Validation passed with the new linked cleanup Vitest file, six controlled ordering and failure tests, TypeScript compile, ESLint and diff checks, and final Chromium runs for single, pool and prefix scenarios. An earlier broader candidate run had six harness setup failures because its temporary source backend was already stopped before setup. The final runs used temporary GPT Load and New API processes and removed their data afterward.

