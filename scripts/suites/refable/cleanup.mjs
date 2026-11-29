/** Retain the operation failure and every owned-resource cleanup failure. */
export async function withRefableCleanup(work, ...finalizers) {
  const errors = []
  let result
  try {
    result = await work()
  } catch (error) {
    errors.push(error)
  }
  for (const cleanup of finalizers) {
    try {
      await cleanup()
    } catch (error) {
      errors.push(error)
    }
  }
  throwRefableErrors(errors)
  return result
}

/** Retain each failure in original execution/cleanup order. */
export function throwRefableErrors(errors) {
  if (errors.length)
    throw new AggregateError(
      errors,
      errors.map((error) => error?.message ?? String(error)).join("; "),
    )
}
