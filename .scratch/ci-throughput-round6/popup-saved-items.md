# Round 6 popup saved items experiment

This candidate was intentionally not retained. The worker tested the minimal `parallelizeShardableSpec({ preserveSharedProfileOrder: true })` opt-in for `e2e/popupSavedItems.spec.ts` against the unchanged file with the same warmed Chromium build, four workers and an empty reused-profile setting.

Both modes reproduced the same two existing external check-in toast failures:

| Mode | File span | Summed Chromium work | Inventory | First attempt | Final | Retries |
| --- | ---: | ---: | --- | --- | --- | ---: |
| default | 44.721 s | 118.345 s | 13 Chromium cases | 11 passed, 2 failed | 11 passed, 2 failed | 2 |
| fully parallel | 42.750 s | 115.812 s | 13 Chromium cases | 11 passed, 2 failed | 11 passed, 2 failed | 2 |

The Playwright report totals include one additional passing case from the `build` project in each run.

The failures are `opens pending external check-ins from the popup and marks them checked in` and `shift-clicking popup external check-ins groups opened pages into one browser window`; both fail while waiting for `Opened external check-in for 1 account (unchecked only).` at lines 836 and 1013. The worker also ran a one-worker screen and reproduced the same failures. No fixture startup, teardown, profile-removal or EBUSY warnings were emitted; four pre-existing temporary profiles were observed before collection.

`pnpm compile`, focused ESLint and Prettier passed. The source diff was restored and the child worktree is clean. Raw JSON, logs and failure diagnostics are retained under `artifacts/popup-saved-items/`. Because both modes fail the same cases, this candidate is rejected and has no commit or hosted dispatch.
