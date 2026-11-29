export function runRefableProbe(options?: {
  context?: unknown
  expectedUserId?: string
}): Promise<
  | { name: string; status: string; reason?: string }[]
  | { skipped: true; reason: string }
>
