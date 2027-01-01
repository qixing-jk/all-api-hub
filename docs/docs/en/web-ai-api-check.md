# Web API Testing

> Sniff `Base URL` and `API Key` on webpages and verify them instantly. Supports right-click checks and automatic detection with a configurable website scope.

## Background

When browsing AI communities (e.g., Linux.do), GitHub Issues, or technical documentation, you often encounter shared test keys. The traditional approach is to copy the `Base URL`, copy the `Key`, open the extension, fill in the configuration, and click verify.

The **Web API Testing** feature simplifies this process into:
- Select text → Right-click "Test selected AI API" → Choose a test in the panel.
- Or: Select or copy content containing credentials to receive a confirmation prompt.

## Core Capabilities

### 1. Right-Click Menu Check (Context Menu)
Select text containing a `Base URL` or `API Key` on any webpage, right-click, and select **"Test selected AI API"**. With nothing selected, right-click a blank part of the page and choose **"Open AI API test panel"** to enter the details in the panel.
The extension will attempt to extract valid interface information from the selected text (or clipboard) and pop up a test overlay within the current page.

![Test dialog opened over the page](../static/image/en/web-ai-api-check-page.png)

### 2. Automatic Sniffing (Auto Detect)
By default, selection and copy actions on all HTTP/HTTPS pages can trigger detection of the selected or copied content. Opening a post alone does not scan the entire page.
- If a likely valid `Base URL + Key` combination is extracted, a lightweight prompt will pop up in the upper right corner of the page.
- Click the prompt to open the test dialog.
- Enhanced detection can also recognize Base64-encoded keys with known formats. If the API URL is missing, add it in the dialog before testing. Selected HTTP/HTTPS link destinations are included in extraction.

### 3. In-page Test Dialog
Perform the following operations without leaving the current webpage:
- **Automatic Extraction**: Automatically separate `Base URL`, `Secret Key`, and `API Type` from the source text.
- **Instant Testing**: Click "Start Test" to verify the connectivity of the key and available models.
- **Test mode**: Choose **`Streaming`** (the default) or **`Non-streaming`**. Generation tests use that mode without switching automatically on failure. Results and verification history saved to the API Credential Library show the mode used. Fetching the model list is unaffected.
- **Get Model List**: Fetch the full list of model IDs supported by the upstream site with one click.
- **Save to API Credential Library**: Once verified, save it with one click to the extension's [API Credential Library](./api-credential-profiles.md) for later copying, verification, or export to tools like CherryStudio.

![Test dialog with credentials filled in](../static/image/en/web-ai-api-check-dialog.png)

The dialog splits the credentials into `Base URL`, `API key`, `API type`, `Model ID`, `Test mode`, and `Client simulation`. Each probe on the right runs independently and shows its latency once it passes; when one fails, expand **"Execution result"** to read the raw request and response.

When you first open a test, a full URL ending in `/responses` in the source text preselects `OpenAI` for that gateway. If the same gateway also lists `/chat/completions`, or you only have an address from history, `/v1` or `/models`, the dialog starts with `OpenAI-compatible`. Your manual choice takes priority and stays with a restored draft. Switching types alone leaves a prefilled history address unconfirmed. Select it from the history list to fetch models automatically.

Changing the API type or simulated client keeps the current model ID. If it isn’t listed, test it directly or choose a suggestion. You can retry both failed and empty lists. When you return to an API type, click its previous model name to restore it. Changing the URL or key clears the selection. Closing the panel clears the shortcuts.

To **check the webpage**, select **Minimize** (—) in the title bar. You can scroll, expand instructions, or copy text. Use **Return to API testing** in the lower right to pick up where you left off. Tests keep running and you can stop them there. Opening a different selection lets you **Continue original test** or **Use new selection**. The latter replaces your draft and results once you stop the tests or they finish.

**Closing** with ×, the backdrop, or Esc leaves no return button. The dialog draft stays in memory on this page only. The extension separately stores context capacity test summaries in local verification history even if you never save the credentials. Reopen with no selection or select the original `Base URL` and `API Key` to resume. Choose **Extract again** to discard the draft and start from the original selection. Using different credentials, closing after a successful save without further changes, reloading, or leaving the page clears the draft.

If the original selection listed several gateways, reopening with the gateway you chose can resume your draft. When multiple gateway paths share a root and the match is ambiguous, choose whether to continue the original test or use the new selection.

Verification history includes only routine test summaries that match the credentials, API type and model selected when you click Save. Earlier results may still be visible after you switch models, but they are never saved under the new model. The model authenticity report belongs to the current test target. Saving credentials does not archive it. Minimize to keep the report while you read the page. Changing models clears it, so you will need to run the check again if you switch back. Closing after a successful save without further edits clears the draft and these results.

Saving an existing credential leaves its notes, tags and expiry unchanged. A valid source URL still updates the entry. Clearing the field leaves the saved URL in place. Unsaved edits stay in the draft. Next to Save, choose **Open API credential library** to edit the existing entry.

