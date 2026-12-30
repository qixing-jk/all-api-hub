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
- Manual retries target the requested sources. A site with multiple sources keeps its selection and mark-all-read scope after a refresh. If account lookup fails, cached status remains instead of marking every source unavailable.
- Main now includes #2266. Marking one announcement read updates that card in place, retains its position and preserves the confirmed read state through an overlapping stale-list load.

## Evidence

**Local revision.** Merge commit `c3c0c5c5b22585c6d0f320b07c6044d443e058ab` integrates `origin/main` `37a0c86056` into `qixing-jk/announce-check-drawer`. A later local commit changes only proposal and acceptance Markdown. The hook conflict retained scoped retry feedback and combined it with #2266's per-record read behavior. The final merged hook and its integration still need independent code review.

**Live coverage.** Opening `api.zzzcoding.org` in Edge returned `net::ERR_CONNECTION_CLOSED`. The isolated fixture has an empty token and no usable live account was available, so live announcement retrieval and sign-in return/retry remain untested. This is a live-site boundary. Controlled checks do not establish a live-site result.

**Local verification.** Application and test revision `c3c0c5c5b22585c6d0f320b07c6044d443e058ab` passed 291 announcement-related Vitest cases, compile, i18n extraction and production build. Chromium announcement E2E passed 12/12. Controlled extension UI tests verified batch recovery (12 of 13, then 13 of 13), single-target retry, alarm/manual overlap in both orders, and a single mark-read action with the card still mounted and the read state retained after reopen. The latest branch head contains documentation-only updates. Expanded evidence and logs remain local in `.scratch/announce-check-drawer/artifacts/s3/` and are linked from `final-acceptance.md`.

| Check | Result |
| --- | --- |
| `pnpm exec vitest run tests/features/SiteAnnouncements tests/services/siteAnnouncements tests/entrypoints/options/SiteAnnouncementsPage.test.tsx` | 291 passed across 22 files |
| `pnpm compile`, `pnpm i18n:extract:ci` and `pnpm build` | Passed |
| `pnpm exec playwright test e2e/siteAnnouncementsUserFlows.spec.ts --project=chromium --workers=1 --output=.scratch/announce-check-drawer/artifacts/s3/e2e-results` | 12/12 passed |
| Controlled extension workflow | Retried all failures and one specific source. Verified both scheduler/manual overlap orders and #2266 single-record read behavior with storage readback. |
| Review status | R3 code and visual reviews cover earlier code/evidence revisions. The combined final hook and S3 integration need independent review. |
| Live provider | Not tested. The recorded host connection closed and no usable account was available. |

## Merge Danger

**Door** — Two-way. Reverting the feature restores the prior UI and check handling. No storage migration is required.

**Blast radius** — Site announcements. Review source selection, cached status, per-record read updates and interactions between manual retries and scheduled checks. Polling defaults and extension permissions are unchanged.
````
