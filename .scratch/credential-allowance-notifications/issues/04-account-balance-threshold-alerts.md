# 04: Account balance threshold alerts (phase 2)

Status: needs-triage

## Summary

Extend allowance notifications to managed-site account balances, sourced from dailyBalanceHistory snapshots.

## Details

- Prerequisite design decision (spec open question): absolute floor threshold vs runway derived from recent daily spend slope. Absolute floor is the lower-risk default; derived runway matches credential-side semantics but is noisy with sparse history.
- Data source: `dailyBalanceHistory` storage; evaluate after each capture (the capture scheduler already runs in background and already has notification integration).
- Dedup keyed by account id, same transition semantics as ticket 03 (ideally shared implementation).
- Settings: likely a separate task entry (`AccountBalance`?) so users can disable account alerts independently of credential alerts.

## Acceptance

- TBD after the threshold-semantics decision; do not start implementation before that decision is recorded in this ticket.

## Blocked by

02, 03 (shared notification + dedup plumbing).
