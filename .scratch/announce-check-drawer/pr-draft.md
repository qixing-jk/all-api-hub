# PR 标题

```text
feat(site-announcements): group and filter check results
```

# PR 正文

````markdown
## Summary

Organize site announcement check results into a single view that prioritizes failed sources while keeping healthy, unsupported and unchecked sources available. Users can search and filter results, inspect failure reasons, and retry one source or a selected group.

## Details

- Add filters for status, failure reason, site type, cached announcements, stale checks and source availability, with selectable sorting.
- Keep filters available when a search has no matches and use compact summaries for healthy results.
- Count cached announcements per source so a source without its own history is not included because another source at the same domain has cached records.
- Keep the existing history navigation scope when opening cached announcements.

## Scope

This change covers the announcement check results UI and its localized strings. Real-site authentication and announcement retrieval were not tested.
````

本地最终验收见 [`final-acceptance.md`](final-acceptance.md)。标题和正文按当前候选范围撰写，发布前需在最新目标分支上核实差异及模板要求。未推送、未开 PR。
