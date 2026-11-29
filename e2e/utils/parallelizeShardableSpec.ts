import { test } from "~~/e2e/fixtures/extensionTest"

/**
 * Runs a selected spec's independent cases across its available workers.
 * The duration-based shard planner still assigns complete files to shards.
 *
 * Each ordinary case must own its browser, storage, routes and other resources.
 * Callers that preserve file order for a reused profile opt in explicitly;
 * the separate project worker cap prevents simultaneous access to that profile.
 * Cases with ordering dependencies even in fresh profiles must remain serial.
 */
export function parallelizeShardableSpec({
  preserveSharedProfileOrder = false,
}: { preserveSharedProfileOrder?: boolean } = {}): void {
  // Keep each caller's existing policy: some diagnostic suites preserve file
  // order when reusing a profile. The project-level worker cap applies to both.
  test.describe.configure({
    mode:
      preserveSharedProfileOrder && process.env.AAH_E2E_USER_DATA_DIR
        ? "default"
        : "parallel",
  })
}
