import { getDevIdentity } from "~/utils/browser/extensionIdentity"
import { formatDevInstanceLabel } from "~/utils/core/devBranding"

/** Compact identity marker for development-only in-page UI surfaces. */
export function DevIdentityBadge({ className = "" }: { className?: string }) {
  const identity = getDevIdentity()

  if (!identity.color) return null

  return (
    <span
      data-testid="dev-identity-badge"
      title={identity.path ?? "This build baked no source path"}
      className={`inline-flex max-w-[12rem] shrink-0 items-center gap-1 overflow-hidden rounded-full border border-border/70 bg-card/80 px-1.5 py-0.5 text-2xs leading-none text-muted-foreground ${className}`}
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: identity.color }}
      />
      <span className="truncate font-mono">
        (dev) · {formatDevInstanceLabel(identity, 22)}
      </span>
    </span>
  )
}
