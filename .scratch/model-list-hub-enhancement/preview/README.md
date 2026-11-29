# ModelList hub preview — throwaway prototype

Question: does placing price, balance and verification next to each model offer
make cross-site selection useful enough to justify an in-place ModelList change?

Open `prototype.html` directly, or run `node .scratch/model-list-hub-enhancement/preview/serve-preview.mjs`
and visit <http://127.0.0.1:4317/>. No external service is required for the preview.

The page contains three alternatives, selected with `?variant=fork`, `table`, or
`cards`. Use the top buttons or bottom arrow bar to switch. The original fork is
a screenshot gallery; the proposed ModelList views have interactive search,
favorites, filters, sorting, pricing presets, selection and an export mockup.
All proposed state lives in memory. Export is a preview only.
The three synthetic reference images are included in `baseline/`, so the
gallery works in a fresh checkout.

Original source: kim2020112/all-api-hub, feature/model-hub,
commit 12b2a72b22bf5753545b6664d41ddea0289414dd.
The original UI is built without source edits. Screenshots use synthetic manual
API sources and preloaded benchmark records in a fresh extension profile, with
HTTP/HTTPS requests blocked. No actual account, secret, price or speed is shown.

The proposed preview is independent throwaway HTML, not the production React
implementation and not a virtual-list performance validation. It uses the current
upstream Azure Conversation and Azure Code input/output weights for illustrative
text quotes only. It deliberately labels existing upstream timing as verification
duration rather than first-token latency. Full production pricing must continue
to use the upstream pricing owner, including missing-condition and unit rules.

To reproduce the original screenshots, check out the pinned revision in a separate clone of the fork. From that clone, install and build with pnpm 10 as in the fork's CI:

```sh
corepack pnpm@10 install --frozen-lockfile
corepack pnpm@10 exec wxt build
```

Then run the capture scripts from this repository with Playwright Chromium installed:

```
node .scratch/model-list-hub-enhancement/preview/capture-fork.mjs <built-fork-checkout>
node .scratch/model-list-hub-enhancement/preview/capture-prototype.mjs
```

Each command prints its own output directory under
`.scratch/model-list-hub-enhancement/artifacts/`. Generated screenshots and
reports can be compared with the checked-in baseline without replacing it.

Initial assessment: a compact view plus model favorites and balance context has a
clear workflow benefit for users choosing between multiple suppliers. Existing
upstream aggregation and quote calculation should remain the owner. The complete
standalone fork, manual override management and a new benchmark workspace are not
necessary for the first release. No UI variant has been approved for production.

Validation: original extension build; original three-workspace rendering;
prototype desktop and mobile browser smoke checks. The JSON capture reports
record what ran. External export and real-site benchmarks were not exercised.
