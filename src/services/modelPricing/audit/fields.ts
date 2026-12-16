import { isRecord } from "~/utils/core/object"

import { auditRouterGroup, auditRouterModel } from "./bananaRouter"
import {
  aggregateAudit,
  AUDIT_KINDS,
  AUDIT_SOURCES,
  AUDIT_STATUS,
  AUDIT_VERSION,
  auditValueKind,
  pricingSources,
  type AuditRow,
  type PricingSource,
  type RecordField,
} from "./report"
import { auditStationGroup, auditStationModel } from "./sub2api"

/**
 * Scan an unprojected response synchronously. No retained references, raw
 * paths or exception text. A failed scan must never reject an otherwise valid quote.
 */
export function auditPricingFields(
  source: PricingSource,
  body: unknown,
  aggregate = true,
): AuditRow[] {
  const base = { v: AUDIT_VERSION, ...pricingSources[source], source } as const
  const rows: AuditRow[] = []
  const record: RecordField = (path, value, code, reason) => {
    rows.push({
      ...base,
      code,
      path,
      kind: auditValueKind(value),
      count: 1,
      ...(reason ? { reason } : {}),
    })
  }
  let failed = false
  const visit = (
    value: unknown,
    consume: (row: Record<string, unknown>) => void,
  ) => {
    if (!Array.isArray(value)) {
      failed = true
      return
    }
    for (const item of value) {
      if (isRecord(item)) consume(item)
      else failed = true
    }
  }
  try {
    const groups = isRecord(body) ? body.groups : undefined
    switch (source) {
      case AUDIT_SOURCES.Models:
        visit(body, (row) => auditRouterModel(row, record))
        break
      case AUDIT_SOURCES.Groups:
        visit(groups, (row) => auditRouterGroup(row, record))
        break
      case AUDIT_SOURCES.Plaza:
        visit(groups, (group) => {
          auditStationGroup(group, source, record)
          visit(group.models, (model) =>
            auditStationModel(model, "groups[].models[]", record),
          )
        })
        break
      case AUDIT_SOURCES.Channels:
        visit(body, (channel) =>
          visit(channel.platforms, (platform) => {
            const path = "[].platforms[]"
            if (platform.groups != null)
              visit(platform.groups, (group) =>
                auditStationGroup(group, source, record),
              )
            visit(platform.supported_models, (model) =>
              auditStationModel(model, path + ".supported_models[]", record),
            )
          }),
        )
    }
  } catch {
    failed = true
  }
  rows.push({
    ...base,
    code: failed ? AUDIT_STATUS.Failed : AUDIT_STATUS.Scanned,
    path: "",
    kind: AUDIT_KINDS.Response,
    count: 1,
  })
  return aggregate ? aggregateAudit(rows) : rows
}
