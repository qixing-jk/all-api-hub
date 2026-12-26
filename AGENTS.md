# Repository Guidelines

## Agent skills

### Issue tracker

Issues and specs for this repo live as local Markdown files under `.scratch/<feature>/`. For scratch output, local retention and worktree removal, follow the [scratch retention rules](docs/agents/issue-tracker.md#retention-and-cleanup).

### Triage labels

Use the default canonical triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: read root `CONTEXT.md` and root `docs/adr/` when present. See `docs/agents/domain.md`.

## Task context

Read only the guidance relevant to the current task; reuse unchanged material already read. These links are task routes, not a startup reading list.

- For site support reports, compare each requested extension action on the reported version, latest stable release and `main`. Give a verified upgrade path for released fixes, identify fixes only on `main` as unreleased, and address remaining gaps within scope. An old version alone cannot establish the cause. Include any steps needed for saved accounts in the handoff, such as confirming the site type, using edit and save to re-detect a method, or enabling both account and global automation switches.
- For site-specific check-in additions and isolated fixes, follow the [check-in workflow](.agents/skills/add-site-integration/references/check-in.md) from the original report through extension verification and handoff. For a fix, use it directly with the owning code and tests.
- For new or extended integrations (account, managed site or check-in), native editor improvements or UX comparisons, and site-type decisions, use the project [`add-site-integration` skill](.agents/skills/add-site-integration/SKILL.md) and only its relevant references. The [integration guide](docs/agents/site-integrations.md) maps types, upstream material and owners. Start other isolated fixes with the owning adapter and tests.
- Integration defaults and frontend validation, UI design and performance, dependencies, settings navigation, analytics, or user-facing errors: [product guidance](docs/agents/product.md).
- Persistent stores, data migrations or compatibility, storage keys, or writes that cross extension contexts: [storage guidance](docs/agents/storage.md).
- Translation keys, resources, or language behavior: [i18n guidance](docs/agents/i18n.md). Use `add-app-language` only when adding a supported application language.
- Sponsor catalog changes or audits use the project `sponsor-catalog` skill, not ordinary documentation edits.
- Live extension UI automation, real accounts, desktop CDP, or Android Firefox/Edge/Lemur diagnostics and hot updates: use the [`live-extension-ui-automation` skill](.agents/skills/live-extension-ui-automation/SKILL.md).
- Local DevBridge snapshots, raw grants, agent handoff or disposable account verification: [DevBridge agent guide](docs/agents/dev-bridge.md).
- Development setup or shared `.env.local` configuration: [local development](docs/development/setup.md). Use the [shared environment loader](docs/development/setup.md#local-tooling-environment-configuration) for local E2E, live E2E, and CDP. Keep shared credentials in the primary checkout.
- Test harnesses: [unit and component tests](docs/development/testing.md) or [browser and extension tests](e2e/README.md).

### Review and delivery

- Diff reviews: [review guide](REVIEW.md) for severity, tooling exclusions and invariants.

## Project boundaries

- Keep `src/entrypoints/**` thin; feature UI belongs in `src/features/**`. Shared code must not import options-page entrypoints. Keep React state ownership outside `src/services/**`.
- Prefer existing patterns and shared owners. When verified common behavior would otherwise be duplicated, extract or extend the smallest suitable shared layer and use it from the affected callers; keep provider-specific protocol and policy differences explicit. Base abstractions on concrete contracts and consumers rather than speculative future reuse.
- Use `~/` for `src/` and `~~/` for repo-root imports. Tests belong under `tests/`, not colocated `src/**/__tests__/`; browser workflows live in `e2e/`.

## Development and validation

- Use Chrome as the default browser for development and browser tests. Before implementing changes that depend on extension APIs or permission prompts, check for relevant differences in Firefox, Safari, and other supported browser targets. When the change exposes a compatibility risk, design for it and test the affected behavior in that browser. Use the [browser test guide](e2e/README.md) to select the runner and report the browsers actually tested.
- Before non-trivial implementation on a feature branch, fetch and check its intended base; refresh the current branch before dependent work using `refresh-stale-branch` when needed. Reuse a current check within the task. Reviews and small edits need no refresh; report refresh blockers and continue independent work.
- Keep incidental cleanup local and low-risk. Explicit cleanup is complete when the agreed surface has no further behavior-preserving improvements with concrete benefit and proportionate validation cost, including newly discovered qualifying work. Report changes requiring expanded scope separately.
- Use targeted or related Vitest checks for affected behavior; use browser E2E when lower-level tests cannot establish the relevant risk. The commit hook does not replace affected-behavior tests. Full suites normally belong to CI; count only workflows that actually ran as validation evidence.
- Before completing implementation, follow [automated task acceptance](docs/agents/task-acceptance.md): account for every task-owned behavior change, run the applicable checks, and provide linked evidence. Retain before/after evidence for developer review when a comparable baseline is available. Agents prioritize representative final results, reuse prior review, and open baseline/comparison/diff images only to answer a concrete question; do not reload images after every small edit. Report evidence gaps explicitly.
- Let [Git hooks](.husky/README.md) run their gates once on unchanged relevant state. Hook scripts own their trigger rules.
- Requested PR reconciliation must account for checks and feedback on the current head. Pending remote evidence, including a waiting-cycle timeout, leaves that delivery incomplete.

## Documentation

- Finalize Chinese Markdown changes under `docs/docs/` first. Include the corresponding `en/` and `ja/` translations on the same branch before pushing or opening a PR. Report missing translations as a delivery gap. The [automatic translation workflow](.github/workflows/translate-docs.yml) runs after changes land on `main` and does not cover root READMEs.
- When a public catalog's supported entries, names, links, introductions, ordering, or support boundaries change, synchronize `docs/docs/supported-sites.md` and/or `docs/docs/supported-export-tools.md`, their `en/` and `ja/` counterparts, and the root compatibility lists in `README.md`, `README_CN.md`, and `README_JA.md`. Follow [public catalog conventions](docs/agents/site-integrations.md#public-catalog-conventions), including popularity order and evidence; capability-only changes do not require catalog edits when those contents remain accurate.
- Adding or removing documentation pages requires updating locale navigation in `docs/docs/.vuepress/config.js`.
