# APIONE personal accounts

## Evidence and scope

The public billing and sidebar UI inspected on 2026-12-26 distinguishes personal funds, team funds and plan allowances. Settings opens on General. Account mounts the email and display name. The [pricing guide](https://apione.ai/docs/account/pricing-groups) also distinguishes pay-as-you-go funds and 28-day plans. The signed-out site prompts for login. The signed-in structure and precision remain inferred from the public frontend and reproduced in synthetic Chromium tests.

Use the personal workspace on [apione.ai](https://apione.ai/). A credential for the inference endpoint has no verified identity or balance contract. Leave sign-in and renewal to the website. A temporary billing tab verifies the owner and reads only personal USD. Do not include team funds or plan allowances. An unavailable amount must stay distinct from a reported zero.

## Acceptance

- Detect through Add Account, verify the email in Account settings and save. Wait for the wallet read so the initial row can display the amount. Reopen and cancel without losing identity.
- If the first read during save fails, preserve the configuration and offer Refresh. A successful retry updates both open lists. A different identity must never supply the balance.
- On later refresh, retain the last verified amount across sign-out or a different account. Sign back into the saved account and verify the update survives reload. Confirm that the temporary tabs close.
- Check these steps on an authorized signed-in personal workspace before treating the live site as verified. Compare the displayed precision against billing, confirm the menu labels and identity, and check slow page loads. Usage history, daily metrics, plan tracking, key management, check-in and administrative operations are outside this integration.

Local review captures and replay logs are kept in `artifacts/review.md` in the implementation worktree.
