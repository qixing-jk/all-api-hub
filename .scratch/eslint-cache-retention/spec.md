# Preserve the full ESLint cache across fixes

On 2026-12-26 at `13c829d2d1`, `pnpm lint` and the quality job use the repository's `.eslintcache` with content-based invalidation. ESLint 10.14.0 deletes the selected cache file when running without caching, even when only one file is being fixed. Both staged file groups and `pnpm lint:fix` default to that same file.

Keep the full lint command and the quality workflow's restore and save paths compatible with existing caches. Give uncached fix commands a separate worktree-relative cache location. Enabling caching for fixes could skip checks and introduce another persistent cache. Moving the full cache would require changing the workflow and invalidate existing restores. Neither is needed.

## Acceptance

- Warm the full check and observe its hit count and elapsed time before and after staged fixes. Compare identical inputs in the same checkout. A changed file must still be linted.
- Verify that staged script and module files are fixed and re-staged, and that unfixable errors still fail. Exercise the manual fix command in isolation.
- Preserve formatting, test selection, other validation steps, install behavior and concurrency. No shared cache or machine configuration is required.
- Check CI compatibility locally and distinguish it from a hosted run.

See [the implementation ticket](issues/01-isolate-fix-cache.md). Local review evidence is kept at `artifacts/s1/acceptance.md` in this worktree.
