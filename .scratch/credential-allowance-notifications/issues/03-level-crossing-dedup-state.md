# 03: Level-crossing dedup state

Status: ready-for-agent

## Summary

Persist the last-notified allowance level per profile so notifications fire only on transitions into low / critical, not on every refresh cycle.

## Details

- Storage: a dedicated storage key (follow `docs/agents/storage.md` guidance for cross-context writes) mapping profile id (+ signal id where a profile has multiple windows/balances) → last notified level + timestamp.
- Notify only when the new level is worse than the stored level. Recovery back to normal should reset the stored level so a future drop notifies again (optionally with a "recovered" notification — default: no recovery notification, keep noise low).
- Prune entries for deleted profiles (hook into profile deletion in `storage/profiles.ts`).
- Unknown level must never overwrite a stored low/critical (telemetry failure should not silence a later real transition).

## Acceptance

- Two consecutive refreshes at critical produce one notification, not two.
- Critical → normal → critical produces two notifications.
- Deleting a profile removes its dedup entry.
- Unit tests for the pure transition logic and the storage pruning.

## Blocked by

01, 02.

## Comments

Only successful delivery on at least one channel commits an escalation. Recovery is tracked per signal. Pruning runs during scheduled refresh and skips unreadable profiles.
