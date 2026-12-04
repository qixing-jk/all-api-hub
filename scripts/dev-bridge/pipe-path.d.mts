export function getPipePath(
  installationId: string,
  options?: {
    platform?: string
    root?: string
    tempDirectory?: string
    userId?: number
  },
): string

export function ensurePrivatePipeDirectory(pipePath: string): Promise<void>
export function verifyPrivatePipePath(pipePath: string): Promise<void>
