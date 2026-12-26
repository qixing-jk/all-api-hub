# Isolate uncached ESLint fixes

Status: ready-for-agent

Warm the full lint cache, run the staged fix command, and repeat full lint with unchanged inputs. Reproduce the loss of cache hits, then cover each repository-owned fix command with a regression test. Keep the existing full lint cache usable across both successful and failing fixes.

Scope and acceptance are in the [spec](../spec.md). Raw ESLint commands outside the package scripts are outside this change.