Each routine test keeps its latest result. Running the same test on another model replaces the previous result.

If the credentials are saved but the verification history write fails, reopen on the same page and switch back to the original model to see the result without saving the credentials again. Saving another model keeps that result as long as it remains in the draft.

Ordinary API tests, new webpage tests and batch tests start without simulation. A CLI shortcut or a manual CLI selection turns on **Enhanced CLI simulation** by default. The extra client context can increase input costs. You can turn it off before testing. The current panel and restored webpage draft keep your choice. Select **Ordinary API** to stop simulation.

If a generation error explicitly requires a client or tools, choose a client beside the error to retry with enhanced simulation using the protocol shown. Only a click resends that test, keeping its model, prompt and streaming mode. Compare the original error with the new result. This retry leaves the settings and original history unchanged. Success on a different protocol does not establish support for the original one.

With **Codex CLI** and **OpenAI** (Responses API), **Claude Code** and **Anthropic**, or **Gemini CLI** and **Google/Gemini**, text generation offers an optional local clock tool (`verify_tool`) even when enhanced simulation is off. Structured output also offers the clock when the original JSON schema can be preserved. For models such as `gemini-2.5-flash-lite`, the test keeps native structured output and omits the clock. Tests that already use a dedicated tool keep it. For example, some Claude models use the `json` tool for structured output. The text must still include **OK**, and structured output must match the requested JSON schema. Calling the clock alone cannot pass either test. The separate tool calling test checks for the requested tool call in a single round.

On Safari, CLI simulation needs to override the `User-Agent` header. If the extension reports missing network rule permission, it has not sent that model request. In the extension, open **Settings → Permissions**, allow **Network request rules**, and retry the same test.

### 4. Pelican drawing test

Run the drawing test in the same in-page panel to generate and preview an SVG of a pelican riding a bicycle with the selected model. Agent mode also tests artifact creation through tools. The screenshot uses a demo response and does not represent a model benchmark result.

![Available tests and execution status in the source page](../static/image/en/web-ai-api-check-results.png)

## Configuration and Customization

Navigate to **`Settings → Basic Settings → Web API Testing`** to configure the following:

### 1. Basic Switches
- **Right-Click Menu**: Whether to show "Test selected AI API" and "Open AI API test panel". The browser shows the matching entry depending on whether content is selected.
- **Auto Detect**: Whether to detect selected or copied content on participating websites.

### 2. Website Black/White Lists
- **Whitelist**: When nonempty, only matching pages can prompt automatically. When empty, unlisted websites can also participate.
- **Blacklist**: Blocks automatic prompts on matching pages. With both lists empty, all HTTP/HTTPS pages are allowed by default.
- **Overlap priority**: When both lists match, use the selected blacklist-first (default) or whitelist-first policy.
- Long lists show three rules and a faded preview of the next rule. Expand or collapse each list independently. Enter a URL to preview the decision and reason locally without making verification requests.

### 3. Add and Edit Rules
- Click Add beside a list to open the editor. Paste multiple lines or select multiple browser-tab websites. Each pending rule has its own syntax; confirmation saves and deduplicates the batch.
- **Wildcard** (default): `linux.do` becomes `*://linux.do/*` and matches that host. `*.example.com` matches both the root domain and its subdomains. Use `https://example.com/private/*` to restrict the scheme and path. Omitting a port ignores the page port; an explicit port must match.
- **Exact URL**: Matches the complete URL, including query parameters and fragments. Shortcuts select the current page, whole website, or subdomains.
- **Regular expression**: Uses case-insensitive JavaScript RegExp. Unsafe or invalid expressions cannot be saved.
- Existing domain, path and regex rules retain their matching behavior. An existing empty restricted scope becomes an explicit block-all rule. On upgrade, an old empty allowlist without a configured scope becomes all websites; disabled switches remain disabled.
- Click Add or Save to persist changes. Invalid input, save failures and cancellation retain the draft; cancellation does not write rules. Use the inline edit and remove buttons for saved rules.

### 4. Control This Website from the Page
Click **Stop auto-detect on this website** in the notice to save a disabled choice for the current website. You can also open the check panel from the browser context menu and toggle **Auto-detect on this website**. This does not change the global switch. The lists and overlap priority still determine the effective result; open settings from the panel if a rule continues to block it. Manual context-menu checks remain independent of automatic-detection site rules.

## Privacy and Security

- **Local Extraction**: The sniffing and extraction process is executed entirely locally in your browser.
- **Request timing**: The selection or copy notice does not make API testing requests. After you confirm opening the panel with a complete URL and key, the panel may fetch models. Tests send requests to the configured `Base URL`.
- **Credential storage**: Extracted keys are persisted only when you choose to save them to the API Credential Library.

## Related Documents

- [API Credential Library](./api-credential-profiles.md): Manage saved sniffing results.
- [API Testing and Health Status](./auto-refresh.md): Learn how the extension verifies interfaces.
