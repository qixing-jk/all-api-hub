# Verification tools profile timeout

## Proposed change

Increase the Playwright timeout only for the `SIMILAR.Profile` scenario in
`e2e/verificationTools.spec.ts`. The scenario can approach the existing CI
budget while it opens the profile workspace, loads the model list, and runs
similar-model exploration. The 120-second budget protects this test from
being classified as a timeout failure while leaving the account scenario,
result-contract checks, and all product/runtime deadlines unchanged.

Implementation is the single conditional at
[`e2e/verificationTools.spec.ts:140-141`](../../e2e/verificationTools.spec.ts#L140-L141).
The branch is based on `main` at `3b16902799` and the implementation commit is
`93fcf98567`.

## Proposed PR

**Title**

`test(e2e): extend similar profile timeout`

**Body**

The profile similarity scenario in `verificationTools.spec.ts` can reach the
CI timeout budget during normal fixture setup and model exploration. Set the
Playwright test timeout to 120 seconds only when the scenario is
`SIMILAR.Profile`. Account similarity, result-contract checks, and application
behavior are unchanged.

The local acceptance record is
[`acceptance.md`](acceptance.md). It records the retained CI trace, the local
focused run, the four-worker evidence, the independent S2 review, and the
remaining remote-CI boundary.

## Scope and delivery

- Local closeout only. Do not push or open a PR from this branch.
- No `docs/docs` source changed in this task, so no public-language translation
  files are needed.
- The new documentation files are scratch proposal and acceptance records,
  retained with the branch for review.
