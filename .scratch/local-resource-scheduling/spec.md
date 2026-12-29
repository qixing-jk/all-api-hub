# Local resource scheduling

## Decision and scope

Developers running local checks in linked Git worktrees share a CPU and memory budget by default. A shell can opt out. CI keeps its existing settings. Explicit worker counts select the pool size after admission. See the [setup guide](../../docs/development/setup.md#sharing-memory-across-local-checks) and [acceptance report](#acceptance-report).

Two direct Playwright profiles for account refresh and key inventory can overlap under pressure even though each uses just one worker. Limiting either pool alone cannot govern the other process. Vitest also runs directly through `run`, `related --run`, coverage and staged checks.

| Approach | Effect on those commands | Cost and limits |
| --- | --- | --- |
| Preload only selected package scripts | Coordinates wrapped commands in either order, misses direct invocations | Simple, but keeping a separate list of wrappers in sync leaves the original gap |
| Install a shell or package manager hook | Could intercept more custom commands if all callers use that launcher | Adds setup and affects unrelated processes. Raw Node invocations can still miss it |
| Reuse the trial's admission logic from the runners' shared configuration paths and keep a preload for independent scripts | Both profiles and both normal Playwright configurations have a shared entry, as do direct and wrapped Vitest runs. Nested checks must reuse the parent's admission | Small repository-owned integration. An unrelated configuration must explicitly load the helper or use a participating command |

Use shared runner configuration with a preload for independent scripts. Revisit integration if a new commonly used runner bypasses these paths.

## Process lifetime and runner upgrades

Two measurements changed the implementation choice. With three simultaneous admissions at a three-check limit, concurrent scans sometimes mistook transient probes for owners. Serialize only the scan with a bounded SQLite busy timeout. In Ubuntu under WSL a real TypeScript 7.0.2 compiler replaced its Node launcher with `execve` and released the preload lock early. Keep a parent alive for launchers that replace themselves or split into independent test processes. This adds a Node start but avoids patching the runtime or copying TypeScript's platform lookup. The same worker flags, cache warm-up and exit status must reach the caller.

Keep the reservation until the launched process closes when handling a catchable termination signal. On POSIX, forward the signal. On Windows, the shared console sends Ctrl+C or Ctrl+Break to both processes. Calling `child.kill` can interrupt cleanup, so the wrapper listens and waits. If only the wrapper is forcibly killed (for example, by SIGKILL), the OS releases its lock and the child may continue without a reservation.

Check a waiter arriving before and after SIGTERM while the native compiler is paused. Both must wait until the compiler exits. For Windows, use an isolated console to check both orders with Ctrl+C and Ctrl+Break, including the child's cleanup and exit code.

Check the actual test body while the only slot is occupied, including a holder arriving between interactive launch and child admission. CLI readiness alone can hide a blocked child.

- Node 24 removes `--watch` from test children but sets `WATCH_REPORT_DEPENDENCIES=1`. Use that marker in the Node test context. Skipping every test child would lose ordinary direct workflow admission. Inspecting the parent command line would require platform-specific process queries and depend on its lifetime. Retest the real watch child when changing Node versions.
- Playwright workers inherit the package preload without the CLI flags. Let the parent pass its bypass decision to its children using the same mechanism as admission. Checking only `PWDEBUG` in workers depends on the debug mode. Dropping the preload could also remove scheduling for independent package configurations. Keep bounded Git and scan fallback and the signal handling.

Playwright workers inherit the parent's decision. Check the actual worker body and debug mode under a full lock. Use the pinned runner's environment precedence and false values. Importing private Playwright code before the CLI could cache environment state too early. The CLI debug flags still work independently.

Vitest accepts options before and after a command. Checking the first argument in the config or using the command inference in Vitest 5.1's `parseCLI` misses cases such as `--project node run` and `--inspect false watch`. Both entry points now use the command and options matched by Vitest's `createCLI` without running its actions. This adds a parse but keeps flag values, aliases and negation consistent. The scheduler applies the command's watch rules and Vitest's terminal default. A single run still queues with an explicit worker count.

On runner upgrades, check the resolved pool, test body and slot lifetime with both terminal and piped input. Test both option orders. In particular, `vitest run --watch` is interactive, `pnpm test --watch` supplies `--run` and runs once, and `pnpm test list --filesOnly` only lists files. Disabling the inspector, UI or cache clearing must not override the selected command.

## Acceptance report

On Windows with Node 24.22.2 and pnpm 12.6.0, two linked worktrees ran the same Chromium profiles against controlled ten-account responses. Each profile used one worker. Memory and CPU readings supplied to the scheduler were controlled. The timings and combined process peaks were sampled on the host.

| Launch order | Original behavior at 3 GiB free and 5% idle | Scheduled at the same pressure | Capacity restored while waiting |
| --- | --- | --- | --- |
| Refresh first | 21.066 s overlap, 2881 MiB, 29.200 s total | 3.257 s gap, 1676 MiB, 56.597 s total | 10.148 s overlap |
| Inventory first | 18.264 s overlap, 2909 MiB, 34.415 s total | 2.161 s gap, 1646 MiB, 53.651 s total | 17.243 s overlap |

All pairs completed successfully. Under pressure the later command waited, reducing sampled peaks at the cost of elapsed time. In earlier runs with the same admission policy, spare capacity and an explicit opt-out allowed overlap. These samples cannot predict full-suite throughput. Revisit the 5 GiB and four idle CPU estimates if concurrent checks routinely exceed capacity or queue unnecessarily.

Run `pnpm exec vitest run tests/scripts/resourceScheduling.test.ts tests/scripts/ciScheduling.test.ts` for [process and runner coverage](../../tests/scripts/resourceScheduling.test.ts) and [workflow wiring](../../tests/scripts/ciScheduling.test.ts). Recheck actual watch and debug workers after upgrades. Linux signal coverage used Ubuntu under WSL and hosted Linux runners. Windows tests simulate the wrapper's signal event. Separate checks used system-generated Ctrl+C and Ctrl+Break in an isolated console. macOS and manual terminal interaction remain unverified.

The local evidence index is stored with the run logs in `artifacts/s4/report.md` beside this spec. It is excluded from Git.
