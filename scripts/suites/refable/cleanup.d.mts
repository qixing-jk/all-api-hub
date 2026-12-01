export function withRefableCleanup<T>(
  work: () => T | Promise<T>,
  ...finalizers: Array<() => void | Promise<void>>
): Promise<T>
export function throwRefableErrors(errors: readonly unknown[]): void
