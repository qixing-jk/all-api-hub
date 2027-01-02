# Model List and Price Comparison

> Model List reads, filters, compares, and verifies the model catalog provided by the current data source. It brings together model, price, and availability information from accounts and API credentials and helps you choose a model and source based on currently loaded, comparable data and your actual use case.

## Features at a Glance

![Model List and Price Comparison](../static/image/en/model-list.png)

- 🔍 **Three data sources**: All Accounts, a specific account, or an API Credential Profile.
- 💰 **Cross-account price comparison**: Compare currently available quotes for the same model across accounts using a consistent basis.
- 🎯 **Usage-based estimates**: Select a scenario such as regular chat, code completion, or coding agent, or adjust input, output, and cache proportions yourself.
- 🏷️ **Search, filter, and sort**: Search names and descriptions; filter by vendor, billing method, capability, group, or verification result; and sort by price, latency, and other fields.
- ✅ **Model verification**: Run individual probes, routine tests, or bulk verification to check whether a model or endpoint currently works and whether it is CLI-compatible. Routine tests for text models run multiple probes and may incur charges on paid endpoints.
- 📦 **Keys for a model**: Select a compatible key for the current model or create a new key if the site supports it.

## How to Access

1. Click the **`Model List`** icon in the extension popup.
2. In the full-page view, open **`Model List`** under **Interfaces** in the sidebar.
3. In Account Management or the API Credential Library, click **`Open in Model List`** to open the corresponding source directly.

## Core Operations

### 1. Select a Data Source

Use the **`Select Data Source`** dropdown at the top of the page:

- **All Accounts**: Aggregate every added site account for cross-site comparison.
- **Specific Account**: View the model catalog for one account.
- **API Credential**: Read a catalog using a `Base URL + API Key` saved in the API Credential Library, without creating a site account.

> "Provider catalog / personalized catalog" describes an internal data scope for some accounts. It is not a separate top-level data source.

Available information differs by source:

| Data source | Price / multiplier / group | Description |
|------|------|------|
| All Accounts | Depends on each account | Used for aggregate comparison |
| Specific Account | Depends on its adapter | Some sources provide prices, multipliers, and groups; others provide only a model catalog |
| API Credential | Usually unavailable | Primarily for model discovery and verification |

A provider-wide catalogue describes published models and prices, without guaranteeing availability for a particular key or plan. Key matching and verification actions appear only when the source supports them.

Catalogue prices may cover only some billing conditions. Use the official link to check group, long-context and image rules. Discounts already included in display prices are not applied twice; a zero value with unknown billing meaning is not treated as free.

#### Browse the Sub2API Model Plaza

Select a Sub2API account to see the models and group prices visible to that account in the model plaza. You can browse without selecting an API key first. Your current key may only have access to some of the listed models.

- If the plaza fails to load the first time, you can retry. If the page lists available keys, choose one and click **Load with selected key** to see the models available to that key. Prices depend on the key’s group and the rates available for it. If switching keys fails, the list keeps showing results for the previous key.
- If the website session rejects the request signature, check that you’re signed in to the site. Follow the prompts to configure account login and retry the request.
- If a refresh fails, the page keeps the previous models. Prices may be out of date. If you were refreshing the plaza, the page also shows when it last loaded successfully.
- In **All Accounts**, comparisons use only the plaza catalog for each Sub2API account. The extension skips individual key catalogs.

### 2. Search, Filter, and Sort

Use the account bar below the header to switch sources. Select a site account and choose **Keys** to see its keys. To return, choose **Models**. This button appears only for accounts that support model listings. If you select **All accounts**, both views keep that selection. When using an API credential profile, switch to a site account first to manage its keys.

If a source returns no models, select **Refresh Data** in the header to retry. Search and vendor tabs stay visible as you scroll. When comparing accounts, choose accounts in **Filters** or select an account on an offer.

Use the toolbar to search and sort. Open **Filters** for billing, groups and test results. Remove individual filters on the toolbar to keep your search. Select the result count to jump to the list.

