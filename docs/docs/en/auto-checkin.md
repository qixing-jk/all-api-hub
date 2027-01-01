# Automatic Check-in and Check-in Monitoring

> Run daily check-ins for supported relay accounts, collect credits, and save the latest execution result so you do not have to remember every site manually.

## Features at a Glance

![Auto Check-in Dashboard & Results](../static/image/en/auto-check-in.png)

- **Check-in status detection**: Adding or refreshing an account automatically detects whether its site has a check-in entry point. There is no manual "check-in detection" switch.
- **Custom check-in entry point**: If the page is not at the standard path, enter an External Check-in Site URL under the account's Check-in Settings.
- **Automatic scheduling**: Uses browser background scheduling for a regular **once-per-day** automatic check-in and optional same-day retries for eligible failed or unconfirmed results.
- **Execution result**: The Automatic Check-in page shows the latest result, including successes, failures, reasons for skipping accounts, the last run time, and the next scheduled run. The extension keeps only the latest result.

## Requirements

1. The account has been added in **Account Management** and completed at least one successful refresh or detection.
2. Make sure the account has valid login credentials. With Automatic Selection, accounts without a selected method can run discovery during the daily task; check-in starts only after a usable method is confirmed. See Supported Sites and Authentication below.
3. Under **Account Management → Edit Account → Check-in Settings**, the **Enable Daily Auto Check-in** switch is visible. Only accounts with a built-in provider show it.
4. The browser must support background scheduling. Exact timing is not guaranteed when the browser is closed, the device sleeps, or background policies change.

## Setup

### 1. Account-level Settings

- Open an account → **Edit Account** → Check-in Settings.
- Accounts with a built-in provider show:
  - **Check-in Method**: Automatic Selection re-detects as needed when no method is selected or the current method is confirmed unavailable. It selects or switches only when a suitable method can be uniquely determined. A manual choice stays fixed. If it still belongs to the current site but has no detection record, execution confirms only that method and keeps that choice whether the result matches, is unsupported, or is uncertain.
  - **Enable Daily Auto Check-in**: Enabled by default. When disabled, the account does not participate even if the global schedule is enabled.
  - **Check-in API Path** (optional): Enter it when the site changed its built-in check-in endpoint (some New API forks do). Leave it empty to use the default path; **Detect method** tries to read it automatically first, and a successful read lets that same detection finish on the new path. Detection preserves manually entered paths and can relearn an automatically discovered path after it stops working. Clear the field and save to restore the default path.
  - **Check-in page path** (optional). Leave it blank to use the recommended path. If the site uses a different page, enter a path such as `/invite`, or use **Find check-in page** where available and save the page you confirm.
  - **External Check-in Site URL** (optional): An external welfare or redemption-code page, separate from the native check-in page path. Available for any account.
  - **Custom Recharge/Redemption Page URL** (optional) and "Open the recharge page when using external check-in".
- The account form has no "check-in detection" switch. Status is read automatically during account refresh or detection.
- Automatic re-detection requires both the global and account-level automatic check-in switches. It runs with the daily task, including a daily task triggered early by opening the interface, with at least 24 hours between automatic discovery attempts for an account. Network errors, timeouts, and expired logins do not mean the method is unsupported.
- **Detect method** is available manually during the cooldown. It only finds methods and does not submit a check-in; discovery results in the account editor take effect when saved.

### 2. Global Time Window

Under **Settings → Check-in & Redeem → Automatic Check-in**:

