# Changelog

This page records major updates for general users (feature changes / experience optimizations / bug fixes). For complete historical versions and more detailed technical changes, please visit [GitHub Releases](https://github.com/qixing-jk/all-api-hub/releases).

::: tip For New Users
- **How to confirm your current version**: Open the extension popup; the version number will be displayed in the title bar. You can also check it on the settings page.
- **How to stop this page from opening automatically**: You can control whether to "Automatically open the changelog after updates" in "Settings → General → Changelog".
- **Troubleshooting**: You can enable console logs in "Settings → General → Logs" and report reproduction steps to [Issues](https://github.com/qixing-jk/all-api-hub/issues).
:::

## 4.17.0
You can now add personal APIONE accounts and check in daily on 8 more sites. The API Credential Library can estimate when your quota will run out and alert you when your quota is low or a key is about to expire.

- **New Features:**
  - **Personal APIONE accounts**. View your balance and reference prices for models, manage API keys and test supported models. See [Supported Sites](./supported-sites.md), [Key Management](./key-management.md) and [Model List](./model-list.md).
  - **Quota forecasts and alerts for API credentials**. Check your remaining quota and estimated usage rate, and get alerts when your quota is low or a key is nearing expiry. See [API Credential Library](./api-credential-profiles.md).
  - **Daily check-ins on 8 more sites**. Check in on OmniAi, Huaqiangbei AI, NBAPI, zdxjl.com, Infistar, Stellaisle, Xmiaom and A6API. See [Automatic Check-in](./auto-checkin.md).
  - **Find similar models from their responses**. If the authenticity check reports that a model is unlisted, you can choose “Probe similar models”. This sends 3 requests, each of which may incur a charge. If a site doesn’t support the Responses API, you can also switch to the OpenAI format and retry. See [Model List](./model-list.md).
  - **Create keys in the background after adding an account**. Turn on “Automatically create keys after adding an account” (off by default) and close the popup once the new account is saved. The extension creates missing keys on supported sites. Track progress and see results in the account list. Keys created in the background that the site shows only once are saved automatically to the API Credential Library. See [Add Accounts](./add-account.md).

- **Experience Improvements:**
  - **Clearer time-based pricing previews**. Pick a date and time to see which prices apply to each model. You can also tell when the catalog includes models outside your account’s access. See [Model List](./model-list.md).
  - **Compare archived and current balance records on one chart**. When viewing wallet balances by account, the trend chart shows converted snapshots from the selected period alongside wallet balances in their original currency. See [Balance History](./balance-history.md).
  - **Search by part of a key**. Enter a full key or any consecutive characters in Key Management, an account’s key list or the API Credential Library. To match hidden characters in a key the site shows only once, first link the site entry to a saved credential. The search box shows what you type. Results keep full keys hidden until you reveal them. See [Key Management](./key-management.md) and [API Credential Library](./api-credential-profiles.md).
  - **Switch between Model List and Key Management**. Select “Keys” in the account bar to see the current account’s keys. If the account supports viewing models, select “Models” to go back. Switching pages also preserves the “All accounts” selection. See [Model List](./model-list.md) and [Key Management](./key-management.md).
  - **Resume a web API test**. Minimize the test window and return to your unsaved draft on the same page. When you switch targets, the previous results disappear. See [Web API Testing](./web-ai-api-check.md).
  - **Sign-in recovery and test retries**. Find sign-in help when editing an account. API tests keep your selected model when you change the API format or simulated CLI client, and you can retry failed checks directly. See [Add Accounts](./add-account.md), [Model List](./model-list.md) and [Web API Testing](./web-ai-api-check.md).
  - **Less copying when reporting check-in problems**. The extension fills in long check-in reports for you. See [Automatic Check-in](./auto-checkin.md).
  - **Smoother scrolling and account switching**. Model search, price comparisons and account switching reuse loaded data. Account pages scroll more smoothly, and the balance summary in the popup leaves more room for accounts. See [Model List](./model-list.md) and [Account Management](./account-management.md).

- **Bug Fixes:**
  - **More reliable sign-in and access token setup**. Fixed detection of some New API consoles, improved data retrieval after cookie refreshes and made it easier to recover from failed access token creation and complete OAuth verification. See [Add Accounts](./add-account.md) and [Troubleshooting Auto-Identification](./auto-detect.md).
  - **More reliable web API tests and model verification**. Web API tests recognize keys ending in a line break. Verification keeps your test criteria and clears stale results when you switch targets. See [Web API Testing](./web-ai-api-check.md) and [Model List](./model-list.md).
  - **Fewer retries when sites limit requests**. Model sync, site detection and check-ins that require verification now respect site rate limits more consistently. See [Automatic Check-in](./auto-checkin.md).
  - **Separate Xiaoen accounts and up-to-date check-in results**. You can save accounts for both Xiaoen consoles. After you detect a check-in method again, an earlier failure can no longer overwrite the new result. See [Account Management](./account-management.md) and [Automatic Check-in](./auto-checkin.md).
  - **More reliable check-in detection**. When a Sub2API site reports that one check-in method is unsupported, the extension continues looking for a working method. See [Automatic Check-in](./auto-checkin.md).

## 4.16.0
Model List now lets you preview prices by time of day and quickly compare routes. Usage Analytics opens with your saved records and daily or weekly trends. For daily check-ins, you can choose to have the extension wait while you complete verification. This update also adds support for Weiwan, GPT-GOD, Luna AI, WorkBuddy and NofxOne accounts and brings daily check-ins to more sites.

- **New Features:**
  - **Preview model prices by time of day**: For models with time-based pricing, pick a date and time to see the price for that period without changing the sort order. For tiered pricing, the current tier is highlighted. See [Model List](./model-list.md).
  - **Daily and weekly trends and response times in Usage Analytics**: Track costs, tokens and requests by day or week, and see your active days, busiest hour and average price. Alongside total duration, supported sites also show the time to the first token or first response. See [Usage Analytics](./usage-analytics.md).
  - **Weiwan accounts and daily check-in**: View remaining points and model prices, manage keys and automatically claim daily check-in rewards. This also works with Mujian and Manliao. See [Supported Sites](./supported-sites.md) and [Automatic Check-in](./auto-checkin.md).
  - **GPT-GOD accounts and daily check-in**: View points, manage keys, compare route prices, redeem credits and check in automatically each day. You can also set up a backup key to keep refreshing your balance if your sign-in expires. See [Supported Sites](./supported-sites.md) and [Automatic Check-in](./auto-checkin.md).
  - **Luna AI accounts and daily check-in**: View model plaza prices and check in daily. On browsers such as Chrome and Edge, the extension can detect your website sign-in when you add the account. On Firefox and Safari, you can add it with an access token. See [Supported Sites](./supported-sites.md) and [Automatic Check-in](./auto-checkin.md).
  - **Personal WorkBuddy accounts and daily check-in**: See your total points, check which points expire soon and check in daily. See [Supported Sites](./supported-sites.md) and [Automatic Check-in](./auto-checkin.md).
  - **NofxOne accounts**: View available points and view or copy existing keys. You can't edit keys in the extension yet. Visit the official site to manage keys or check in. See [Supported Sites](./supported-sites.md).
  - **Daily check-ins on 9 more sites**: Check in on GuGuGa API, Xishu API, YBO, JarvisAI, Hanhegufei, OpenMinds and Wuxiankeneng, or use web assistance for Kakou AI and Suixiang. Check-ins also work on some New API sites that require human verification. Each Wuxiankeneng account gets just one chance at a 7-day streak. Missing a day ends it. On Kakou AI, claiming a reward on the web uses your one claim for the day. See [Automatic Check-in](./auto-checkin.md).
  - **Batch export to Kilo Code from Key Management**: Select multiple keys to preview and import them into a self-hosted AI gateway in one go, or export them as a single Kilo Code configuration file. Keep the file safe because it contains keys in plain text. When you switch destination gateways, the extension remembers your choice as the new default. See [Key Management](./key-management.md) and [API Credential Profiles](./api-credential-profiles.md).

- **Experience Improvements:**
  - **Easier search and route comparison in Model List**: Switch data sources at the top of the page and compare routes by price within one account without losing your filters. Search for groups or routes on a model card, where the lowest price and any missing rates are highlighted. When comparing accounts, you can retry just the account that failed to load. See [Model List](./model-list.md).
  - **Saved usage records appear first**: Usage Analytics shows local records immediately, then updates accounts that haven't synced recently unless you select “Manual only”. Sync by account or tag and use “Sync health” to check progress or retry. For new users, the extension keeps 30 days of history by default. Existing settings stay the same. Older versions of the extension can't read upgraded history or files exported after the upgrade. See [Usage Analytics](./usage-analytics.md).
  - **Simpler check-in verification and shared reminders**: “Continue check-in when manual verification is needed” is off by default and can be set per account. When enabled, the extension opens the verification page or keeps it open until you finish. Automatic verification is unaffected. Check-in and sign-in verification share the same reminder options, either on the page or via browser notifications. See [Automatic Check-in](./auto-checkin.md).
  - **Resume interrupted batch key checks**: After a cancellation or interruption, choose “Resume unfinished and failed” to pick up where you left off. If you're unsure whether a key was created or renamed, refresh the key list first to avoid creating duplicates. See [Key Management](./key-management.md).
  - **Batch actions stay at the bottom**: On pages for accounts, keys, API credentials and self-hosted channels, the action bar stays at the bottom without covering content on narrow screens. Selections persist when you change filters, so check the count before applying an action. See [Account Management](./account-management.md) and [Key Management](./key-management.md).
  - **Easier ways to find and fix unrecognized sites**: Filter the account list by “Unrecognized”. From the overview or the list, retry detection or select the site type manually. The extension can now recognize some New API sites with customized page titles. See [Account Management](./account-management.md).
  - **Clearer model authenticity checks**: Results distinguish between empty responses, rejected requests and truncated output. A notice explains that only supported models trigger a test request, which may incur charges. See [Model List](./model-list.md).

- **Bug Fixes:**
  - **Fewer repeated sign-ins and a fix for saved Sub2API sign-in settings**: When refreshing an EMRank, VoAPI v2 or NofxOne account, the extension can restore an expired sign-in automatically. To prevent mix-ups, it first checks that you're signed in to the same account in your browser. Sub2API accounts now retain the “Browser session” option when saved. See [Troubleshooting Guide for Auto-Identification](./auto-detect.md).
  - **Key access after site verification**: If a site's security check blocks viewing a key or validating a New API access token, the extension can recover automatically or let you retry after verification. Messages now distinguish between missing permission to view a key and a failed copy. See [Key Management](./key-management.md) and [Troubleshooting Guide for Auto-Identification](./auto-detect.md).
  - **Pie charts for negative values in Balance History**: You can switch to a pie chart even when a balance or net change is negative. The chart uses the magnitude of each value to size the slices and keeps the signs on the labels. See [Balance History](./balance-history.md).
  - **Group switching and prices in Model List**: The current quote stays in view when you switch groups. Incomplete time-based prices no longer appear as the lowest price. Site action menus no longer close unexpectedly when clicked, and you can drag the time slider reliably on touchscreens. See [Model List](./model-list.md).
  - **Web API Testing window layout**: Pages with large text no longer distort the layout or font size of the test window. See [Web API Testing](./web-ai-api-check.md).

## 4.15.0
This update makes model price comparison, Balance History and daily check-ins easier to use. Model List now compares prices by currency and by group or route; Balance History summarizes each currency separately and can refresh missing accounts. It also adds BananaRouter and Qulink accounts, Qingxiang AI daily check-in, and improves the local data bridge, password generation and page styling.

- **New Features:**
  - **Clearer Balance History**: Summarize balances, income and spending separately for USD and CNY, click any amount to check the breakdown by account, and automatically exclude accounts that may share a wallet to avoid double counting. You can refresh only accounts that have not updated or are missing records. Chart controls are easier to scan; when a pie chart cannot be shown the page explains why and switches to a bar chart, and when all accounts are removed or disabled it explains that recording is paused. See [Balance History](./balance-history.md).
  - **More accurate model price comparison**: Choose to compare and sort by original price, USD or CNY. Only prices with the same billing basis are compared, so incomplete prices do not affect the result. See [Model List](./model-list.md).
  - **Compare prices on model cards**: Compare prices across groups or routes directly on a model card and switch there. Before copying, testing or exporting a key, the extension checks that the selected key supports the current model. See [Model List](./model-list.md).
  - **Browse the Sub2API model plaza**: After selecting a Sub2API account, browse the models and group prices shown in its model plaza. If the plaza cannot load, use an existing key to see the models it can access; failures keep the previous result. See [Model List](./model-list.md).
  - **BananaRouter account support**: Add a signed-in BananaRouter account to view its CNY balance and today's usage, manage API keys and compare route prices in Model List. See [Supported Sites](./supported-sites.md) and [Account Management](./account-management.md).
  - **Qulink accounts and daily check-in**: View points and paid balances, compare merchant prices, manage points keys and claim daily check-in rewards. See [Automatic Check-in](./auto-checkin.md) and [Supported Sites](./supported-sites.md).
  - **Qingxiang AI daily check-in**: Sub2API sites now support Qingxiang AI check-in, detected automatically or chosen manually. It checks today's status before claiming, submits only one claim and never treats a duplicate response as a new reward. See [Automatic Check-in](./auto-checkin.md).
  - **Easier local data bridge setup**: Settings now show the setup steps and recovery guidance. You can grant local tools access to only the accounts you choose, and generate strong passwords in place (a 32-character random string by default, or a grouped format that is easier to type on a phone). WebDAV and GitHub Secret Gist backup encryption support the same password generation and replacement confirmation. See [Developer data bridge](./dev-bridge.md) and [Cloud Backup and Automatic Sync](./webdav-sync.md).

- **Experience Improvements:**
  - **More consistent page styling**: Options pages now share the new title style, with clearer action buttons next to titles and clearer subtitles. Empty-state icons and buttons on Account Management, API Credentials and Bookmarks pages are less distracting.
  - **More compact actions in Model List**: Site buttons for selected accounts now use icons, taking less horizontal space. See [Model List](./model-list.md).

- **Bug Fixes:**
  - **Fewer repeated sign-ins**: Model List can restore saved sign-in state when reading account data; if a usage log sync fails, it no longer imports incomplete data or skips later records. See [Troubleshooting Guide for Auto-Identification](./auto-detect.md) and [Model List](./model-list.md).
  - **New API daily check-ins with account login configured**: When a request is intercepted or returns an unexpected response, the extension checks today's reward first and retries only if it is still unclaimed, avoiding duplicate claims or false failures. See [Automatic Check-in](./auto-checkin.md).
  - **Fixed missing or miscomputed Sub2API time-based cache prices**: Price comparison no longer drops or miscalculates the 12-hour cache write price. See [Model List](./model-list.md).
  - **Model authenticity checks on Chrome 114**: Fixed model authenticity checks not completing on Chrome 114. See [Model List](./model-list.md).

## 4.14.0
The new model authenticity check helps you assess whether the model you're using matches the one your provider advertises. With batch export in API Credential Profiles, you can import credentials from multiple sites into a self-hosted AI gateway at once or generate a single Kilo Code configuration file.

- **New Features:**
  - **Model authenticity check**: Compare responses with the expected behavior of the selected model and see why a test failed. The check runs only when you start it, may incur charges, and cannot prove model identity. See [Model List](./model-list.md).
  - **Batch export for API credentials**: Import credentials from multiple sites into a self-hosted AI gateway in one go or combine them into a single Kilo Code configuration file. See [API Credential Profiles](./api-credential-profiles.md).
  - **Export filtered recent logs**: Under **Settings → General → Logging**, filter logs by time or keyword and download matching entries to help troubleshoot and report problems.

- **Experience Improvements:**
  - **Expandable financial details**: Click an account balance to see today's income and spending and the remaining allowance for each plan. If the latest allowance is unavailable, the details explain why and flag older values. See [Account Management](./account-management.md).
  - **Search and filter the Key List**: Open an account's Key List and search or filter by status and group to find and copy a key. See [Key Management](./key-management.md).
  - **Search site types by name**: When adding or editing an account, you can search for a site type by name. If your selection differs from the detected type, you can restore it with one click. See [Add Account](./add-account.md).
  - **Account migration summary**: After a site update, select **Re-detect** to review the account, sign-in method, and settings that will carry over before migrating. See [Auto-Detection Troubleshooting](./auto-detect.md).
  - **API format selection for CC Switch**: The export dialog lists supported formats for the target app and explains which connect directly and which require extra setup. See [Quick Export Site Configuration](./quick-export.md).

- **Bug Fixes:**
  - **Restored daily check-ins on the main AnyRouter site**: If your site type still says AnyRouter, sign in to the same account in your browser. Select **Re-detect** in **Edit Account** and follow the migration prompts. See [FAQ](./faq.md).
  - **Fixed issues with AnyRouter migration**: The migration announcement now opens Account Management directly. If the site returns too little information to verify your identity, you can review the details and choose **Migrate anyway**.
  - **Restored account detection and daily check-ins for Genius Programmer Relay**: Sign-in no longer gets stuck at the region confirmation prompt. See [Automatic Check-in](./auto-checkin.md).
  - **Fewer false matches in web API tests**: The extension now skips filenames when looking for API addresses in page text. See [Web API Testing](./web-ai-api-check.md).

## 4.13.0
This release brings major enhancements to the model catalog and price comparison: rates reflect actual site billing more accurately, a new "Free models only" filter makes finding free resources effortless, and browsing large catalogs is significantly smoother. The popup now features a quick site usage summary, Key Management supports full local key search, and API testing allows browsing discovered candidate models as well as automated AI question-and-answer evaluation. Account support expands to Refable AI, MidCode, and Router Park alongside 6 new daily check-in sites, with stability improvements for sign-in, check-in, and account recovery across AnyRouter, Firefox, Sub2API, and more.

- **New Features:**
  - **"Free models only" filter in Model List**: Added a one-click toggle beside billing methods to show only models priced at zero for the current account and group, making it easy to quickly spot available free options. See [Model List](./model-list.md).
  - **Automated AI grading for custom Q&A tests**: When testing conversational models, you can now designate a model to evaluate generated answers against reference answers, with clear disclosure on whether ratings come from AI judgment or local rule fallbacks. See [Model List](./model-list.md) and [API Credential Profiles](./api-credential-profiles.md).
  - **Compact site usage summary in the popup**: View today's top consuming sites and anomalous states right next to financial summaries in the popup, getting an instant overview of usage distribution without opening settings. See [Usage Analytics](./usage-analytics.md).
  - **Full local key search in Key Management**: Instantly match by key name, complete secret key, or card-visible prefixes and suffixes using loaded local data, searching faster without triggering repeated network requests. See [Key Management](./key-management.md).
  - **`Refable AI` account support**: View balances, usage breakdowns, model pricing, and site announcements, and manage API keys directly within the extension. See [Add Account](./add-account.md), [Key Management](./key-management.md), and [Supported Sites](./supported-sites.md).
  - **`MidCode` account support**: Check CNY balances and daily usage, manage API keys, and use recharge redemption codes alongside site announcements. See [Add Account](./add-account.md), [Key Management](./key-management.md), and [Supported Sites](./supported-sites.md).
  - **`Router Park` account support**: Check balances and usage, manage API keys, browse model offerings, and run daily check-ins. See [Add Account](./add-account.md) and [Supported Sites](./supported-sites.md).
  - **6 new daily check-in sites**: Added daily check-in support for Loxo, VC, and 4 other sites, automatically claiming daily rewards and integrating with scheduled check-in runs. See [Automatic Check-in](./auto-checkin.md).

- **Experience Improvements:**
  - **Direct browsing and selection from "Model List" test results**: After probing models from endpoints, results are structured into a searchable, filterable catalog where you can inspect details and set chosen models as subsequent test targets directly. See [Model List](./model-list.md) and [API Credential Profiles](./api-credential-profiles.md).
  - **More accurate pricing and multi-route comparison**: Displays independent offers across routes and groups, preserves native currencies and units for per-call billing, avoids showing missing prices as free, and refines billing presentation for RightCode, RelayFor, and other sites. See [Model List](./model-list.md).
  - **Smoother browsing for massive model catalogs**: Optimized rendering performance across thousands of models and multiple accounts, making group filtering and expanding offers responsive. See [Model List](./model-list.md).
  - **Unified date pickers and key editing layouts**: Aligned date picker interactions across balance history and usage analytics, and standardized section layouts in key editors for a more consistent workflow. See [Balance History](./balance-history.md), [Usage Analytics](./usage-analytics.md), and [Key Management](./key-management.md).
  - **Unread announcement badges**: Clearly surfaces unread product updates across settings header bars and popups to keep you informed of site incidents and critical news. See [Site Announcements](./site-announcements.md).

- **Bug Fixes:**
  - **Fixed AnyRouter check-in and account recovery**: Adapted to redesigned AnyRouter check-in flows for reliable automated runs, allowing existing accounts to migrate smoothly after secure identity verification. See [Automatic Check-in](./auto-checkin.md) and [Auto-Detection Troubleshooting Guide](./auto-detect.md).
  - **Fixed Firefox web check-in and third-party login**: Resolved intermittent sign-in interruptions during web check-ins and Linux DO / GitHub authorizations in Firefox, maintaining a consistent cross-browser experience. See [Automatic Check-in](./auto-checkin.md) and [Auto-Detection Troubleshooting Guide](./auto-detect.md).
  - **Isolated third-party auto-login credentials**: Prevented third-party auto-login enabled on AgentRouter from interfering with other sites, keeping credentials strictly scoped per deployment. See [Add Account](./add-account.md).
  - **Automatic session renewal for expired Sub2API accounts**: Optimized token expiration detection and automatic renewal to prevent sudden session invalidation when refreshing balances or managing keys. See [Add Account](./add-account.md) and [FAQ](./faq.md).
  - **Clearer error handling in Key Management**: Reports accurate root-cause messages on failures and avoids misleading empty key lists when permission checks fail. See [Key Management](./key-management.md).
  - **Accurate status for disabled check-in sites**: Sites with disabled check-in are clearly marked as "Site disabled" to avoid confusion with pending claims. See [Automatic Check-in](./auto-checkin.md).
  - **Restored image previews in drawing tests**: Ensures drawing test previews render properly across all test entry points with sanitized content safety handling. See [Model List](./model-list.md) and [Web AI API Check](./web-ai-api-check.md).
  - **Aligned notice layouts across viewports**: Fixed alignment issues between icons, text, and long button labels across desktop and narrow screens.
  - **Discrete feedback for sequential key operations**: Ensures distinct, non-overlapping status feedback when toggling or removing multiple keys in succession. See [Key Management](./key-management.md).

## 4.12.0
This release overhauls multi-currency and original-unit display with a global Original / USD / CNY display preference—preserving native currencies and breakdowns across balances, usage analytics, key budgets, and model pricing; adds in-extension management token creation for New API sites; introduces support for TeamoRouter, compatible Shell API sites, PM-Plan, and 6 new daily check-ins (with check-in page discovery); adds compatibility for Sub2API sites requiring signed panel requests and streamlines Sub2API session setup; brings full Russian language support; and refines tab site pickers, timestamp presentation, verification reminders, and background startup speed.

- **New Features:**
  - **Native currency & breakdown overhaul with global display preference**: Site balances often mix deposits, bonus credits, credit limits, plan allowances, or independent currencies, which previously lost accuracy when converted into a single number. Popup, side panel, and settings now share a global "Original / USD / CNY" display preference (new users default to Original units while existing users keep their current preference). Account lists, detail dialogs, balance history, usage analytics, API Credential Profiles, key budgets, model pricing, and check-in/redemption rewards all preserve native currencies, billing units, and expiry details, while legacy converted data remains clearly labeled as reference figures. Balance history also improves daily net-inflow estimates to avoid misleading conversion swings.
  - **Create New API management tokens directly inside the extension**: For New API sites that lack a working token page (such as a 404 route) or require verification before creating tokens, click "Create token in extension" after auto-detection, choose permissions and expiry, and complete verification to create and fill the token automatically. Starting from the toolbar popup carries your draft into the side panel or a full page so nothing is lost when the popup closes. See [Add Account](./add-account.md).
  - **`TeamoRouter` account support and dual Console / API Key credentials**: Added TeamoRouter account support for balances, usage, model pricing, and key management, plus a TeamoRouter balance and usage option in API Credential Profiles to track account balance and the key's local-day cost, requests, and tokens without signing in to the console. Both TeamoRouter and Novita now support keeping Console and API Key credentials side-by-side with automatic read fallback, and revoking a key actively used by the account prompts an explicit impact confirmation. See [Add Account](./add-account.md), [Key Management](./key-management.md), [API Credential Profiles](./api-credential-profiles.md), and [Supported Sites](./supported-sites.md).
  - **Compatible `Shell API` site support**: Added automatic detection and account support for generic Shell API deployments (supporting both System Token and Cookie authentication), syncing balances, model pricing, keys, and code redemption, while APIYI and LaoZhang retain their dedicated identities and behavior. See [Supported Sites](./supported-sites.md).
  - **`PM-Plan` account support**: Added automatic detection and account support for PM-Plan deployments to view rolling plan allowances, model pricing, keys, and claim reset cards. See [Add Account](./add-account.md) and [Supported Sites](./supported-sites.md).
  - **6 new daily check-in sites and smart check-in page discovery**: Added daily check-ins for Flowbee (automatically ticks recognizable ALTCHA widgets and records daily reward points separately from balance), Linxi (discovered by protocol across compatible Sub2API sites), ApiKey Casa, BizDecipher (claims only the free daily gift without triggering paid draws), FreeGG (daily free allowance), and Xingchi API. Also added a "Check-in page path" setting (with preset paths for known custom sites and manual override), allowing New API accounts to click "Find check-in page" to safely scan for valid pages (without triggering a check-in) and adopt one after review. See [Automatic Check-in](./auto-checkin.md).
  - **Compatibility with Sub2API sites requiring signed requests**: Added support for custom Sub2API deployments that require signed panel requests and verification, resolving 401 errors that previously blocked balance refreshes and key management even with valid tokens. See [FAQ](./faq.md).
  - **Russian (Русский) language support**: Added full Russian localization with automatic browser language detection, covering the popup, side panel, settings, date formatting, announcements, sponsor cards, and the uninstall survey.

- **Experience Improvements:**
  - **Faster open-tab site pickers with real website icons**: Open-tab pickers in Add Account, Bookmark Management, Web AI API Check, and the Redemption Assist whitelist now show each site's real Favicon. Bookmarks can fill the full page URL and suggest the tab title automatically, and the Redemption Assist whitelist lets you toggle open tabs to add or remove origin rules without writing regex manually. See [Bookmark Management](./bookmark-management.md) and [Redemption Assist](./redemption-assist.md).
  - **Unified timestamps that balance readability and precision**: Events within 7 days and refresh freshness show live-updating relative times (such as "10 minutes ago"), older events show a compact date, and deadlines like quota resets and key expiry keep exact dates and times; hover, focus with the keyboard, or click to view the exact timestamp.
  - **Clearer Sub2API session setup**: Split Sub2API session mode into "Browser session" (keeps saved accounts separate even when you switch accounts on the website) and "Independent session" (supports multiple accounts with background renewal—just click "Get session" directly in the form instead of manually extracting Refresh Tokens from an incognito window). See [Add Account](./add-account.md) and [FAQ](./faq.md).
  - **Verification reminders that don't jump the gun**: During web check-in or login verification, the extension now monitors challenge progress—waiting quietly while automatic checks complete and prompting only when manual interaction is needed, with more generous windows to open the reminder and finish verification. See [Automatic Check-in](./auto-checkin.md).
  - **Clearer Redemption Assist account selection**: Mismatched or disabled accounts are automatically hidden, while compatible sites without automatic redemption clearly state the reason and offer "Go to site" and "Request support" shortcuts. See [Redemption Assist](./redemption-assist.md).
  - **Faster, lighter background startup**: Trimmed startup modules and deferred verification initialization until needed, noticeably speeding up Firefox background startup and reducing everyday overhead.

- **Bug Fixes:**
  - **Fixed Sub2API check-in first-request session renewal**: All Sub2API check-in methods now renew an expired session once on the first request before retrying, and use each method's reset day to separate yesterday's result from today's availability.
  - **Fixed account migration resilience and WebDAV auth isolation**: Readable accounts are no longer lost if a storage migration write fails and recover on later saves; WebDAV requests no longer send browser cookies, preventing browser auth prompts or timeouts.
  - **Fixed account action submenus clipping in narrow views**: Account action submenus now stay inside the visible viewport in compact popups and narrow side panels instead of getting clipped off-screen.

## 4.11.0
This release brings real-time streaming responses and thinking process display to `API Test`, letting you test and tweak prompts side-by-side in a more spacious layout; adds daily check-in for Xingya API along with webpage check-in fallback for New API sites; automatically selects the best check-in method and prevents duplicate claims around midnight; fixes New API two-factor authentication checks and Firefox verification notifications; and trims extension size for a lighter, smoother experience.

- **New Features:**
  - **Real-time streaming and thinking process display in `API Test`**: Testing models now streams responses word-by-word like a live chat, letting you see the model's thinking process and generation time in real time; the more spacious layout lets you tweak prompts and switch models right beside the conversation for faster testing. See [Model List](./model-list.md) and [API Credential Profiles](./api-credential-profiles.md).
  - **`Xingya API` daily check-in**: Added daily automatic check-in support for Xingya API, claiming rewards automatically once account login is configured. See [Automatic Check-in](./auto-checkin.md).
  - **New API webpage check-in fallback**: When standard API check-in is blocked by security verifications on New API sites, the extension can automatically open the webpage to complete check-in, verifying the active user session to avoid claiming on the wrong account. See [Automatic Check-in](./auto-checkin.md).

- **Experience Improvements:**
  - **Smart check-in method recommendations**: When a site supports multiple check-in methods, the extension automatically identifies and recommends the best option so you don't have to guess; method names and descriptions are also clearer and easier to understand. See [Automatic Check-in](./auto-checkin.md).
  - **Easier check-in troubleshooting**: When reporting a check-in problem, the form automatically packages diagnostic information for one-click submission; if reading check-in history fails, you can retry instantly without losing your drafted message. See [Automatic Check-in](./auto-checkin.md).
  - **Lighter extension and more reliable popups**: Streamlined startup resources and compressed built-in images for faster everyday operation; popups that load dynamic features (like exporting configurations) can now be canceled at any time during slow network loading without freezing the interface.

- **Bug Fixes:**
  - **Fixed New API two-factor authentication checks**: Fixed an issue where New API accounts with two-factor authentication (authenticator codes) failed session checks with "The action details are invalid", now verifying login status smoothly.
  - **Accurate midnight check-in and duplicate prevention**: Improved check-in detection around midnight and month-ends to prevent duplicate check-in attempts caused by time differences; successfully recorded check-ins automatically clear previous error messages. See [Automatic Check-in](./auto-checkin.md).
  - **Fixed Firefox verification notifications**: Fixed an issue in Firefox where granting notification permissions did not properly activate verification reminder alerts. See [Automatic Check-in](./auto-checkin.md).
  - **Reliable update log reminders**: If newly published release notes couldn't be loaded right after an automatic extension update due to network delays, the unread reminder is preserved and will pop up the next time you visit settings so you don't miss new features.
  - **Smoother dropdowns and mobile editing**: Pressing Esc inside dropdown menus now reliably closes the menu without getting blocked by hovering tooltips; resizing the window on narrow or mobile screens no longer drops what you've typed in the test input. See [Model List](./model-list.md).

## 4.10.1

::: info Firefox release fix
Fixed oversized script files in the Firefox extension package that prevented it from passing the add-on store's validation. This is a compatibility fix; see the [4.10.0 changelog](#v4-10-0) for the main features and improvements.
:::

<a id="v4-10-0"></a>

## 4.10.0
This release brings deep evaluation tools including Needle in a Haystack, real context limit testing, and custom Q&A quizzes, alongside an all-in-one redesigned `API Test` window with CLI tool simulation; introduces automatic login recovery and token renewal for AnyRouter and Sub2API with on-the-spot Cookie validation; expands CC Switch export to Claude Desktop, Antigravity (AGY), Pi, MiniMax Code, and more desktop clients; refines balance history filters and trend charts while improving large catalog performance and dialog animations; and fixes website verification challenge detection, Kimi Open Platform balance units, and Magpie HTTP 403 errors.

- **New Features:**
  - **Needle in a Haystack, real context limits, and custom Q&A testing**: Added dedicated test tools to help you evaluate a model's true capabilities: run "Needle in a Haystack" to see how well a model finds hidden info across different depths of long text, shown in an intuitive color-coded matrix; test real context limits by gradually increasing text length to find the model's true ceiling, with support for pausing and resuming at any time; and run custom Q&A tests with your own questions and reference answers checked locally without sending answers to the model. See [Model List](./model-list.md).
  - **All-in-one `API Test` window and smoother testing**: Replaces the separate "Verify API" and "CLI compatibility test" popups with a unified "API Test" window. You can now run basic checks, test streaming responses, and simulate CLI tools like Claude Code or Codex all from a single place, switching formats and individual checks without hopping between dialogs. See [Model List](./model-list.md) and [API Credential Profiles](./api-credential-profiles.md).
  - **AnyRouter automatic login recovery**: Configure GitHub, Linux DO, or password login recovery in account settings; when refreshing balances, copying keys, or running check-ins encounters session expiration, the notification offers a direct recovery route and automatically renews cookies when needed. See [Auto-Detection Troubleshooting](./auto-detect.md) and [Automatic Check-in](./auto-checkin.md).
  - **Sub2API login recovery and automatic Token renewal**: Sub2API accounts can now configure login credentials and enable automatic recovery; automatically rotates and renews Refresh Tokens, and falls back to configured login credentials to restore sessions when tokens are missing or expired. See [Auto-Detection Troubleshooting](./auto-detect.md).
  - **On-the-spot Cookie verification**: When adding or editing accounts with Cookie authentication, click "Verify this Cookie" to check whether the cookie is accepted by the site and belongs to the current account with clear feedback. See [Auto-Detection Troubleshooting](./auto-detect.md).
  - **Expanded CC Switch export targets**: CC Switch deeplink export now supports Claude Desktop, Antigravity (AGY), Pi, MiniMax Code, Kimi Code, DeepSeek Harness, and OhMyPi; enforces required model fields for clients that need them, and normalizes provider identifiers for Hermes. See [Quick Export Profiles](./quick-export.md).

- **Experience Improvements:**
  - **Streamlined balance history filter sheet and trend charts**: Redesigned balance history filters into an accessible drawer with search for accounts and tags; connects missing intermediate dates in trend charts with dashed lines for clearer visual continuity. See [Balance History](./balance-history.md).
  - **Large model catalog rendering optimizations**: Significantly reduced redundant price recalculations and unnecessary re-renders when browsing accounts with large model catalogs. See [Model List](./model-list.md).
  - **Flattened credential and key cards**: Simplified visual hierarchy in API Credential Profiles and Key Management by removing nested container borders for higher density and clearer readability. See [Key Management](./key-management.md) and [API Credential Profiles](./api-credential-profiles.md).
  - **Quick dialog fade transitions**: Added smooth, lightweight fade transitions for modals, dialogs, and the account editor, isolating reopened sessions and eliminating visual glitches.

- **Bug Fixes:**
  - **Accurate website verification challenge handling**: Improved Cloudflare and Aliyun WAF challenge detection to report "verification required" accurately instead of vague format errors, and prevented duplicate submission side-effects during login and check-in recovery. See [Cloudflare Helper](./cloudflare-helper.md).
  - **Corrected Kimi Open Platform balance and usage units**: Fixed an issue where Kimi console balances and daily consumption were not properly scaled to standard currency amounts.
  - **Magpie HTTP local management 403 fix**: Resolved 403 forbidden errors when managing Magpie over plain HTTP local/LAN endpoints caused by request header restrictions.
  - **AgentRouter password check-in confirmation**: Fixed AgentRouter password check-in verification to accurately recognize WAF challenges and confirm completion results. See [Automatic Check-in](./auto-checkin.md).
  - **Restored tooltips in Shadow DOM**: Fixed tooltips in isolated Shadow DOM environments (such as the web text-selection modal) failing to render or misaligning.

## 4.9.0
This release adds account support for AI/ML API and NanoGPT with granular key limits and privacy routing; adds daily check-in support for Bai API; lets you expand account billing groups side-by-side in the model list; brings realistic pricing estimations for video generation, audio, and web search; improves model dropdowns with clearer loading feedback and direct manual input; and smooths out background requests to avoid rate limit errors.

- **New Features:**
  - **`AI/ML API` account support**: Add AI/ML API accounts to view balances, usage, and model pricing in the extension. Create and manage API keys directly, with custom spending caps and tool permission limits. See [Add an Account](./add-account.md), [Key Management](./key-management.md), and [Supported Sites](./supported-sites.md).
  - **`NanoGPT` account support and flexible key controls**: Add NanoGPT accounts via automatic web detection or credentials, keeping prepaid cash balances and subscription quotas clearly separated. Create API keys directly within the extension with daily, weekly, or monthly spending and token caps, plus privacy options such as Zero Data Retention (ZDR) and anonymized routing. See [Add an Account](./add-account.md), [Key Management](./key-management.md), and [Supported Sites](./supported-sites.md).
  - **`Bai API` daily check-in**: Added daily automatic check-in support for Bai API to claim daily rewards without manual visits. See [Automatic Check-in](./auto-checkin.md).
  - **Compare account billing groups side-by-side in model list**: Added an "Expand account groups" option in the model list to display different tiers or user groups (such as Standard, VIP, and Fast) under the same account as separate rows, making rate differences easy to compare at a glance. See [Model List](./model-list.md).

- **Experience Improvements:**
  - **More realistic model cost estimates**: Pricing scenarios now support video generation (factoring in reference video, length, quality, and audio), audio generation, code execution, web search, and cached tokens to give you a more accurate cost projection. Clearly indicates dedicated route markups and uncalculated additional fees. See [Model List](./model-list.md).
  - **Smoother model selection and direct manual input**: Model dropdowns in API verification, export dialogs (Kilo Code, CC Switch, etc.), and web selection popups now clearly show loading progress, loaded model counts, or failure reasons. If a site fails to return a model list, you can type in the model ID directly without waiting. See [Quick Export Profiles](./quick-export.md).
  - **Hassle-free check-in feedback**: When reporting check-in issues, recent refresh diagnostic logs are automatically attached so you don't have to copy them manually. Also fixes long diagnostic reports getting truncated when submitted to GitHub. See [Automatic Check-in](./auto-checkin.md).
  - **Smoother background requests to prevent rate limit errors**: Automatically spaces out concurrent background refreshes, check-ins, and model loading for each site. When a site temporarily throttles requests, the extension backs off automatically to avoid refresh failures and temporary IP blocks.
  - **Streamlined update popup and star prompt adjustments**: Cleaned up the update notes popup for faster display, and improved GitHub Star reminder tracking so users who already starred the repository aren't prompted again.

- **Bug Fixes:**
  - **Automatic recovery for outdated check-in methods**: Fixed an issue where check-ins could keep failing using an outdated method after a site changed its API endpoint. Check-in methods are now refreshed automatically, and redundant check-in attempts are prevented once login sessions recover. See [Automatic Check-in](./auto-checkin.md).

## 4.8.0
This release adds Novita AI account support and key management, and makes account setup, key association, and web detection easier to use.

::: info Web text-selection false prompts
Sorry for the recent interruptions caused by ordinary links, URL parameters, and UUIDs being mistaken for API keys. Version 4.8.0 fixes this class of false prompt, so unrelated suggestions should no longer appear frequently after updating. If frequent false prompts continue, please report them in [Issues](https://github.com/qixing-jk/all-api-hub/issues) with the text or URL that triggered them. See [Web AI API Check](./web-ai-api-check.md).
:::

- **New Features:**
  - **`Novita AI` accounts**: Add Novita AI accounts, view balances and models, and manage API keys in the extension. See [Add an Account](./add-account.md), [Key Management](./key-management.md), and [Supported Sites](./supported-sites.md).

- **Experience Improvements:**
  - **Account key association hints**: When linking an account key to a saved API credential, match hints and better-ranked candidates make it easier to choose the right credential.
  - **Automatic sizing for multiline fields**: Verification prompts and the web text-selection field now grow with their content, making longer text easier to edit. See [Model List](./model-list.md) and [Web AI API Check](./web-ai-api-check.md).

- **Bug Fixes:**
  - **Continue account setup when an access token is unavailable**: When a site cannot supply an access token automatically, the extension keeps the information it found and opens the right page so account setup can continue. See [Add an Account](./add-account.md).

## 4.7.0
This release adds account support for Vercel AI Gateway, Daya API, PM-API, and Requesty; introduces verification-aware automatic check-ins with continuation preferences for challenge-gated sites; brings direct testing for image and video generation models, interactive drawing tests, CLI tool simulation, and customizable prompts; adds a self-updating Chromium CRX package for GitHub users; improves Safari session isolation and download reliability; and redesigns the account editor and Web AI API Check dialogs.

- **New Features:**
  - **`Vercel AI Gateway` account support**: Add official Vercel AI Gateway accounts using an Access Token, with automatic browser session detection and multi-team selection. View team USD balances and model pricing; create or edit API keys directly with spend caps, reset cycles, and email alerts, and jump directly to the native dashboard. See [Adding Accounts](./add-account.md) and [Supported Sites](./supported-sites.md).
  - **`Daya API` account support**: Add Daya API accounts using browser login to view balances, usage, and model pricing, with redemption code and daily check-in support. Create and manage API keys directly in the extension with routing groups, Fast mode, quotas, and IP allowlists. See [Supported Sites](./supported-sites.md).
  - **`PM-API` account support**: Add PM-API accounts across main and backup sites with automatic login detection and independent account management. View balances, usage, model pricing, and announcements, and manage API keys and redemption codes. See [Supported Sites](./supported-sites.md).
  - **`Requesty` account support**: Add organization accounts via browser login or management keys to view USD balances and model catalogs. Create and manage inference and management keys with monthly spending limits and expiration dates, with management keys automatically excluded during export. See [Supported Sites](./supported-sites.md) and [Key Management](./key-management.md).
  - **Verification-aware check-in and continuation preference**: The automatic check-in system introduces challenge detection with a new global setting under "Settings → Auto Check-in" to attempt opening the site when blocked by human verification, with per-account overrides. Sites requiring verification clearly display this requirement and default auto check-in to off, assisting with in-page completion when enabled. See [Automatic Check-in](./auto-checkin.md).
  - **Image, video, and multi-modal model verification**: API verification now supports image generation, video generation, text embeddings, and reranking models—with images previewed directly and videos playable inside the test dialog. Adds an interactive drawing test that lets models draw graphics on demand to showcase real-world generation and tool capabilities. See [Model List](./model-list.md).
  - **CLI tool simulation and editable test prompts**: When testing models, choose between Default, Codex CLI, Claude Code, or Gemini CLI request profiles to easily verify tool compatibility. Test prompts can now be customized directly within each card, with auto-saving and one-click reset to default. See [API Credential Profiles](./api-credential-profiles.md) and [Model List](./model-list.md).
  - **Background auto-updates for Chrome and Edge**: For Chromium and Edge users installing builds outside the Chrome Web Store, we now provide a signed CRX release package that updates automatically in the background, with clear update status indications in settings. See [Chromium CRX Self-Update Installation](./chromium-crx-self-update.md) and [Installation Channels and Updates](./extension-update-install.md).
  - **Improved Safari account isolation and downloads**: Safari accounts using browser logins now route requests through an isolated session, preventing conflicts with active website tabs. Fixed occasional download failures for exported backups, credential profiles, and usage history. See [Safari Installation Guide](./safari-install.md).

- **Experience Improvements:**
  - **Redesigned account creation and editing interface**: The account dialog now features a clean single-page layout with section navigation (sidebar on wide screens, compact top menu on smaller screens). Pressing Enter on a site URL triggers auto-detection immediately, and batch bookmark imports are consolidated into the account header. See [Adding Accounts](./add-account.md).
  - **Website rules and UI polish for Web AI API Check**: Configure allowlists and blocklists to control where in-page text selection triggers API detection, with one-click rule importing from active browser tabs. A guided prompt helps complete missing API URLs when copying keys, and the modal features an adaptive layout with inline model refresh. See [Web AI API Check](./web-ai-api-check.md).
  - **Custom check-in endpoints**: For customized third-party sites with non-standard check-in paths, configure custom API routes in check-in settings. Clicking "Redetect" also attempts to discover and learn updated paths automatically from site assets. See [Automatic Check-in](./auto-checkin.md).
  - **Clearer account refreshes and pricing labels**: Refreshing accounts verifies check-in status and updates data automatically across day changes, with clear failure counts if a request encounters issues. The model list clearly distinguishes exact official rates from estimated or converted prices. See [Model List](./model-list.md).

- **Bug Fixes:**
  - **Clean desktop export names**: Fixed messy or duplicate provider names when exporting credentials to tools like CC Switch, AI Toolbox, Claude Code Router, and Cursor++. Account credentials default to `[Site Name] - [Key Name]`, and profile sources avoid redundant labels such as `Profile - Profile`. See [Quick Export](./quick-export.md).
  - **Smoother settings navigation and reduced motion**: Fixed issues where search results or deep links in settings could miss their target card or highlight, and respected system reduced-motion preferences with instant scrolling.
  - **Consistent tooltip styling and semantic icons**: Fixed floating tooltips not matching active theme radius and dark mode colors, and standardized help and action icons across all views.

## 4.6.0
This release highlights username and password login for AgentRouter check-in to unlock multi-account automated check-ins, adds RelayFor and EMRank account support, introduces channel-aware update checks, supports NexaVlinks daily check-in with clearer Sub2API key creation guidance, separates native allowances from monetary balances, and improves the settings overview and post-update changelog dialogs.

- **New Features:**
  - **`AgentRouter` password login and multi-account check-in**: Configure dedicated usernames and passwords under check-in settings to run login check-ins. This eliminates the previous restriction where a single browser GitHub or Linux DO OAuth session prevented running check-ins across multiple accounts, allowing multiple AgentRouter accounts to check in sequentially on the same device. The password is only submitted via native forms during check-in execution, and check-in windows run quietly in the background without stealing browser focus. See [Automatic Check-in](./auto-checkin.md).
  - **`RelayFor` account support**: Add RelayFor accounts using browser login to view balances, usage, model pricing, and announcements, and redeem codes. Create, edit, toggle, or delete API keys with channels, groups, and quotas directly in the extension. The model list supports provider-group filtering and pricing display, and daily automatic check-in is supported. See [Supported Sites](./supported-sites.md) and [Automatic Check-in](./auto-checkin.md).
  - **`EMRank` account support and native Token pricing**: Add EMRank accounts using browser login to view token balances, model listings, and public announcements. Create, rename, view, or delete API keys in the extension, with daily automatic check-in support. The model list supports native token quota pricing (per-million token rates) and within-asset price sorting without converting to regular currencies. See [Supported Sites](./supported-sites.md), [Model List](./model-list.md), and [Automatic Check-in](./auto-checkin.md).
  - **Distribution channel-aware update checking**: Update checks in settings now adapt to the installation source: Firefox Add-ons checks AMO releases, GitHub releases check the latest Release, Nightly builds compare commit revisions, and Chrome / Edge store builds check browser readiness. Current status is clearly displayed (Up to date, New version found, Waiting for store push, Update ready, etc.), with options to view the changelog or navigate to the download page. See [Installation Channels and Updates](./extension-update-install.md).
  - **`NexaVlinks` daily check-in**: Sub2API sites now support NexaVlinks daily automatic check-in, verifying today's check-in status beforehand. Graphical captchas prompt in-page manual completion. See [Automatic Check-in](./auto-checkin.md).

- **Experience Improvements:**
  - **Separate native allowance display**: Account cards now feature an allowance details popover that displays native token, point, or scoped package balances separately; these are not mixed into total monetary balances, balance history, or daily income estimates to prevent currency or unit confusion. See [Balance History](./balance-history.md).
  - **Overview automation status and metrics**: The Overview tab in settings now displays clear, consistent status badges (Success, Failed, Partial, Waiting for first run, etc.) and execution metric counts for automated tasks such as check-in and model synchronization. See [Overview](./options-overview.md).
  - **Update changelog dialog reserved for settings**: The in-extension changelog dialog shown after an extension update now only opens on the first visit to the options page, avoiding unexpected popups in compact popup surfaces.
  - **Synchronize usage history on account refresh**: Account data refreshes now immediately trigger usage history synchronization, keeping records aligned with the latest account state. Clarified auto-refresh interval recommendations and background persistence in settings.

- **Bug Fixes:**
  - **Sub2API key creation permission guidance**: When a Sub2API site restricts advanced settings like IP allowlists to administrators, the extension now provides actionable guidance rather than a generic permission denied message. See [Key Management](./key-management.md).

## 4.5.0
This release adds Dahl, FoxCode, Krill AI, and Xiaoen AI accounts, expands automatic check-in support, introduces account selection for key repairs and multi-key gateway imports, and improves verification handling and Firefox compatibility.

- **New Features:**
  - **`Dahl` account support**: Add accounts using browser login, view token balances and model pricing, and create, name, or revoke API keys. Allocate tokens to keys or return remaining tokens to the account. See [Supported Sites](./supported-sites.md).
  - **`FoxCode` account support**: Add accounts using browser login to view balance, usage, model pricing, and announcements. Create, edit, enable, disable, or delete API keys, and configure their channels and quotas. See [Supported Sites](./supported-sites.md).
  - **`Krill AI` account support**: Add accounts using browser login to view balance, usage, model pricing, and announcements, and redeem codes. Create, edit, revoke, or delete API keys; configure channels, IP allowlists, and balance fallback; and save keys shown only once after creation. See [Supported Sites](./supported-sites.md).
  - **`Xiaoen AI` account support**: Add accounts using browser login to view balance, usage, and model pricing, receive site announcements and personal messages, and run daily automatic check-ins. See [Supported Sites](./supported-sites.md).
  - **Daily check-in for more sites**: Added Clawhud, DaiGua, Sidrune, and FreeAPI daily automatic check-ins, with today's status checked before execution. DaiGua uses ordinary check-in without entering the lottery. Sidrune rewards go to a separate welfare wallet rather than directly increasing the account balance. See [Automatic Check-in](./auto-checkin.md).
  - **Multi-key gateway imports**: When importing account keys in bulk, choose separate channels for each key or combine compatible keys into one channel where the target gateway supports it. Magpie also supports appending keys to existing providers. Select a destination when several are available, and edit channel names before importing. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - **Account selection for key completion and checks**: Complete missing keys from the account menu, filling in settings required by the site. Select which accounts to check and repair in bulk. Keys shown only once come with a reminder to save them, and partial completion or unconfirmed results are clearly reported. See [Key Management](./key-management.md).

- **Experience Improvements:**
  - **Verification guidance and reminders**: Check-ins that encounter human verification, image captchas, or interactive challenges now explain that manual action is needed and guide you to the relevant page. Configure in-page reminders and system notifications separately for Turnstile; system notifications require notification permission. See [Automatic Check-in](./auto-checkin.md).
  - **Quick filtering for the current site**: Click the current-site account badge in the popup to filter the list to saved accounts for that site.
  - **More responsive key actions and bulk imports**: Fewer repeated requests when viewing or verifying keys and importing them into gateways reduce waiting.
  - **More complete announcement site filters**: Saved accounts that support announcements appear in the site filter even before their first announcement check. Select them and check manually even when background polling is disabled. See [Site Announcements](./site-announcements.md).

- **Bug Fixes:**
  - **Browser login detection**: Fixed failures to read login sessions on some sites that prevented automatic account addition. See [Auto-Detection Troubleshooting](./auto-detect.md).
  - **Mobile and Firefox popup sizing**: Fixed popups or side panels collapsing into narrow strips on some mobile browsers, and incorrect popup sizing in Firefox.
  - **Firefox bulk permission grants**: Fixed permission prompts failing to appear when granting several optional permissions at once in Firefox.
  - **Gateway connection checks**: Current settings are saved before checking the connection, so newly entered addresses or credentials are used rather than the previous configuration. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - **Check-in retries after errors**: Fixed repeated execution of the same check-in batch when results could not be saved.

## 4.4.0
This release adds support for LaoZhang API and Cubence accounts, introduces Magpie self-hosted gateway management, allows skipping model sync on specific channels, redesigns site announcements with an overview card and search, adds Hiyo Free daily check-in, and improves loading feedback and WebDAV backup reliability.

- **New Features:**
  - **`LaoZhang API` account support**: Add LaoZhang API accounts across all four official domain endpoints, using either a System token or browser login. View balance, daily transactions, and model pricing; create and configure API keys with billing modes, fallback groups, and rate limits directly in the extension; and read site announcements and messages. See [Supported Sites](./supported-sites.md).
  - **`Cubence` site support**: Add Cubence accounts using browser login, view balance, today's usage, token counts, and model pricing. Create, edit groups, toggle, or delete API keys in the extension, and quickly copy or export configurations. See [Supported Sites](./supported-sites.md).
  - **`Magpie` self-hosted gateway management**: Connect to local Magpie gateways to manage provider channels and models. Quickly import saved account keys or API credentials into Magpie channels, and manage multiple keys, concurrency, and rate limits within the extension. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - **Skip model sync for specific channels**: When managing channels in self-hosted gateways, toggle "Skip model sync" on individual channels. Scheduled auto-sync and "Run All" will skip them automatically to prevent overwriting manual models, while still allowing manual single-channel sync when needed. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - **Site announcements overview and search**: The site announcements page now features an Overview card showing total and unread notice counts for quick filtering, along with site filtering. Added title and content search to find announcements faster, and notices now default to newest first. See [Site Announcements](./site-announcements.md).
  - **`Hiyo Free` daily check-in**: Hiyo Free accounts (Sub2API) now support daily automatic check-in, checking beforehand whether today's reward has already been claimed to prevent duplicate attempts. See [Automatic Check-in](./auto-checkin.md).

- **Experience Improvements:**
  - **Smoother loading feedback**: When selecting models, exporting configurations, changing groups, or refreshing data, existing choices and buttons remain visible and usable without abrupt jumps or disappearing inputs. Refreshing announcements also no longer disrupts the view.

- **Bug Fixes:**
  - **WebDAV cloud backup saving and verification**: Fixed an issue where saving backups failed on certain WebDAV servers; the extension now automatically verifies uploaded backup files to ensure backups are fully written. See [Cloud Sync](./webdav-sync.md).
  - **Older browser compatibility**: Fixed an issue where account login sessions could not be detected on older versions of Chromium-based browsers, and improved notification click handling.

## 4.3.0
This release adds support for Kimi Open Platform, FreeModel, and Grsai accounts, introduces OmniRoute and gpt-load self-hosted gateway management, adds allowance monitoring to the API credential library, and comprehensively improves automatic check-in, account addition, and export workflows.

- **New Features:**
  - **`Kimi Open Platform` account support**: Add domestic and international Kimi Open Platform accounts, view balances and model lists, create, rename, or delete API keys directly within the extension, and export base URLs for external clients. Model pricing synchronizes with official published rates and displays in native currencies (CNY/USD). See [Supported Sites](./supported-sites.md).
  - **`FreeModel` and `Grsai` site support**:
    - **FreeModel**: Add accounts using web session cookies, view balances, plan allowances, and invitation links, manage and create API keys, and save one-time keys directly to the credential library. See [Supported Sites](./supported-sites.md).
    - **Grsai**: Automatically detect logged-in Grsai accounts, synchronize balances and usage, and create, edit, or delete API keys in the extension. See [Supported Sites](./supported-sites.md).
  - **`OmniRoute` and `gpt-load` self-hosted gateway management**:
    - **OmniRoute**: Connect to your self-hosted OmniRoute gateway to view and manage channels, quickly import account keys and API credentials, or migrate between channels. See [OmniRoute Management](./omniroute-integration.md) and [Self-Hosted Site Management](./self-hosted-site-management.md).
    - **gpt-load**: Connect to self-hosted gpt-load gateways to manage groups and models, and import keys and credentials into target groups with one click. See [gpt-load Management](./gpt-load-integration.md).
  - **API credential allowance monitoring**: The credential library now shows remaining quotas, progress meters, and reset countdowns. It also estimates how long your balance will last based on recent daily spending, and highlights credentials running low in the overview. See [API Credential Profiles](./api-credential-profiles.md).
  - **API credential custom request headers**: For APIs that require special headers or custom User-Agents, credentials now support configuring custom request headers that apply when checking connections or fetching models. Sensitive header values are masked in the UI. See [API Credential Profiles](./api-credential-profiles.md).
  - **`ToolCode` growth-center daily check-in**: ToolCode sites using Sub2API now support automatic daily check-in via the growth center, with status verification before submission to avoid duplicate attempts. See [Automatic Check-in](./auto-checkin.md).
  - **Authoritative rewards in check-in results**: When a check-in completes and the site returns a specific credit reward, the amount is displayed directly next to the result message and converted to your preferred currency. See [Automatic Check-in](./auto-checkin.md).
  - **Settings sidebar footer shortcuts**: Added a persistent shortcut bar at the bottom of the Settings sidebar for quick access to documentation, starring the repository on GitHub, viewing verified sponsors, and joining community chat channels.
  - **Local troubleshooting logs**: Added a recent log viewer in "Settings → General → Logs" to inspect recent entries when diagnosing issues, complete with filtering and one-click copying for issue reports. See [Overview](./options-overview.md).

- **Experience Improvements:**
  - **Add Account quick fill and compact layout**: The site URL input includes a "Use current tab" shortcut button; when no web page is open, the dropdown recommends recently visited sites. The dialog layout has been streamlined for smaller screens and mobile viewports, allowing longer forms to scroll smoothly inside the dialog. See [Add Account](./add-account.md).
  - **Bookmark import retry and manual recovery**: Batch bookmark imports clearly display counts for added, incomplete, and skipped items. Incomplete items (such as those requiring login or CAPTCHA) can be retried without re-adding successful entries, or continued via "Finish manually" with prefilled details. See [Bookmark Management](./bookmark-management.md).
  - **Check-in method redetection**: You can trigger "Redetect check-in method" at any time from account menus or check-in tables. A newly identified method is adopted automatically, and a picker dialog appears if multiple methods are available. Discovery also runs automatically after saving or refreshing accounts, and confirmed unsupported sites will not show distracting unselected method warnings. See [Automatic Check-in](./auto-checkin.md).
  - **Instant key deletion feedback**: When deleting an API key, the row is removed immediately with a success message instead of freezing while waiting for a background refresh; bookmark and duplicate-account dialogs also close promptly once completed. See [Key Management](./key-management.md).
  - **Reuse existing open tabs for detection**: Account auto-detection prioritizes open tabs where you are already signed in, reducing unnecessary popup windows and providing clearer messages if detection fails. See [Troubleshooting Guide for Auto-Identification](./auto-detect.md).
  - **Record credential source pages**: Saving or importing external credentials now supports recording the source web page address to easily track where a key came from. See [API Credential Profiles](./api-credential-profiles.md).

- **Bug Fixes:**
  - **Client export address compatibility**: Fixed an issue where exporting configurations to external tools (such as Claude Code or Gemini CLI) resulted in doubled or missing `/v1` path segments; Volcengine Ark Coding Plan accounts automatically route to their dedicated endpoint when exported for Claude. See [Quick Export](./quick-export.md).
  - **Mobile and tablet popup sizing**: Fixed an issue where extension popups on mobile or tablet browsers were constrained to desktop dimensions, ensuring the popup properly fills the available screen width.
  - **Fallback to Settings when side panels are unavailable**: In browser environments where side panels cannot be opened (such as certain Firefox setups), account setup automatically continues in the full Settings page instead of staying stuck in a loading state.
  - **New API access token guidance**: Adapted to scoped access tokens in newer New API deployments; when a site requires manually creating a token, the dialog clearly explains how to generate it in the site's security settings rather than reporting an ambiguous failure. See [Add Account](./add-account.md).

## 4.2.0
This release adds support for Rix API 6.x sites and AI-ROUTER accounts, brings page transition animations to settings, and fixes today's income display and leftover blank pages.

- **New Features:**
  - **Rix API 6.x site support**: Add Rix API 6.x sites (such as ePhone AI), view balance, usage, and model pricing. When editing API keys you can set call limits, group restrictions, IP exclusions, storage region, and more. See [Supported Sites](./supported-sites.md).
  - **`AI-ROUTER` account support**: Add `ai-router.dev` accounts with daily check-in support. See [Supported Sites](./supported-sites.md).
  - **`小白Code` check-in**: Sub2API accounts on `token.dialoguedui.com` now support daily automatic check-in, alongside Sub2API Pro, Genius Programmer, and Denxio. See [Automatic Check-in](./auto-checkin.md).
  - **Bulk copy site addresses**: Bulk mode in the account list adds a "Copy site addresses" action that copies the site URLs of all selected accounts in the current display order.

- **Experience Improvements:**
  - **Settings page transitions**: Switching between settings pages now plays an entrance animation. Rapid sidebar clicks always land on the last selected page. Animations respect the system's reduced-motion preference.
  - **API credential library browsing**: The credential library now fits in one screen on desktop, with the navigation and content scrolling independently — no need to scroll the whole page back and forth.

- **Bug Fixes:**
  - **Today's income display**: Fixed an issue where today's income stayed at 0 even though the balance had already increased after check-in.
  - **Leftover blank pages**: Blank tabs or windows left behind when check-in, detection, or similar tasks were interrupted are now cleaned up automatically when the extension starts.
  - **Check-in retries**: Check-in issues that need manual attention (such as no login method selected) no longer waste background retry attempts. Background and manual check-ins each use appropriate wait times without interfering with each other.
  - **Dark mode and theme preset rendering**: Card corners on the bookmark page, background layering in the popup, accent marks, and selected states are now consistent across themes. Square corners, merged backgrounds, and insufficient contrast that could appear in dark mode or under theme presets have been fixed.

## 4.1.0
This release adds `RightCode` account support and AI Toolbox export, and focuses on clearer check-in failure messages and quieter site announcements.

- **New Features:**
  - **`RightCode` account support**: Add `right.codes` accounts (including `rightapi.ai`), see balance, plans, and daily/lifetime usage, create, edit, enable, disable, or delete the site's API keys in the extension, and view model pricing. The site has no check-in feature. See [Supported Sites](./supported-sites.md).
  - **Export to AI Toolbox**: Account keys, the copy-key dialog, and API credential profiles can now export the current configuration to AI Toolbox, alongside the existing Cherry Studio and CC Switch targets. Before exporting you can choose the target app, API protocol, models, address, and notes, and available models are fetched for you to pick from.
  - **`AgentRouter` mirror domain**: Check-in and sign-in now support the official mirror `ps.air-outer.com` as well as `agentrouter.org`, and site detection no longer depends on login-method flags, so fewer accounts fail to be recognized. See [Automatic Check-in](./auto-checkin.md).
  - **Wrong site type hints**: When a saved account's Site Type does not match the real site (for example a white-label deployment saved as `New API`), check-in results, key-reveal failure messages, and the Overview "Needs attention" list now state the type the site actually resolved to and which type to switch to; the same hint appears in the account dialog after "Re-detect check-in method". Detection also prefers the site's own published status name over a generic page title, so branded deployments are no longer misread. These hints are advice only: they never change your account settings, and they clear once you edit the Site Type or a later reading agrees with it. See [Automatic Check-in](./auto-checkin.md).
  - **Site announcements settings**: The polling switch, polling interval, notification age window, and "mark the site read after notifying" move out of General into a dedicated **Site announcements** tab. Settings search still finds them and existing links keep working. See [Site Announcements](./site-announcements.md).

- **Experience Improvements:**
  - **Browsing-site priority**: Account ordering now separates "the tab you are looking at" from "other background tabs", so accounts matching the page in front of you rank above accounts matching pages open elsewhere. Pages the extension opens for tasks such as check-ins still do not count. See [Sorting Priority Settings](./sorting-priority.md).
  - **Site announcement notifications**: The first check of a site only establishes a baseline — everything it returns is stored as history and never notifies. Later checks only notify for announcements published inside the configured age window. Manual "Check now" no longer sends notifications, and delivering a notification no longer clears the site's own unread state (that can be enabled on its own). New installs poll by default; existing settings are unchanged. See [Site Announcements](./site-announcements.md).
  - **Announcement list**: With many announcements the list now renders only what is on screen instead of mounting every card; short lists render as before.
  - **Check-in retries**: When a check-in fails or its result cannot be confirmed, it is retried automatically the same day within a daily attempt limit. Clear dead ends (such as a site with check-in disabled or an expired login) are still not retried, and each retry first checks whether today's check-in is already done, so nothing is submitted twice. See [Automatic Check-in](./auto-checkin.md).
  - **Verification results**: Model and API verification results are now cleaned up or carried over when an account or credential profile is deleted, and when duplicates are merged. After credentials are replaced, results measured with the old credentials no longer show as current, and results older than a year expire.
  - **Account auto-detection**: When a site has no usable session, automatic detection no longer sends a request that cannot succeed, so the add-account dialog no longer waits through a long timeout.

- **Bug Fixes:**
  - **Self-hosted gateway prompt**: Choosing "Save and configure in `New API`" no longer reads as an error. It now says that you host this gateway yourself, what configuring it gets you (account keys imported as gateway channels, reachable through one API address), and links that gateway's deployment documentation. The settings jump opens the settings tab in the background, so the account form you were filling in is not lost, and a toast tells you where it went. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - **Check-in failure messages**: The results table and quick check-in toast no longer say "temporary check-in page", "target account", or "Turnstile". They describe what you actually ran into and keep one concrete next step; the reason labels used for filtering were simplified too.
  - **Check-in method selection**: A method you selected by hand that has no saved detection record is confirmed on its own before the next run: a match continues the check-in, an unsupported result skips it, and an uncertain result is checked again next time. Your manual choice is never overwritten by automatic detection. See [Automatic Check-in](./auto-checkin.md).
  - **Check-in dates**: Check-in status, the "checked in today" flag, and the check-in status query now use the device's local date and month, so you no longer see "checked in today" after local midnight has already passed, or "can check in" before local midnight. The flag may reset once after upgrading; nothing to do.
  - **Button loading states**: Loading buttons no longer fade, and the spinner is no longer painted in the button's own background colour. Loading indicators were added where fetching models, testing a session, and bypass history previously showed none. API verification now turns Run into Stop while it runs, so you can interrupt it: finished results are kept and unfinished probes are marked stopped.
  - **Settings search**: Searching for `CLIProxyAPI`, `cliproxy`, `cpa`, `newapi`, `donehub`, or `cch` now leads straight to the managed-site settings instead of returning nothing. See [CLIProxyAPI Integration](./cliproxyapi-integration.md).
  - **Model sync**: With model sync enabled but no managed site configured, the scheduled task no longer fails and raises a notification every interval; once you configure a site, syncing continues as before.

## 4.0.0
This release focuses on the interface look and feel: new appearance settings plus layout adjustments across pages. Existing accounts, keys, and settings are preserved.

- **New Features:**
  - **Appearance settings**: A new "Appearance" section lets you switch between Light, Dark, and Follow system, and choose the theme preset, accent color, and corner radius. Every option has a preview and can be reset individually; changes apply immediately to the options page, popup, and side panel.
  - **Density, text size, and fonts**: Density offers Compact / Default / Comfortable, text size offers Default / Large / Extra large, and fonts offer Follow theme / Sans serif / Serif. Each can be set and reset on its own, so lists are easier to scan and text is easier to read.
  - **Longer history retention**: Local data is no longer limited by the browser's default storage quota, so usage and balance history can be kept longer. Existing retention periods and automatic cleanup rules are unchanged and stay adjustable in settings. See [Permission Management (Optional Permissions)](./permissions.md).
  - **Only models you can use**: The model list no longer shows models the current account cannot use, keeping the list short and easy to scan. Use "Also show models without account access" to inspect them temporarily; it applies to the current page only. See [Model List](./model-list.md).
  - **Check-in results with reasons**: Every check-in records its reason, and results can be filtered by reason. The Overview "Needs attention" panel groups items by reason, so the most impactful issues come first. Existing records stay unchanged. See [Automatic Check-in](./auto-checkin.md).
  - **Genius Programmer check-in**: On `Sub2API` sites that provide this check-in, the extension can now check in automatically every day and show the results. See [Automatic Check-in](./auto-checkin.md).
  - **`AgentRouter` check-in**: Choose a GitHub or LinuxDo login method before checking in; adding an account preselects it from the bound identity. Each login method is used by one account at a time, so multiple accounts no longer fight over the shared browser login. See [Automatic Check-in](./auto-checkin.md).

- **Experience Improvements:**
  - **Page layout**: Settings sections are clearer, with titles and options in the same column; action buttons wrap on narrow windows instead of overflowing out of reach. Sidebar collapse and content width are remembered. The Overview automation panel shows the key run information when collapsed.
  - **Saving and resetting settings**: Common options save automatically, and each section can be reset on its own. Actions that clear connection credentials or shorten history retention confirm first, and your input survives a failed save.
  - **Check-in method fallback**: When an account has no method selected, or its method is confirmed unsupported, the daily run picks the only usable method automatically; each account is searched at most once a day, and manual choices are never overwritten. See [Automatic Check-in](./auto-checkin.md).
  - **Multi-account pages**: Account, model, and key lists and the popup read less repeated data when opening and refreshing, and long lists render on demand for smoother scrolling. The key list marks "loading" and "partial" results and collapses temporarily unreadable accounts. See [Key Management](./key-management.md).
  - **Clearer status colors**: Success, warning, failure, and "Pending confirmation" are easier to tell apart across themes.

- **Bug Fixes:**
  - **Account sorting**: "Account name" is back in the Sort by menu, so you can sort by name again. See [Sorting Priority Settings](./sorting-priority.md).
  - **Temporary pages affecting account order**: Pages the extension opens for check-ins and similar tasks no longer count as pages you are browsing, so they do not change account order or show the "Related page open" badge. Tabs you open yourself are unaffected. See [Sorting Priority Settings](./sorting-priority.md).
  - **`AnyRouter` check-in**: Manual retries and automatic check-ins no longer fail outright and complete normally.
  - **Multiple `AgentRouter` accounts**: Browser-login check-ins now run one at a time, so no account is misreported as having an expired login; long waits show a clear prompt instead of retrying silently.
  - **Data status display**: Fixed pages occasionally showing stale content right after a check-in finished or a setting was saved.
  - **`AIHubMix` accounts**: Fewer requests rejected by the site or left waiting without a response.
  - **Key action waiting**: Manual refreshes and opening keys no longer queue behind batch key status checks. See [Key Management](./key-management.md).
  - **`Octopus` channel import**: Restored detection of existing channels and duplicate-import confirmation; fixed the wrong address that prevented model fetching when importing to `v0.13`. Older Octopus versions are unaffected. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - **Narrow windows and older browsers**: Button labels no longer break the layout when they wrap; keyboard focus rings display correctly on older browsers.

## 3.62.0
- **New Features:**
  - **Tiered price comparison**: Set input and output lengths, or conditions such as image size and video quality where supported by the site, to compare the applicable model prices. Prices billed per token, image, second, or request are compared separately, with prompts to fill in any required conditions. See [Model List](./model-list.md).
  - **CLIProxyAPI management**: Add, remove, and edit upstream providers that use API keys directly in the extension, including model mappings, proxies, and request headers. The former CLIProxyAPI export entry has moved to managed sites, and existing connection settings carry over automatically. See [CLIProxyAPI Management](./cliproxyapi-integration.md).
  - **Check-in feedback**: Generate a report from an account or check-in result, with details such as the check-in method and execution result included automatically. Review it, then copy it or open it on GitHub to submit. You can also request check-in support for an unsupported site.
  - **AgentRouter check-in**: Check in by logging in with GitHub or LinuxDo. Enable it after adding or re-detecting an account and finding the method available. Prompts explain when you need to complete login or authorization.
  - **Editing multiple keys**: View, add, replace, and remove individual keys in supported New API, Octopus, AxonHub, and CLIProxyAPI channels without re-entering the entire key list. New API also lets you choose random or round-robin key selection.
  - **Migrating multi-key channels**: Migrations can now include the complete key list. Destinations that cannot retain multiple keys receive a separate channel for each key. Check key counts and configuration differences before proceeding; source channels stay unchanged. See [Channel Migration](./self-hosted-site-management.md#channel-migration).
  - **New API advanced channel settings**: Adjust model detection and automatic sync, model mappings, proxies, and other advanced options directly in the extension, reducing trips to the administration site.
  - **DoneHub advanced channel settings**: Adjust model mappings, custom headers, extra request parameters, Responses compatibility, and other settings directly in the extension.
  - **Channel cleanup after deleting a key**: When deleting an account key, you can also clean up linked channels on the currently managed site. Only the matching key is removed from multi-key channels, leaving the others usable. Unfinished cleanup can be retried later.
  - **GitHub Gist sync**: Cloud sync now offers GitHub Secret Gist as an alternative to WebDAV for syncing accounts and settings. Configure a GitHub token and a backup encryption password before use. See [Cloud Sync](./webdav-sync.md).
  - **Verification window size**: Adjust the width and height of verification windows in the protection bypass settings to make verification pages easier to read and use.
- **Experience Improvements:**
  - **Prioritizing accounts you are browsing**: Clearer rules distinguish the current site from other open related pages, with labels beside accounts explaining why they appear first. When enabled, related accounts may appear above other pinned accounts. These rules do not apply during search or manual reordering.
  - **Manual batch check-in**: Run a manual batch from the check-in page while automatic check-in is off, without enabling a daily schedule just to check in once.
  - **Suspected duplicate accounts**: Duplicate cleanup now lists possible duplicates with different addresses separately for individual review. They are excluded from bulk deletion.
  - **Account bulk selection**: A clearer distinction between current filtered results and all selected accounts, with notices for selected items hidden by filters, reduces confusion about the scope of bulk actions. Reviewing and deselecting accounts before deleting or disabling them is also easier.
  - **Key import delays**: Manual key imports no longer wait behind an entire batch of background channel checks.
  - **Check-in completion notices**: Check-ins triggered by opening the extension use brief notifications for successful or uncertain results. Details open when there are failures, reducing interruptions.
  - **Default check-in behavior**: For first-time use or unset preferences, opening the extension within the check-in window triggers today's schedule early. Eligible failures from the daily schedule are retried automatically. Explicitly saved settings are preserved.
- **Bug Fixes:**
  - **Account sorting rules**: Corrected how pinning, disabled accounts, browsing priority, and field sorting work together. Check-in needs, health status, and similar fields now affect the order when explicitly selected, rather than being applied as additional rules by default. See [Sorting Priority Settings](./sorting-priority.md).
  - **Importing newly provisioned keys**: After filling missing groups with keys, you can import them while managed-site status checks are still running instead of waiting for every check to finish.
  - **Check-in method detection**: Fixed selecting or attempting a method before confirming site support, reducing unsuccessful attempts.
  - **Model sync**: Fixed model sync for the current site being blocked by configurations awaiting attention on other sites.

## 3.61.0
- **New Features:**
  - **APIyi accounts**: Add APIyi accounts and view available models, key groups, and group multipliers. If an account management token is needed, follow the prompts to obtain it on the site and paste it into the extension. See [Account Management](./account-management.md).
  - **Channel migration**: Copy supported API key channels between Sub2API and other configured self-hosted sites. Preview configuration differences before migrating; channels on the source site remain unchanged. Migrating out of Sub2API is currently restricted when additional verification is required to access keys. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - **API verification**: Test streaming and non-streaming modes separately to investigate problems that affect one response mode. This option is also available in related CLI compatibility tests.
  - **Protection bypass history**: See why actions such as refreshing accounts or checking in opened a temporary page, and whether they completed successfully. Search and filter records, copy diagnostic information, or clear the history. Records are stored only on your device.
- **Experience Improvements:**
  - **Key creation**: When adding an account, you can choose to automatically create missing keys for all available groups. Groups with usable keys are skipped. You can also fill in missing keys for saved accounts in Key Management, with prompts for groups that need manual attention. See [Key Management](./key-management.md).
  - **Automatic check-in**: Results now distinguish successful check-ins in the current run, accounts already checked in, failures, unconfirmed results, and accounts not run. Combine multiple status filters or use “Needs attention” to focus on accounts that need follow-up. See [Automatic Check-in](./auto-checkin.md).
  - **Adding and detecting New API accounts**: Supports the password verification required by newer New API versions when creating account management tokens. The extension guides you to the site to complete verification and copy the token, while keeping your form entries so you can return and continue adding the account. Re-detecting the same account on the same site reuses its existing valid management token, reducing the need to obtain another one. See [Auto-Detection Troubleshooting](./auto-detect.md).
  - **Changelog**: A larger reading area lets you see more update details at once.
- **Bug Fixes:**
  - **Multiple-account detection**: Reduces cases where the previous account is still detected after switching logins. Adding a different account on the same site no longer triggers a duplicate warning just because the site address matches.
  - **Channel editing**: Editing channels in Veloera and Octopus more reliably preserves untouched settings in the site’s admin panel, reducing accidental resets of other configuration when saving. See [Self-Hosted Site Management](./self-hosted-site-management.md).

## 3.60.0
- **New Features:**
  - `Denxio` daily check-in: On `Sub2API` sites that offer Denxio check-in, the extension can now check in automatically each day and show the results. Add or re-detect the account, then enable automatic check-in once this method is detected as available. See [Automatic Check-in](./auto-checkin.md).
  - Feature tour: Follow step-by-step prompts to find accounts, models, keys, automatic check-in, and other features and learn what each can do. The tour works on desktop and mobile and can be replayed from About.
- **Experience Improvements:**
  - Adding accounts: If automatic detection fails, you no longer need to start over. Detected information stays in the form so you can fill in the missing details without overwriting what you have already entered. When a guide is available for the site, you can open it directly for instructions. See [Auto-Detection Troubleshooting](./auto-detect.md) and [Getting Started](./get-started.md).
  - Editing self-hosted site channels: When changing channel names, models, or other details in `DoneHub`, `Veloera`, `Claude Code Hub`, and `Octopus`, existing API keys and settings you have not changed are preserved more reliably, reducing the need to enter them again after saving. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - Finding self-hosted site channels: Improved channel search and opening the matching channel from an account or key, reducing cases where a channel cannot be found or navigation leads to the wrong entry.
  - Site announcements: After checking multiple sites, the extension now clearly shows how many checks failed and how many sites do not support announcements. Select a site to see details instead of relying on a generic "Check completed" message.
- **Bug Fixes:**
  - `AnyRouter` check-in: Check-in now uses the browser to handle site security verification, reducing failures caused by site protection blocking the request.
  - Automatic Check-in: Once a site is confirmed to no longer support a check-in method, the extension stops attempting that method. When check-in status cannot be read, it more accurately determines whether a retry is appropriate, reducing repeated attempts caused by expired logins or insufficient permissions. See [Automatic Check-in](./auto-checkin.md).
  - `Sub2API` accounts: Improved recovery on sites that require login credentials to be used in the original browser, reducing cases where the browser is logged in but the extension cannot read account data. If the browser is logged into another account, its login information will not be saved to the current account.
  - `Octopus` self-hosted sites: After upgrading to `v0.13`, you can still view, create, and edit channels and sync channel models in the extension. Older site versions remain supported.
  - `AxonHub` self-hosted sites: Improved channel loading and saving on affected server versions. Clearing the endpoint address (Base URL) or manual model list now takes effect correctly, and edits preserve advanced settings you have not changed. To change an existing channel's extra model prefix, use the AxonHub administration page.

## 3.59.0
- **New Features:**
  - Automatic Check-in method detection: When adding or re-detecting an account, the extension can detect available check-in methods and let you choose one when needed. See [Automatic Check-in](./auto-checkin.md).
  - Automatic Check-in workspace: The Automatic Check-in page now includes a searchable, filterable, sortable, and paginated workspace for account readiness and execution results. See [Automatic Check-in](./auto-checkin.md).
  - `Sub2API Pro` check-in method: `Sub2API` now recognizes one additional `Sub2API Pro` check-in method. An account participates in daily automatic check-in only when that method is confirmed usable. See [Automatic Check-in](./auto-checkin.md).
  - API Credential Library: Read-only balance and usage queries now support `DeepSeek`, `GLM/Z.AI Coding Plan`, `Kimi/Moonshot`, and `OpenCode Go`. When a provider exposes the data, you can view balance, quota, usage, or reset information. See [API Credential Library](./api-credential-profiles.md).
- **Experience Improvements:**
  - Settings inputs: Number and time fields save on blur or Enter and revert to the last valid value when input is invalid or saving fails; switches and selects still save immediately.
- **Performance Optimizations:**
  - Manual account sorting: The drag-and-drop code now loads only after you explicitly enter sorting mode instead of during normal browsing. See [Sorting Priority Settings](./sorting-priority.md).
  - Long account lists: Lists are rendered on demand during normal browsing for smoother scrolling. See [Account Management](./account-management.md).
  - Startup experience: The popup shows a loading skeleton first, while language resources and heavier features such as export load on demand, reducing the blank wait on first open. The target language is prepared before switching, and language switching remains available.
- **Bug Fixes:**
  - Automatic Check-in: Results that cannot yet be confirmed are marked `Pending Confirmation`, and `Verify Status` performs a read-only check without automatic retry or duplicate submission; authentication failures, unsupported methods, and temporarily unreadable status are shown separately. See [Automatic Check-in](./auto-checkin.md).
  - `Sub2API` authentication: Authentication refresh and recovery now more reliably preserve valid credentials, reducing failures caused by lost credentials or an account mismatch.
  - Model List: Corrected price comparisons and `Optimal Group` badges. Only a unique lowest-priced group is marked optimal, ties are no longer forced into a single group, and the misleading raw ratio display has been removed. See [Model List](./model-list.md).
  - Popup selects: Selects in account forms now open and remain usable when browser page zoom changes the popup size.
  - Settings cards: Settings cards remain readable and usable in narrow windows instead of squeezing or overflowing their content.
  - Dialog actions: Long localized button labels now wrap within the available width, reducing horizontal overflow.
  - Account saving: Saving an account now completes and closes the form before the background refresh finishes; balance and usage data still update after the refresh.
  - `Octopus` self-hosted sites: Current deployments that omit the `model` field or still return the legacy `models` list are now supported, so channel lists and new channel creation do not fail as a whole. See [Self-hosted Site Management](./self-hosted-site-management.md).

**Where to find them:**
- Automatic Check-in: Open **Automatic Check-in** in the settings sidebar; detected methods appear under **Check-in Settings** when editing an account.
- API Credential Library: Open **API Credential Library** in settings to refresh and view balance and usage.
- Manual account sorting: Open **Account Management** in settings and enter sorting mode; configure the rules under **Sorting Priority Settings** on the same page.

## 3.58.0
- **New Features:**
  - `ModelFlare` accounts: After signing in, you can automatically detect and add your account, view its balance, check in, browse models and pricing, and manage API keys from the extension. If creating the default key requires a group selection, the extension guides you through it directly. See [Account Management](./account-management.md) and [Key Management](./key-management.md).
  - Web API detection and verification: When copying API details from webpages, documentation, or chat content, the extension can now recognize encoded API keys and keys mixed with spaces, punctuation, or invisible characters, reducing manual cleanup. See [Web API Detection and Verification](./web-ai-api-check.md).
- **Experience Improvements:**
  - `New API` self-hosted channels: Creating, editing, deleting, importing, migrating, and synchronizing channels from the extension is now more complete and reliable, without unintentionally changing untouched settings or existing API keys. You can also change a channel's type; after doing so, review its API key, Base URL, and other settings to make sure they suit the new type. See [Self-hosted Site Management](./self-hosted-site-management.md).
- **Bug Fixes:**
  - Account list: Sorting, result counts, and bulk actions no longer overlap on mobile devices and in narrow windows, and check-in states are easier to distinguish.
  - New API account detection: Signed-in accounts on newer or white-label New API sites can now be detected automatically without repeatedly asking you to sign in or failing outright. See [Auto-detection Troubleshooting](./auto-detect.md).
  - `V-API` accounts: Fixed signed-in accounts not being detected, incorrect group ratios, and API key creation failing while available models were loading. You can now continue creating a key even if the model list temporarily fails to load.
  - `Sub2API` accounts: Automatically detected accounts now prefer the site name configured by the service instead of frequently showing only the site's domain.
  - `CC Switch` `Codex` exports: Provider endpoint paths are now preserved instead of being changed into an incorrect address. See [Supported Export Tools and Integration Targets](./supported-export-tools.md).
  - Web API detection and verification: Fixed the detection dialog sometimes requiring two clicks to close in Edge.

**Where to find them:**
- `ModelFlare` accounts: Under **Settings → Account Management**, add an account with `https://modelflare.dev`, then run automatic detection from the signed-in page.
- Web API detection and verification: Select text on a webpage and choose `Check AI API` from the context menu, or use automatic detection on an allowlisted page. Related controls are under **Settings → Basic Settings → Web API Check**.
- `New API` channel management: Configure New API under **Settings → Self-hosted Site Management**, then open **Settings → Channel Management** to view, edit, migrate, or synchronize channels.

## 3.57.0
- **New Features:**
  - API credential and account key associations: OpenRouter and similar sites show the full API key only once at creation time, then display only a masked value in the key list. You can now save the full key to the API Credential Library and associate it with the account key, so it remains available locally for copying, verification, and export instead of having to create a replacement. See [API Credential Library](./api-credential-profiles.md) and [Key Management](./key-management.md).
  - Model price comparison: Choose a workload such as general chat, code completion, or coding agents to compare estimated prices for the way you use models, or adjust the input, output, and cache shares yourself. Different names for the same model are grouped when they can be matched safely, and offers with incomplete pricing are clearly marked instead of being treated as free. See [Model List](./model-list.md).
  - Kelivo mobile export: Send an account key, service credential, or saved API credential to Kelivo Mobile without re-entering each provider field. Review or edit the configuration, then import it by QR code or share code using OpenAI Compatible, Anthropic, or Google. QR codes and share codes contain the API key in plain text, so do not capture or share them publicly. See [Supported Export Tools and Integration Targets](./supported-export-tools.md).
- **Experience Improvements:**
  - Export actions: Common destinations are now easier to find. Configured self-hosted sites appear as direct import actions, while the remaining destinations are grouped into chat clients, coding agents, and gateway or routing tools. Saved API credentials can also generate Cursor++ provider configurations. See [Quick Export](./quick-export.md).
- **Bug Fixes:**
  - Key lists: Fixed some One API, Veloera, OneHub / DoneHub, and other New API-compatible sites showing only part of the key list. Loading also finishes once the complete list is available, avoiding unnecessary wait. See [Key Management](./key-management.md).
  - `Octopus` self-hosted sites: Recent Octopus releases can now connect successfully for configuration checks, channel management, and model synchronization. Older Octopus sites remain supported. See [Self-hosted Site Management](./self-hosted-site-management.md).

**Where to find them:**
- Credential associations: Open **Settings → API Credential Library** to review associations, or use a key action under **Settings → Key Management** to save, associate, or open a credential.
- Model price comparison: Under **Settings → Model List**, select `Compare Prices` at the top of the page, then choose a preset or adjust the shares under `Price comparison`.
- Kelivo and other export destinations: Open the `Export` menu for an account key, service credential, or saved API credential. Configured self-hosted sites appear as separate actions.

## 3.56.0
- **New Features:**
  - Model Pricing: Model List now shows cache-read and cache-write pricing alongside input and output pricing. Only prices actually provided by the service are displayed, so missing data is not mistaken for zero-cost usage. See [Model List](./model-list.md).
  - API Credential Library: Multiple API keys with the same `Base URL` are now grouped together. You can quickly switch endpoints, copy the URL, or add another credential, while each key keeps its own details, editing, and verification results. This makes it easier to find a backup key or switch when one runs out of credit. See [API Credential Library](./api-credential-profiles.md).
  - `Sub2API` Self-Hosted Site Management: Connect your own Sub2API site with a `Base URL + Admin API Key`, then search, create, edit, delete, reveal, or import API-key accounts from the extension. This currently supports sites without `step-up` enabled; deployments that require admin sign-in, TOTP, or step-up unlocking are not yet supported. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - `OpenRouter` Model Catalog: When you use a saved OpenRouter account, Model List now prioritizes a personalized catalog that reflects the account's provider preferences, privacy settings, and restrictions. If it cannot be loaded, the extension explains the issue and temporarily shows the public catalog so you can keep browsing or retry. See [Model List](./model-list.md).
  - Key Coverage Check: After creating keys for missing groups, you can review and import them directly into a configured self-hosted site. The check now reconciles the actual key resources used by New API-compatible sites, Sub2API, and the newer VoAPI, with clearer covered, repaired, partially completed, blocked, and failed results. See [Key Management](./key-management.md) and [Self-Hosted Site Management](./self-hosted-site-management.md).
  - `Cursor++` Export: Account keys, site keys, and API credentials can now generate Cursor++ provider configurations. Choose the OpenAI Chat, OpenAI Responses, Anthropic, or Gemini protocol, then select models from the discovered list or enter multiple model IDs manually. See [Supported Export Tools and Integration Targets](./supported-export-tools.md).
  - Channel Model Selection: After filtering multiple models, you can select all, invert, or clear the current matches. This makes it faster to add groups such as free or DeepSeek models without selecting them one by one, while selections outside the filter remain unchanged.
- **Bug Fixes:**
  - API Verification: Improved verification for Anthropic, Gemini, and OpenAI-compatible APIs with complete versioned paths. Endpoints that use different authentication headers, streaming thinking responses, or specialized API prefixes can now be checked with the appropriate protocol across model lists, text generation, tool calling, structured output, web search, and CLI compatibility.
  - Settings Page Layout: When the window is narrow, many actions are available, or labels are long, page-header actions now wrap and stay within the content area instead of overflowing horizontally and becoming unreachable.
  - Self-Hosted Site Channels: Model filters and other channel settings are now stored separately for each site type and deployment, preventing channels with the same numeric ID from overwriting one another. Existing settings are migrated when they can be matched safely, and import/export and WebDAV sync preserve this ownership. Single and batch AxonHub imports also use its dedicated editor so native settings are not omitted. See [Data Import and Export](./data-management.md), [WebDAV Backup and Automatic Sync](./webdav-sync.md), and [Self-Hosted Site Management](./self-hosted-site-management.md).

**Location Hints:**
- Personalized catalogs and cache pricing: Under "Settings → Model List", select an OpenRouter account or another account that provides pricing.
- API credential groups: View them under "Settings → API Credential Library"; credentials in the extension popup are also grouped by `Base URL`.
- `Sub2API` self-hosted site: Under "Settings → Settings → Self-hosted AI gateway", select `Sub2API` and verify the configuration, then open "Settings → Channel Management" to manage API-key accounts.
- Import repaired keys: Under "Settings → Key Management", run `Key coverage check`, then review the keys created during this run and choose a target self-hosted site.
- `Cursor++` export: From the export actions for an account key, API credential, or key card, choose `Export Cursor++ provider configuration`.
- Bulk channel model selection: Enter a filter in the model selector while creating or editing a channel, then use the bulk actions above the matching results.

## 3.55.0
- **New Features:**
  - `OpenRouter` Key Management: View key status, credits, and usage by workspace in one place, and create, edit, disable, or delete keys with spending limits and reset schedules. A newly created key's full value is shown only once. Saving it directly to the API Credential Library keeps it available after the dialog closes for quick copying, verification, model lookup, balance/usage checks, and configuration export.
  - `OpenRouter` Model Catalog: After saving an OpenRouter account, you can browse the provider's public model catalog directly in Model List and compare it with models from other accounts. Model cards distinguish the display name from the request model ID and show pricing, context limits, output modalities, and maximum output tokens. The shared public catalog is shown only once across multiple OpenRouter accounts, avoiding duplicate model counts and comparison results. See [Model List](./model-list.md).
  - Multilingual Support: Added Brazilian Portuguese and German interface languages and extension copy. When the browser language matches one of them, the extension selects it automatically; date pickers also accept local formats and common natural-language input, making the extension easier to use in different language environments.
- **Experience Optimizations:**
  - Unified API setup: Guides you through preparing an account or key, configuring the gateway, creating channels, and connecting clients in one clear path. The Overview and related pages show current progress and next steps, making it easier to complete the full setup.
  - Website Verification Assistance: Added the recommended `Automatic` mode. When the browser is in the foreground, verification pages are grouped in a shared window; when it is in the background, the extension prefers inactive tabs to reduce interruptions and window switching. The original three opening methods remain available for manual selection.
  - Key Lists and Quick Actions: Key cards now use a more consistent layout across sites, with details expandable on demand. Account shortcuts show `Copy Key` or `Key List` according to site capabilities, so only currently available actions are offered.
  - Key Coverage Check: The existing check-and-repair flow now also supports `Sub2API`. It checks every group and creates a separate key for each group that is missing one, reducing omissions and duplicate creations.
- **Bug Fixes:**
  - API Credential Library: Fixed configuration issues with custom balance/usage queries. You can now enter a complete query URL and specify a separate credential for it; saved API credentials can also be used for API verification, model lookup, balance/usage queries, and configuration export, so one saved credential can be reused in multiple places without repeated entry.
  - Model List: Fixed models failing to load for some providers with unusual URL formats, making model retrieval more reliable during API verification and configuration export.
  - WebDAV: Fixed backup uploads failing on `OpenCloud` when a newly uploaded file was still being processed. The extension now waits and retries verification, while preserving the existing remote backup if processing times out or fails. See [WebDAV Backup and Automatic Sync](./webdav-sync.md).
  - Toolbar Side Panel: Improved the experience when Chrome / Edge is set to open the `Side panel` after clicking the extension icon. After the browser or extension has been inactive for a long time, a single click now opens it more reliably instead of occasionally opening the popup first or requiring a second click.
  - `New API` Self-Hosted Sites: Added support for the new admin login flow and the additional verification required to view channel keys and other sensitive information. When verification is needed, you can complete it in the extension; keys that arrive later are still displayed correctly, and older sites remain compatible. See [New API Security Verification](./new-api-security-verification.md) and [Self-Hosted Site Management](./self-hosted-site-management.md).

**Location Hints:**
- Unified API setup: Check overall progress under "Settings → Overview"; continue the corresponding steps from "Account Management", "API Credential Library", "Key Management", and "Channel Management".
- `OpenRouter` key management: Under "Settings → Key Management", select an OpenRouter account and workspace to view and manage keys.
- `OpenRouter` model catalog: Under "Settings → Model List", select an OpenRouter account to browse it; choose "All accounts" to compare it with models from other sources.
- Key lists and quick actions: View the consistent key cards under "Settings → Key Management"; you can also use an account row to open `Copy Key` or `Key List`.
- Website verification assistance: Choose `Automatic` under "Settings → Data Refresh → Website Verification Assistance → Opening method".
- `Sub2API` key coverage: Under "Settings → Key Management", run `Key coverage check` and then handle missing keys.
- Multilingual support: Switch manually under "Settings → General → Appearance → Language"; when no language is selected manually, the browser language is matched automatically.
- Balance and usage queries: Configure `Balance/usage query method` when adding or editing a credential under "Settings → API Credential Library".
- Toolbar side panel: Choose `Side panel` under "Settings → General → Click extension icon".

## 3.54.0
- **New Features:**
  - `OpenRouter`: You can now add OpenRouter as an account and view or refresh its balance in the extension. When adding the account, sign in to OpenRouter and let the extension create and save a `Management Key`, or paste an existing key manually. A newly created key is displayed only once. Other features are not currently supported. See [Account Management](./account-management.md).
  - Website Verification Assistance: Independent controls are now available for eight automatic features, including account refresh, check-in, key management, and model sync. You can choose which features may open a temporary verification page. Turning them off can reduce interruptions, but the corresponding features may not complete automatically when a site requires Cloudflare or similar verification; complete it manually or re-enable the control when needed. Actions you start yourself are unaffected, and existing settings are migrated automatically.
- **Experience Optimizations:**
  - `AxonHub` Channel Management: You can now edit more channel settings, including supported models, the default test model, automatic sync and filtering rules, tags, sorting weight, notes, and an additional model prefix, without returning to the AxonHub backend to complete the configuration. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - Invitation Links: When copying invitation links for multiple accounts, queued accounts are no longer reported as timed out before their requests begin, and one slow site will not hold up the entire batch indefinitely. If some accounts fail or time out, links already retrieved are still preserved and returned in account order.
- **Bug Fixes:**
  - New API Account Detection: Added support for the new `rc.22` login flow. Automatic detection can now complete normally after you sign in, without repeatedly asking you to log in or failing after too many attempts. Older New API sites and existing accounts remain compatible. See [Auto-detection Troubleshooting Guide](./auto-detect.md).
  - Dialog Interactions: Selecting text inside a dialog or dragging the pointer onto the outer overlay no longer closes the entire dialog by mistake. Clicking the overlay directly still closes it as expected.

**Location Hints:**
- `OpenRouter` account: Add an account under "Settings → Account Management", enter `https://openrouter.ai`, then create a `Management Key` and run detection, or switch to manual addition.
- Website verification assistance: Adjust the master control, temporary-page opening mode, and individual automatic-feature controls under "Settings → Data Refresh → Website Verification Assistance".
- `AxonHub` channel management: Select and configure `AxonHub` under "Settings → Self-Hosted Site Management", then open "Settings → Channel Management" to view and manage channels.

## 3.53.0
- **New Features:**
  - Invitation Links: You can now copy invitation links directly from an individual account menu or batch selection on supported sites. Clear reasons are shown if a site has not enabled invitations or if retrieval fails, and already retrieved links are preserved during batch copying.
  - Model List: Models are now categorized by provider with matching icons, making it more intuitive to filter and find models from a specific provider. Unrecognized models are grouped under `Uncategorized` without affecting normal viewing or usage. See [Model List](./model-list.md).
  - CC Switch Export: When exporting with CC Switch, you can now select `Grok CLI` and `Hermes` without needing to prepare the corresponding configurations manually. See [Supported Export Tools and Integration Targets](./supported-export-tools.md).
  - Kilo Code Export: `Kilo Code 7.x` now allows selecting and exporting multiple providers and models at once, as well as setting a default provider and model. The existing export options for Kilo Code 5.x and Roo Code remain available. See [Supported Export Tools and Integration Targets](./supported-export-tools.md).
- **Experience Optimizations:**
  - Settings Navigation: Navigating from accounts or API credentials to Key Management or Model List no longer requires leaving the settings page. Using browser forward and back buttons restores previously selected accounts, credentials, or the all-accounts view.
  - Interactive Feedback: Added processing indicators for common actions like saving settings, automatic check-in, model sync, and export configuration to prevent duplicate clicks and operation conflicts.
- **Bug Fixes:**
  - Today's Usage: Sites that do not provide usage statistics are no longer mistakenly calculated as `0`, making it clear whether data is complete and avoiding confusion over actual usage.
  - Add Account: When `Auto-fill Current Page URL` is enabled, newly added accounts automatically apply the site's default authentication method without overwriting an authentication method manually selected by the user. See [Account Management](./account-management.md).
  - Model List: Filtering, price comparison, verification, and key actions now list only groups actually available for the current account, and correctly display real group multipliers such as `0x`. See [Model List](./model-list.md).
  - Site Announcements: Fixed an issue where read announcements became unread again or triggered duplicate notifications after restarting the browser or checking again.
  - Account Detection: Fixed an issue where automatically detecting and importing accounts on certain sites could open a blank window or freeze the browser, ensuring detection prompts remain usable. See [Auto-detection Troubleshooting Guide](./auto-detect.md).
  - Popup Operations: Starting account detection, check-in, refresh, or validation from the extension popup no longer causes the task page to be minimized unexpectedly.

::: warning Browser Compatibility Adjustment
The minimum required version for desktop Firefox has been updated to **104** (Firefox for Android remains at **120**). Users on desktop Firefox versions below 104 should update their browser promptly to ensure the extension functions properly.
:::

**Location Hints:**
- Copy invitation link: Open the action menu for an individual account or select multiple accounts to use bulk actions under "Settings → Account Management".
- CC Switch export: Select the CC Switch export action under "Settings → Account Management", "Settings → API Credential Library", or "Settings → Key Management".
- Kilo Code export: Select the Kilo Code export action under "Settings → Account Management", "Settings → API Credential Library", or "Settings → Key Management".
- Model provider filter: View provider tabs at the top and in each model row under "Settings → Model List".

## 3.52.0
- **New Features:**
  - Site Announcements: When newer New API-compatible sites publish multiple system announcements or additional notes at once, the extension can now retrieve them together, making site notices easier to review. See [Site Announcements](./site-announcements.md).
  - Model List: Added model-capability filters for images, audio, video, PDF, reasoning, tool calling, structured output, and more, with matching capability badges shown on model rows, making it easier to find models suited to a specific task. See [Model List](./model-list.md).
  - API Credential Library: Expiration dates are now easier to enter. Choose from a calendar or common durations, or type `tomorrow`, `in 7 days`, or a specific date instead of adjusting year, month, and day one field at a time in the browser date control. The same options are available when saving credentials from Web AI API verification results. See [API Credential Library](./api-credential-profiles.md) and [Web AI API Sniffing and Verification](./web-ai-api-check.md).
  - Kilo Code Export: Added support for `Kilo Code 7.x`, whose configuration format is incompatible with earlier versions. Selected API credentials or site keys can be downloaded as a settings file ready to import, or the corresponding configuration can be copied when existing settings need to be preserved. The existing Roo Code / Kilo Code 5.x export options remain available. See [Quick Export Site Configuration](./quick-export.md).
- **Experience Optimizations:**
  - Key Creation: New keys now receive a recommended name automatically. If the name has not been edited manually, changing the group also updates it, reducing cleanup after creation. See [Key Management](./key-management.md).
  - Add Account: When auto-detect fails, the extension now provides a troubleshooting guide and clear next steps. If the site is not supported yet, you can request support or save its `Base URL + API Key` to the API Credential Library and continue using it there. See [Account Management](./account-management.md), [Auto-detection Troubleshooting Guide](./auto-detect.md), and [API Credential Library](./api-credential-profiles.md).
- **Bug Fixes:**
  - New API Bulk Import: Key-check results are now more reliable at identifying matching channels and keys, reducing the large number of duplicate channels that could be created by repeated imports. If some preview items still cannot be confirmed, use `Verify and refresh preview` for an additional check. See [Key Management](./key-management.md) and [Self-Hosted Site Management](./self-hosted-site-management.md).
  - WebDAV: Existing backups can now be overwritten correctly when the backup folder uses Chinese or other non-English characters, reducing sync failures caused by folder names. See [WebDAV Backup and Auto Sync](./webdav-sync.md).
  - Browser Compatibility: A key fix targets the known issue in 360 Extreme Browser when "Open a new tab after closing the last tab" is enabled: blank windows could remain after account auto-detection or check-in finished. Related task pages now close correctly when their work is complete.
  - Add and Edit Forms: Using a dropdown, date picker, or combobox in account, API credential, key, and similar forms no longer closes the entire dialog by mistake. Pressing `Esc` now closes the currently expanded selection first.
  - Version Updates: When a store-installed extension detects a newer GitHub release that has not yet reached the browser store, it now clearly shows `GitHub has a newer release, but the store update is not ready yet` instead of incorrectly suggesting an immediate upgrade. See [Installation Channels and Updates](./extension-update-install.md).

**Location Hints:**
- Credential expiration date: Enter it when adding or editing a credential under "Settings → API Credential Library"; it is also available when saving a credential from the Web AI API verification dialog.
- Kilo Code 7.x export: Open a Kilo Code export action under "Settings → API Credential Library" or "Settings → Key Management", then select `Kilo Code 7.x`.
- Model capability filters and badges: View them in the filter area and model rows under "Settings → Model List".
- Site Announcements: View them under "Settings → Site Announcements"; automatic retrieval and notifications can still be managed in settings.
- Alternatives after account detection fails: Shown after adding an account and using auto-detect under "Settings → Account Management".

## 3.51.0
- **New Features:**
  - Data Import/Export: Before importing a backup, you can choose add, replace, or skip separately for `Accounts and bookmarks`, `API Credential Library`, `Channel configurations`, and `User settings`. When migrating data from another device, accounts and credentials are appended by default while current device settings are kept, instead of replacing everything at once. See [Data Import/Export](./data-management.md) and [WebDAV Backup and Auto Sync](./webdav-sync.md).
  - `SharedChat`: Supports account detection, Codex balance/usage refresh, and copying, verifying, rotating, saving, or exporting Codex service credentials in Key Management. See [Account Management](./account-management.md), [Key Management](./key-management.md), and [API Credential Library](./api-credential-profiles.md).
  - New `VoAPI`: Supports account detection, balance/usage refresh, built-in check-in, and key management. See [Account Management](./account-management.md), [Automatic Check-in](./auto-checkin.md), and [Key Management](./key-management.md).
  - `Sub2API`: Account refresh now includes today's request count, token usage, and cost statistics, so daily usage can be checked without returning to the site backend. See [Account Management](./account-management.md) and [Usage Analytics](./usage-analytics.md).
  - External Check-in: Configured external check-in links can now be opened in bulk from check-in run results, or from a single account result row. By default, accounts already marked as externally checked in today are skipped. See [Automatic Check-in](./auto-checkin.md).
  - Languages: Added `Spanish (Latin America)`, which is selected automatically when Spanish is the browser's preferred language.
- **Experience Optimizations:**
  - Self-hosted Site Management: Channel refresh can now be stopped mid-run, so large channel lists, slow backends, or a wrong site selection no longer require waiting for the current refresh to finish. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - Self-hosted Site Management: The channel list now distinguishes `No channels` from `No matching results`, making it clearer whether the site has no channels or the current search/status filters are too narrow. See [Self-Hosted Site Management](./self-hosted-site-management.md).
  - Key Management and Model List: For read-only service credentials, or when the current site does not support creating keys, updating keys, or reading models, the page now explains the available capabilities and provides a feedback entry point. See [Key Management](./key-management.md) and [Model List](./model-list.md).
- **Bug Fixes:**
  - Self-hosted Site Management: Adapted to the newer New API channel status interface, so enabling or disabling channels stays in sync with the backend more reliably.
  - Self-hosted Site Management: Adapted to the newer New API channel edit interface. When no new channel key is entered, the existing key is kept to avoid accidental clearing or save failures.
  - API Requests: When a site clearly returns business errors such as unauthorized access or insufficient quota, the extension now shows the error directly instead of opening an unnecessary temporary verification window.
  - Temporary windows: Temporary windows used for check-in or verification now enable download blocking before opening the target page, reducing the risk of accidental downloads.
  - Automatic Check-in: Daily bulk check-in now processes accounts in batches, reducing failures or unstable results caused by too much concurrency when many accounts are eligible.
  - Automatic Check-in: New API-compatible sites that clearly do not have the current check-in endpoint are now treated as `unsupported` instead of repeatedly trying temporary windows or showing a generic failure.

**Location Hints:**
- Import content selection: Under "Settings → Import/Export", choose a backup file or paste JSON, then select add, replace, or skip for each import section.
- External check-in: Use the bulk action on "Settings → Automatic Check-in", or click `External check-in` in a supported account result row. Ctrl/Cmd opens all, and Shift opens in a new window.
- `SharedChat` / new `VoAPI`: Add the account under "Settings → Account Management" and run auto detection; key-related capabilities appear under "Settings → Key Management".
- New API channel editing and channel refresh: Applies in the channel list and channel edit flow under "Settings → Self-hosted Site Management".

## 3.50.0
- **New Features:**
  - Account Management: You can now scan browser bookmarks and batch-import account sites. Choose the bookmark folder to scan, then review importable, duplicate, and failed sites in one place instead of adding each account manually. See [Account Management](./account-management.md) and [Bookmark Management](./bookmark-management.md).
  - Account List: Each account row now shows its `Site type`, making it easier to confirm which compatible site family an account belongs to and to use site-type filtering in mixed setups. See [Account Management](./account-management.md).
- **Experience Optimizations:**
  - Account Management: Sites that support built-in check-in status now check and show today's status during account refresh automatically, without a separate status-detection switch in the form. Joining daily automatic check-in is still controlled by its own switch. See [Account Management](./account-management.md) and [Automatic Check-in](./auto-checkin.md).
- **Bug Fixes:**
  - `AIHubMix`: Add and edit account flows no longer show built-in check-in status or daily automatic check-in controls when they do not apply, reducing confusion about whether the extension can check in for `AIHubMix` directly. See [Account Management](./account-management.md) and [Automatic Check-in](./auto-checkin.md).
  - API Credential Library: Exporting standalone credentials to `CC Switch`, `CLIProxyAPI`, `Kilo Code`, or `Claude Code Router` no longer mistakenly depends on account context. Credentials with only `Base URL + API Key` can also be exported or imported correctly. See [API Credential Library](./api-credential-profiles.md) and [Quick Export Site Configuration](./quick-export.md).
  - Settings: Fixed cases where quick repeated preference saves could be overwritten by stale state, fail unexpectedly, or show unclear failure copy. If settings changed elsewhere, the page now asks you to confirm before saving again.
  - Self-hosted Site Management: Channel changes now stay in sync more reliably after saving on real sites. `AxonHub` re-reads the channel list after creating, editing, or deleting a channel so later refresh and locate actions do not keep using stale cache; `Octopus` updates created and edited channels in the extension's unified format, reducing cases where the list, status, or follow-up actions still look like old data after a successful save. See [Self-Hosted Site Management](./self-hosted-site-management.md).

**Location Hints:**
- Bookmark batch import: Click `Batch import from bookmarks` under "Settings → Account Management", or open it from the add-account dialog.
- Account site type: Check account rows and the site-type filter under "Settings → Account Management".
- API credential export: Select a credential under "Settings → API Credential Library" and use the target export action.
- Permission onboarding: Bookmark import requests bookmark permission in the import flow; update-time optional permission prompts appear under "Settings → Overview".

## 3.49.1
- **Bug Fixes:**
  - Account auto detection: More `Sub2API` relay sites that changed their page branding or appearance can now be recognized as `Sub2API`, reducing cases where adding an account ends up as an unknown site or another compatible type. See [Account Management](./account-management.md) and [Auto Detect Troubleshooting Guide](./auto-detect.md).
  - Search and selection controls: Searchable dropdowns and multi-selects no longer crash when option names contain quotes, backslashes, plus signs, or similar special characters. They still search by the displayed label and select the correct item.

**Location Hints:**
- `Sub2API` auto detection: Applies when adding an account under "Settings → Account Management" and clicking `Auto Detect`.
- Search and selection control fix: Applies automatically in searchable dropdowns for models, groups, sites, and similar options.

## 3.49.0
- **New Features:**
  - Web AI API Sniffing and Verification: The test dialog now remembers recently used `Base URL` values, so you can choose from suggestions next time instead of pasting them repeatedly. See [Web AI API Sniffing and Verification](./web-ai-api-check.md).
  - Web AI API Sniffing and Verification: When you copy a Key from a web page or chat, common extra spaces, separators, hidden characters, and similar noise are handled automatically, reducing manual cleanup. See [Web AI API Sniffing and Verification](./web-ai-api-check.md).
  - Web AI API Sniffing and Verification: Added `API Key Cleanup Rules`, so you can add your own cleanup rules for fixed extra text and get a warning when a rule is invalid. See [Web AI API Sniffing and Verification](./web-ai-api-check.md).
  - Web AI API Sniffing and Verification: Before saving a temporary test Key to the `API Credential Library`, you can now add tags, notes, and an expiration date directly, so there is less cleanup after saving. See [Web AI API Sniffing and Verification](./web-ai-api-check.md) and [API Credential Library](./api-credential-profiles.md).
  - Web AI API Sniffing and Verification: Test results completed before saving are carried into the new credential, so you do not need to re-run the same test immediately after saving. See [Web AI API Sniffing and Verification](./web-ai-api-check.md) and [API Credential Library](./api-credential-profiles.md).
  - API Credential Library: Credentials can now record an `Expiration Date`, making it easier to see which Keys are long-term, close to expiring, or already expired. See [API Credential Library](./api-credential-profiles.md).
  - Key Management: Each key card can now check API availability and CLI compatibility directly, without copying the Key to another page first. See [Key Management](./key-management.md).
  - Settings: `Click extension icon` can now open the `Options page` by default, making the browser toolbar a direct entry point for users who often work in the full settings view.
- **Experience Optimizations:**
  - Automatic Check-in: For some New API-compatible sites that need a web page to complete check-in, the extension will keep trying when it can. If it cannot finish, it now explains the reason more clearly. See [Automatic Check-in](./auto-checkin.md).
  - Verification flows: Long-running model-list batch verification, API checks, and CLI compatibility checks can now be stopped. Completed results are kept, and unfinished items are marked as stopped.
  - Key Management: `Key coverage check` can be cancelled midway, and you can review the previous check result before deciding whether to run it again. See [Key Management](./key-management.md).
  - Key Management: When repairing missing keys, automatically created key names can be tidied to match the current group, with the result showing whether the rename succeeded. See [Key Management](./key-management.md).
  - Key Management: Sub2API-related key coverage checks now make skipped reasons and available repair entry points easier to understand. See [Key Management](./key-management.md).
  - Account Management: When adding or editing an account, authentication-method help and check-in detection descriptions are clearer, making it easier to distinguish "check status during refresh" from "actually perform check-in." See [Account Management](./account-management.md).
- **Bug Fixes:**
  - Web AI API Sniffing and Verification: Editing copied content without finding new credentials no longer clears the filled `Base URL` / `API Key`; if only one value is found, the other one is kept. See [Web AI API Sniffing and Verification](./web-ai-api-check.md).
  - Account and model key creation: Default keys now use a more suitable name based on the selected group, and Keys created from Model List no longer carry unwanted model limits. See [Account Management](./account-management.md), [Key Management](./key-management.md), and [Model List](./model-list.md).
  - Settings Search: Pressing `Home` / `End` in the search box now moves the text cursor normally, making search terms easier to edit.

**Location Hints:**
- Web AI API Sniffing and Verification: Select text on a web page and use the context menu, or trigger automatic detection on a whitelisted page. Related switches and `API Key Cleanup Rules` are under `AI API Test` in `Settings` on the left navigation of the extension settings page.
- API Credential Library expiration date: Fill it when adding or editing a credential under `API Credential Library` on the left navigation of the extension settings page.
- Key verification and key coverage check: Use them from key cards and the top check entry under `Key Management` on the left navigation of the extension settings page.
- Default target for clicking the extension icon: Choose it under `Settings → General → Click extension icon` on the left navigation of the extension settings page.
- Temporary-page assisted automatic check-in: Applies automatically when running manual or automatic check-in for supported accounts. The global switch is under `Automatic Check-in` on the left navigation of the extension settings page.

## 3.48.0
- **New Features:**
  - Key Management: You can now batch-save selected keys into the `API Credential Library`. This turns keys already organized on a site into reusable `Base URL + API Key` credentials, so you do not need to re-enter them one by one when copying, verifying, viewing models, or exporting them to other tools. See [Key Management](./key-management.md) and [API Credential Library](./api-credential-profiles.md).
  - Model List: Added filtering by latest verification result and sorting by verification duration, making it easier to revisit failed models, find models that have not been verified yet, or prioritize slower models. Batch verification applies to the currently filtered list. See [Model List](./model-list.md).
  - Managed Site Model Sync: Added `Max processing time per channel`. If a single channel takes too long to return results, it is marked as failed and sync continues with the remaining channels, preventing a full sync from being blocked by a few slow channels. See [Managed Site Model Sync](./managed-site-model-sync.md).
  - Version Update Check: Chrome / Edge store-version checks now compare both the latest stable GitHub release and browser store update status. If the browser has a store update ready, you can click `Reload to update` to apply the new version. See [Installation Channels and Updates](./extension-update-install.md).
- **Experience Optimizations:**
  - Web AI API Sniffing and Verification: After the page identifies `Base URL + API Key`, the verification dialog now shows the extracted `API Key` by default, making it easier to confirm the detected value before saving it to the `API Credential Library`. See [Web AI API Sniffing and Verification](./web-ai-api-check.md).
  - Web AI API Sniffing and Verification: You can stop an individual check or the whole group during testing, so services that do not respond for a long time no longer force you to wait for the entire verification run before handling other credentials. See [Web AI API Sniffing and Verification](./web-ai-api-check.md).
  - Managed Site Model Sync: Running progress refreshes more promptly. When automatic sync is disabled, the page now explains that only manual sync will run and provides a shortcut to automatic sync settings, reducing confusion about whether sync is running. See [Managed Site Model Sync](./managed-site-model-sync.md).
  - API Credential Library: When there are no credentials yet, the empty state now suggests saving existing site keys from Key Management and provides a shortcut, making the first credential setup easier to start. See [API Credential Library](./api-credential-profiles.md).
  - Settings navigation: The former "Basic Settings" entry is now named "Settings" and moved into the "System" group. Basic preferences, AI API Test, notifications, and related options remain on the same settings page; only the entry name and location now better match their role.
  - Docs and community: Added a QQ group entry and expanded installation-channel guidance, sponsor usage guides, and recommended-site information, making it easier to find update instructions, community support, or API service references.
- **Bug Fixes:**
  - WebDAV: Directory-style WebDAV URLs are now tested as directories, reducing cases where a usable directory was incorrectly reported as a failed connection. Direct `.json` backup file URLs are still tested as file URLs. See [WebDAV Backup and Automatic Synchronization](./webdav-sync.md).
  - Key Management: When multiple `Cookie authentication` accounts exist under the same site, the key list now preserves each account's own session information, reducing cases where key loading uses another account's login session. See [Key Management](./key-management.md).
  - Account Management: After adding or editing an account, refreshed balance, usage, and sync time now update in the account list and already-open account pages, reducing cases where saved accounts still show old data until a manual refresh. See [Account Management](./account-management.md).
  - Managed Site Model Sync: Channel loading or sync request failures no longer show strange English keys or code-like messages. Errors now fall back to readable localized text. See [Managed Site Model Sync](./managed-site-model-sync.md).

**Location Hints:**
- Batch-save keys: Select multiple keys under "Settings → Key Management".
- Model verification filters, verification-duration sorting, and batch verification: Use them under "Settings → Model List".
- Max processing time per channel, automatic sync guidance, and sync progress: Check them under "Settings → Self-Hosted Site Management → Model Sync Settings" and on the model sync page.
- Store-version update checks: Click `Check now` in the version and update area under "Settings → About".
- Web AI API Sniffing and Verification: Use it after a web page identifies `Base URL + API Key` and opens the verification dialog. Related switches are in the `AI API Test` tab under the left-side `Settings` entry.
- Post-save account refresh: Applies automatically after adding or editing an account under "Settings → Account Management".
- WebDAV connection testing: Use it under `WebDAV Settings` in "Settings → Import / Export".

## 3.47.0
- **New Features:**
  - `Sub2API` Model List: You can now view available models and estimated prices for `Sub2API` accounts in Model List. If an account has multiple API keys, you can also see which models each key can use. See [Model List](./model-list.md).
  - Model List: Added a `Compare Prices` shortcut that switches to a low-price comparison view, helping you compare model prices across accounts and keys faster. See [Model List](./model-list.md).
  - Model List / Key Management: You can now jump from a model to the matching account's keys, and from Key Management back to that account's model list. See [Model List](./model-list.md) and [Key Management](./key-management.md).
- **Experience Optimizations:**
  - Account Management: When adding or editing an account, the account is saved first and balance / usage refresh continues afterward. If the site responds slowly, you no longer need to keep waiting in the save dialog. See [Account Management](./account-management.md).
  - Model List: Model groups and usable keys are shown more clearly. Keys with the same name also show their group, reducing the chance of selecting the wrong key.
  - Crash Recovery: If a page error may be related to browser auto-translation, the extension now guides you to language feedback first; other errors still use the regular issue feedback path, making it easier to choose the right entry.
- **Bug Fixes:**
  - Account Management: Sites that use mixed letter-and-number user IDs can now be saved and edited normally, instead of failing because the user ID is not purely numeric. See [Account Management](./account-management.md).
  - Model List: Single-model verification now prefers a key that actually fits the model. If no usable key exists, the extension prompts you to add a model key first. See [Model List](./model-list.md).
  - Model List: Model verification failures now explain the reason more clearly, reducing cases where you only see a failure without knowing whether to check the account, model, or key. See [Model List](./model-list.md).

**Location Hints:**
- `Sub2API` model viewing, price comparison, and model verification: Use them under "Settings → Model List".
- Account model / key jumps: Use them after selecting a single account in "Settings → Model List" or "Settings → Key Management".
- Text user IDs and background refresh: They apply when adding or editing accounts under "Settings → Account Management".
- Crash recovery guidance: Shown automatically after an extension page crashes.

## 3.46.0
- **New Features:**
  - Key Management: Added a group key audit that checks whether each account group has a usable key, creates missing keys for supported sites, and lists keys whose groups are no longer available so you can review and delete them in one place. See [Key Management](./key-management.md).
  - Key Management: You can now batch import selected keys into `CLIProxyAPI`, with per-key results shown during the import. See [CLIProxyAPI Integration](./cliproxyapi-integration.md).
  - Feedback and languages: The feedback menu, About page, and first-time language selection flow now include a "Request a language" entry, making it easier to ask for missing languages or translation improvements.
- **Experience Optimizations:**
  - Auto Detect: If the extension popup closes during account auto detection, the extension now suggests continuing in the popup or switching to the side panel to finish adding the account, reducing confusion after an interrupted detection flow. See [Auto Detect Troubleshooting Guide](./auto-detect.md).
  - Multilingual display: Extension pages now keep the page language marker aligned with the current UI language, reducing browser auto-translation misjudgments. If a page still cannot display correctly, it provides a reload entry and suggests switching the extension language or disabling browser auto-translation before retrying.
  - Key Management: When managed-site administrator information is not configured, related checks now explain that the setup is optional and send you to a more accurate settings destination.
- **Bug Fixes:**
  - Model List: Restored per-row actions in the "All accounts" view, including key creation, single API verification, CLI verification, copying the site URL, and opening the site. See [Model List](./model-list.md).
  - Model List: Batch verification results now show the source account and site, making it easier to identify which site or account is unavailable. See [Model List](./model-list.md).
  - `Sub2API`: After creating a key, the list now refreshes automatically; after a successful deletion, the key is removed from the local list immediately, reducing manual refreshes and repeated checks.
  - WebDAV: Temporary files used during backup uploads no longer start with a dot, reducing upload failures caused by server-side security policies blocking temporary-file writes. See [WebDAV Backup and Auto Sync](./webdav-sync.md).
  - WebDAV: Connection tests, uploads, and downloads now save the current form changes first; directory URLs are also tested as directories, reducing cases where a valid configuration appears to fail testing. See [WebDAV Backup and Auto Sync](./webdav-sync.md).

**Location Hints:**
- Group key audit and batch import: Use them under "Settings → Key Management".
- `CLIProxyAPI` connection settings: Enter the management API URL and management key under "Settings → CLIProxyAPI".
- Language requests: Submit them from the `Feedback` menu in the extension popup or settings page title bar, from "Settings → About", or during first-time language selection.
- Auto-detect interruption hint: Check it after starting auto detection while adding an account from the extension popup.
- WebDAV settings: Test, upload, or download under `WebDAV Settings` in "Settings → Import / Export".

## 3.45.0
- **New Features:**
  - Product reminders: The extension popup and settings page now include an important-reminders entry for risk notices, service changes, and usage suggestions.
  - Account Management: The account list now includes `Clear sort`, so field sorting can be reset to the default display order in one action. See [Account Management](./account-management.md) and [Sorting Priority Settings](./sorting-priority.md).
- **Experience Optimizations:**
  - Changelog: After an upgrade, the changelog now opens automatically only when the current version has a matching release note, avoiding incorrect changelog opens for rollback, pre-release, or unpublished-note versions.
  - Account Management: When a site is already open in the browser, its matching account is shown higher in the list, making the account related to the current page easier to find. See [Account Management](./account-management.md).
- **Bug Fixes:**
  - Popups and dialogs: Fixed operation toasts that could appear twice while a dialog was open. Success / failure prompts for actions such as adding accounts and saving settings are no longer duplicated.

**Location Hints:**
- Product reminders: Check the extension popup title bar, settings page title bar, or "Settings → Overview".
- Account sorting: Use sorting and `Clear sort` in the "Settings → Account Management" list header; detailed sorting rules can be adjusted under "Settings → General → Sorting Priority".
- Changelog auto-open: Control it under "Settings → General → Changelog".

## 3.44.0
- **New Features:**
  - Settings Overview: The settings page now includes an `Overview` workbench that brings together accounts, API credentials, today's usage, items that need attention, automated tasks, and configuration status, with direct jumps to the pages that need action.
- **Experience Optimizations:**
  - Permission Onboarding: Optional permission explanations and grant entry points are now handled by `Overview`; when the extension needs new optional permissions, it explains the purpose of Cookies, web request observation, notifications, and related permissions in one place. See [Permission Management (Optional Permissions)](./permissions.md).
  - API Credential Library: The add-credential button is now consistently labeled `Save API Key`, better matching the `Base URL + API Key`-only use case. See [API Credential Library](./api-credential-profiles.md).
  - Extension Popup: Statistics on the `API Key` page now wrap on narrow screens, so balance, today's usage, and related metrics no longer crowd each other.
- **Bug Fixes:**
  - WebDAV: Compatible with China Science and Technology Cloud (CSTCloud) overwrite-move failures. The extension now retries replacing the official backup file, reducing upload failures during manual sync or auto sync. See [WebDAV Backup and Auto Sync](./webdav-sync.md).
  - Older Browser Compatibility: Fixed runtime messages that might not receive responses, improving compatibility for cross-entry tasks such as Auto Check-in, Model Sync, WebDAV Auto Sync, notifications, and in-page detection.

**Location Hints:**
- Settings Overview: Open "Settings" to enter `Overview` by default.
- Permission Onboarding: After upgrading, if new optional permissions are needed, check the prompt under "Settings → Overview"; you can also view the full permission status under "Settings → Permission Management".
- API Credential Library: Click `Save API Key` under "Settings → API Credential Library".
- WebDAV Sync: Use `WebDAV Settings` and auto-sync actions under "Settings → Import / Export".

## 3.43.0
- **Experience Optimizations:**
  - AIHubMix: After adding an account, the extension now checks whether tokens already exist first. If tokens are present, it no longer shows the default key creation prompt; if none exist, it still prompts you to create one and displays the one-time full key. See [Account Management](./account-management.md).
  - Auto Detect: When detecting certain AIHubMix page URLs from the extension popup, temporary-window minimization no longer causes the popup to close, making detection more stable. See [Auto Detect Troubleshooting Guide](./auto-detect.md).
- **Bug Fixes:**
  - AIHubMix: Compatible with cases where the site no longer returns the original numeric ID. The account is saved with an available text identifier instead, so adding, syncing, import / export, duplicate detection, pinning, and related flows no longer fail because the numeric ID is missing. See [Account Management](./account-management.md).
  - Account Management: Fixed cookie import potentially using the wrong browser cookie environment when adding a `Cookie Authentication` account from an incognito window or a Firefox container tab.
  - Account Management: Fixed `Use current page`-related prefill sometimes keeping a stale title or URL after fast tab switches, unavailable tabs, or non-webpage addresses.
  - AIHubMix: Fixed inconsistent duplicate-account warnings and current-site detection across `aihubmix.com`, `www.aihubmix.com`, and `console.aihubmix.com`.
  - In-page extension UI: Fixed in-page extension interfaces still showing Chinese after switching the extension language.
  - Cookie Authentication: When multiple accounts on the same site use `Cookie Authentication`, refresh, detection, and related operations now use the Cookie for the current account more accurately.
  - Model List: After creating a model-compatible key, the dialog now waits for the new key to appear in the site response, reducing cases where it still says no compatible key exists or cannot continue copying / managing the key. See [Model List](./model-list.md).

**Location Hints:**
- AIHubMix account saving, cookie import, and current-page prefill: Add an account under "Settings → Account Management".
- AIHubMix default key prompt: Add an `AIHubMix` account with "Automatically create a default token after adding an account" enabled.
- Auto-detect temporary window: Trigger auto detect from the extension popup after entering a site.
- Model-compatible keys: Create or copy a key for a model under "Settings → Model List".

## 3.42.0
- **New Features:**
  - Web AI API Check: Improved automatic detection of `Base URL` and `API Key` from web page content. When multiple candidates are found, you can choose the pair to verify, and the confirmation prompt can open settings or submit issue feedback directly. See [Web AI API Sniffing and Verification](./web-ai-api-check.md).
  - API Credential Profiles: One-time API keys can now be saved directly to `API Credential Profiles` from the dialog, reducing the need to copy them and create a profile manually. See [API Credential Profiles](./api-credential-profiles.md).
- **Experience Optimizations:**
  - Account Management: When adding an account, the default authentication method is selected more accurately from the site URL. AnyRouter accounts now default to `Cookie Authentication`. See [Account Management](./account-management.md).
  - Account Management: When `Cookie Authentication` is selected, the form now explains the required permission and provides a grant entry point, reducing trips back and forth to the settings page. See [Account Management](./account-management.md).
  - Account Management: The duplicate-account warning now includes **`Don't remind me again and continue`**, so you can continue the current add flow and disable future duplicate warnings in one step.
  - Auto Detect: When detection takes too long, the prompt can reload the extension and let you retry directly. See [Auto Detect Troubleshooting Guide](./auto-detect.md).
  - Settings Search: Added searchable entries for notification channels, Import / Export, WebDAV auto sync, and related settings. Results now distinguish between page sections and specific controls, making settings easier to locate.
  - Redemption Assistant: Selected text is now detected after mouse or touch release, making redemption-code capture on web pages more stable.
  - Web AI API Check: Selected text is now detected after mouse or touch release, making API configuration capture on web pages more stable.
- **Bug Fixes:**
  - WebDAV: Backup uploads now write to a temporary file first and verify it before replacing the official backup. If a remote backup is corrupted, you will be prompted to rebuild it from the current device, reducing data risk from interrupted syncs or damaged backups. See [WebDAV Backup and Auto Sync](./webdav-sync.md).
  - New API: Fixed login, check-in, redemption, usage, and related page shortcuts opening the wrong route on sites that use customized theme paths.
  - Key Management: Deleting a key now uses an explicit destructive confirmation dialog, reducing accidental deletion risk.

**Location Hints:**
- Web AI API Check: Select or copy `Base URL + API Key` on a web page and check the confirmation prompt. Related switches are under "Settings → Basic Settings → Web AI API Check".
- One-time API key saving: Use `Save to API Credential Profiles` from dialogs for adding accounts, creating keys, viewing model keys, or copying one-time keys.
- Cookie multi-account permission: Add an account under "Settings → Account Management" and select `Cookie Authentication`.
- Settings Search: Use the search box at the top of the settings page, or press `Ctrl+K` / `Cmd+K`.
- WebDAV fixes and rebuild: Use `WebDAV Settings` and sync actions under "Settings → Import / Export".

## 3.41.1
- **Bug Fixes:**
  - Account Management: Fixed the first add-account auto-detect flow not carrying detected check-in detection and auto check-in settings into the form. You can now confirm whether the account supports check-in, and whether it will join auto check-in, before saving. See [Account Management](./account-management.md).
  - Auto Check-in: Fixed `Quick Check-in` from an account menu being skipped when global auto check-in is disabled. Manual per-account check-ins now run independently from the background schedule switch. See [Auto Check-in](./auto-checkin.md).
  - Auto Check-in: Improved Turnstile handling for New API access-token accounts. The assisted flow now tries an incognito temporary window first and falls back to a normal temporary window when needed, reducing failures caused by mixed login states across multiple accounts.

**Location Hints:**
- Add-account check-in settings: Use auto-detect while adding an account under "Settings → Account Management".
- `Quick Check-in` and Turnstile results: Check "Settings → Auto Check-in" or the account action menu.

## 3.41.0
- **New Features:**
  - AIHubMix: `AIHubMix` accounts can now view available models and prices in Model List, with prices shown from the site's returned per-1M-token rates. When the account-specific model scope cannot be confirmed, a catalog-scope notice is shown so you do not mistake every catalog model as available to the account. See [Model List](./model-list.md).
  - Balance History: Added an optional, off-by-default "Estimated Today's Income" feature. The popup and Balance History can now show site-reported income separately from income estimated from balance changes. See [Balance History](./balance-history.md).
  - Account Management: The add/edit account form now includes an **`Exclude from Today's Income`** switch. Specific accounts can be excluded from today's income totals in the popup, account list, and shared overview without affecting refresh, check-in, or account display. See [Account Management](./account-management.md).
- **Experience Optimizations:**
  - Add Account: Improved the first-step input experience. Authentication method and site URL now adapt to the available width: narrow screens choose the authentication method first and then fill in the site URL, while wider screens keep them side by side, making the add-account flow less cramped.
  - Auto Check-in: When a result fails because Turnstile, PoW, or another web verification step is required, the results table now suggests opening the site and completing verification before retrying, reducing confusion from raw error messages. See [Auto Check-in](./auto-checkin.md).
- **Bug Fixes:**
  - WebDAV: Fixed an issue where deleted accounts or bookmarks could reappear from an older backup after merged sync. Deletion records now participate in later sync merges. See [WebDAV Backup and Auto Sync](./webdav-sync.md).

**Location Hints:**
- AIHubMix Model List: Open "Settings → Model List" and select an `AIHubMix` account as the data source.
- Estimated Today's Income: Enable it under "Settings → Basic Settings → Balance History", then view it in the popup and "Settings → Balance History".
- `Exclude from Today's Income`: Available in the balance statistics section of the add/edit account dialog under "Settings → Account Management".
- Auto Check-in Verification Hint: View it in failed account rows in the Auto Check-in execution results list.
- WebDAV Sync: Use it from `WebDAV Settings` and sync actions under "Settings → Import / Export".

## 3.40.0
::: warning Site Announcement Auto Polling Is Off by Default
Starting in this version, background auto polling for Site Announcements is opt-in: the extension will not proactively visit sites linked to your saved accounts on a schedule unless you explicitly enable it. Existing users will also be migrated to the disabled state after upgrading. You can still click **`Check Now`** manually on the Site Announcements page. To keep scheduled background polling, re-enable it under "Settings → General → Site Announcements" and adjust the polling interval as needed.
:::

- **New Features:**
  - Site Announcements: Added a custom background polling interval from `15` to `1440` minutes, so you can control how often site announcements are checked. See [Site Announcements](./site-announcements.md).
  - Settings Shortcuts: Added title-adjacent settings buttons to standalone pages such as Account Management, Auto Check-in, Balance History, Self-Hosted Site Channels, Model Sync, Site Announcements, and Usage Analytics, so you can jump directly to the related setting.
- **Experience Optimizations:**
  - Site Announcements: The site filter is now searchable and sorted by announcement count, with counts shown in the list, making the right site easier to find when many accounts are configured.
  - Site Announcements: Page descriptions, empty states, and title actions now point directly to automatic polling settings, making the next step clearer when polling is off.
  - Self-Hosted Site Management: Backend configuration is now passed by site type, reducing the risk of using the wrong configuration when switching between self-hosted backends, and sensitive configuration is better protected in diagnostics.
- **Bug Fixes:**
  - Site Announcements: Fixed polling cooldown alignment after browser alarm restoration, so background checks follow the configured interval more accurately.
  - Site Announcements: **`Check Now`** now respects the current filter scope and is disabled while data is loading or when filters have no results, avoiding unnecessary checks for unrelated sites.
  - Site Announcements: Fixed announcement titles with inline HTML being truncated or displayed incorrectly.
  - Settings Search: Corrected the Usage Sync interval search target so search results jump to the actual sync interval setting.

**Location Hints:**
- Site Announcements: Open "Settings → Site Announcements" to view, manually check, and filter announcements.
- Site Announcement Auto Polling: Open "Settings → General → Site Announcements" to enable or disable polling and set the interval.
- Page Settings Shortcuts: Use the gear button next to titles on supported standalone pages.
- Usage Sync Interval: Search for "Usage sync interval" in settings search, or open "Settings → Usage Analytics".

## 3.39.0
- **New Features:**
  - Site Support: Added `v-api` site type support. Accounts can now be detected and managed according to this site's compatibility rules. See [Supported Sites](./supported-sites.md).
  - Site Feedback: Added a "Site Support Request" flow. When auto-detection fails, you can submit feedback with the site URL and error details, and specify the capabilities you want supported, such as balance, keys, models, check-in, or redemption.
  - Interface Language: Added Vietnamese UI support. You can now select `Tiếng Việt` in the language switcher.
  - `Claude Code Hub`: Supports searching provider lists and revealing the real `Key`, making provider management and import-status troubleshooting more complete. See [Self-Hosted Site Management](./self-hosted-site-management.md).
- **Experience Optimizations:**
  - `API Credential Library`: Unified UI wording such as "Save API Key" and "API Credential Library", making it clearer that this area is for saving `Base URL + API Key` combinations for copying, verification, model lookup, and export.
  - Settings Navigation: Settings pages are now grouped by General, API, Automation, Insights, Site Management, and System, with adjusted entry order in the settings page and popup so common pages are easier to locate.
  - Settings Page: Improved the layout of controls such as language, theme, currency, default tab, and task notifications on small screens.
  - Key Management: Improved token card layout on narrow mobile screens, making key information easier to read and copy.
- **Bug Fixes:**
  - Hosted Sites: Improved duplicate channel checks and key matching accuracy, reducing false matches when real `Key` values are hidden or there are many candidate channels.
  - `sk-` Prefix: Copying, display, and matching now normalize optional `sk-` prefixes only for site types that support that semantics. Other sites keep their original key format, reducing false matches caused by format differences.

**Location Hints:**
- `v-api` Accounts: Add or auto-detect accounts under "Settings → Account Management".
- Site Support Feedback: Submit it from the auto-detection failure prompt or the top feedback menu.
- Vietnamese: Select `VI / Tiếng Việt` from the language switcher on any page.
- `API Credential Library`: Use it from the extension popup or "Settings → API Credential Library".
- `Claude Code Hub`: Configure and manage it under "Settings → Self-Hosted Site Management".

## 3.38.0
- **New Features:**
  - AIHubMix: Added `AIHubMix` site support. You can detect and manage AIHubMix accounts, with support for one-time key display, account URL normalization, and the correct sign-in entry. See [Supported Sites](./supported-sites.md).
  - Account Management: Added a foreground token confirmation flow after saving an account. After saving, you can continue creating an API Token, confirming a one-time key, selecting groups, and configuring hosted-site setup, reducing unclear outcomes when background auto-configuration fails.
  - Site Announcements: Added a site announcement center with background polling for new announcements, notification reminders, manual checks, mark-as-read actions, and per-site announcement viewing. See [Site Announcements](./site-announcements.md).
  - Task Notifications: Added Telegram, Webhook, Feishu, WeCom, DingTalk, and ntfy notification channels. You can configure different delivery methods for auto check-in, sync, and other tasks, and send test notifications. See [Task Notifications](./task-notifications.md).
  - Webhook Notifications: Webhook URLs now support template variables such as title, message, task, status, and counts, making it easier to integrate services like Bark that rely on URL parameters.
  - Product Experience Analytics: Added privacy-friendly product analytics foundations to help understand usage of core features and improve future experiences.
- **Experience Optimizations:**
  - Notification Settings: Task notification settings are now grouped under a dedicated entry, with clearer setup guidance, test feedback, and error messages for each channel.
  - WebDAV: Improved status messages for manual upload, import, sync, and settings save actions, making results more compact and easier to understand.
  - WebDAV: Added clearer draft-save guidance, reducing confusion about whether unsaved configuration has taken effect.
  - Add/Edit Account: Auto-detection actions remain available even when the manual form is currently invalid, making it easier to switch to the current login state to complete account details.
- **Bug Fixes:**
  - Auto Detection: Fixed request context handling in incognito and current-tab scenarios, improving auto-detection stability.
  - Content Page: The API check overlay no longer triggers page shortcuts, reducing accidental actions on the target page.
  - WebDAV: Fixed error handling when reading an empty backup before upload.
  - WebDAV: Fixed an issue where manual upload, import, and similar actions could stop working after clicking "Sync Now".

**Location Hints:**
- AIHubMix Accounts: Add or auto-detect accounts under "Settings → Account Management".
- AIHubMix One-Time Key: After saving an AIHubMix account, follow the dialog to create, view, and copy the key.
- Site Announcements: View them under "Settings → Site Announcements", or receive new announcement reminders through background notifications.
- Task Notifications: Configure Browser, Telegram, Webhook, Feishu, WeCom, DingTalk, and ntfy channels under "Settings → General → Notifications".
- Webhook URL Templates: Fill in and test them in the Webhook notification channel settings.
- WebDAV Sync: In `WebDAV Settings` and related manual actions under "Settings → Import/Export".

## 3.37.0
- **New Features:**
  - Settings Page: Added global settings search. You can search pages, settings tabs, and individual settings from the top search box or with `Ctrl+K` / `Cmd+K`; recently visited items are also remembered so configuration is easier to find.
  - Notifications: Added completion notifications for background scheduled tasks. You can control Auto Check-in, `WebDAV` Auto Sync, Model Sync, Usage History Sync, and Balance History Capture separately, and send a test notification to confirm the permission is working.
  - Model Sync: Channel filter rules now support verification probe-based matching, so models can be synced to channels based on capabilities such as text generation, tool calling, web search, and structured output.
  - Bookmarks: When adding a bookmark, you can fill in the current page title and URL with one click, making it easier to save site consoles, docs, or admin pages.
- **Experience Optimizations:**
  - Account Management: The add/edit account form is now split into sections for site information, account authentication, tags and notes, check-in configuration, and balance statistics. On small screens, sections can be collapsed to make long forms easier to complete.
  - Settings Navigation: On desktop, extra settings tabs are automatically collected into a "More" menu, reducing horizontal scrolling and making tabs easier to find.
  - Settings Search: On mobile, the search entry expands after scrolling, making it easier to find settings on small screens.
  - Model Sync: Channel filter rules can now be reordered, making it easier to control matching priority when multiple rules are combined.
  - Multi-select Controls: Multi-select chips support copying text, and large option sets collapse into a bulk action entry to avoid overcrowding rule-editing and similar screens.
- **Bug Fixes:**
  - Channel Management: After starting Model Sync from the channel list, successfully synced channels now immediately refresh their model lists, so you no longer need to manually refresh the page to see the latest results.
  - Auto Detection: Improved site type detection based on login-state error messages and made fallback from background detection to direct detection more stable, reducing cases where compatible sites are incorrectly detected as unknown.

**Location Hints:**
- Settings Search: In the top search box on the settings page, or use `Ctrl+K` / `Cmd+K` to open it.
- Task Notifications: In "Settings → General → Notifications" and "Settings → Permission Management".
- Model Sync Filter Rules: In the global channel filter rules under "Settings → Self-Hosted Site Management → Model Sync Settings", and in per-channel filter rules under "Settings → Channel Management".
- Bookmark Current Page Fill: In the add bookmark dialog under "Settings → Site Bookmarks".
- Account Form Sections: In the add or edit account dialog under "Settings → Account Management".

## 3.36.0
- **New Features:**
  - Account Management: Added a "One-Click Refresh" function for disabled accounts, making it easier to quickly check if accounts have become available again.
  - Key Management: Supports filtering and group selection for multiple accounts, organizing keys more efficiently.
  - Key Management: When batch exporting keys to hosted site channels, you can now directly edit the model list, reducing the need for manual modifications after export.
  - Channel Migration: Added migration support for `AxonHub` and `Claude Code Hub` sites, simplifying cross-site synchronization.
  - UI Optimization: Added a quick feedback entry in the header of the options page, allowing you to quickly go to GitHub to submit an Issue.
- **Experience Optimizations:**
  - Internationalization: Improved localized translations for details such as region tags and telemetry mode tags.
  - UI Display: Increased the maximum display height for dialog result lists and preview lists, providing clearer viewing of long lists.
- **Bug Fixes:**
  - UI Interaction: Fixed an issue where the indeterminate (uncertain) state of checkboxes was not correctly preserved during batch selection.

**Location Hints:**
- Disabled Account Refresh: In "Settings → Account Management", for disabled account entries.
- Key Batch Export and Filtering: In "Settings → Key Management".
- Feedback Entry: In the Header area at the top of the options page.

## 3.35.0
- **New Features:**
  - Hosted Sites: Added `AxonHub` integration settings. You can configure `Base URL`, administrator email, and password within the extension. After verifying the connection, you can directly read, create, edit, and delete AxonHub channels, and import existing accounts/keys as AxonHub channels, and use them as sources or targets in channel migration.
  - Hosted Sites: Added `Claude Code Hub` integration settings. You can configure `Base URL` and administrator token to directly manage the `Provider` list. It also supports importing existing accounts/keys as Claude Code Hub providers, reducing duplicate entries across multiple backends.
- **Bug Fixes:**
  - Import/Export: After importing a backup containing preference settings, the settings state will now be immediately refreshed, and the interface language from the backup will be applied. This reduces instances where old settings or languages are still displayed after import, requiring a manual page reload.
  - Account Management: The descriptions and actual behavior of the `Prioritize Current Login Account` and `Match Open Tabs` sorting/matching rules have been aligned. When you search for an account using a full URL, tab title, or current page related content, relevant accounts are more likely to be correctly identified and ranked higher.

::: tip Scope of Use
`Claude Code Hub` currently does not support `Channel Migration`, `Model Sync`, `Model Redirect`, or full key viewing; `AxonHub` currently does not support `Model Sync` and `Model Redirect` and other New API exclusive operations.
:::

**Location Hints:**
- `AxonHub` / `Claude Code Hub` Integration Settings and Verification: In "Settings → Basic Settings → Self-Hosted Site Management".
- `AxonHub` Channel Management, `Claude Code Hub` Provider Management, and Import to Target Backend: In "Settings → Channel Management" and related import processes.
- Preference Backup Import: In "Settings → Import/Export".
- Account Sorting Priority and Account Search: In "Settings → Account Management".

## 3.34.0
- **New Features:**
  - Model List: Added price comparison capabilities, allowing filtering by billing method, sorting by price, and in the "All Accounts" view, supporting "cheapest first for the same model" to find low-priced models more directly with multiple accounts.
  - API Credentials: Configuration cards now include usage telemetry overview and manual refresh, allowing viewing of health status, balance, daily usage, request count, available models, etc. It also supports automatic recognition by site type or the use of custom read-only query endpoints.
  - Model List: In the "All Accounts" view, added filtering by account, account group, and other dimensions, making it easier to narrow down the scope when there are many sources.
  - Model Verification: Supports batch verification of the current filter results and can be used directly in the "All Accounts" view, making batch troubleshooting of model availability more convenient.
  - Account Management: Added batch selection, batch disabling, and batch deletion for easier organization of large numbers of accounts.
  - Account Management: Supports sorting by `Creation Time` and displays the creation time directly in the list.
  - Automatic Check-in: Failed results now allow direct execution of `Disable Account` or `Delete Account`, enabling in-place handling of abnormal accounts on the results page after troubleshooting, without needing to switch back to account management.
  - Hosted Sites: Even if the current site is not yet fully configured, entries like `Channel Management` and `Model Sync` will be retained, with direct prompts within the page indicating missing configurations and providing links to the setup entry.
  - Account Management: When adding accounts, you can now choose to automatically fill in the current site URL, reducing operational steps.
- **Experience Optimizations:**
  - Account Management: Added a global refresh button at the top of the account management page for one-click refresh of all accounts.
  - Account Management: Drag-and-drop sorting and filtering now have smoother animation experiences.
  - Model List: The "All Accounts" view will more clearly distinguish between "Loading," "Load Failed," and "Format Incompatible" states. Expanded items will also be preserved as much as possible after refreshing, reducing repeated searches.
  - Key Management: When adding keys in the current account or "All Accounts" filter view, the corresponding account will be automatically pre-selected, reducing duplicate selections.
  - Refresh Experience: Multiple settings pages and history pages will try to retain current content when refreshing data, avoiding frequent clearing and reloading, making viewing less interrupted.
- **Performance Optimizations:**
  - Account Management: Optimized the loading performance of large lists, resulting in faster loading speeds when there are many accounts.
- **Bug Fixes:**
  - WebDAV: Compatible with backup download responses that return `206 Partial Content` from some services, reducing instances where downloads are mistakenly marked as failed.
  - WONG Public Welfare Site: Fixed the real key reading method for masked `token`s, restoring normal parsing of related account or key information.
  - Temporary Window Reminder Required: Only prompts for adjustments when account refresh has confirmed the need for temporary window fallback, but the relevant settings are currently disabled or permissions are missing, reducing unnecessary reminders in unrelated scenarios.

**Location Hints:**
- Model Price Comparison, Account Filtering, Batch Verification: In "Settings → Model List".
- API Credentials Telemetry Overview and Configuration: In the cards and add/edit dialogs of "Settings → API Credentials".
- Account Auto-fill on Addition, Batch Management, Creation Time Sorting: In "Settings → Account Management".
- Automatic Check-in Failed Account Handling: In the results list of "Settings → Automatic Check-in".
- Automatic Pre-selection of Account on Key Management Addition: In "Settings → Key Management".
- Hosted Site Missing Configuration Prompt: On the relevant hosted site pages in "Settings → Self-Hosted Site Management".
- WebDAV Backup Synchronization: In the relevant processes of `WebDAV Settings` within "Settings → Import/Export".

## 3.33.0
- **New Features:**
  - Account Addition: When a hosted site configuration is incomplete, you will now be prompted to complete the settings before `Save and Auto-configure`. You can directly jump to the relevant configuration page, reducing the situation where you discover missing configurations only after clicking auto-configure.
  - Hosted Site Verification: The `New API` verification dialog has been changed to an `OTP` style more suitable for CAPTCHA input, making it more convenient to enter one-time verification codes.
  - API Verification Records: Verification history status is now displayed more clearly. When viewing the last verification result in `API Credentials`, Model List, or other locations, it's easier to determine the current status.
  - Hosted Site Settings: Administrator User IDs are now restricted to pure numbers only. Invalid values will be directly intercepted and prompted on the settings page, reducing verification or read exceptions caused by incorrect values.
  - Model List: When no data source is selected, clearer empty state descriptions and next steps are provided, reducing confusion about what to do first after entering the page.
  - Key Management: When there are no keys under an account or key loading fails, clearer empty state prompts are provided, along with options to retry or navigate to relevant pages.
  - Model to Key Dialog: You can now directly jump to the `Key Management` for the corresponding account and quickly filter by account badges to identify the source. This makes it easier to troubleshoot models and keys for a specific account.
  - Update Reminders: Users who manually install packages can now view the differences between the current version and the latest stable version, and directly open the download page or update notes, reducing the chance of staying on an old version unknowingly for extended periods.
- **Experience Optimizations:**
  - In-Page Navigation: For multiple entry points that require jumping from the current flow to the settings, account, or hosted site pages, navigation history is now better preserved, making returning to the previous step more natural.
  - Exit Flow Prompts: Button copy will more clearly distinguish between "Leave Current Flow" and "Continue to Next Step," reducing accidental clicks that lead to leaving the current page.
  - Warning Prompts: Some scenarios described as "partially successful / requires subsequent processing" are now displayed with a unified warning prompt style, accompanied by directly executable follow-up actions.
  - Account Data Reading: Manually fetching account data that takes longer than approximately `20` seconds will now stop, preventing prolonged waiting and preserving any results that can still be saved, reducing instances of being stuck in a waiting state.
- **Bug Fixes:**
  - WebDAV Sync: Before automatic synchronization, the system will make its best effort to upload local changes for deleted accounts, reducing the chance of deleted accounts being reintroduced in other devices or subsequent synchronizations.
  - Account Management: Temporary windows will only be suggested to assist the process when the current environment is genuinely restricted, reducing false alarms.
  - Model List: Restored the original account name badge display, making it easier to identify which account a model originates from when viewing account-sourced models.
  - DoneHub: Compatible with some sites' daily usage query methods, reducing abnormal reads or unstable results.
- **Performance Optimizations:**
  - Data Statistics: Reduced extra requests in the fast path for reading daily usage, lowering the refresh waiting time for some sites.

**Location Hints:**
- Hosted Site Configuration Completion: In the add or edit account dialog within "Settings → Account Management".
- `OTP` Verification and Hosted Site Configuration: In "Settings → Self-Hosted Site Management", within `New API Integration Settings` and related verification dialogs.
- Hosted Site Administrator User ID Validation: In "Settings → Self-Hosted Site Management", within the relevant hosted site settings.
- Model List Empty State and Source Filtering: In "Settings → Model List".
- Key Management Empty State and Quick Jump: In "Settings → Key Management" and the model-to-key dialog.
- Version Update Reminder: In the extension popup or the version number at the top of the settings page, and in "Settings → About".
- WebDAV Automatic Sync: In "Settings → Import/Export", under `WebDAV Settings` and `WebDAV Automatic Sync`.

## 3.32.0
- **New Features:**
  - Automatic Check-in: Each row in the results table can now open its corresponding site directly. If the current site type does not support automatic check-in, the extension now shows a clearer message so you can decide whether to handle it manually or check the site's rules first.
  - New API Hosted Site Verification: If verification finds that `Base URL`, username, or password is missing, you can now fill them in directly inside the verification dialog and continue with `Save and Retry`, without leaving the dialog to go back to the settings page.
- **Experience Optimizations:**
  - Account List Sorting: The default sort priority now gives precedence to the field you actively choose in the list. For example, when sorting by `Balance`, `Spend`, or `Income`, that selection now takes effect before the old manual order. Existing preferences are migrated automatically, so no reconfiguration is required.
- **Bug Fixes:**
  - Account Management: When cookie import runs into missing permissions, the account dialog no longer closes early when redirecting you to `Permission Settings`; after handling permissions, you can continue the current input flow.
  - Automatic Recognition: If the current tab was already open before the extension was installed or updated, automatic recognition now clearly prompts you to refresh the page and provides a one-click refresh action, reducing failures that looked random.
  - Temporary Page / Window Flows: Fixed cases where context was released too early in flows that rely on temporary pages, reducing mid-process failures, closed-page issues, and errors like `No tab with id`.

**Location Hints:**
- Automatic Check-in result quick actions: In each row of the results table under "Settings → Automatic Check-in".
- New API quick config completion: In "Settings → Self-Hosted Site Management" and related `New API` verification dialogs.
- Cookie import permission hints / automatic recognition refresh hints: In the new or edit account dialogs under "Settings → Account Management".
- Sorting priority settings: In "Settings → Account Management → Sorting Priority Settings".

## 3.31.0
- **New Features:**
  - Safari Support: Added Safari installation documentation and release packages for easier installation and use on macOS via Xcode.
  - Account Management: Added an independent advanced filter bar to filter by `Site Type`, `Check-in Status`, `Refresh Status`, and `Account Status`. Each option will also display the count, making filtering more intuitive.
  - Model List: When the model list for a single account fails to load, you can now use an `API Key` from that account to continue loading, reducing the situation where models are completely invisible due to API exceptions.
  - CLIProxyAPI: Added `Connection Detection` in `CLIProxyAPI Settings`. It can automatically check after saving the address or managing keys, or you can manually re-detect.
- **Experience Optimizations:**
  - Hosted Site Channel Import: Clearer prompts will be shown before importing to indicate if the current channel might be a duplicate, reducing the need for post-import investigation.
  - Hosted Site Channel Import: When confirmation is needed, you can now complete verification in the dialog box before proceeding to check for duplicates, without directly blocking the operation.
  - Export to Channel: If models cannot be fetched, the channel dialog will still open normally, prompting you to fill them in manually, rather than interrupting the process due to automatic loading failure.
  - Account Cookie Import: Now distinguishes between reasons like "current site has no readable cookies," "missing cookie permission," and "read failure." When permissions are missing, a prompt will appear in the account dialog, with a direct link to the permission settings page.
  - Channel Management: The channel list now defaults to displaying the most recent records first, making newly created or recently added channels easier to find.
  - Automatic Check-in: Accounts with the `Skipped` status will be moved to the end, making it easier to see frequently used and pending accounts.
  - Operation Prompts: For some operations where the server does not return a prompt message, local success prompts will be added to avoid a lack of feedback after clicking.
  - Multi-language: Restored some missing translations and continued to improve interface copy and error messages in multiple places.
- **Bug Fixes:**
  - Mobile Browser Compatibility: When the browser does not allow creating temporary windows, the process will automatically continue in a tab, reducing instances of clicks having no effect.
  - Sub2API: When creating keys, it is now mandatory to explicitly select a group, preventing the creation of API keys with invalid groups.
  - Page Layout: Fixed the z-index conflict between the channel table operation column and the sidebar mask on the settings page.
  - Changelog Popup: Fixed issues where bottom buttons were easily pushed out or displayed chaotically on small screens.

**Location Hints:**
- Account Advanced Filtering: In the filtering area at the top of the list in "Settings → Account Management".
- Account Key Fallback Loading Models: In "Settings → Model List", after selecting a single account as the data source, if loading fails, you can continue the operation in the error prompt area.
- `CLIProxyAPI` Connection Detection: In "Settings → CLIProxyAPI Settings".
- Hosted Site Channel Import Prompts / Deduplication Verification / Model Preload Failure Prompts: In "Settings → Key Management" or related "Import to Channel" / "New Channel" dialogs.

## 3.30.0
- **New Features:**
  - Channel Management: Added `Channel Migration`, supporting previewing the migration before migrating the current filter results or selected channels to other hosted sites.
  - Hosted Sites:
    - You can now switch the current hosted site type directly in "Settings → Self-Hosted Site Management".
    - `Done Hub` / `Veloera` now support reading real channel keys.
  - CC Switch Export: Added `OpenCode` / `OpenClaw` types.
  - Multi-language: Added Japanese and Traditional Chinese (`zh-TW`) interface languages.
- **Experience Optimizations:**
  - First Use and Interface:
    - Welcome / Permission Guide popups now support direct language selection.
    - Added quick theme and language switching at the top of the settings page.
  - API Verification: Saved `API Credentials` and model verification will now retain the last probe result and timestamp.
  - Resource Usage: Some settings pages, extension popups, and views now use on-demand loading, reducing unnecessary initialization and resource consumption.
- **Bug Fixes:**
  - WebDAV: Compatible with scenarios where Nutstore returns `409 AncestorsNotFound`. These cases will be treated as "remote backup does not exist," reducing false failure reports during initial synchronization or with empty directories.

**Location Hints:**
- Hosted Site Type Switching: In "Settings → Self-Hosted Site Management".
- Channel Migration: In the `Channel Migration` at the top of the "Settings → Channel Management" page.
- CC Switch Export: In the export entry points of "Settings → Key Management" or "Settings → API Credentials".
- Quick Theme / Language Control: On the top right of the settings page; initial language selection will appear in the welcome/permission guide popup when the extension is first opened.
- Last API Verification Result: Can be viewed in relevant verification dialogs and supported `API Credentials` / model verification interfaces.

## 3.29.0
- **New Features:**
  - Automatic Check-in: Added `Batch Open Manual Check-in Pages`, allowing you to open the manual check-in pages for failed accounts all at once, displaying progress, completion, and partial failure prompts. Holding `Shift` while clicking will open them in new windows.
  - Feedback and Support: Added a `Feedback` menu in the extension popup and a `Community Communication Group` entry in the "About" page, which directly links to the community summary page for WeChat group QR codes, Telegram groups, and other communication channels.
- **Experience Optimizations:**
  - Browser Language: Improved compatibility with browser language environments like Traditional Chinese and adjusted the default language fallback logic for more stable language recognition on first launch.
  - Documentation Links: Optimized multi-language document jump rules. Unsupported language environments will now automatically fall back to English documentation, reducing instances of jumping to incorrect language pages.
  - Multi-language: Unified some translation retrieval methods and cleaned up some unused copy to improve the multi-language experience.
- **Bug Fixes:**
  - Sidebar: Fixed an occasional issue where the sidebar could not be opened after clicking the toolbar in Chrome/Edge (MV3).
  - Key Management: When viewing masked keys, a loading state is now displayed, supporting the parsing and display of the complete key. It will not re-request when expanded again.
  - Browser Background: Temporary pages are now cleaned up more promptly when the extension is suspended, reducing issues with temporary page residue.

**Location Hints:**
- Batch Manual Check-in: In the relevant operations for failed accounts on the "Settings → Automatic Check-in" page.
- Community Entry: In the `Feedback` menu in the top right of the extension popup, and in the `Feedback and Support` section of "Settings → About".
- Key Display: In the "Settings → Key Management" key list, click the show/hide button.

## 3.28.0
- **New Features:**
  - API Credentials: Added `Verify CLI Compatibility` operation. During verification, it supports automatic retrieval or manual input of model IDs and clearly indicates if a temporary `API Type` override is currently in use, preventing misinterpretation of one-time test results as saved configurations.
  - API Credentials / Model List: You can now jump from `API Credentials` to the corresponding `Model List` data source with one click. The `Model List` also supports directly using API credentials as a data source to view model directories and verification results without needing to create a site account first.
  - Key Management: `Key Management` now displays hosted site channel status, matching signals, and jumpable entry points. When saving keys to `API Credentials`, clearer names are generated, making future lookup and reuse easier.
  - New API Hosted Sites: Added login auxiliary information (username, password, optional TOTP) and session verification in hosted site configurations. When status verification or reading real channel keys is required, it can be completed directly within the extension.
  - Hosted Site Matching: Channel identification is now based on a comprehensive ranking of `URL`, keys, and models. For scenarios where the backend only returns masked tokens, channel status judgment, copying, and integration operations can still be completed.
  - First Use: The Welcome / Permission Guide popup now includes a language selector, allowing you to switch the interface language upon first opening and remember your subsequent preferences.
- **Experience Optimizations:**
  - Veloera: For scenarios where channel localization and status detection based on `Base URL` are not currently supported, relevant entries will be automatically hidden or disabled with explanations, reducing confusion from clicking and getting no results.
- **Bug Fixes:**
  - Language: Fixed an issue where the browser's detected language was not consistently followed on startup, and synchronized corrections for interface copy and date/time localization.
  - Permission Guide: Optimized the button layout of the permission explanation popup, making it neater and easier to click on small windows or when buttons wrap.

**Location Hints:**
- API Credentials: In "Settings → API Credentials", you can use operations like `Verify CLI Compatibility` and `Open in Model Management`.
- Model List Data Source: In the data source selection area at the top of "Settings → Model List", you can switch to `API Credentials`.
- Hosted Site Channel Status: View the hosted site status and matching prompts for each key in "Settings → Key Management".
- New API Hosted Site Login Auxiliary: In "Settings → Self-Hosted Site Management" under the `New API Integration Settings` area.
- Initial Language Selection: In the welcome/permission guide popup that appears when the extension is first opened.

## 3.27.0
- **New Features:**
  - Account Management: Added filtering by enabled status to the account list, allowing quick switching between `Enabled` / `Disabled` accounts for easier batch management of invalid accounts.
  - Feedback and Support: Added a `Feedback` quick entry in the extension popup title bar, and a `Feedback and Support` section in the "About" page, which directly opens GitHub for issue reporting, feature suggestions, and discussions.
- **Experience Optimizations:**
  - Account Display: When multiple accounts have the same site name, the username will now be automatically appended as `Site Name · Username`, making them easier to distinguish in lists, search results, selectors, and statistics views.
- **Bug Fixes:**
  - Sidebar: Further optimized sidebar detection support. When the browser or mobile environment does not support sidebars, invalid entries will be automatically hidden or fall back to the settings page, reducing instances of clicks having no effect.

**Location Hints:**
- Account Status Filtering: In the filtering area at the top of the list in "Settings → Account Management".
- Feedback Entry: In the `Feedback` button in the extension popup title bar, and in the `Feedback and Support` section of "Settings → About".

## 3.26.0
- **New Features:**
  - Account Management: Added `Locate Corresponding Channel` quick operation, allowing one-click navigation from a hosted site account to the corresponding "Channel Management" list with filters applied. It also supports enabling "Remind before adding duplicate accounts" to reduce accidental additions of duplicates.
  - Duplicate Account Cleanup: Added a `Duplicate Account Cleanup` tool that can scan and delete duplicates by URL source site + user ID, making batch cleanup of duplicate accounts easier.
  - Account Management: The operation menu for disabled accounts now includes a direct delete entry, streamlining the process of cleaning up invalid accounts.
  - API Credentials: The `API Credentials` page now supports direct access from the settings navigation and the extension popup. Exported configurations will also retain token remarks, facilitating migration between different tools.
  - WebDAV: Added synchronization data selection, allowing you to selectively sync shared data like `Accounts`, `Bookmarks`, `API Credentials`, etc., reducing unnecessary overwrites between multiple devices.
  - Sub2API: Added key management support for `Sub2API` accounts, allowing direct viewing, creation, editing, and deletion of keys.
  - CLIProxyAPI: Added Provider type selection during import and automatically standardizes common endpoint addresses, reducing the need for manual URL modifications.
- **Experience Optimizations:**
  - Redemption Assistant: After successful redemption, the account balance will be automatically refreshed, reducing the need for manual refreshes to confirm results.
- **Bug Fixes:**
  - Automatic Check-in: Fixed-time check-ins now have a more stable retry mechanism to reduce missed check-ins due to missed execution windows caused by extension updates or other factors.
  - Automatic Recognition: Fixed an issue where custom check-in configurations might be lost after account re-recognition, preventing accidental configuration loss.
  - Automatic Check-in: Fixed an issue where Turnstile assistance or manual check-in prompts incorrectly used `External Check-in URL` for some accounts. It now always opens the site's default check-in page, reducing instances of jumping to the wrong page or failing to complete check-in.
  - Hosted Sites: When importing or synchronizing data to hosted sites, the target site's default group will be prioritized, reducing anomalies caused by group mismatches.

::: warning Note
- WebDAV's `Synchronize Data Selection` and device-local settings like automatic account refresh will no longer overwrite each other across devices via WebDAV.
:::

**Location Hints:**
- Duplicate Account Reminder: In "Settings → Basic Settings → Account Management" under `Remind before adding duplicate accounts`.
- Duplicate Account Cleanup: In the toolbar of the "Settings → Account Management" page.
- Locate Channel: In the operation menu for a single account in "Settings → Account Management".
- API Credentials: In "Settings → API Credentials"; the extension popup can also switch to the `API Credentials` view.
- WebDAV Synchronize Data Selection: In "Settings → Import/Export" under `WebDAV Settings`.

## 3.25.0
- **New Features:**
  - Automatic Check-in: Supports Cloudflare Turnstile (anti-bot/human verification) scenarios. When a site requires Turnstile verification, it will attempt to complete the verification on a temporary page before proceeding with the check-in, and provide a manually openable check-in link and prompts when necessary.
  - CC Switch: When exporting to `Codex`, the default value for the base address will be automatically appended with `/v1` (if the interface address has not been manually modified), reducing issues with unusable interfaces after direct import.
  - Model Redirect: Added an optional switch `Clean up invalid redirect targets after sync`. This will automatically delete mappings in `model_mapping` that point to non-existent models after model synchronization refresh (a dangerous operation, off by default).
- **Experience Optimizations:**
  - Temporary Windows: More accurately identifies challenge/login pages, reducing misjudgments and unnecessary interruptions.
- **Bug Fixes:**
  - Cookie Authentication: Corrected copy to align with current actual behavior and capabilities, reducing misguidance.
  - Sidebar: Fixed an issue where the sidebar could not be scrolled to see bottom menu items on small windows.

**Location Hints:**
- Turnstile Verification: View new prompts in the execution results of "Settings → Automatic Check-in".
- CC Switch Export: In "Settings → Key Management", select a key and click `Export to CC Switch`, then select `Codex` as the target application.
- Model Redirect Cleanup: In "Settings → Basic Settings → Model Redirect", enable `Clean up invalid redirect targets after sync`.

## 3.24.0
- **New Features:**
  - Changelog: The plugin will no longer automatically open a new tab in the browser after an update. Instead, when you first open the plugin interface, a popup will display the update content within the plugin, with an option to open the full changelog.
  - LDOH: Added a `View in LDOH` (LDOH icon) quick entry to the account list, which directly jumps to LDOH and automatically filters to the corresponding site. When adding an account, an `Open LDOH Site List` entry is also provided to help find sites.
- **Experience Optimizations:**
  - Documentation Links: When opening documentation/changelogs from the plugin, it will automatically jump to the corresponding language version based on the current plugin language.

**Location Hints:**
- Changelog Switch: In "Settings → General → Changelog" under `Automatically display update content after update`.
- Changelog Popup: After updating the plugin, it will automatically pop up the first time you open the "Extension Popup / Settings Page / Sidebar" (once per version).
- LDOH Quick Entry: To the right of the site name in the account list in "Account Management" (LDOH icon, prompt `View in LDOH`); you can also click `Open LDOH Site List` in the add account dialog.

## 3.23.0
- **New Features:**
  - Automatic Check-in: Added `Quick Check-in` to the account operation menu, allowing immediate execution of a check-in for a single account and refreshing its status upon completion.
  - Key Management: Added an `All Accounts` view, aggregating keys by account group for easier cross-account searching and copying.
  - Model Redirect: Added a `Clear Model Redirect Mappings` batch operation, allowing you to select by channel and confirm a quick reset of `model_mapping` (irreversible).
- **Experience Optimizations:**
  - Self-Hosted Site Management: URLs in the channel list are now clickable and search experience has been optimized.
- **Bug Fixes:**
  - Channel Management: Fixed an issue with inaccurate prompt copy for `Priority` in the channel dialog.
  - Model Redirect: Automatic mapping generation now includes a "version guard" to prevent cross-version mismatches.
  - Sidebar: When the runtime environment does not support sidebars, it will automatically fall back to opening the popup/settings page, preventing clicks with no response.

## 3.22.0
- **New Features:**
  - Model List: Added a "Model to Key Mapping" tool (key icon) to check if available keys exist for the current model. If no available keys are found, you can create a default key with one click based on the model's available groups, or enter a custom creation process, with support for one-click key copying.
  - Share Snapshot: Supports one-click sharing of "Overview Snapshot / Account Snapshot". It prioritizes copying the image to the clipboard, and automatically downloads a PNG if that's not supported. Snapshots only contain shareable information (no sensitive fields like `API Key`) and allow one-click copying of the title text.
- **Experience Optimizations:**
  - Disabled Accounts: Automatic refreshes and scheduled tasks for "Balance History / Usage Analysis / Usage Sync" will now automatically skip disabled accounts, reducing invalid requests and errors.
- **Bug Fixes:**
  - Buttons: Fixed an issue where the spinner was not visible on buttons in a "loading" state that also displayed a left-side icon.

**Location Hints:**
- Model to Key Mapping: In "Settings → Model List", click the key icon ( `Model to Key Mapping` ) to the right of the model name.
- Share Overview Snapshot: In the button ( `Share Overview Snapshot` ) on the right side of the title bar of the overview page in the extension popup.
- Share Account Snapshot: In the operation menu for a single account in "Settings → Account Management" ( `Share Account Snapshot` ).

## 3.21.0
- **New Features:**
  - API Credentials: Added an "API Credentials" page suitable for scenarios where you only have a `Base URL` + `API Key` without an account. It supports unified management of tags/remarks, and allows direct availability verification and quick export (e.g., to Cherry Studio / CC Switch / Kilo Code / CLIProxyAPI / Claude Code Router), reducing copy-pasting.
  - Balance History: Added multi-account views (Overview / Account Distribution / Trends) and a unified "Account Summary" table for quick comparison and summary statistics.
  - Self-Hosted Site Management: Added `Done Hub` to hosted sites, supporting configuration of administrator credentials for use in "Channel Management", "Model Sync", and other functions.
- **Experience Optimizations:**
  - Right-Click Menu: "Redemption Assistant" and "AI API Detection" entries can now be enabled/disabled separately. Changes take effect immediately after switching.
  - Copy Key: When an account has no key, the popup provides an entry for "Quickly Create Default Key / Create Custom Key", reducing the need to navigate back and forth.

**Location Hints:**
- API Credentials: In "Settings → API Credentials".
- Balance History: In "Settings → Balance History".
- Done Hub Configuration: In "Settings → Basic Settings → Self-Hosted Site Management", select `Done Hub` and fill in "Done Hub Integration Settings".
- Right-Click Menu Entry Switch: In "Settings → Basic Settings → Check-in and Redemption / AI API Testing", under "Show in Browser Right-Click Menu" respectively.
- Copy Key Popup: Opened by clicking "Copy Key" on pages like "Account Management".

## 3.20.0
- **Experience Optimizations:**
  - Key Management: The group dropdown option when adding a new key now displays both the group ID and description, making it easier to distinguish and select among multiple groups/routes.
- **Bug Fixes:**
  - Account Management: The default for "Automatically create default key after adding account" is now disabled. If you wish to automatically generate a default key after adding an account, please enable it manually in the settings.

**Location Hints:**
- Group ID Display: In "Settings → Key Management", click "Add Key", and view it in the group dropdown option.
- Auto-Create Default Key Switch: In "Settings → Basic Settings → Account Management → API Keys".

## 3.19.0
- **New Features:**
  - Self-Hosted Site Management: Added `Octopus` hosted site support, allowing connection to the Octopus backend and importing account API keys as channels in "Channel Management", with support for fetching available model lists.
  - Key Management: Added "Automatically create default key after adding account" (enabled by default), and a one-click option "Ensure at least one key" to automatically complete default keys for accounts missing them.
  - AI API Testing: "Model List Probing" for interface verification now supports interface types like OpenAI/OpenAI-compatible, Anthropic, Google/Gemini, and provides suggested available model IDs, reducing manual guessing.
- **Experience Optimizations:**
  - Account Management: Enhanced site/account recognition logic to improve stability in multi-account scenarios for the same site.
  - Usage/Log Fetching: Added rate limiting protection for log-related interfaces to reduce errors or triggered site rate limits due to frequent refreshes.
  - Channel Management: Improved duplicate detection when creating channels and added confirmation prompts to prevent accidental creation of duplicate routes.
- **Bug Fixes:**
  - Disable Accounts: Disabled accounts are now automatically filtered out from dropdowns/lists in Key Management and related sections, preventing invalid operations.
  - Language: Fixed an issue where the extension's language setting might affect the webpage's own language value.

**Location Hints:**
- Octopus Configuration: In "Settings → Basic Settings → Self-Hosted Site Management", select `Octopus` and fill in `Base URL` / Username / Password.
- Channel Management Entry: In "Settings → Channel Management".
- Auto-Create Default Key Switch: In "Settings → Basic Settings → Account Management → API Keys".
- One-Click Complete Default Key: In "Settings → Key Management", at the top right, "Ensure at least one key".
- AI API Testing Entry: Right-click menu "Quickly test AI API functionality".

## 3.18.0
- **New Features:**
  - Balance History: Charts now support switching between "Currency Units" (`USD` / `CNY`) and display currency symbols on axes/tooltips. When `CNY` is selected, it will be converted based on the account's "Recharge Amount Ratio" for easier trend viewing and reconciliation by amount.
- **Experience Optimizations:**
  - Tag Filtering: When there are too many tag/account options, it now defaults to "Expand to display," making browsing and selection more intuitive.
  - Tabs: Added left and right scroll buttons to the "Settings" group tabs and "Model List" vendor tabs, making switching easier in narrow windows.
- **Bug Fixes:**
  - Account Management: Site type "Automatic Recognition" is now more accurate, fixing the frequent occurrence of unknown site types in recent versions.

**Location Hints:**
- Balance History Currency Unit: In "Settings → Balance History", in the filter area, "Currency Unit".
- Account Exchange Rate (Recharge Amount Ratio): In "Settings → Account Management" add/edit account form, "Recharge Amount Ratio".

## 3.17.0
- **New Features:**
  - Balance History: Added "Balance History" feature (off by default), which records daily balance and income/expenditure snapshots, viewable in charts for trends. Supports filtering by tag/account and time range, with convenient "Refresh Now / Clear Now" operations.
  - Balance History: Added settings to control enabling, retention days, and "End-of-Day Fetch". Note: If you disable "Show Today's Income/Expenses" and do not enable "End-of-Day Fetch," the "Daily Income/Expenses" chart will have no data.
- **Experience Optimizations:**
  - Channel Management: Optimized the responsive layout and usability of the "Channel Management" toolbar on small screens/narrow windows.
- **Bug Fixes:**
  - Import/Export: Fixed responsive display issues in the export area on some screen sizes.
  - Popups: Fixed layout anomalies where the scrollbar position in popups was incorrect.

**Location Hints:**
- Balance History Switch/Retention Days/End-of-Day Fetch: In "Settings → Basic Settings → Balance History".
- Balance History Chart Entry: In "Settings → Balance History".

## 3.16.0
- **New Features:**
  - Sub2API (JWT Sites): Added Sub2API site type, supporting balance/quota queries. Supports reading login state via "Automatic Recognition" from the console. Also supports the "Plugin Hosted Session (Multi-account, Recommended)" mode, which allows independent authentication renewal for each account, improving the experience for multiple accounts on the same site.
  - Display Settings: Added a "Show Today's Income/Expenses" switch (on by default), which hides and stops fetching statistics like "today's consumption/income," reducing log fetching requests during refreshes.
- **Note:**
  - Sub2API currently does not support site check-in, daily usage, or income-related functions; it only provides basic balance/quota queries. Related functions will be gradually improved based on site capabilities.
  - "Plugin Hosted Session (Multi-account)" saves `refresh_token` as account-private credentials and will be included in exports/WebDAV backups. Please keep your backup files and WebDAV credentials secure.

**Location Hints:**
- Sub2API Addition/Mode Explanation: In "Settings → Account Management", add/edit an account, select Sub2API as the site type; for more detailed steps, see [FAQ](./faq.md) (search for "Sub2API").
- Today's Income/Expenses Switch: In "Settings → Basic Settings → Display Settings".

## 3.15.1
- **Bug Fixes:**
  - Chrome/Edge (MV3): Improved background Service Worker stability, reducing instances where asynchronous timed tasks (WebDAV auto-sync / usage sync / model sync / auto check-in, etc.) are missed due to premature background termination. Restored relevant timed tasks automatically after browser restart.

## 3.15.0
- **New Features:**
  - Bookmark Management: Added "Bookmark Management" for saving quick links to site consoles/documentation/management pages without needing to create a full account. Supports adding/editing/deleting, pinning, tagging, search filtering, and drag-and-drop sorting. The popup now includes an "Account / Bookmark" switch. Bookmark data will be included in backup/restore and WebDAV auto-sync.
- **Bug Fixes:**
  - Account Refresh: Removed duplicate "today's income" fetch requests, reducing unnecessary network calls (some sites already return `today_income` in their refresh interface).
  - Auto Refresh: The minimum refresh interval is now 60 seconds, and the minimum refresh interval protection is now 30 seconds. Old configurations will be automatically corrected to a valid range after updating, and related prompts and documentation have been improved.

::: warning Important: Auto-refresh configuration will be forcibly adjusted
Due to feedback indicating that **overly short auto-refresh intervals can trigger site rate limits and place excessive load on sites**,

v3.15.0 **has forcibly modified auto-refresh configurations**:
- Auto-refresh and refresh on plugin open features have been turned off. If you still need to enable them, you must re-enable them manually.
- The minimum `Refresh Interval` is now 60 seconds, and the `Minimum Refresh Interval Protection` is now 30 seconds. If your pre-upgrade setting was below these thresholds, it will be automatically raised to the minimum value after upgrading. If your previous setting was within the new valid range, it will remain unaffected.
:::

**Location Hints:**
- Bookmark Management: In "Settings → Bookmark Management"; the top of the popup allows switching between "Account / Bookmark".
- Auto Refresh: In "Settings → Basic Settings → Auto Refresh".

## 3.14.0
- **New Features:**
  - Web AI API Functionality Test (Beta): Added a right-click menu option "Quickly test AI API functionality" which opens a test panel directly on the current webpage. Supports filling/pasting `Base URL` and `API Key`, and performs basic capability probes for interfaces like OpenAI-compatible / OpenAI / Anthropic / Google (OpenAI-compatible also supports one-click model list retrieval).
  - (Optional) Automatic Detection: Can be enabled in "Settings → AI API Test" and configured with a URL whitelist. When a usable `Base URL` and `API Key` are detected on a whitelisted page, a confirmation prompt will appear before opening the test panel (off by default, and keys are not saved).
  - Automatic Check-in: The execution results list now includes more troubleshooting prompts, such as "Temporary shield bypass tab manually closed," "Invalid Access Token," and other common exceptions with suggested handling and documentation links.
- **Bug Fixes:**
  - WebDAV: Auto-sync has been migrated from timers to the browser's Alarms API, reducing the probability of missed syncs caused by background hibernation/power-saving policies.

**Location Hints:**
- AI API Test Panel: Right-click menu on any webpage, select "Quickly test AI API functionality"; automatic detection settings are in "Settings → AI API Test".
- Automatic Check-in Prompts: View in the execution results list of "Settings → Automatic Check-in".

## 3.13.0
- **New Features:**
  - Account Management: Added "Check-in Status Expired" prompt. When the "Checked in Today / Not Checked in Today" status is not from today's detection, an orange warning icon will be displayed. Clicking it will refresh the account data with one click, preventing misguidance by old status.
  - Interface: Multi-select controls have been upgraded to more compact selectors (saving space, supporting search, and clearer display of selected items).
- **Bug Fixes:**
  - Veloera: Fixed account data refresh and check-in logic, improving usability.
  - Cookie Authentication: Removed the cookie caching mechanism, reducing anomalies caused by reading old values after cookie updates.

**Location Hints:**
- Check-in Status Expired Prompt: In the account list of "Settings → Account Management", at the check-in icon to the right of the site information.

## 3.12.0
- **New Features:**
  - Key Management: Added "Export to Kilo Code" - generates Kilo Code / Roo Code providerProfiles configurations, supporting copying `apiConfigs` snippets or downloading `settings.json` for import (import is incremental and will not clear your existing providers).
- **Bug Fixes:**
  - Account Management: Fixed layout overflow issues caused by excessively long text in site names, now automatically truncated.
  - Dropdown Selectors: Improved empty state prompts and fixed overflow issues with long option text.

**Location Hints:**
- Export to Kilo Code: In "Settings → Key Management", in the key list, click the Kilo Code icon in the top right of a key.

## 3.11.0
- **New Features:**
  - Self-Hosted Site Management: Added "Duplicate Channel" reminder. When a duplicate/similar channel is detected, a warning dialog will pop up, allowing you to choose to continue creation or cancel (no longer blocking creation with error toasts).
- **Bug Fixes:**
  - Account Management: Fixed layout overflow issues caused by excessively long text in site names, now automatically truncated.

## 3.10.0
- **New Features:**
  - Account Management: When clicking a site link in incognito mode, it will now open within the current incognito window (facilitating maintaining incognito login state).
  - Account Management: Disabled accounts also support clicking site links, making them usable as bookmarks.
  - Usage Analysis: When there is only a single account, the charts and lists will prioritize displaying the site name (instead of the username), making the information more intuitive.
  - Shield Bypass Assistant: The temporary shield bypass window now supports CAP (cap.js) Pow verification, improving pass rates.
- **Bug Fixes:**
  - Redemption Assistant: Prioritizes reading redemption codes from the clipboard, improving trigger accuracy.
  - Toast Layer: Fixed Toaster z-index issues, preventing prompts from being obscured by web pages.

**Location Hints:**
- Site Links: In "Settings → Account Management", click the site name in the account list.
- Shield Bypass Assistant: Refer to [Cloudflare Shield Bypass Assistant](./cloudflare-helper.md).

## 3.9.0
- **New Features:**
  - Account Management: Added "Manual Balance (USD)" field to accounts. When a site cannot automatically fetch balance/quota, you can manually enter it for display and statistics.
  - Account Management: Added "Exclude from Total Balance" switch for accounts, used to remove specific accounts from "Total Balance" statistics (does not affect refresh/check-in functions).
  - Settings: Added "Automatically open changelog after update" switch (can disable the behavior of automatically opening this page after an update).
  - Settings: Added log settings to control whether console logs are output and the minimum log level, facilitating troubleshooting.
  - Automatic Check-in: After execution, relevant data will be refreshed and the interface will be synchronized.

**Location Hints:**
- Add/Edit Account: Open add/edit account in "Settings → Account Management".
- Changelog Switch, Log Settings: Configure in "Settings → General".

## 3.8.0
- **New Features:**
  - Usage Analysis: Added a "Usage Analysis" page to help you visualize usage trends across multiple sites and accounts in charts, allowing you to quickly see "where you're using more / spending more / slowing down," facilitating cost control, reconciliation, and troubleshooting.
  - Dashboard Content: Supports viewing daily overviews (request count, Tokens, quota), model distribution/spending distribution, account comparisons, usage time hotspots, as well as latency trends/histograms, etc.
  - Usage History Sync: Added "Usage History Sync" capability to fetch and save "aggregated usage data" (raw logs are not saved). Supports setting retention days, automatic sync methods, and minimum sync intervals, and viewing sync results and error prompts for each account in "Sync Status".
- **How to Use:**
  - First, go to "Settings → Account Usage", enable "Usage History Sync", set as needed, and click "Sync Now".
  - Then, view charts in "Usage Analysis" in the left menu; click "Export" when you need to retain data or reconcile.

## 3.7.0
- **New Features:**
  - Sorting: The account list now supports sorting by "Income." Priority sorting now includes "Disabled Accounts at Bottom," preventing inactive/invalid accounts from interfering with your daily use.
  - Automatic Check-in: Added "Trigger Today's Check-in Early When Opening Interface" - when opening the popup/sidebar/settings page within the time window, it will automatically attempt to run today's check-in early, without waiting for the scheduled time.
- **Bug Fixes:**
  - Automatic Check-in: Each account will only be checked in once per day. Retries are only for failed accounts, reducing meaningless requests and repeated disturbances.
- **Location Hints:**
  - Sorting Priority: Adjust in "Settings → Account Management".
  - Automatic Check-in Early Trigger/Retry: Configure in "Automatic Check-in" in the left menu.

## 3.6.0
- **New Features:**
  - Account Management: Supports enabling/disabling accounts with one click. Disabled accounts will be skipped by all functions, allowing you to retain data after an account becomes invalid.
  - Tags: Added global tag management and synchronized related interface and interaction optimizations for easier category management of accounts.
  - Popup: Displays the current version number in the title bar and provides a direct entry to this changelog.
  - Quick Export: CC Switch export now supports selecting upstream models, making exported configurations closer to actual usage scenarios.

## 3.5.2
- **Bug Fixes:**
  - Amount Display: Optimized the display strategy for extremely small values to avoid unexpected results due to precision/rounding.

## 3.5.1
- **New Features:**
  - Account Management: Adjusted the position of the "Auto Check-in" switch (moved above the custom check-in URL) for more intuitive configuration.
  - Interface: Removed the gradient background from dialog title icons for a cleaner, more unified visual appearance.
- **Bug Fixes:**
  - Key List: Fixed an issue where closing the dialog while expanding key details would cause a white screen.

## 3.5.0
- **New Features:**
  - Automatic Recognition: Added a "Slow Detection" prompt and related documentation links to help users troubleshoot and resolve issues.
  - Batch Open External Check-in: Supports opening all in new windows, making batch closing easier and reducing interference.
- **Bug Fixes:**
  - Batch Open External Check-in: The process has been refactored to execute in the background service, ensuring correct opening of all sites in pop-up scenarios.

## 3.4.0
- **New Features:**
  - CLIProxy: Enhanced model mapping configuration to directly select upstream models, facilitating more precise model mapping.
- **Bug Fixes:**
  - API: Ensured that access keys always have the `sk-` prefix, preventing recognition/copying issues due to inconsistent formats.

## 3.3.0
- **New Features:**
  - Automatic Check-in: Added "Username" information to account recognition, making it easier to distinguish accounts in multi-account scenarios.
  - External Check-in: Supports batch triggering of external check-ins, reducing the number of individual operations.
  - Auto Refresh: The minimum refresh interval no longer has a maximum limit, allowing larger minimum intervals to be set for controlling refresh frequency.
- **Bug Fixes:**
  - Clipboard Reading: Tightened trigger conditions to reduce accidental triggers in non-copying scenarios.
  - Redemption Assistant: Validates all redemption codes before displaying popup prompts, reducing invalid redemption notifications.
  - Storage: Write operations now include write locks to improve data consistency during concurrent writes.
  - Interface: Adjusted localization copy for "Copy Model Name".

## 3.2.0
- **New Features:**
  - The "Model List" page now includes an "Interface Availability Test" (Beta) for quickly confirming if the current key is usable with a specified model (e.g., text generation, tool/function calling, structured output (returning JSON structure), web search (Grounding), etc.).
  - The "Model List" page now includes a "CLI Tool Compatibility Test" (Beta) that simulates the tool calling process for Claude Code / Codex CLI / Gemini CLI to evaluate interface compatibility within these tools.
  - The "About" page now includes "Rate and Download": Automatically detects the current store source (Chrome / Edge / Firefox) and provides one-click rating and download entry points for other stores.
- **Bug Fixes:**
  - When site refresh encounters an HTTP error, the health status will now display the status code and error reason, facilitating problem localization.
  - In sidebar mode, the "Open in Sidebar" button is no longer displayed to avoid duplicate openings.

## 3.1.1
- **Bug Fixes:**
  - Expanded site access permissions (`host_permissions: <all_urls>`) to reduce Cookie acquisition failures due to insufficient permissions.

## 3.1.0
- **New Features:**
  - Added administrator credential filling guidance in self-managed API settings.
  - Redemption Assistant now supports batch redemption and single code retries.

## 3.0.0
- **New Features:**
  - Supports multiple cookie-authenticated accounts for a single site, allowing them to coexist normally with all functions available. This is mainly for sites like AnyRouter that only support cookie authentication.
  - Supports setting proxy, models, and model alias lists when exporting CLIProxyAPI.
  - Separated site check-in and custom check-in logic, so they no longer affect each other.
- **Bug Fixes:**
  - Fixed an issue with incorrect web path redirection for manual check-ins on New-API sites.

## 2.39.0
- Automatically detects and modifies the check-in support status of account sites during account data refresh.
- Automatically opens the changelog page and anchors to the corresponding version number upon version update.

## 2.38.0
- Supports drag-and-drop sorting for pinned accounts.
- Supports keyboard navigation for the Redemption Assistant:
  - Directly select specific redemption accounts using the up/down arrow keys.
  - Press Enter to confirm redemption.
- Added prompts to temporary shield bypass tabs, explaining that the tab originates from this plugin and its purpose.
- Improved shield bypass window display: single window with multiple tabs, meaning short-term requests will reuse the same window to minimize interference.
- Supports check-in status detection and automatic check-in for New-API site accounts.

## 2.37.0
- Optimized user experience for New-API channel management.
- Added more lenient detection options for redemption code formats, correctly identifying redemption codes with custom formats and popping up the Redemption Assistant.
- Fixed some known issues.

## 2.36.0
- Supports quick navigation to specific channels for management.
- Fixed an issue that would reset channel model sync times.

## 2.35.1
- Fixed an issue that would reset automatic check-in execution times.
- UI optimizations.

## 2.35.0
- Added optional clipboard read permission to prompt for redemption when copying any potential redemption code.
- Added cdk.linux.do to the default URL whitelist for the Redemption Assistant.

## 2.34.0
- **New Features:**
  - You can now customize the behavior when clicking the plugin icon, choosing to open the popup or the sidebar.
- **Bug Fixes:**
  - Fixed an internal error when comparing account IDs.
  - Ensured all temporary contexts are closed correctly.

## 2.33.0
- **New Features:**
  - Introduced "Temporary Context Mode" for more effective bypassing of website protections.
  - API error messages are now internationalized.
  - Optimized website type detection, which can now be identified by the title of temporary windows.
  - Added optional permission status tracking.
- **Bug Fixes:**
  - Added validation information for refresh interval settings.
  - Fixed development dependency issues.

## 2.32.0
- **New Features:**
  - Model redirects are now smarter, supporting version numbers represented by hyphens and dots.
  - Added the ability to redeem directly through the right-click menu after selecting text.
  - Automatic check-in is enabled by default, and the check-in time window has been extended.

## 2.31.0
- **New Features:**
  - Enhanced Cookie isolation for temporary windows, improving security.
  - Check-in operations can now be quickly performed within the popup.
  - The Redemption Assistant now includes a URL whitelist feature, giving you better control over which websites can use it.

## 2.30.0
- **New Features:**
  - Added check-in support for Wong sites.
  - Added check-in support for AnyRouter sites.
  - Optimized detection capabilities for Cloudflare challenge pages.
  - WebDAV backups now support encryption, and recovery includes a decryption retry popup. Your WebDAV configuration will be preserved.

## 2.29.0
- **New Features:**
  - Integrated Claude Code Router.
- **Bug Fixes:**
  - Fixed an issue with website cookie interception during automatic detection.
  - Optimized the centering of blank status content in Firefox.
  - Migrated the Switch component to a custom implementation for improved compatibility and stability.

## 2.28.0
- **New Features:**
  - Introduced the "Hosted Site" service, laying the groundwork for future site integrations.
  - Added support for Veloera sites.
  - Updated the term "New API" in settings to "Hosted Site" for clarity.
- **Bug Fixes:**
  - Optimized translation text and removed redundant fallback strings.

## 2.27.0
- **New Features:**
  - Account health status now includes more detailed codes to help you understand specific issues.
  - Temporary window bypass feature now includes a health status indicator.
  - Optimized the description of bypassing website protections for better clarity.
  - Added a notification system for temporary window bypass failures.
- **Bug Fixes:**
  - Ensured consistency in token selection strategy.
  - Fixed display issues with Firefox pop-up prompts in Chinese settings.
- **Performance Optimizations:**
  - Improved the performance of the sorting function.

## 2.26.0
- **New Features:**
  - Added a model pricing cache service to speed up data loading.
  - Added an account overview bar at the top of the model list for quick viewing.
  - Model pricing information for multiple accounts can now be displayed simultaneously.
  - Introduced new command and dialog UI components.
  - Added a searchable selection component to improve selection efficiency.
- **Bug Fixes:**
  - Added a customizable loading animation (spinner) property to the button component.

## 2.25.0
- **New Features:**
  - Added a new user guide card when the account list is empty.
  - When the pin/manual sort feature is disabled, related UI elements will be automatically hidden.
  - You can now manually drag and drop to sort the account list.
- **Bug Fixes:**
  - Fixed an issue where the tag array could be empty when updating an account.

## 2.24.0
- **New Features:**
  - Updated application description and about page content.
  - Extension name now includes a subtitle.
  - Tag filters now have visibility control based on line count.
  - WebDAV connection tests now support more success status codes.
- **Bug Fixes:**
  - Removed extraneous periods from the end of JSON strings.

## 2.23.0
- **New Features:**
  - Enhanced account tagging functionality.
  - Temporary window bypass feature now supports more intelligent judgment based on error codes.

## 2.22.0
- **New Features:**
  - Account management now includes a tagging feature for classifying accounts.
  - The Redemption Assistant popup UI now supports lazy loading and fixes issues that could cause website style conflicts.
  - Added global channel filters and JSON editing mode.

## 2.21.0
- **New Features:**
  - Integrated CLIProxyAPI and related settings.
- **Bug Fixes:**
  - Removed duplicate "Checked in Today" checks from automatic check-in.
  - Simplified and fixed the temporary window capture logic.
  - Restored parsing of search parameters in URL query strings.

## 2.20.0
- **New Features:**
  - Added permission guidance upon first installation for easier understanding of required permissions.
  - Cookie interceptor headers can now be controlled via optional permissions, improving cross-browser compatibility.
- **Bug Fixes:**
  - Fixed an issue with operation buttons overflowing in the account dialog.
  - Redemption amount conversion coefficients now use constants for improved accuracy.
  - Limited the Cookie interceptor to use only in Firefox browsers.

## 2.19.0
- **New Features:**
  - Added loading status and prompts during the redemption process.
  - Removed clipboard reading functionality from the Redemption Assistant.
- **Bug Fixes:**
  - Added missing backend error message translations.
  - Prevented concurrent initialization and race conditions in services for improved stability.
  - Resolved intermittent "Unable to establish connection" errors.
  - Prevented race conditions during the destruction of temporary window pools.

## 2.18.0
- **New Features:**
  - Added protection settings for the temporary window bypass feature.
  - Added documentation for the Redemption Assistant feature.
  - Firefox browsers now support WebRequest-based Cookie injection.
  - The redemption feature now supports themes and optimized prompt messages.
  - Redemption prompts now include source information and links to settings.
- **Bug Fixes:**
  - Fixed path issues with Tailwind CSS files.

## 2.17.0
- **New Features:**
  - Added an automatic pop-up prompt for one-click redemption.
  - Unified the data format for import/export and WebDAV backups using a V2 versioning scheme for improved compatibility and stability.

## 2.16.0
- **New Features:**
  - Added a warning prompt when creating accounts on Firefox desktop.
  - API model synchronization now supports a channel filtering system.

## 2.15.0
- **New Features:**
  - The MultiSelect component now supports parsing comma-separated strings.
- **Bug Fixes:**
  - Ensured caching only occurs during complete channel data synchronization.
- **Performance Optimizations:**
  - Optimized upstream model caching logic.

## 2.14.0
- **New Features:**
  - Site metadata is now automatically detected during refresh.
  - When automatic check-in fails, retry and manual check-in options are now available.
  - Enhanced automatic check-in functionality, including retry strategies, skip reasons, and account snapshots.
  - Optimized the execution method for automatic check-in to use concurrency for improved efficiency.
- **Bug Fixes:**
  - Fixed the default behavior issue with the `autoCheckInEnabled` flag.

## 2.13.0
- **New Features:**
  - Added "Self-Hosted Site Management" functionality.
  - Added a "Warning" button style.
  - Introduced Radix UI components and Tanstack Table for improved interface aesthetics and functionality.
- **Bug Fixes:**
  - Fixed incorrect display and sorting of model counts in the channel table.

## 2.12.1
- **Bug Fixes:**
  - Fixed unnecessary reloading of channels when manually selecting tabs.
  - The "New API Model Sync" option is now hidden in the sidebar when the configuration is invalid.

## 2.12.0
- **New Features:**
  - "New API Model Sync" now includes an allowlist filtering feature for models.
  - The sidebar now supports collapsing/expanding with smooth animations.

## 2.11.0
- **New Features:**
  - Account management functionality has been enhanced with search and navigation optimizations.
  - Added CC Switch export functionality.
- **Bug Fixes:**
  - Fixed logical errors in automatic check-in status.

## 2.10.0
- **New Features:**
  - Browser messages now support exponential backoff retry mechanisms for improved communication stability.
  - Model synchronization now includes a manual execution tab and supports channel selection.
- **Bug Fixes:**
  - Ensured that missing fields in user preferences are populated with default values.

## 2.9.0
- **New Features:**
  - Added Cloudflare challenge detection and automatic temporary window bypass attempts when encountering protection.
  - Introduced a temporary context management system.

## 2.8.1
- **Bug Fixes:**
  - Model names now support date suffix patterns like "month-day" and "month_day".
  - Optimized the positioning and accessibility of dropdown menus in multi-select components.

## 2.8.0
- **New Features:**
  - Added fault tolerance mechanisms for partial account updates.
  - Account information can now be saved even if data retrieval fails during manual account addition.
  - The settings page now includes a "Settings Section" feature, allowing settings to be reset by section.

## 2.7.1
- **Bug Fixes:**
  - Fixed an issue where redirected models were not appearing in the model list during API sync.

## 2.7.0
- **New Features:**
  - The account dialog can now dynamically update site data for new accounts.
- **Bug Fixes:**
  - Hidden the password visibility button in Edge/IE browsers.

## 2.6.1
- **Important Update (Internal):**
  - User preferences like `newApiModelSync`, `autoCheckin`, and `modelRedirect` are now mandatory to ensure completeness of default configurations.
- **Bug Fixes:**
  - Enhanced the robustness of configuration migration checks.
  - Fixed the issue of missing "New API Preferences" in configuration checks.
  - Corrected the sorting logic for check-in requirements.
  - Prevented unnecessary WebDAV configuration resets during configuration migration.

## 2.6.0
- **New Features:**
  - The user interface for "New API Channel Import" has been optimized, supporting key switching and batch model selection.
  - Model mapping now uses a multi-stage standardization process for improved accuracy.
- **Bug Fixes:**
  - Model name standardization is now consistent with the Veloera backend and preserves hyphens.
  - Resolved browser storage quota issues and improved model matching.

## 2.5.0
- **New Features:**
  - Added support for the Neo-API site type.
- **Bug Fixes:**
  - Fixed Base64 encoding issues when generating CherryStudio URLs.
  - Removed redundant account fetching and token verification from the channel dialog for improved efficiency.

## 2.4.1
- **Bug Fixes:**
  - Ensured that the settings page always opens in a new tab.

## 2.4.0
- **New Features:**
  - The auto-import feature now integrates the "New API Channel" dialog.
  - Added basic support for RIX_API.
  - The multi-select component now supports a collapsible selected area and optimized input experience.
- **Bug Fixes:**
  - Optimized the retry mechanism and added user feedback.
  - Optimized the performance of the multi-select component with a large number of selections.

## 2.3.0
- **New Features:**
  - Added account pinning and unpinning functionality, with pinned accounts prioritized in sorting.
- **Bug Fixes:**
  - Reduced the size of the pin icon and fixed configuration migration version issues.
  - Optimized sorting configuration by increasing the priority of the current site condition.

## 2.2.1
- **Bug Fixes:**
  - Removed the `isDetected` check for the auto-configuration button.
  - Ensured that the account detection correctly refreshes when displayed data changes.
  - Fixed an issue where Access Tokens were no longer required for Cookie authentication types.

## 2.2.0
- **New Features:**
  - The Automatic Check-in feature now includes a results/history interface and optimized default settings and user experience.
  - Implemented daily site automatic check-in, supporting time window settings and status display.
- **Bug Fixes:**
  - Fixed case sensitivity issues in automatic check-in status detection.
  - Handled edge cases in check-in time window calculations.

## 2.1.0
- **New Features:**
  - The account list now includes username search and highlighting functionality.
- **Bug Fixes:**
  - Added configuration validation warnings when API settings are missing.
  - "New API" functionality now includes configuration validation assistance and internationalized error messages.

## 2.0.0
- **New Features:**
  - The "New API Model Sync" filter bar now includes execution statistics.
  - Each row in the results table now includes a sync operation button.
  - Implemented the initial service, backend logic, and settings interface for "New API Model Sync".
- **Bug Fixes:**
  - Row retry operations now only update the target and progress UI.
  - Updated channel list response handling and types.

## 1.38.0
- **New Features:**
  - Accounts with custom check-in or redemption URLs set can now be pinned.
  - Added custom redemption and opening tab matching as sorting rules.
- **Bug Fixes:**
  - Ensured deep copying of default sorting rules.
  - New sorting conditions are disabled by default after migration.

## 1.37.0
- **New Features:**
  - Account search functionality has been enhanced to support multi-field composite searches across UI interfaces.
  - Added the "Open Sidebar" functionality.
- **Bug Fixes:**
  - Added translation for the "Clear" operation.

## 1.36.0
- **New Features:**
  - Accounts can now be configured with redemption page paths and support redirection.
  - After check-in, you can choose whether to automatically open the redemption page.
  - Supports opening both check-in and redemption pages simultaneously.
- **Bug Fixes:**
  - Updated API route paths for multiple sites.

## 1.35.0
- **New Features:**
  - The check-in icon has been updated to a "Yen" icon for better clarity.
- **Bug Fixes:**
  - Custom check-in accounts now have their check-in status reset daily.
  - Fixed the default value issue for the `isCheckedInToday` flag.

## 1.34.0
- **New Features:**
  - WebDAV now supports automatic synchronization of account data with a merge strategy.
- **Bug Fixes:**
  - Replaced `chrome.runtime` with `browser.runtime` for improved cross-browser compatibility and optimized error handling.

## 1.33.0
- **New Features:**
  - Introduced a reusable `AppLayout` component for improved interface consistency.

## 1.32.1
- **Bug Fixes:**
  - Fixed an issue with incorrect width of the right content container on small screens.

## 1.32.0
- **New Features:**
  - Improved the layout and responsiveness of the account management interface.
  - Added configurable React DevTools auto-plugin and caching.
- **Bug Fixes:**
  - Fixed the `z-index` issue of the mobile sidebar overlay.
  - Buttons, cards, and icons now support responsive resizing.

## 1.31.0
- **New Features:**
  - Added a "Create Account" button to account management and optimized the layout.
  - Added "Usage Logs" functionality to account management.
  - Sorting priority settings now support drag-and-drop auto-saving, removing the manual save button.
- **Bug Fixes:**
  - Updated the size and accessibility labels for SiteInfo icon buttons.

## 1.30.0
- **New Features:**
  - Replaced the dialog component with a custom `Modal` component for improved consistency.
  - Introduced a comprehensive set of UI components for enhanced interface aesthetics and development efficiency.
- **Bug Fixes:**
  - Corrected check-in logic and sorting priorities.
  - Optimized the transparency and layering of the mobile sidebar overlay for a better user experience.

## 1.29.0
- **New Features:**
  - Popups now support detection and automatic closing.
  - Popups now feature responsive mobile layouts to avoid the need for zooming on mobile devices.

## 1.28.0
- **New Features:**
  - Implemented cross-platform intelligent automatic detection functionality.
  - Migrated `chrome.*` APIs to `browser.*` APIs for enhanced cross-browser compatibility and optimized error handling.
  - Fully ensured functional compatibility and user interface design on mobile devices.
- **Bug Fixes:**
  - Fixed `tabId` parsing issues after window creation.
  - Prevented rotation animations on button borders during refresh.

## 1.27.0
- **New Features:**
  - After successful automatic configuration to New API, the account dialog will automatically close.
  - Implemented dynamic loading of localization resources for improved internationalization support.
- **Bug Fixes:**
  - Added internationalization support for error messages.
  - Fixed syntax errors in currency switching templates between Chinese and English.

## 1.26.0
- **Bug Fixes:**
  - Account error messages are now internationalized.
  - Replaced hardcoded Chinese text in `newApiService` with internationalization keys.

## 1.25.0
- **New Features:**
  - Improved the accessibility of the WebDAV settings form.
- **Bug Fixes:**
  - Replaced hardcoded Chinese text in the `TokenHeader` prompt with translation keys.

## 1.24.0
- **New Features:**
  - Added health status translation keys and refactored error messages.
  - `dayjs` localization now updates with language switching.

## 1.23.2
- **Bug Fixes:**
  - Fixed logic errors in CNY currency conversion.

## 1.23.1
- **Bug Fixes:**
  - Amount extraction now supports exchange rate conversion.

## 1.23.0
- **New Features:**
  - Added Chinese and English localization support.
  - Added language switching functionality and support for Suspense loading.
- **Bug Fixes:**
  - Completed internationalization of remaining hardcoded text.
  - Fixed the issue where a success message was still displayed when refreshing without any accounts.

## 1.22.0
- **New Features:**
  - Accounts now include a "Today's Total Income" field and an income display interface.
  - Supports redemption code recharge types.
- **Bug Fixes:**
  - Fixed rendering logic for custom URL check-in interfaces.
  - Corrected check-in field names and return structures.

## 1.21.0
- **New Features:**
  - Added favicon and extension icons for popup, settings, and sidebar pages.
  - Added keyboard shortcuts for sidebar and popup operations.
  - Migrated the underlying framework from Plasmo to WXT, offering better performance and development experience.

## 1.20.0
- **New Features:**
  - Balance and health status indicators now include a refresh function.
  - Operation button UI has been unified and optimized, supporting intelligent key handling.

## 1.19.0
- **New Features:**
  - All components now support dark mode.
  - Implemented a theme system supporting dark, light, and system-following modes.
- **Bug Fixes:**
  - API configuration interfaces now require the `authType` field.

## 1.18.0
- **New Features:**
  - Accounts now include a custom check-in button (with a Yen icon).
  - Implemented a versioned configuration migration system to ensure compatibility during updates.
  - Sorting functionality now includes custom check-in URLs as sorting conditions.
- **Bug Fixes:**
  - Fixed an issue where custom check-in URLs were not correctly passed to the handler.

## 1.17.0
- **New Features:**
  - Accounts now support selecting authentication types.
  - Added an "No Authentication" type to API authentication options.
  - Migrated the tooltip component to the `react-tooltip` library, resolving overflow display issues.

## 1.16.0
- **New Features:**
  - "New API" functionality now supports automatic account configuration.
  - Site accounts now support check-in functionality.
  - Implemented a customizable sorting priority system.

## 1.15.0
- **Bug Fixes:**
  - Fixed an issue where unnecessary updates and notifications were triggered even when values had not changed.

## 1.14.0
- **New Features:**
  - Added tab activation and update listeners for automatic detection.

## 1.13.0
- **New Features:**
  - Added "New API" integration, supporting token import.
  - Added "New API" integration settings in preferences.
  - Added password visibility toggle functionality.

## 1.12.1
- **Bug Fixes:**
  - Moved default sorting values to `UserPreferencesContext`.
  - Fixed potential rendering issues when loading preferences.

## 1.12.0
- **New Features:**
  - Account sorting now includes health status priority.
  - Health status now includes more detailed reason information.

## 1.11.0
- **New Features:**
  - Refresh functionality has been enhanced to support detailed status tracking.
  - Added a minimum refresh interval to prevent frequent requests.

## 1.10.0
- **New Features:**
  - Key copying functionality now includes Cherry Studio integration.

## 1.9.0
- **New Features:**
  - Added OneHub token management and data retrieval functionality.
  - Added user group data transformation and API integration.
  - Implemented model retrieval functionality for OneHub sites.

## 1.8.0
- **New Features:**
  - Account management now supports site type.
  - Added site type detection and optimized the automatic detection process.
  - Implemented model pricing functionality for OneHub sites.

## 1.7.1
- **Bug Fixes:**
  - Fixed a logic error in using site status detection for check-in support.

## 1.7.0
- **New Features:**
  - Added check-in support detection and switching functionality.
  - Accounts now support check-in status.

## 1.6.0
- **New Features:**
  - Account management now supports a remarks field.

## 1.5.0
- **Performance Optimizations:**
  - Optimized the rendering method for the model list to improve loading performance.

## 1.4.1
- **Bug Fixes:**
  - Fixed an issue where the status of detected accounts was reset when no existing accounts were found.

## 1.4.0
- **New Features:**
  - Added a "Copy Model Name" function to the control panel.
  - Added support for Baidu and Yi model providers.

## 1.3.1
- **Bug Fixes:**
  - Updated the release PR workflow configuration.

## 1.3.0
- **New Features:**
  - Added WebDAV backup and synchronization functionality.

## 1.2.0
- **New Features:**
  - Added an account management page with full CRUD functionality.
  - Replaced custom dialogs in popups with direct function calls for simplified operations.

## 1.1.1
- **Bug Fixes:**
  - Fixed logic for handling missing system names and checks.

## 1.1.0
- **New Features:**
  - Added manual account addition support and optimized the UI flow.

## 1.0.0
- **New Features:**
  - Implemented detection and highlighting of the current site.
  - Added Firefox browser detection and a warning prompt when adding accounts.
  - Introduced sidebar functionality, replacing popup-based automatic site configuration.

## 0.0.3
- **New Features:**
  - Optimized the account recognition process, now supporting automatic access key creation.
  - The account list now includes sortable headers, a copy key dialog, and hover action buttons.
  - Account management now includes a remarks field.
  - Website names are now clickable for navigation.
  - Model lists support group selection.
  - Popup pages now feature digital rolling animations and site status indicators.
  - Optimized the add/edit account dialog, including recharge ratio settings and automatic site name extraction.
  - Fully implemented the settings page system, supporting persistent user preferences and automatic refresh.
  - Enhanced the frontend interface and backend service for automatic refresh functionality.
  - Added the `sk-` prefix automatically when copying keys.
  - Introduced industry-standard tab scrolling interaction experience.
  - Optimized dynamic updates and deletion of account health status.
  - Added support for more AI model vendors (e.g., OneHub, DoneHub, Super-API, VoAPI, etc.).
  - The popup interface has been refactored to an API manager style, with the addition of displaying today's total consumption amount.
  - Optimized overall scrolling layout and Tooltip animation effects.
- **Bug Fixes:**
  - Fixed issues with incompatible model data formats, `localStorage` access, and API request credentials.
  - Corrected API authentication methods.
  - Optimized URL input processing and auto-refresh configuration.
  - Added pagination logic for handling log data.
  - Fixed multiple UI and compatibility issues.

## 0.0.1
**Initial Release**