- **Search**: Matches model ID, display name, and description; it does not search site names.
- **Vendor tabs**: Group models by the parsed vendor, including Uncategorized.
- **Billing method**: All / Token-based / Per-call.
- **Free models only** appears on the toolbar or, when sorting by price, under **Filters**. It keeps confirmed zero-price offers and excludes incomplete prices or additional charges.
- **Model capabilities**: Image, audio, video, PDF, reasoning, tool calling, structured output, and more, when the source supplies capability information.
- **Group filter**: Filter by account group. In All Accounts, select participating groups separately for each account.
- **Test result**: Success / Failed / Untested.
- **Sort order**: Default, price low to high, price high to low, or test latency low to high. All Accounts also offers Lowest Price for Same Model First.
- **Price comparison conditions**: Under price sorting, select a use case or adjust input, output, cache-read, and cache-write proportions.
- **View** lets you change the display currency, converted prices and endpoint types. Click **Copy names** above the list to copy the current results without duplicates by default. On narrow screens, use the separate action bar to copy names or enter selection mode.

> Filters and sorting controls appear only when the current source supports them. Do not assume every source has every control.

### 3. Compare Prices

**Across accounts** — Select **Compare Prices** to keep your search, switch to all accounts and put the lowest price for each model first. This clears billing, free-only and user group filters. The model count uses distinct IDs, while the offer count includes each matching quote. If some accounts fail to load, expand the warning for details and select **Retry** to reload the affected sources.

**Within one account** — When a result has multiple routes, choose **Compare routes · keep filters, lowest first** below the toolbar. This sorts prices in ascending order and keeps your account, search and filters. If sorting by price is already active, select the scenario on the toolbar to adjust it.

**Missing rates** — A known subtotal marked “Not comparable” is excluded from ranking. If cache rates are missing, select **Adjust comparison** on the quote to change the weights to match your usage and see updated quotes.

- **Set comparison conditions**: Start with a use case or adjust input, output, and cache proportions. For tiered or conditional prices, follow the prompts to enter applicable conditions such as input/output length or image size. Length selects a price tier; it is not the usage for a request.
- **Review comparable quotes**: Only complete quotes with the same billing unit and matching conditions participate. Fill in missing conditions when prompted. Quotes with incomplete pricing explain why they cannot be compared and are not treated as free.
- **Review price details**: Check the displayed unit, such as per million tokens, image, second, or request. Different units are compared separately. Expand a model to see price details and group quotes.

Price labels mean:

- **Regular prices**: Explicit prices and billing rules from the site are shown directly without a precision badge. Group, tier and time conditions are explained separately.
- **Converted**: Displayed in another currency using the current exchange rate; the original price is unchanged.
- **Estimated Price**: Calculated using reference rates, group multipliers or credit-conversion assumptions. The provider's bill remains authoritative.
- **Lowest Price**: The lowest comparable quote under the current filters and conditions.
- **Best Group**: Shown only when exactly one comparable group has the lowest price. No group is selected when the lowest price is tied.

> - Price comparison is a **local calculation** covering only currently loaded data with valid, comparable prices. It is not an official promise, a complete real-time market, or a "lowest price on the internet" claim.
> - Missing or invalid prices are **not comparable** and are never treated as `0` or a default value. When a site explicitly reports a zero price, the model may genuinely be free.
> - Price sources can differ, such as site pricing endpoints, official catalogs, and estimates. The page displays source and precision where possible.

**Native quota billing**: Model rows can display and estimate nonmonetary assets such as Token or points, with sorting restricted to the same asset and its declared source scope. Matching labels or balances on different sites do not imply equivalence. When additional multipliers are unknown, reference usage supports base-consumption sorting within a source; it does not represent final charges or the lowest cross-site price.

