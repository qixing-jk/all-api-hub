# Frequently Asked Questions

A collection of common issues encountered when using the plugin.

## 🔐 Authentication Related

### What is the difference between Cookie mode and Access Token mode?

The plugin supports two authentication methods:

| Authentication Method | Features                                                              | Applicable Scenarios                               | Recommendation Level |
|-----------------------|-----------------------------------------------------------------------|----------------------------------------------------|----------------------|
| **Access Token**      | ✅ Supports multiple accounts<br>✅ Permanent, does not expire<br>✅ More secure and stable | Most standard proxy sites                          | ⭐⭐⭐⭐⭐ Highly Recommended |
| **Cookie**            | ⚠️ Single account<br>⚠️ May expire<br>✅ Good compatibility              | Special sites with token restrictions<br>Modified sites | ⭐⭐⭐ Use in special circumstances |

**It is recommended to use the Access Token method**, unless you encounter the following situations:
- The site does not support access tokens.
- Using a modified version of the proxy site.
- Token functionality is disabled.

### How to switch authentication methods?

When adding an account, select the corresponding authentication method in the account dialog:
1. Click "Add Account".
2. Enter the site address.
3. Select `Access Token` or `Cookie` from the "Authentication Method" dropdown.
4. Click "Auto-detect".

## 🔧 Special Site Issues

<a id="anyrouter-error"></a>
### What to do if AnyRouter website reports an error?

The main `anyrouter.top` site now uses New API. When adding an account for this site, use an **Access Token** from its console.

If your saved account still shows **AnyRouter** as its Site Type, sign in to the same account on the main site in your browser. Open **Edit Account** in the extension and click **Re-detect**. After the identity check, follow the prompts to enter or create an Access Token, then click **Save & migrate**. Once the account is saved as **New API** with a valid token, the extension updates the retired check-in method the next time it reads the check-in settings and retains automatic or manual selection mode.

### How to add Sub2API sites?

Common characteristics of Sub2API sites: the console interface is at `/api/v1/*`, and uses **short-term JWT** (`auth_token`) + **refresh token (rotates)** for login status. The console writes login information to localStorage:

- `auth_token`: JWT access token (short-term)
- `auth_user`: User information (including `id`, etc.)
- `refresh_token`: Refresh token (optional; used to refresh access token, and usually rotates)
- `token_expires_at`: Access token expiration timestamp (milliseconds, optional)

The plugin supports two working modes:

#### Browser session (default)

This mode does not save the `refresh_token` within the plugin. The plugin needs to read `auth_token` / `auth_user` from the console's localStorage to automatically detect and refresh the balance. Therefore, **you must log in to the site's console in your browser first**.

**Adding Steps**:
1. Open the target site's console in your browser and log in (ensure you are not redirected back to the login page).
2. Open the plugin → Add Account.
3. Enter the site URL and click "Auto-detect".

**Notes and Limitations**:
- Each site has one website login per browser session. Switching website accounts leaves the original account saved in the extension. Switch back to the matching website account to resume refreshing it. To use several accounts on the same site at once, choose **Independent session**.
- If a refresh results in a 401 error, the plugin will attempt to re-read `auth_token` and retry once. If it still fails, please log in to the site console again before refreshing/re-detecting.

#### Independent session

The extension renews each account in the background so you can add multiple accounts on the same site. The renewal credential is saved with the account and included in exports and WebDAV backups. Keep those files private. Sites that require signed requests also use a signing key in the current browser profile. After restoring an account in a new profile, choose **Re-sign in** to get a new session.

1. Select **Independent session** under **Session mode**, enter the User ID, then choose **Set up login** and enter your login details.
2. In Account Login, choose **Get session** and complete any verification. Save when **Independent session ready.** appears. If you need a new session, choose **Re-sign in** under **Session mode**.
3. If you already have a token, expand **Manual import or paste Refresh Token**. On compatible sites, choose **Import from site** or paste the token. Import uses the website session. Using that session in multiple browsers or tools can interrupt renewal. When the site keeps its renewal credential in the browser, use the login action above.

**Other Known Limitations**:
- Only supports **Access Token (JWT)** mode, not Cookie authentication.
- Does not currently support built-in automatic check-in. You can still configure an external check-in URL for the account.
- The current version primarily synchronizes **balance/quota**; statistics like "Today's Usage/Income" may be 0.

### What to do if auto-detection fails?

If auto-detection fails, you can try the following methods:

