# Seed the first local incremental check

Status: ready-for-agent

Scope the [worktree optimization](../spec.md) to the Node entry point for `pnpm compile`. Keep the Git lookup shared with local tooling and leave the CI cache workflow alone.

Verify independent writes, competing launches, an existing destination, unavailable or incompatible sources and fallback on failure. Exercise paths with spaces and Chinese characters and a primary branch other than `main`. Change a dependency to produce TS2322, then repair it. Record time and peak memory for the full project separately from fixture checks.
