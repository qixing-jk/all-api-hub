import {
  SITE_TYPES,
  type SiteType,
} from "~/services/accountSiteDefinitions/identifiers"

import {
  aggregateAudit,
  AUDIT_KINDS,
  AUDIT_PREFIX,
  AUDIT_SOURCES,
  AUDIT_STATUS,
  AUDIT_VERSION,
  needsPricingReview,
  type AuditRow,
} from "./report"
import { scanPricingPacket } from "./scan"
import { pricingWirePacket } from "./wire"

let snapshot: AuditRow[] = []
const listeners = new Set<() => void>()
export const readPricingAudit = () => snapshot

/** Subscribe in the current extension document only. */
export function subscribePricingAudit(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Keep aggregate counts across concurrent loads. Do not forward to log history. */
function publish(rows: AuditRow[]) {
  snapshot = aggregateAudit([...snapshot, ...rows])
  for (const listener of listeners) listener()
  for (const row of rows.filter(needsPricingReview)) {
    // eslint-disable-next-line no-console -- machine-readable development signal must bypass persistent log history
    console.warn(AUDIT_PREFIX + JSON.stringify(row))
  }
}

/** No raw payload is retained, even if the subscriber or console fails. */
export function observePricingWire(hint: unknown, url: string, raw: unknown) {
  try {
    const packet = pricingWirePacket(hint, url, raw)
    if (packet)
      publish(scanPricingPacket(packet.site, packet.source, packet.body))
  } catch {
    // Diagnostics must not replace a response, throw or interfere with cancellation.
  }
}

/** LiteLLM is fetched directly, outside the account transport. */
export function observePriceTable(body: unknown) {
  try {
    publish(scanPricingPacket(SITE_TYPES.SUB2API, AUDIT_SOURCES.LiteLLM, body))
  } catch {
    // Independent from parsing and cache admission.
  }
}

/** Persisted snapshots have no evidence about the original wire fields. */
export function notePricingCacheHit(site: SiteType) {
  try {
    publish([
      {
        v: AUDIT_VERSION,
        site,
        source: AUDIT_SOURCES.Catalog,
        code: AUDIT_STATUS.CacheOnly,
        path: "",
        kind: AUDIT_KINDS.Response,
        count: 1,
      },
    ])
  } catch {
    // A diagnostic subscriber cannot invalidate a cache hit.
  }
}
