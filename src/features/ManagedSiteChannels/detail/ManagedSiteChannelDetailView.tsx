import type { ReactNode } from "react"

import type { ManagedChannelsCell } from "~/features/ManagedSiteChannels/presentation/contracts"
import { cn } from "~/lib/utils"

export type ManagedSiteChannelDetailField = {
  label: string
  value: ManagedChannelsCell | string
  content?: ReactNode
  fullWidth?: boolean
}

/** Renders safe read-only channel facts without reusing editable controls. */
export function ManagedSiteChannelDetailView({
  name,
  fields,
  missingValue = "",
  gridClassName,
}: {
  name?: string
  fields: readonly ManagedSiteChannelDetailField[]
  missingValue?: string
  gridClassName?: string
}) {
  return (
    <div className="space-y-density-4" aria-label={name}>
      {name && <h3 className="font-semibold">{name}</h3>}
      <dl
        className={cn(
          "grid gap-x-3 gap-y-density-3 sm:grid-cols-2",
          gridClassName,
        )}
      >
        {fields.map((field) => (
          <div
            key={field.label}
            className={field.fullWidth ? "col-span-full" : undefined}
          >
            <dt className="text-xs font-medium text-muted-foreground uppercase">
              {field.label}
            </dt>
            <dd className="mt-density-1">
              {field.content ??
                (typeof field.value === "string"
                  ? field.value || missingValue
                  : field.value.kind === "groups"
                    ? field.value.values.join(", ") || missingValue
                    : field.value.value)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
