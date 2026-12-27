# 01: Background telemetry refresh scheduler for credential profiles

Status: ready-for-agent

## Summary

Add a background alarm that periodically refreshes API credential telemetry for all profiles with telemetry enabled, so allowance evaluation has a data source outside the options page.

## Details

- Follow the scheduler pattern of `src/services/models/modelSync/scheduler.ts` / `src/services/history/usageHistory/scheduler.ts`: alarm creation on init, `onAlarm` handler registered in `src/entrypoints/background/servicesInit.ts`, settings-gated.
- Refresh via the existing `refreshApiCredentialProfileTelemetry` (one call per profile; keep per-profile failure isolation so one bad endpoint does not abort the sweep).
- Respect the Alarms API availability fallback (`hasAlarmsAPI`) the way other schedulers do.
- Cadence: decided in spec open questions; default proposal is a dedicated alarm at a few-hour interval, not piggybacking daily balance capture (different data freshness needs).

## Acceptance

- With telemetry-enabled profiles present and the browser idle, telemetry snapshots update on the alarm without any options page open.
- Profiles without telemetry config are skipped.
- Unit tests cover: alarm registration, per-profile failure isolation, settings gating.

## Blocked by

None.

## Comments

The final alarm interval is 30 minutes with per-profile backoff. Missing telemetry configuration selects automatic queries. Only explicitly disabled profiles are excluded by mode. Turning off notifications leaves these reads enabled.
