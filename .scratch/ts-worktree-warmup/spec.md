# First type check in a linked worktree

At `13c829d2d1`, each new worktree starts `pnpm compile` without incremental results even when the primary checkout already has them. Reuse that local work once. Let TypeScript validate file changes, dependency changes and compiler options on every run.

- Use Git's primary checkout for this repository, regardless of branch or path. Reuse the local tooling lookup without loading environment files.
- Only seed a missing root `tsconfig.tsbuildinfo`. Use a complete, independent copy compatible with the installed native compiler. Preserve any concurrent winner. Sharing the primary file by link would let later compiles modify another checkout.
- Keep the existing compiler, flags, extra arguments, diagnostics and exit status. Skip seeding in CI and when Git, the checkout, the source or safe publication is unavailable. No installation changes, background sync, scheduling or editor setup.

See the [implementation issue](issues/01-warm-compile.md) for the verification steps.

On one Windows worktree at `139c2090fa`, `pnpm compile --extendedDiagnostics` took 39.9 seconds with no local cache and copying disabled (`CI=true`), 10.5 seconds with a seeded copy and 2.2 seconds on a repeat run. Timings depend on machine load and how much the checkouts differ. The full acceptance report and raw measurements are local only.
