# PR #2300 S4 handoff

The repair branch contains current `main` through merge commit `2f030addd80f609d1aea9bf9262d4046230cab83` and the task repair `ceadea87198056a9fe91658021876edf370e0c50`. The benchmark artifact isolation follow-up is `22f483c3ae`. The target base is `878bb80c222551b4cfe5081767bba2643bf62ba4`.

The focus restoration guard, row-specific browser assertion, component renderer, blank base URL coverage, unit declarations, explicit measurement provenance and fresh probe output directory have local red-green evidence. The independent review for the focus behavior passed with no Standards or Spec findings. The review-only screenshot is published on the PR body at [the hosted attachment](https://github.com/user-attachments/assets/4e90c20e-e663-4795-abc7-f28e56914961).

The PR is open and mergeable. Checks for the published repair head must be read from [GitHub checks](https://github.com/qixing-jk/all-api-hub/pull/2300/checks), [Codecov](https://app.codecov.io/gh/qixing-jk/all-api-hub/pull/2300), and the [review threads](https://github.com/qixing-jk/all-api-hub/pull/2300#discussion_r5117596851). Earlier unit runs encountered the flaky `ApiCheckModalHost.historyPreselection` fixture owned by independent item #455. All six unit shards passed on `91a1cd3178`. Any recurrence needs exact-head logs and remains owned by #455.

The hosted attachment shows the final Chromium panel. The full raw logs, coverage, process records and independent review report remain in the worker's local scratch directory and are not required to reproduce the committed tests. The remaining verification boundary is real gateway traffic, Firefox/Safari/mobile/narrow layouts and screen-reader traversal. Merge remains Orchestrator's responsibility.
