# Local development

## Prerequisites

Install the Node.js version in [`.nvmrc`](../../.nvmrc) and enable Corepack using the [quick start](../../CONTRIBUTING.md#getting-started). Corepack selects the pnpm version declared in [`package.json`](../../package.json). If an older global pnpm takes precedence on your PATH, use `corepack pnpm` explicitly.

## Tech stack

All API Hub uses:

- **Framework**: [WXT](https://wxt.dev) drives the multi-browser extension tooling and build pipeline
- **UI Layer**: [React](https://react.dev) powers the options UI and popup surfaces
- **Language**: [TypeScript](https://www.typescriptlang.org) keeps the codebase type-safe end-to-end
- **Styling**: [Tailwind CSS](https://tailwindcss.com) provides utility-first styling with theme tokens
- **Components**: [Radix UI](https://www.radix-ui.com/) supplies accessible primitives layered with our design system

## Running the extension

WXT opens the browser with the extension loaded by default. To start the dev server without opening a browser, use:

```bash
pnpm dev:no-browser
# Firefox:
pnpm dev:no-browser -b firefox
```

In an interactive terminal, press `o` followed by Enter to open the browser with the extension loaded. Server/config restarts also skip automatic opening; if WXT closes an opened browser during a restart, press `o` followed by Enter again. Changes to `web-ext.config.*` take effect on the next manual opening rather than automatically restarting the browser. `WXT_OPEN_BROWSER=0` gives the regular dev commands the same behavior. Setting `webExt.disabled: true` in local `web-ext.config.ts` disables both automatic and manual opening.

When needed, `pnpm browser:cdp` opens a debugging browser with the Chrome extension loaded automatically and reuses this worktree's debugging window. Its default profile lives at `.browser-data/dev-browser`, so unrelated worktrees keep separate browser state and CDP ports. Existing global profile data stays in place; use `pnpm browser:cdp:shared` to reuse it deliberately. A new worktree profile starts with separate browser state. The launcher can also start the dev server itself. Alternatively, load the extension in your own browser as described below.

The development Chrome browser keeps its profile in this worktree's `.browser-data/chrome` directory, preserving saved accounts, settings and website logins across browser and dev-server restarts and `wxt clean`. Each worktree has separate data. Local `web-ext.config.ts` settings can override the profile and persistence; Firefox keeps its temporary-copy behavior unless `keepProfileChanges` is explicitly enabled. An existing `.wxt/chrome-data` profile is moved to the new location during WXT configuration, including before cleanup. Close the browser using that old profile first; an active profile or an existing destination stops migration without overwriting either directory. Removing `.browser-data/chrome` resets that development data; earlier disposable profiles are not migrated.

The dev server binds to `127.0.0.1`; use the address and port printed at startup. If extension pages stay blank with `net::ERR_CONNECTION_REFUSED`, check that the server is running and that a system proxy is not intercepting loopback requests. See `wxt.config.ts` for the server configuration.

To load the development extension in your own browser while the server is running:

- Chrome: Navigate to `chrome://extensions/`, enable "Developer mode", click "Load unpacked", and select the `.output/chrome-mv3-dev` directory.
- Firefox: Navigate to `about:debugging#/runtime/this-firefox`, click "Load Temporary Add-on", and select `manifest.json` inside the `.output/firefox-mv2-dev` directory.

For live desktop automation or Android Firefox, Edge, and Lemur debugging, use the [live-extension-ui-automation skill](../../.agents/skills/live-extension-ui-automation/SKILL.md). The [Android workflow](../../.agents/skills/live-extension-ui-automation/references/mobile-debugging.md) covers installed extensions, development installation, and hot updates.

### React DevTools

WXT development servers leave React DevTools off by default. Set `REACT_DEVTOOLS_ENABLED=true` in this checkout's `.env.local` or in the launching shell and restart the server to opt in. If you copied an older `.env.example`, remove that setting or set it to `false` to disable both startup and script injection.

When enabled, the plugin checks IPv4 and IPv6 loopback for the standalone backend on `REACT_DEVTOOLS_PORT` (default `8097`). A matching backend on either address takes priority. The extension connects to that same address over WebSocket. If neither matches and a different HTTP service responds, the plugin skips injection. Choose a different port if another service needs that one.

By default, the plugin starts the installed standalone when the port is free. It stops only the instance it started when the development server closes. Set `REACT_DEVTOOLS_AUTO_START=false` to manage the standalone yourself.

If the first probe is inconclusive, the plugin waits up to `REACT_DEVTOOLS_MAX_WAIT` (default 5000 ms) for the backend. If the port is still unavailable and the listener cannot be identified, automatic mode warns and skips injection even with a fresh cache. Manual mode (`REACT_DEVTOOLS_AUTO_START=false`) still allows a fresh cache so you can start DevTools later.

The plugin uses the executable backend bundled with the locally installed React DevTools. It reads component filters as JSON from the standalone response or cache. Each WXT server keeps its own generated script, so refreshing the shared cache on another port does not redirect an existing session. When starting from cache without a live backend, the script connects to `localhost`.

A cached script stays fresh for `REACT_DEVTOOLS_CACHE_DURATION` (default 86400000 ms, one day). A missing, expired, invalid or wrong-port cache needs a live backend before injection. Use `REACT_DEVTOOLS_FORCE_FETCH=true` to refresh the filters and cached script even when the cache is fresh.

## JetBrains project settings

Open the worktree root as its own WebStorm project. WebStorm generates local project metadata under `.idea/`, which Git ignores. Keep that metadata with the checkout that generated it.

In **Find in Files**, choose **Scope → Project Files Excluding Git-Ignored** to search the open worktree's source, tests and feature specs while skipping ignored output. For indexing, the **Automatically exclude ignored directories from the analysis** option under **Settings → Version Control → Git** uses the same ignore rules for directories. See [WebStorm search scopes](https://www.jetbrains.com/help/webstorm/configuring-scopes-and-file-colors.html#predefined-scopes) and [project analysis](https://www.jetbrains.com/help/webstorm/project-analysis.html).

## Disposable worktrees

Use the [scratch retention rules](../agents/issue-tracker.md#retention-and-cleanup) for task output. Keep temporary runs in the current worktree and save selected private files under the primary checkout before removing a worktree. The shared environment loader below supplies local tooling credentials from the primary checkout.

CDP live runners use `.scratch/<feature>/artifacts/<UTC timestamp>-<scenario>/` by default, for example `20261130T035432Z-cdp-completed`. Concurrent runs receive separate directories. Use `scripts/cdp/run-directory.mjs` for standalone captures and pass a feature slug to `runLiveSuites` for suite runners. Keep the report and captures together in the run directory. Existing output overrides retain their documented meaning as an exact directory or a parent for runs.

## Local tooling environment configuration

Playwright, real-site E2E runners, CDP launch/control runners, standalone provider probes, browser profile sync, and the E2E diagnostics launcher use `scripts/utils/local-env.mjs`. Linked worktrees automatically reuse the primary checkout's `.env.local`; the primary checkout is identified by Git, independently of which branch it has checked out. Shared credentials need only be maintained there. Files are read directly and are never copied into other worktrees.

From lowest to highest priority:

1. Primary checkout `.env.local` (shared defaults only).
2. Current checkout `.env`.
3. Current checkout `.env.local`.
4. A runner's explicit `--env-file`, where supported (currently GPT-Load, Magpie, OmniRoute, and the Shell hosted-site CDP runner).
5. Environment variables already present when the command starts, including CI.

An empty value can override a shared default. Keep checkout-specific ports, extension output paths, and other runtime differences in the current checkout. The loader does not rewrite relative paths: their interpretation remains owned by each consuming command. Prefer absolute paths for shared browser/profile locations. Never point a linked checkout's extension output at the primary checkout merely because its credentials are shared.

Shared defaults assume trusted local checkout configuration. Service addresses and credentials are merged independently; when switching deployments, also override the matching credentials rather than inheriting another deployment's token.

These controls must be set in the launching shell, not in an env file:

- `AAH_SHARED_ENV=0` disables shared-file loading.
- `AAH_SHARED_ENV_DIR=<directory>` explicitly selects the directory containing the shared `.env.local`. Relative directories resolve against this checkout. A missing explicitly selected file fails with its path; an absent automatically discovered shared file is optional.
- A nonempty `CI` disables shared-file loading, including explicit shared paths.

Ordinary clones and archives work with their own files. The primary checkout loads its own files once. Use `pnpm env:diagnostics` to print the selected shared directory and loaded file paths; this command does not print keys or values.

The loader uses Node's `util.parseEnv` syntax (comments, quoted values, multiline values, and `export`), with no shell evaluation or `${VAR}` expansion. See the [Node environment file specification](https://nodejs.org/api/environment_variables.html#dotenv).

WXT dev/build commands retain native mode/browser-specific env loading. Shared defaults with `WXT_` or `VITE_` prefixes are excluded by the Node loader because those prefixes expose variables to extension code. Keep test credentials in Node-only variables and env files out of Git; see [WXT environment variables](https://wxt.dev/guide/essentials/config/environment-variables).

## Linting and formatting

```bash
# Run ESLint and the color/typography checks
pnpm lint

# Fix ESLint issues automatically
pnpm lint:fix

# Format only the files you changed
pnpm exec prettier --write path/to/changed-file.ts

# Check formatting without modifying files
pnpm format:check
```

`pnpm format` formats the entire repository; use it when repository-wide formatting is intended.

## Type checking

```bash
# Run TypeScript compiler without emitting files
pnpm compile
```

`noUncheckedIndexedAccess` is enabled for `src/**`, `tests/**`, and `e2e/**`.

`pnpm compile` invokes the stable TypeScript 7 native compiler through the `@typescript/native` package alias. It uses one checker to limit parallel memory use, retains incremental results in `tsconfig.tsbuildinfo`, and explicitly keeps the previous automatic ambient-type discovery with `--types "*"`.

In a linked Git worktree with no local `tsconfig.tsbuildinfo`, `pnpm compile` tries to copy the primary checkout's cache for the same compiler version. Each checkout then updates its own file. TypeScript still checks changed files and their dependents. This runs locally without reading environment files. CI skips the copy, and compilation proceeds normally if no usable copy is available.

The `typescript` dependency aliases the official TypeScript 6 compatibility package for the JavaScript compiler API used by ESLint and source-analysis scripts. Use `pnpm compile` for the native checker; `tsc6` remains available for API compatibility diagnostics. This follows the [official side-by-side setup](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/#running-side-by-side-with-typescript-60). ESLint's current rules need syntax only, so its parser does not construct a second semantic TypeScript project.

## Sharing memory across local checks

Local checks now share CPU and memory capacity by default across linked Git worktrees that contain this change. The same rule applies to concurrent commands in one checkout. A nonempty `CI` bypasses scheduling. To opt out in PowerShell, set `$env:AAH_RESOURCE_SCHEDULING = "off"` before running a command. Use `Remove-Item Env:AAH_RESOURCE_SCHEDULING` to restore the default. In a POSIX shell, use `AAH_RESOURCE_SCHEDULING=off pnpm test`. The earlier `auto` setting still works. Set this in the launching shell so it applies before configuration files load.

The queue covers the following entry points.

- `pnpm compile`, including the warm incremental cache, and `pnpm test:ci:scripts` each take one slot for the command. Direct `node --test` runs of the workflow suites using `tests/scripts/workflowCommand.mjs` take one slot per test file.
- `pnpm test`, `pnpm test:ci`, `pnpm exec vitest run`, `pnpm exec vitest related --run` and staged or custom Vitest checks using the repository configuration.
- `pnpm e2e`, `pnpm e2e:default`, `pnpm e2e:firefox` and direct `pnpm exec playwright test` runs. Playwright scripts and profiling configurations that import `e2e/utils/playwrightEnv.ts` participate even when they specify one worker.

For a standalone Node script with an independent configuration, run `node --import ./scripts/schedule-check.mjs path/to/script.mjs` to join the queue. Nested checks inherit the outer command's slot. Unrelated binaries such as raw `tsc`, separate clones and custom runners without a participating configuration or launcher do not share the queue. Help, version, listing, watch, UI and debugger modes stay available while other checks run.

Each command samples recent CPU idle time and available memory. The scheduler allows one concurrent check per 5 GiB of available memory and per four idle logical CPUs, rounding down and taking the smaller result. It always allows at least one check. These estimates guide admission and do not reserve memory or pin processes to CPUs.

| Example available memory | Idle logical CPUs | Concurrent checks | Vitest and Playwright worker defaults |
| --- | --- | --- | --- |
| 20 GiB | 20 | 4 | Existing defaults |
| 20 GiB | 9 | 2 | Existing defaults |
| 20 GiB | 3 | 1 | One |
| 7 GiB | 20 | 1 | Two |
| 4 GiB | 20 | 1 | One |

When only one check fits, Vitest and the default Chromium suite use two workers, or one if available memory is below 5 GiB or fewer than four logical CPUs are idle. `--maxWorkers`, `VITEST_MAX_WORKERS`, `--workers`, `AAH_E2E_WORKERS` and the existing Playwright profile limit still apply. Worker settings control the pool after admission. A waiting command prints a notice and rechecks both resources every half second. It can start as soon as capacity recovers, even while other checks are running. Press Ctrl+C to cancel it. Running checks keep their original allocation.

Each command briefly locks the slot scan, then holds an OS lock on one empty SQLite file in Git's common directory while running. If CPU counters have no usable time delta, the scheduler allows at most two checks. If Git or locking is unavailable, the command warns and proceeds normally. Queue order is not guaranteed. Long checks can delay others, and reducing peak memory can increase total elapsed time.

The OS releases the lock when its owner exits, including after a crash. For `pnpm compile` and `pnpm test:ci:scripts`, the wrapper normally waits for its child to finish cleanup. Forcibly killing just the wrapper (for example, with `SIGKILL`) can free the slot while its child is still running. Use Ctrl+C for normal cancellation.

## Project structure

```
all-api-hub/
├── src/              # Extension/runtime source code (WXT srcDir)
│   ├── assets/       # Runtime images/icons bundled by Vite
│   ├── components/   # Shared React components (UI primitives in src/components/ui/)
│   ├── constants/    # Shared constants
│   ├── contexts/     # React context providers
│   ├── entrypoints/  # WXT entry points (wiring-only: routing/bootstrapping/integration glue)
│   ├── features/     # Canonical home for UI feature/page modules (components/hooks/utils)
│   ├── hooks/        # Custom React hooks
│   ├── lib/          # Shared low-level helpers (e.g. cn())
│   ├── locales/      # UI i18n resources (i18next)
│   ├── public/       # Extension public assets (manifest i18n: src/public/_locales/)
│   ├── services/     # Business logic and API services
│   ├── styles/       # Global CSS (Tailwind entry)
│   ├── types/        # Shared TypeScript type definitions
│   └── utils/        # Utility functions
├── e2e/              # Playwright end-to-end tests (repo-root tooling)
├── plugins/          # Repo-root tooling (e.g. Vite/WXT plugins)
├── scripts/          # Development, diagnostics, and validation commands
├── docs/             # Public documentation and project guidance
├── .agents/skills/   # Task-specific agent workflows and references
├── tests/            # Vitest setup and utilities (repo-root tooling)
│   ├── msw/          # MSW handlers and server setup
│   └── test-utils/   # Testing utilities (custom render, etc.)
```

## UI module boundaries

To keep the options UI consistent and reusable, this repo follows a single module taxonomy:

- `src/entrypoints/**` are **wiring-only**: routing, bootstrapping, and integration glue.
  - Options pages under `src/entrypoints/options/pages/**` should be thin wrappers that render feature modules.
  - Non-entrypoint code MUST NOT import from `~/entrypoints/options/pages/**`.
- `src/features/<Feature>/**` are the **canonical home for UI modules** (page/feature code), including `components/`, `hooks/`, and `utils/`.
- Shared layers:
  - `src/components/**` / `src/components/ui/**`: shared UI primitives and reusable UI components
  - `src/services/**`: business logic, storage, API clients, and background/runtime integrations
  - `src/types/**`: shared domain types used across layers
  - `src/utils/**`: shared non-UI helpers (keep UI concerns like toasts/i18n in features/entrypoints)

Dependency direction should stay one-way: `src/entrypoints/**` → `src/features/**` → shared layers (`src/components/`, `src/services/`, `src/types/`, `src/utils/`).

Use `~/` imports for `src/` and `~~/` for the repository root. Keep React state ownership outside `src/services/` and tests under `tests/` or `e2e/`.

Consult the focused guides for [product and UI conventions](../agents/product.md), [persistent storage](../agents/storage.md), [translations](../agents/i18n.md), and [site integrations](../agents/site-integrations.md) when changing those areas.
