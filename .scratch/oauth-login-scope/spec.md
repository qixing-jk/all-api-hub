# OAuth login claim scope (#1975)

Status: ready-for-agent

Baseline: `d725e32c3843e06ad09f92063acf6c1803188483` (main, checked 2026-11-29).
The existing feature is shipped in 4.12.0; saved account/login configuration must survive.

Default identity ownership is scoped to the destination origin and login method.
Only verified account-service aliases share a deployment scope. AgentRouter's
canonical and mirror origins remain one group. This does not grant cross-origin
credential access or change the browser login queue.

Methods declare browser identity dependence. Standing claims apply to enabled
automatic uses (login-based check-in or supported credential recovery), not manual
configuration or password credentials. UI, transactional saves, check-in and
recovery must use the shared policy. Evidence is bound to scope and target identity;
old unscoped observations are non-authoritative, without rewriting account settings.

Accepted test seams: shared claim resolution (origin/provider/identity rules),
account persistence (transactional rejection), account editor (visible selection
and feedback), automatic login/recovery (admission and observed outcomes).

Acceptance and retained local screenshots/logs: [artifacts/acceptance.md](artifacts/acceptance.md).
Controlled fixture evidence does not establish live OAuth-provider acceptance.