| Option | Description |
|------|------|
| **Enable Automatic Check-in** | Controls daily schedules and automatic retries. Manual bulk Run Now and per-account Quick Check-in remain available when it is off. |
| **Trigger Today's Check-in Early When Opening the Interface** | Enabled by default. Opening the popup, side panel, or settings triggers today’s run early if it has not run yet and the current time is within the check-in window. |
| **Refresh Data and Interface after Automatic Check-in** | Refreshes account data and the interface after successful check-in. This is not a system or third-party notification switch. |
| **Window Start / End** | Allowed local-time range for the daily schedule. It can cross midnight. |
| **Schedule Mode** | Selects a random time within the window, or choose Fixed Time. |
| **Fixed Time** | Used only in Fixed Time mode. |
| **Retry Strategy** | Enabled by default. Failed or pending results from daily or manual runs are retried the same day when they meet the [retry conditions](#auto-checkin-retry-rules). |
| **Retry Interval (minutes)** | Used only when retries are enabled. |
| **Maximum Daily Attempts** | **Includes the initial daily run**, rather than counting only additional retries. |
| **View Check-in History / Open Records** | Opens the Automatic Check-in results page. It stores latest status, not a multi-day archive. |
| **Restore Defaults** | Restores the automatic check-in settings to the defaults provided by the extension. |

Settings take effect after saving, without restarting the extension. Upgrades preserve your saved settings.

### 3. View Execution Status

- Open **Automatic Check-in** in the settings sidebar to see the latest result, the next daily schedule, and the next retry schedule when present.
- Results show eligible, executed, successful, failed, and skipped states. The bottom also shows account detection state, provider, skip reason, and latest result.
- Click **Run Now** to run eligible accounts once, regardless of the global automatic check-in switch. Accounts must still be enabled and meet check-in requirements. To process one account, use **Quick Check-in** in its menu.
- The Quick Check-in calendar icon at the top of the popup or side panel opens the check-in page and starts a manual batch.
- Failed rows can offer Retry, Manual Check-in, External Check-in, or Open Site. Manual Check-in requires you to finish the action on the site.
- "Pending confirmation" offers **Verify Status** only when the method can read today's status. Methods without that read offer **Try Again** instead of a verification action that cannot succeed. Automatic retries follow the [execution and retry rules](#auto-checkin-retry-rules) below. For methods that cannot safely repeat a claim, confirm the result on the site first.
- Use the account menu or a result row to report a check-in problem or request site support. Review the report and remove anything you want to keep private before copying it or opening GitHub. The extension never submits the issue for you.
  - If the report is too long, the extension copies the full report before opening GitHub. It still prefills fields that fit in the link, such as the site address (if selected), extension version, browser and summary. It tries to insert the diagnostics into the empty **Problem description or extension feedback** field.
  - If the field already contains a draft, the extension keeps it intact. You can choose **Append to draft**. Use the undo button in the page notification to restore the original text before making any edits.
  - Check that the diagnostics are complete before submitting. If they are missing, paste the copied report. If copying failed, expand the submission preview in the extension and copy the full report manually.

### 4. Handle Detection and Execution States

The account's check-in configuration retains your manual method choice and custom URL. Network errors or an expired login do not trigger a method switch. Take the corresponding action based on the state:

| State | Meaning | Next Step |
|------|------|--------|
| Confirmed | The selected check-in method is confirmed usable | Keep automatic check-in enabled; usually no action is required |
| Needs Selection | Multiple candidate methods detected | Select a method once, or keep the current selection |
| Unknown | This detection did not complete | Click Re-detect |
| Not Supported | No available built-in method was confirmed | Use an external check-in URL, check in manually, or request support |
| Disabled | The site explicitly disabled this method | Keep the method, disable automatic check-in, or switch to manual |
| Status Unreadable | The method still exists, but today's status cannot be read temporarily | Keep the selection and auto check-in switch, retry later or confirm manually |
| Pending Confirmation | The request result cannot be reliably confirmed | Verify status first; if unavailable, check the result on the site before deciding whether to retry |

<a id="auto-checkin-retry-rules"></a>

## Execution and Retry Rules

- **Daily schedule**: One regular check-in is scheduled each day within the configured local time window, followed by the next day's schedule. Closing the browser or putting the device to sleep may delay execution; the extension cannot make up a previous day's check-in.
- **Before execution**: The extension checks the method, credentials and today's status. It does not choose arbitrarily when no method applies, several candidates remain or discovery is incomplete. A method confirmed unavailable can be replaced with a unique alternative under the discovery rules. If a submitted request is pending confirmation, the result is checked before any further action; the extension does not switch methods and submit again.
- **Completion**: Both Success and Already Checked In Today count as complete. A newly successful check-in also refreshes account data.
- **Retry conditions**: When enabled, eligible failed and pending results are retried later the same day. Sign-in requirements, insufficient permissions, disabled or unsupported methods, an invalid execution environment, or missing account or credential prerequisites block automatic retries. Methods that cannot safely repeat a claim also skip automatic retries; confirm their result on the site first.
- **Before a scheduled retry**: Methods that can read status check today's result first and skip submission if already complete. Methods without status readback retry directly.
- **New API daily check-ins can retry once in the browser.** This applies when you use the default check-in endpoint and an Access Token and the extension recognizes a verification page. The retry uses the same token during the current run.
  - If account login is configured and the submission may have succeeded, the extension checks today's record first. It retries only if check-in is enabled and today's reward is still unclaimed.
  - If account login is unconfigured or the extension can confirm the request was blocked before reaching the check-in endpoint, it can retry in the browser without this extra check.
  - With account login configured, an HTTP 200 response containing an unrecognized page or unreadable JSON prompts a status check without another submission. If the result is still unclear, check today's record on the site.

## Supported Sites and Authentication

Available methods depend on the account and site configuration. In **Account Management → Edit Account → Check-in settings**, select **Detect method** to check. If no method is available, check in manually, set an external check-in URL, or request support from the account menu.

### Account login

If the selected method requires website login, open its configuration from the check-in settings or the result. Choose a method the site supports, such as GitHub, Linux DO, or a username and password. Third-party login uses the corresponding identity in your browser. The extension uses these settings when check-in runs. After saving, retry from the results page. Saved website passwords may be included in account backups and sync.

### Website verification and rewards

An account's automatic check-in switch determines whether it participates in automatic tasks. Even with the switch off, refreshing the account can still retrieve its check-in status if the extension has matched a method that supports status checks.

Under **Check-in & Redeem**, **Continue check-in when manual verification is needed** is off by default. When editing an account, you can choose **End this attempt** or **Wait for me to verify** for that account. Choose **Use global** to follow the global setting.

- On New API, DaiGua, and Luna AI, Turnstile verification may succeed automatically. The extension tries automatic verification with either setting. If you need to intervene, the extension ends the attempt when waiting is off and keeps the page open for you when waiting is on.
- PM-Plan and NexaVlinks require manual verification. The same applies to PM-API and Loxo when the site explicitly requests it. With waiting off, the extension prompts you to check in manually. With waiting on, it tries to open the check-in page and click the check-in button.
- For Kakou AI, use the site URL shown after sign-in ([kakouai.com](https://kakouai.com/welfare?tab=checkin) or [kakouai.top](https://kakouai.top/welfare?tab=checkin)). Edit the Sub2API account, select **Detect method**, then save. To let the extension click daily check-in in the welfare center, sign in to the same account in this browser and choose **Wait for me to verify** or inherit an enabled global setting. With waiting off, the extension prompts you to check in manually. Each account and each device can claim once a day, resetting at midnight in Beijing. Claiming on the web uses the daily opportunity. The desktop app may offer more. Separate rates apply for the first 72 hours after registration. Downstream accounts are excluded. Check the site for the credit’s expiration date.
- When you enable waiting, you can select **In-page reminders**, **Browser notifications**, or both. Browser notifications require permission. Click a reminder to open the verification window. These settings are shared with **Notifications → Manual verification reminders** and apply to check-ins, logins, and other operations across all accounts. If both channels are off or no reminder reaches you, the extension does not extend the wait. You can still open the page from the check-in results and complete verification manually.
- If you enable waiting for just one account, select **Manage verification reminders** in the account editor. Task notifications sent after scheduled check-ins are configured separately.
- **Data Refresh → Website verification assistance** controls whether automatic tasks can open temporary pages. Check-in preferences cannot override **Allow automatic tasks to open temporary pages** when it is off.

Newly added PM-Plan accounts and new PM-API accounts that require a CAPTCHA use the standard automatic check-in defaults. Existing accounts keep their settings. Choosing to wait for verification does not enable automatic check-in for the account.

You must complete the CAPTCHA yourself. If the result asks for manual verification, select **Continue on check-in page**. On narrow screens, choose **Manual sign-in** under **More**. For New API, **Open account check-in page** uses the account's current check-in URL, which may differ from the page last detected automatically. Check whether you've already checked in today before deciding whether to retry.

If the site requires you to unlock check-in, check its eligibility requirements. Use the site for missed days, paid draws, or additional rewards.

## Best Practices

- **Time window**: Prefer off-peak hours, such as early morning, for a higher success rate.
- **Keep the browser running**: A closed browser or sleeping device does not check in and cannot wake the device. A missed alarm may run late after wake-up, and the previous day is not backfilled. See the [Chrome Alarms API](https://developer.chrome.com/docs/extensions/reference/api/alarms).
- **External and manual check-in**: External Check-in only opens the configured page and records that it was opened today; it does not submit or verify the page. Manual Check-in opens the site's native page and requires you to complete the action there.
- **Multiple devices**: WebDAV and GitHub Gist sync accounts and preferences, but do not share today’s check-in state, latest results, or browser schedules. Enable automatic check-in on only one device to avoid duplicate runs.
- **Notifications**: Daily schedules and automatic retries send task notifications after completion, configured under **Settings → General → Notifications**. Manual Run Now and per-account Quick Check-in do not send scheduled-task notifications.

## FAQ

| Result | Meaning | Automatic retry |
|------|------|:---:|
| Success / Already checked in today | The run confirmed a completed check-in, or the site confirmed today's check-in was already done | No |
| Failed | API, authentication, verification, network, or site response failed | Later the same day when retries are enabled and the [retry conditions](#auto-checkin-retry-rules) are met |
| Pending confirmation | The request may have been submitted, but the site result could not be confirmed reliably | Verify status when available; automatic retries are subject to the [retry conditions](#auto-checkin-retry-rules) |
| Skipped | Account disabled, not detected, account-level setting off, no provider, or insufficient credentials | No |

| Problem | Troubleshooting |
|------|----------|
| "Not Scheduled / Disabled / No Pending Retries" | "Disabled": the global switch is off.<br/>"Retries Disabled": Retry Strategy is off.<br/>"No Pending Retries": retries are on, but nothing is currently waiting to retry.<br/>"Not Scheduled": enabled, but background scheduling is unsupported or the alarm has not been created/was cleared; save the settings again. |
| An account fails every day or shows Skipped | Check its provider and skip reason under Account Detection Status. Confirm the account is enabled, refreshed/detected, enabled at account level, supported by a built-in provider, and has usable credentials. |
| Access Token is invalid | Usually the Access Token expired or was revoked. Sign in to the site, then open Account Management → Edit Account and run Auto Detect / refresh the Access Token. If the site disables Tokens or no Token can be obtained, use Cookie authentication or disable automatic check-in for that account and use manual check-in. |
| Execution result says the site type does not match | After a failed check-in the extension inferred, from the site's own signals, a type other than the one the account carries, and the hint names the type to switch to (for example: this site matches Veloera, while the account is set to new-api). Fix: in Account Management → Edit Account, set the Site Type to the named type, then run once more. The hint stops applying once the account's Site Type changes, or once a later reading finds the site agreeing with the stored type. |
| New API returns 404/405 | The deployment does not provide the expected endpoint. This is not necessarily an extension failure. Automatic Selection re-detects as needed during subsequent daily tasks; if no suitable method is found, use Manual or External Check-in, or request check-in support. |
| Sign-in or human verification is required | Follow the prompt to sign in or complete verification. If the result includes a check-in URL, open it to check today's record, then refresh the account in the extension. Retry only if you confirm you haven't checked in today. |
| Multiple accounts check in repeatedly | Multiple devices can run while execution state is not shared. Enable the schedule on only one device. |
| External Check-in does not work | It only opens the page and does not submit or confirm success. Ensure the URL opens directly in the browser and finish check-in manually. |

## Related Documentation

- [Auto-detection Troubleshooting](./auto-detect.md)
- [Auto Refresh and Real-time Data](./auto-refresh.md)
- [WebDAV Backup and Automatic Sync](./webdav-sync.md)
- [Cloudflare Helper](./cloudflare-helper.md)
- [Task Notifications](./task-notifications.md)
