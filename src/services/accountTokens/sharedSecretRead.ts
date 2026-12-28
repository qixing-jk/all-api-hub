import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import {
  SharedRead,
  type ScheduledReadOptions,
  type SharedReadOptions,
} from "~/services/apiTransport/requestScheduling"

export type SecretReadEntry = {
  pending: Map<string, SharedRead<string>>
  secret?: string
}

export type SecretReadOptions = SharedReadOptions & {
  executionScope?: string
  onCacheHit?: () => void
}

/**
 * Callers check login and resource identity before sharing any secret. Only
 * completed values can cross execution policies.
 */
export function readSharedSecret<T extends SecretReadEntry>(
  cache: Map<string, T>,
  key: string,
  entry: T,
  load: (options: Required<ScheduledReadOptions>) => Promise<string>,
  options: SecretReadOptions,
): Promise<string> {
  if (entry.secret) {
    options.onCacheHit?.()
    return Promise.resolve(entry.secret)
  }
  const scope = options.executionScope ?? ""
  const pending = entry.pending.get(scope)
  if (pending && !pending.signal.aborted) {
    options.onCacheHit?.()
    return pending.read(options)
  }

  const read = new SharedRead<string>(async (shared) => {
    try {
      const secret = await load(shared)
      // A refresh, mutation or login change can retire this read mid-flight.
      if (cache.get(key) !== entry)
        throw new DOMException("Key read invalidated", "AbortError")
      if (!shared.signal.aborted && hasUsableApiTokenKey(secret))
        entry.secret = secret
      return secret
    } finally {
      if (entry.pending.get(scope) === read) entry.pending.delete(scope)
      if (!entry.secret && !entry.pending.size && cache.get(key) === entry)
        cache.delete(key)
    }
  })
  entry.pending.set(scope, read)
  cache.set(key, entry)
  return read.read(options)
}