1. **Switch Authentication Method**: Try switching from Access Token to Cookie mode.
2. **Manual Addition**: If auto-detection fails, follow the [Manual Account Addition Guide](./add-account.md#manual-addition), select the site type, and check its corresponding fields:
   - New API and compatible sites: Site Name, Username, User ID, Access Token, and Recharge Ratio
   - Sub2API uses the Site Name, User ID, JWT Access Token, and Recharge Amount Ratio. With **Independent session** selected, obtain a renewal session before saving.
   - OpenRouter: Site Name, Management Key, and Recharge Ratio; no User ID is required, and Cookie mode is not supported
   - Other sites: Follow the required markers currently shown in the form and the instructions for that site
3. **Check Login Status**: Ensure you are logged into the target site in your browser.
4. **Check Site Compatibility**: Confirm if the site is based on a supported project (see below).

### Which sites might be incompatible?

If a site has undergone deep secondary development and modified critical interfaces (e.g., `/api/user`), the plugin may not work correctly.

Common incompatibility scenarios:
- Modified user information interface.
- Disabled access token functionality.
- Custom authentication methods.
- Modified API response format.

## 🐛 Feature and Bug Related

### What to do if I encounter functional issues or bugs?

1. **Check Issues**: Go to [GitHub Issues](https://github.com/qixing-jk/all-api-hub/issues) to search for similar problems.
2. **Use the Latest Version**:
   - Most users should stay on the store build and let the browser update it automatically.
   - If a fix has not reached the store yet, or you cannot install the store build, you can temporarily install it from GitHub Releases.
   - GitHub Stable, Nightly, and main-branch builds are for temporary verification and testing. Chromium users who install the self-updating `.crx` get automatic updates just like the store build; the unpacked `.zip` does not auto-update, so Star / Watch the repository or check the Releases page. For the differences between these channels, see [Installation Channels and Updates](./extension-update-install.md).

### How to get the latest version?

The plugin is released on multiple platforms. Prefer the official store that matches your browser:

| Platform             | Update Speed                               | Version Acquisition                                                              |
|----------------------|--------------------------------------------|----------------------------------------------------------------------------------|
| **Chrome Web Store** | Automatic updates after review             | [Install Here](https://chromewebstore.google.com/detail/lapnciffpekdengooeolaienkeoilfeo) |
| **Edge Add-ons**     | Automatic updates after review             | [Install Here](https://microsoftedge.microsoft.com/addons/detail/pcokpjaffghgipcgjhapgdpeddlhblaa) |
| **Firefox Add-ons**  | ⚡ Fast (a few hours review)                | [Install Here](https://addons.mozilla.org/firefox/addon/{bc73541a-133d-4b50-b261-36ea20df0d24}) |
| **GitHub Stable**    | Fastest published build; `.crx` self-updates, `.zip` needs manual install | [Download Here](https://github.com/qixing-jk/all-api-hub/releases/latest) |
| **Nightly pre-release** | Fastest access to in-progress changes, may be unstable | [Download Here](https://github.com/qixing-jk/all-api-hub/releases/tag/nightly) |

::: tip Recommendation
Chrome, Edge, and Firefox users should prioritize the matching store build. Brave, Vivaldi, and Opera users can usually try Chrome Web Store first. If you want to check whether a new version is available, understand why the store version may be behind GitHub Releases, or manually install a GitHub package, see [Installation Channels and Updates](./extension-update-install.md). Use GitHub Releases only when a fix has not reached the store yet, you cannot install the store build or Chrome Web Store compatible build, or you use a browser that needs manual loading, such as QQ Browser, 360 Series Browsers, or Cheetah Browser. When you need a GitHub build, Chromium users should install the self-updating `.crx`, which updates just like the store build; only fall back to the unpacked `.zip` when the `.crx` cannot be installed, and note that it does not auto-update. See the [Other Browser Installation Guide](./other-browser-install.md) for those browsers.
:::

## ⚙️ Feature Usage Issues

### How to use WebDAV backup?

WebDAV backup can help you synchronize data across multiple devices:

1. **Configure WebDAV**:
   - Go to "Settings" → "WebDAV Backup".
   - Enter the WebDAV server address (full URL).
   - Enter your username and password.

2. **Select Synchronization Strategy**:
   - `Merge` (Recommended): Intelligently merges local and remote data.
   - `Upload Only`: Uploads only local data to the server.
   - `Download Only`: Downloads only data from the server.

3. **Enable Automatic Synchronization**:
   - Check "Enable Automatic Synchronization".
   - Set the synchronization interval (default 3600 seconds / 1 hour).

::: tip Recommended Services
- [JianGuoYun](https://www.jianguoyun.com/) (Fast access in China)
- Nextcloud (Self-hosted)
- Synology NAS (Synology)
:::

### How to export to CherryStudio / New API?

The quick export feature allows you to import site configurations into other platforms with one click:

**Configuration Steps**:

1. **For New API**:
   - Go to "Settings" → "Basic Settings".
   - Configure the New API server address.
   - Enter the Admin Token.
   - Enter the User ID.

2. **For CherryStudio**:
   - No additional configuration required.
   - Ensure CherryStudio is running.

**Export Process**:

1. Navigate to the "Key Management" page.
2. Find the site to export.
3. Click the action menu.
4. Select "Export to CherryStudio" or "Export to New API".

::: info Smart Detection
When exporting to New API, the plugin will automatically detect if a similar channel already exists to avoid duplicate additions.
:::

For more comprehensive export and integration instructions, please refer to [Quick Export Site Configuration](./quick-export.md); for integrating with the CLIProxyAPI management interface, please refer to [CLIProxyAPI Management](./cliproxyapi-integration.md).

### How to use the site check-in feature?

Some relay sites offer daily check-in rewards. See [Automatic Check-in](./auto-checkin.md) for the complete behavior. The shortest setup is:

1. **Add and refresh the account**: Add it in Account Management and complete one successful refresh or detection.
2. **Confirm the account-level switch**: Edit the account and check that "Enable Daily Auto Check-in" appears under Check-in Settings. If it does not appear, the site type usually has no built-in automatic check-in support.
3. **Enable the global schedule**: Open Settings → Check-in & Redemption → Automatic Check-in, enable "Automatic Check-in", and configure the time window, schedule mode, and retries as needed.
4. **Test immediately**: Click "Run Now" on the Automatic Check-in page to test all accounts. To test only one account, click "Quick Check-in" from its "…" menu.

Notes:

- "Quick Check-in" makes a real request through the account's built-in check-in provider.
- "Manual Check-in" and "External Check-in" only open a page. You must finish check-in on that page, and opening it does not mean check-in succeeded.
- The account form has no "check-in detection" switch. Check-in status is read automatically during account refresh or detection.

### How to customize account sorting?

The plugin supports priority settings for multiple sorting methods:

1. **Enter Sorting Settings**:
   - Go to "Settings" → "Sorting Priority Settings".

2. **Adjust Priority**:
   - Drag sorting conditions to adjust priority.
   - Check/uncheck to enable/disable conditions.

3. **Available Sorting Conditions**:
   - 📌 Pin Current Site to Top
   - 🏥 Health Status Sorting (Error > Warning > Unknown > Healthy)
   - ✅ Pin Accounts Needing Check-in to Top
   - 🔗 Pin Accounts with Custom Check-in URL to Top
   - 📊 User-defined Field Sorting (Balance/Consumption/Income/Name)

For detailed explanations and example configurations of each sorting rule, please refer to [Sorting Priority Settings](./sorting-priority.md).

### How to set up automatic refresh?

Automatic refresh keeps your account data up-to-date:

1. **Enable Automatic Refresh**:
   - Go to "Settings" → "Automatic Refresh".
   - Check "Enable Timed Automatic Refresh".

2. **Set Refresh Interval**:
   - Default: 360 seconds (6 minutes).
   - Minimum: 60 seconds (1 minute).
   - Adjust based on the number of sites.

3. **Other Options**:
   - ✅ Auto-refresh on plugin startup.
   - ✅ Display health status.

::: warning Note
An excessively short refresh interval may lead to frequent requests. It is recommended to set it to no less than 60 seconds.
:::

### How to use Balance History?

Balance History is used to view account balance changes and daily income/expenditure trends over the long term. **Record balance history** is on by default. Successful refreshes update today's local snapshot. See [Balance History](./balance-history.md) to get started or find missing records.

**Recorded Content (at most one entry per account per day)**:

- Balance/Quota: `quota`
- Today's Income: `today_income` (from top-ups/system log statistics)
- Today's Consumption: `today_quota_consumption` (from consumption log statistics)
- Capture Time: `capturedAt`
- Source: `source` (Refresh / Automatic end-of-day refresh)

**Recording Method**:

1. **Refresh Driven**: After a successful account refresh, the daily snapshot is updated. This process **follows** the "Show Today's Cashflow" switch and does not force an extra log fetch solely for balance history.
2. **Automatic end-of-day refresh** is off by default. When enabled, it attempts an extra refresh around `23:55` to request today's cash flow.

**Prerequisites (Important)**:

- If "Show Today's Cashflow" is turned off, the income/expenses fields in the refresh-driven process will be empty.
- If you wish to record income/expenses history, please enable either of the following:
  - "Show Today's Cashflow" (calculates today's income/expenses during refresh).
  - "Automatic end-of-day refresh" (tries to fill in today's cash flow).

**Limitations and Notes**:

- **Best-effort**: Browser sleep, network interruptions, or site restrictions may cause certain days to be missing. The chart will show gaps/blanks.
- **No Historical Backfill**: Historical logs will not be retroactively queried to fill in past dates (to avoid generating a large number of network requests).
- **Retention and Cleanup**: Only the last N days (default 365 days) are retained. Snapshots exceeding the window are automatically cleaned up on write. **Clear expired records** applies to all accounts.
- **Local Storage**: Balance history is stored only locally (it is not migrated with imports/exports / WebDAV synchronization in the current version).

## 📱 Mobile Usage

<a id="mobile-browser-support"></a>

### How to use it on a mobile phone?

The plugin supports use in mobile browsers such as mobile `Edge`, `Firefox for Android`, `Kiwi`, etc. Actual usability depends on the browser's support for extension capabilities.

If you are using QQ Browser, 360 Series Browsers, Cheetah Browser, Brave, Vivaldi, Opera, or another desktop browser that supports Chrome extensions, please refer to the [Other Browser Installation Guide](./other-browser-install.md).

### Mobile Usage Recommendations

1. **Disable Automatic Refresh**: Mobile devices have limited resources. It is recommended to disable automatic refresh and use manual refresh instead. Also, due to the anti-bot helper, refreshing will create a temporary tab, affecting the daily user experience.
2. **Adjust Anti-Bot Helper Settings**: If the site frequently triggers anti-bot measures, you can adjust the trigger conditions in "Settings" → "Anti-Bot Helper", such as increasing the trigger threshold or disabling certain trigger conditions, to reduce the frequency of anti-bot pop-ups.
3. **Configure WebDAV Synchronization**: Synchronize data between your computer and phone.

## 🛠️ Advanced & Developer Tools

### What is the Mesh Gradient Debugging Tool?

The **Mesh Gradient Debugging Tool** is a built-in developer tool primarily used for debugging and previewing the dynamic backgrounds used in the [Share Snapshot](./share-snapshot.md) feature.

- **Functionality**: You can manually adjust the Seed, Palette Index, and Layout Index to preview visual effects under different combinations in real-time.
- **How to Access**: Enter the extension's options page URL in the browser address bar and append the `#mesh-gradient-lab` anchor (e.g., `chrome-extension://<id>/options.html#mesh-gradient-lab`).

::: info Note
This tool is primarily intended for developers or advanced users interested in visual customization. Ordinary users do not need to worry about it for daily use.
:::

## 🔒 Data Security

### Where is the data stored?

- **Local by default**: Accounts, keys, and site configuration are stored in the browser by default.
- **Network access when needed**: Network requests are made only for the relevant feature, such as refreshing balances, calling site APIs, using WebDAV backup or sync, or sending enabled anonymous product analytics.
- **Sensitive data protection**: Unless you enable WebDAV backup or sync, account data and keys are not uploaded to external storage. Anonymous product analytics do not collect API keys, cookies, account URLs, balances, request content, or user input.

### Will the data be lost?

It is recommended to back up your data regularly:

1. **JSON Export**:
   - Go to "Settings" → "Data & Backup".
   - Click "Export Data".
   - Save the JSON file.

2. **WebDAV Synchronization** (Recommended):
   - Automatic backup to the cloud.
   - Supports multi-device synchronization.

## 🆘 Other Issues

### What is site duplicate detection?

When adding a site, the plugin automatically detects if the same site already exists:
- Determined based on the site URL.
- If it already exists, a prompt will appear, allowing for quick modification.
- Prevents duplicate additions of the same site.

### What does health status mean?

Health status indicates the availability of an account:

| Status  | Icon | Meaning                                      |
|---------|------|----------------------------------------------|
| 🟢 Healthy | Healthy | Account is operating normally.               |
| 🟡 Warning | Warning | Insufficient balance or requires attention. |
| 🔴 Error  | Error | API call failed or account is abnormal.      |
| ⚪ Unknown | Unknown | Not yet detected or status cannot be obtained. |

### Does the plugin consume traffic?

- It only accesses site APIs when refreshing account data.
- The request volume is very small (about a few KB per site).
- It is recommended to use automatic refresh in a WiFi environment.

### How to contribute code?

Pull Requests are welcome:
1. Fork the project repository.
2. Create a feature branch.
3. Commit your code.
4. Submit a Pull Request.

See details: [CONTRIBUTING.md](https://github.com/qixing-jk/all-api-hub/blob/main/CONTRIBUTING.md)

---

## 📚 Related Documentation

- [Tutorial](./get-started.md)
- [Other Browser Installation Guide](./other-browser-install.md)
- [GitHub Repository](https://github.com/qixing-jk/all-api-hub)
- [Feedback](https://github.com/qixing-jk/all-api-hub/issues)
- [Changelog](./changelog.md)

::: tip Can't find an answer?
If the above content does not resolve your issue, please feel free to ask on [GitHub Issues](https://github.com/qixing-jk/all-api-hub/issues).
:::
