# First type check in a linked worktree

At `13c829d2d1`, each new worktree starts `pnpm compile` without incremental results even when the primary checkout already has them. Reuse that local work once. Let TypeScript validate file changes, dependency changes and compiler options on every run.

- Use Git's primary checkout for this repository, regardless of branch or path. Reuse the local tooling lookup without loading environment files.
- Only seed a missing root `tsconfig.tsbuildinfo`. Use a complete, independent copy compatible with the installed native compiler. Preserve any concurrent winner. Sharing the primary file by link would let later compiles modify another checkout.
- Keep the existing compiler, flags, extra arguments, diagnostics and exit status. Skip seeding in CI and when Git, the checkout, the source or safe publication is unavailable. No installation changes, background sync, scheduling or editor setup.

See the [implementation issue](issues/01-warm-compile.md) and [local acceptance evidence](artifacts/s1/report.md). Compare cache-cold, seeded and repeat runs on the same machine. Timings depend on how much the checkouts differ.
