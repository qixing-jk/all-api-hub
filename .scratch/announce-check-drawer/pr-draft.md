# PR title

```text
feat(site-announcements): show check results and retry failed sources
```

# PR body

````markdown
## Summary

The old warning counted failed and unsupported sites but left users to select each site to investigate. The new status rail opens a results drawer where users can find a source by name or domain and act on its check result.

```text
Site announcements → View results
  Failed       → inspect the reason → retry one source, filtered results or all failures
  Unsupported  → visit the original site
  Healthy      → view cached announcements when available
```

## Explainer

- Users can distinguish sites with the same name, open account settings when sign-in is needed and see which cached announcements came from a failed check.
- Manual retries target the requested sources. A site with multiple sources keeps its selection and mark-all-read scope after a refresh. If account lookup fails, the extension keeps cached status instead of flagging every source as unavailable.

## Evidence

**Live coverage.** Opening `api.zzzcoding.org` in Edge returned `net::ERR_CONNECTION_CLOSED`. On 2026-12-31, curl could not complete TLS handshakes for that host or `api666.zzzcoding.org`. The cause is unknown. No usable live account was available. Live announcement retrieval, retry after returning from sign-in and live request ordering were untested.

**Local verification.** Code `e377ed68b6` and evidence revision `cafaaa6b23` have identical application and test files. The final code review found all three prior issues resolved. The visual review passed the updated UI. Browser tests and retry scenarios used controlled data. Before and after screenshots are available only in the local review workspace. Remote CI is unverified.

| Check | Result |
| --- | --- |
| `pnpm exec vitest run tests/features/SiteAnnouncements tests/services/siteAnnouncements` | 243 tests passed across 21 files |
| `pnpm compile`, `pnpm i18n:extract:ci` and `pnpm build` | Passed |
| `pnpm exec playwright test e2e/siteAnnouncementsUserFlows.spec.ts --project=chromium --workers=1` | Earlier run had 9 passes and 3 failures. Final run passed 12/12 including setup and 11 Chromium tests. |
| Controlled UI review | Verified the results tabs, same-name domains, failed-cache labels, single-site banners and narrow dark layout. |
| Controlled recovery | An injected 522 left 1 of 13 sources failed. Retrying that source brought the total to 13 successes, which persisted after reopening. A separate single retry contacted only its target. |
| Overlapping checks | When the alarm ran first, a manual check showed a busy message and a later retry succeeded. When the manual check started first, only one request ran. Both orders retained success after reopening. |

## Merge Danger

**Door** — Two-way. Reverting the change restores the prior UI and check handling. No storage migration is required.

**Blast radius** — Site announcements. Review source selection, cached status and interactions between manual retries and scheduled checks. Polling defaults and extension permissions are unchanged.
````
