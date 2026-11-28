# Russian application locale

Status: ready-for-human

Issue: https://github.com/qixing-jk/all-api-hub/issues/1953

Baseline for before/after comparison is `eb37ae12e3`. The delivery integrates `origin/main` at `c5ad3f9b25`.

Add canonical `ru`, normalize Russian regional aliases, translate every application namespace and the browser manifest, expose the language in every switcher, and use Russian date formatting and the installed Chrono Russian parser. Match Brazilian Portuguese and Vietnamese coverage for the three served sponsor catalogs, the product announcement feed, and the standalone uninstall survey. User-facing help links use the shipped English documentation.

See the [acceptance record](acceptance.md) for verification and remaining review. The locale JSON files, public feeds and survey are the maintained translation sources.