EMRank uses Token quota, with `1 M Token = 1,000,000 Token`. Input and output use the same rate-row layout as monetary prices, per million model tokens; output is free. Browsing shows published rates. Price sorting additionally shows the reference consumption used for ranking and reuses the existing usage weights. The billing-rules hint lists additional factors such as account level and RPM. Unknown multipliers are not assumed to be 1, and reference usage is not the final charge. Native quota is not converted to USD or CNY. See [EMRank billing and quota](https://docs.emrank.tech/guide/billing.html).

Model rows show purpose, availability on the site and any published context limit. Expanded details include catalog owner, supported and default vector dimensions, image support and release date when provided. Missing specifications are not inferred. Call-example links open the site's model page; embedding, reranker and decision models do not offer incompatible text-generation or CLI verification actions.

### 4. Switch Groups and Find the Best Group

Use the group filter to choose which groups to compare. If a model offers several groups or routes, click one on the card to see its quote. The card initially shows up to four options, including the current selection. Click **`+N Expand`** to see the rest. You can also search by name in the route selector. Selecting a route updates its pricing and channel information.

Expand the price details to compare individual rates. After choosing a group or route manually, click **`Restore auto`** to return to automatic selection. Switching leaves the provider's settings unchanged. When group access is confirmed, verification uses the selected group and its endpoint information. For a candidate group, the verification dialog may default to a compatible key from another group. Check the key before running verification and confirm group access with the provider. Rates tied to an API key and reference prices are read-only.

**The extension calculates "Best Group" locally using the current filters and comparison conditions.** The label does not imply a provider recommendation or a long-term guarantee.

### 5. Verify One Model

Click the verification icon on a model card:

- **Test API**: Open the testing dialog to run an individual probe or routine tests and check whether the model or endpoint currently works and whether its response matches expectations.
- **CLI compatibility test**: Evaluate whether the model is suitable for CLI tools, such as support for streaming and text generation.

In the **`API Testing`** dialog, choose **`Streaming`** (the default) or **`Non-streaming`** under **`Test mode`**. Standard generation tests use the selected mode and show it in the results and newly saved history. If the endpoint rejects a request, you can switch modes and try again. The mode never changes automatically. This setting has no effect on model list retrieval or the model authenticity check.

Under **`Model authenticity`**, confirm the selected text model and click **`Run`**. If at least one available library covers the model, the extension sends three parallel streaming requests to generate number sequences. Each request may incur a charge, even if you stop the check or it fails. Routine and bulk tests never start this check automatically. Running it again starts a new set of requests.

The first check downloads the public Dubias and ModelTrace fingerprint libraries from GitHub in parallel and caches each one locally. The extension checks each library for the selected model. It sends no API credentials, model names or replies to GitHub. For covered models, the extension reuses the data for 24 hours and checks for updates the next time you run the check. For an unlisted model, you can retry after 5 minutes to check for new coverage.

The standard check compares the same replies locally against the libraries that cover the model. If an update fails, it can still use a compatible cached version that covers the model. If neither library is available, no generation requests are sent and you can only retry.

In account, API credential and webpage checks, an unlisted ID such as a private alias stops the standard check without generating replies. If at least one library is available, you have two options.

- **`Recheck coverage (0 generation requests)`** checks only the listing. Even if coverage has changed, you must start the standard check separately to generate replies.
- **`Probe similar models (3 requests, each may incur a charge)`** rechecks library availability. If at least one is available, it sends 3 parallel streaming number challenges using the original route ID. All available libraries use the same replies. There are no automatic follow-up requests. Requests already sent may be billed even if you stop or the probe fails.

The probe shows each library’s date and up to 3 candidates. Agreement points to a similar model or reference group. A single library provides only a clue. Conflicting results, close scores, rejected matches, invalid sequences and insufficient samples are inconclusive. The probe never assigns a pass or suspect verdict. Expand **`Response IDs and limitations`** to see the returned model IDs. The extension shows ordinary IDs in full and hides IDs it flags as potentially containing credentials. If a request fails, the individual request details may include sensitive data echoed by the provider. Check and redact those details before sharing.

Click **`View details`** to see the number of valid replies, candidate rankings, fingerprint library versions and how often each model ID appeared in the three responses. Opening the details sends no additional requests. An ID mismatch is only a clue. Close rankings, conflicting evidence or incomplete replies make it difficult to distinguish models reliably. Aliases, routing, system prompts and reasoning settings can also affect the result. The check cannot prove which model handled the requests or whether the provider substituted another model. Results are available only during the current test session.

**`CLI compatibility test`** opens the same **`API Testing`** dialog with a client simulation preset. You can still choose the client, API type and **`Streaming`** (the default) or **`Non-streaming`** mode. Results show the selected mode, and failures do not trigger an automatic mode switch.

Changing API types or simulated clients keeps the model ID. Key suggestions are a guide. Use **Check model list** to query the selected protocol with the current key. You can still test an unlisted ID with a compatible key. Return to a previous API type and click its last model name to restore it while the dialog is open.

Ordinary API tests, new webpage tests and batch tests start without simulation. A CLI shortcut or a manual CLI selection turns on **Enhanced CLI simulation** by default. The extra client context can increase input costs. You can turn it off before testing. The current panel and restored webpage draft keep your choice. Select **Ordinary API** to stop simulation.

If a generation error explicitly requires a client or tools, choose a client beside the error to retry with enhanced simulation using the protocol shown. Only a click resends that test, keeping its model, prompt and streaming mode. Compare the original error with the new result. This retry leaves the settings and original history unchanged. Success on a different protocol does not establish support for the original one.

With **Codex CLI** and **OpenAI** (Responses API), **Claude Code** and **Anthropic**, or **Gemini CLI** and **Google/Gemini**, text generation offers an optional local clock tool (`verify_tool`) even when enhanced simulation is off. Structured output also offers the clock when the original JSON schema can be preserved. For models such as `gemini-2.5-flash-lite`, the test keeps native structured output and omits the clock. Tests that already use a dedicated tool keep it. For example, some Claude models use the `json` tool for structured output. The text must still include **OK**, and structured output must match the requested JSON schema. Calling the clock alone cannot pass either test. The separate tool calling test checks for the requested tool call in a single round.

On Safari, CLI simulation needs to override the `User-Agent` header. If the extension reports missing network rule permission, it has not sent that model request. In the extension, open **Settings → Permissions**, allow **Network request rules**, and retry the same test.

> - An individual test runs the selected probe; routine tests for a text model run multiple model probes. Results do not prove long-term availability or permanent failure.
> - CLI compatibility testing **does not launch a real external CLI**. It performs a protocol-level simulation only.

### 6. Advanced Verification: Drawing Test and Prompts

Ordinary verification history retains status, summary and latency, without raw input/output after reopening. Drawing tests for saved accounts/profiles retain a per-model run summary (artifact outcome, time, latency and counts) under the existing history cleanup rules. SVGs, Agent files and detailed tool activity remain session-only; reopening explicitly reports that only a summary was restored. Web tests without a saved credential remain session-only.

Verification parameters stay in the body in a compact grid. Test scope guidance and existing verification summaries appear in the dialog header without a separate colored notice. Each test separates **`Edit prompt`** from **`Execution result`**, which opens automatically when a run completes. Text responses are shown directly; input parameters and raw output can be expanded. The editor shows the current prompt, and switching to results preserves unsaved edits. Tests apply to the current API, model and request settings and do not guarantee full compatibility.

The **`Test API`**, **`CLI compatibility test`** and web API check dialogs show a visible **`Drawing test`** card. It runs only when you press its run button, never with **`Run routine tests`** or bulk testing, because each action spends real model calls.

**`Drawing test`** asks the model to draw a pelican riding a bicycle as SVG, so you can compare style and structure and judge the result yourself. The dialog extracts the SVG, counts shapes, and sanitizes the SVG with DOMPurify before showing the preview. If sanitization removes unsafe content such as scripts, the dialog displays a notice with the preview. DOMPurify can preserve external image references (`<image href>`) and CSS `url()` references. The preview displays the SVG in an `<img>`, so the browser does not load those external resources.

Single-reply and Agent modes share the default user prompt `Generate an SVG of a pelican riding a bicycle`, as well as any custom prompt. Agent mode supplies workspace capabilities and the task's file delivery contract through separate system instructions, without adding drawing requirements to the user prompt.

The default is a single reply. Enable **`Agent test mode`** to let the model list, read, write and edit virtual files and execute JavaScript, including top-level `await` and Promises, to check and revise its work. There is no fixed turn or tool-call limit: the model finishes the run, or you stop it. Multiple calls may use more tokens. The artifact is read from `pelican.svg`; the dialog shows turns, tool activity, workspace files and elapsed time. A missing artifact does not fall back to the final reply.

This is a basic test environment. Files are shared only within one run, with no access to real files, browser, network or Node APIs. Absolute virtual paths, relative paths and Unicode file names work; file count and code length have no fixed caps. JS defaults to 5 seconds and 128 MiB, adjustable through `timeout_ms` (up to 60 seconds) and `memory_mb` (up to 1024 MiB). A 64 MiB workspace budget protects browser memory. Logs and return values over their respective 64 Ki character budgets are truncated and marked, without failing the task or discarding files. Each JS execution has fresh globals; file changes commit only on success. There is no terminal, npm or full CLI environment, and drawing quality remains a manual judgement.

**`Edit prompt`** inside each test card lets you edit the text that test sends (text generation, structured output, tool calling, web search, embedding, image generation, video task). Expand the editor to see the default and reset that prompt:

- Prompts save automatically after editing pauses and apply to **every** verification entry point: account verification, API credential verification, web API check and bulk testing. Drawing tests use the current draft; other tests use saved prompts. Failed saves keep the draft and display an error.
- An empty value means "use the built-in default". Reset removes the key rather than storing an empty string, so future default changes still reach you.

> Prompts are stored in preferences and excluded from telemetry. Exporting or syncing preferences may include these prompts.

### 7. Bulk Test

Click **Batch test** in the separate action bar to run eligible entries in the list. After entering selection mode, the action-bar test button runs the checked entries, including selections hidden by filters, and is disabled when none are checked. The action bar shows the selected count. A running batch can be minimized and reopened from **View batch** on the action bar. Search inside the dialog changes only visible rows, not the run selection. On desktop, test settings are at the top, with search and status filters grouped below. Narrow screens switch between **Models & results** and **Settings** and stack the search and status filters. The settings tab flags an invalid concurrency value.

**`Test mode`** defaults to **`Streaming`**; you can also choose **`Non-streaming`**. All selected generation tests in that run use the same mode, which is shown with each result.

1. Select a **`Test Item`**, either automatically by endpoint type or explicitly, such as text generation, tool calling, or structured output.
2. Check individual models in the results list, or use **Select all models** or **Clear selection** at the top of the list. On narrow screens, open the **Models & results** tab first.
3. Click **Start batch test**. Enter the concurrency for each probe origin from 1 to 16, default 2, or choose the 1, 2 and 4 shortcuts. Origins are scheduled separately; above 6, browser same-origin connection limits may apply and you can still start. A 429 retry temporarily uses 1 and preserves your setting. Click **Stop test** at any time to keep partial results.
4. The footer shows how many models can be tested, how far the test has progressed, or the result. If you stop the test, it shows how many models are unfinished. Open **Test details** for estimated requests, API type, per-site concurrency and failure reasons. You can also filter and retry failed models from the results list.

> Inapplicable test items are skipped automatically. Results reflect that probe only and are for reference.

### 8. Keys for a Model

Click the key button on a model card to open **`Keys for Model`**:

- Select a compatible key. Only keys whose group or capabilities match are listed.
- If the site supports key creation, use **`Quick Create`** or **`Custom Create`**. A key made with Quick Create may also allow access to other models. If you need to restrict access and the site supports model restrictions, use Custom Create to set and review the list of allowed models.

On New API, PM-API and Sub2API, candidate groups show which groups support the model. Your account may have access to only some of them. When the model row provides group information, Quick Create checks the groups available to your account. If the preselected group does not match, check the price and select a group before saving. If none match, check your site permissions or choose another model.

- If New API cannot load your groups, no key is created. Try again later.
- PM-API uses the group you select. When following your account group, creation stops if the group has changed before submission. Use Custom Create to choose a group. If the editor is already open, you can select a group without losing your draft.
- Sub2API matches groups by ID. Check the ID when names repeat.

For **APIONE**, Quick Create uses the site default group if it matches the model. Otherwise the editor opens. Check the price before choosing a suggested group, then save and associate the full key. You can keep a different group, but the key will be unavailable on this model row.

Even when the group matches, model restrictions can exclude the current model. Check the warning before saving and add the model to the allowlist if needed.

For an existing key, check its group and model restrictions in Key Management. Changing the group may affect costs for other apps using that key. Once you have linked the full key, reopen the model row to copy the key or run a check. If you only have the masked value, recover the full key or create and save a new one.

> This changes a key or Token. It does not edit the model catalog itself.

### 9. Refresh Data

Click **`Refresh Data`** to request the current source again and invalidate related local caches. Refresh behavior differs by source; refreshed data is determined by the source response.

### 10. Favorite models

Select the star on a model card, then open **Favorite models** next to **Catalog**. You can also select **Add model manually** (**Add** on narrow screens once you have a favorite) in your favorites to paste one or more model IDs or choose from the loaded list. Switching sources leaves your favorites unchanged. Select **Catalog** to return to your search.

- Even offline or before you load a catalog, you can browse favorites, copy model IDs, rename favorites and remove them. This browser saves quotes and the latest test summary locally. If you have no snapshot yet, you can still see the name and ID.
- When online with an available account, you can **Refresh prices** directly from Favorites. To browse the full catalog, use **Catalog source** to load all accounts or choose an account or API credential. Your favorites filter stays in place. Price refresh and testing are hidden offline.
- If some accounts fail to load, you can still use the other catalogs. When prompted, sign in to the site or edit and save the account, then return to your favorites and retry. If you loaded a catalog with a key, you can retry the model plaza and a failed key separately.
- Select a favorite and use the pencil next to its name to edit the display name. The copy icon beside the ID always copies the original request ID. When the name and ID match, both icons appear together beside the title.
- **Latest test** at the top shows the most recent test summary and when the test ran. The update status appears to the right of **Offers**, along with the snapshot time if you have saved quotes.
- Open the **…** menu and select **Remove from favorites**. Select **Undo** to restore a favorite you removed by mistake. The menu also offers **Compare across accounts** when you’re online and have an account available.
- Select **Refresh prices** and confirm to check the selected model across available account sources. Some sites return their full catalog. Only the selected favorite’s quotes are updated, and the catalog you were browsing stays unchanged.
- Only fresh quotes with the same currency and billing unit count toward the lowest price. Multiple groups from one source count once.
- **+50%** next to an offer means it costs 50% more than the current minimum. Tied offers are all marked **Lowest**. Percentages are hidden when offline, when the minimum is zero, or when an offer is excluded from comparison. A positive difference that rounds to zero at one decimal place appears as `<+0.1%`.
- Older quotes are labelled **Refresh failed** or **Skipped this refresh** (for example, for a disabled account). If all sources fail, **Last saved minimum** shows the previous minimum when available. Older snapshots may show **Not updated** until you refresh again.
- The model plaza and individual keys have separate quote histories. When only the plaza is queried, older key quotes show **Skipped this refresh**. If several key requests fail, each retained quote for those keys shows **Refresh failed**.
- Before you select a catalog, the extension looks for matching accounts and keys in recent or saved quotes. If there are no quotes, select **Get prices**. Check the account, group, key and quote time before starting. For a shared reference price, choose the account and key in the dialog. If the original key is unavailable, refresh prices or select an available source.
- **Test model** opens the batch test dialog. An account can list several request IDs for one model. Even when you see a single offer, the dialog may select multiple IDs by default. If you selected an API profile, tests use that profile only. Deselect any entries you don't need before starting. Refreshing prices and opening the dialog do not run tests. Starting the batch may incur charges for each request. Saving a test summary leaves the price timestamp unchanged.

## List Controls

| Setting | Description |
|------|------|
| **Data Source** | All Accounts / Specific Account / API Credential |
| **Search** | Fuzzy search by model ID, display name, or description |
| **Vendor Tabs** | View models by vendor |
| **Billing Method** | All / Token-based / Per-call |
| **Model Capabilities** | Image, audio, video, PDF, reasoning, tool calling, and more, when supplied by the source |
| **Group Filter** | Filter by account group |
| **Test Result** | Success / Failed / Untested |
| **Sort Order** | Default, price ascending or descending, test latency, lowest price for same model first |
| **Comparison Conditions** | Use case or input, output, cache-read, and cache-write proportions |
| **Display Content** | Actual recharge amount, endpoint type |

## Boundaries

- Model List **does not create, edit, delete, enable, disable, or bulk-sync remote models**.
- Model synchronization for self-hosted sites is a separate feature. See [Managed Site Model Sync](./managed-site-model-sync.md).

## FAQ

| Question | Answer |
|------|------|
| Why is a model price 0, or why can't it participate in comparison? | A model may genuinely be free when the site explicitly reports a zero price. Incomplete price data is marked not comparable and is not treated as free. |
| How is cross-site price comparison calculated? | It is a local calculation over currently loaded data with valid, comparable prices. Use the source and precision shown on the page; actual charges follow each site's published prices. |
| Why does a quote show "Not Included in Current Comparison"? | A price required by the current conditions, such as cache-read price, is missing. Choose another scenario, adjust the proportions, or expand the quote to see available prices. |
| Why does verification show failed or unknown? | An individual test runs the selected probe; routine tests for text models run multiple probes and may incur charges on paid endpoints. Results can be affected by permissions, model restrictions, rate limits, and other conditions. Use the target tool's actual behavior as the final reference. |
| Why does my account have no price or multiplier? | The source may not provide price, multiplier, or group data. For example, API Credentials generally support model discovery and verification only. |

## Related Documentation

- [API Credential Library](./api-credential-profiles.md)
- [Key Management](./key-management.md)
- [Managed Site Model Sync](./managed-site-model-sync.md)
- [Supported Sites](./supported-sites.md)
- [Usage Analytics](./usage-analytics.md)
