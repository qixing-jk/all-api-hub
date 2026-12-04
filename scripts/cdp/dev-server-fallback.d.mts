export function canStartDevServerAfterCandidate(
  customPort: number | undefined,
  port: number,
): Promise<boolean>

export function isTcpPortOpen(port: number): Promise<boolean>

export function findReadyFallbackDevServer(options: {
  ports: number[]
  isAlive: (url: string) => boolean | Promise<boolean>
  isOutputReady: (url: string) => boolean | Promise<boolean>
}): Promise<{ url: string; port: number; origin: string } | null>
