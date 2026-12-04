import type { spawn } from "node:child_process"

export function launchWindowsHelper(
  executable: string,
  args: string[],
  spawnProcess: typeof spawn,
): Promise<number>
