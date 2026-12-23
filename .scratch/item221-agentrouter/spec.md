# OAuth authorization challenges during browser login and check-in

## Reproduction and evidence

Investigated on 2026-12-23 at `e8f140231f`. The 45-second unattended OAuth
wait and the fallback to `authentication_required` are also in v4.15.0.
AgentRouter grants this check-in through a fresh login. It has no independent
daily status readback in the registry. A working API token alone cannot verify
the browser's third-party authorization state.

Observed in disposable, signed-out Chromium with the public client IDs and
random diagnostic state. No real logout, login-state issuance, permission
grant, callback exchange or reward claim was performed.

| Request | Observed response |
| --- | --- |
| GET agentrouter.org/login and /api/status | Both login controls rendered. HTTP 200 JSON with success true, system_name Agent Router, linuxdo_oauth and github_oauth true and both client IDs present. |
| GET connect.linux.do/oauth2/authorize?response_type=code&client_id=…&state=… | HTTP 307 then 403 HTML with cf-mitigated set to challenge. A challenge-platform script remained at 47 seconds with no approval control. |
| GET github.com/login/oauth/authorize?client_id=…&state=…&scope=user:email | HTTP 302 to /login, then HTTP 200 with the GitHub sign-in UI. |

The failed account's actual redirect chain is unknown. This reproduces one
cause of the reported message. A genuine third-party sign-in prompt can also
consume the same time budget. [Issue 1969](https://github.com/qixing-jk/all-api-hub/issues/1969)
reported a preparation failure before OAuth navigation.
[Issue 1975](https://github.com/qixing-jk/all-api-hub/issues/1975) concerned
provider selection across sites.

## Regression contract

Run `pnpm e2e e2e/agentRouterLoginCheckIn.spec.ts --project=chromium`
with the repository's Chromium fixture. The background Linux DO case serves
a challenge on the signed authorization URL, then reloads the same URL with
the consent control. The original extension consumed the URL on the challenge
document, skipped the replacement and reported a failed check-in. The fixed
flow checks page readiness before sending the action and expects one callback,
the saved identity, checked-in evidence and unchanged saved credentials.
AgentRouter GitHub uses its existing redirect path. An explicit challenge can
now trigger the same reminder and manual retry as Linux DO. GitHub sign-in
and consent remain manual. A redirect to GitHub login with no challenge keeps
its original timeout result.

New API and its compatible deployments share the existing Linux DO
consent handler. The AnyRouter recovery fixture in
`e2e/newApiOAuthProtocol.spec.ts` checks a same-address challenge reload,
one callback and rejection of a mismatched identity. Other New API providers
(GitHub, Discord and OIDC) only observe verification at the requested URL.
Sub2API delegates authorization to a backend start URL. Its GitHub, Google,
Linux DO, OIDC, DingTalk and WeChat flows also observe HTTPS redirects to
another origin carrying state and a client ID or app ID. This observation
never triggers a click or authorizes a callback. Unrecognized redirects keep
the existing callback wait. Password login is outside this path.

Run `pnpm exec vitest run tests/services/browserOAuth/browserOAuth.test.ts`
for persistent verification, clearance after a reminder, cancellation and a
lost reply. A challenge alone must never consume an approval attempt.
The existing reminder can open the pending login window. A confirmed challenge
still pending at timeout maps to manual verification. The 45-second unattended
budget and 2-minute interactive budget remain the defaults. Opening the
authorization reminder grants the existing manual window of 45 seconds from
that first click if later than the original deadline. An interactive document
may pass guards before images finish. AgentRouter Linux DO retains its own
login and unclassified timeout messages. Its login page
fixtures use the exact HTTPS origins linux.do and connect.linux.do at /login.
These are controlled destinations, not a live observation of a signed-out
redirect past the challenge. Each new authorization document uses the shared
temporary page protection checks. Only an explicit missing control or wrong
page response can release a delivered approval request for another attempt
within the same wait. Never retry an approval after losing its reply.
No site type, account selection or stored credentials change.

For a remaining live failure, distinguish a challenge from an actual Linux DO
login redirect using the final host, path, status and challenge marker only.
Remove all parameter values, cookies and user identifiers. A live check-in
requires a separate authorized login attempt and may consume the daily reward.
